-- Browsers, devices and operating systems for the analytics page.
--
--   site_visits_breakdown   visitors per day for each browser, device type and
--                           operating system. Daily totals only, like
--                           site_visits_daily.
--
-- record_visit() now takes the visitor's browser, device and system (worked
-- out in the page from the user agent) and counts them once per visitor per
-- day. Values outside the lists below count as 'Other'.

create table public.site_visits_breakdown (
  day       date not null default current_date,
  kind      text not null check (kind in ('browser', 'device', 'os')),
  value     text not null check (char_length(value) <= 24),
  visitors  integer not null default 0 check (visitors >= 0),
  primary key (day, kind, value)
);

alter table public.site_visits_breakdown enable row level security;
revoke all on public.site_visits_breakdown from anon, authenticated;
grant all on public.site_visits_breakdown to service_role;

drop function public.record_visit();

create function public.record_visit(browser text default null, device text default null, os text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  headers  json;
  address  text;
  v_hash   text;
  n        integer;
  is_new   boolean;
begin
  begin
    headers := current_setting('request.headers', true)::json;
  exception when others then
    headers := null;
  end;
  address := coalesce(
    nullif(headers ->> 'cf-connecting-ip', ''),
    nullif(headers ->> 'x-real-ip', ''),
    nullif(trim(regexp_replace(headers ->> 'x-forwarded-for', '^.*,', '')), ''),
    'unknown');
  v_hash := md5(current_date::text || '|' || address);

  if random() < 0.02 then
    delete from public.site_visitors where day < current_date - 1;
  end if;

  insert into public.site_visitors as v (day, visitor) values (current_date, v_hash)
  on conflict (day, visitor) do update set views = v.views + 1
  returning v.views, (xmax = 0) into n, is_new;
  if n > 300 then
    return;
  end if;

  insert into public.site_visits_daily as d (day, views, visitors)
  values (current_date, 1, case when is_new then 1 else 0 end)
  on conflict (day) do update set views = d.views + 1, visitors = d.visitors + excluded.visitors;

  if is_new then
    insert into public.site_visits_breakdown as b (day, kind, value, visitors)
    values
      (current_date, 'browser', case when browser in ('Chrome', 'Safari', 'Firefox', 'Edge', 'Opera', 'Samsung Internet') then browser else 'Other' end, 1),
      (current_date, 'device', case when device in ('Desktop', 'Mobile', 'Tablet') then device else 'Other' end, 1),
      (current_date, 'os', case when os in ('Windows', 'macOS', 'Linux', 'ChromeOS', 'Android', 'iOS') then os else 'Other' end, 1)
    on conflict (day, kind, value) do update set visitors = b.visitors + 1;
  end if;
end;
$$;

-- Visitors per browser, device and system over the last `days` days. Admins only.
create function public.site_analytics_breakdown(days integer default 30)
returns table (kind text, value text, visitors bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can see analytics.' using errcode = '42501';
  end if;
  return query
    select b.kind, b.value, sum(b.visitors)::bigint
      from public.site_visits_breakdown b
     where b.day > current_date - greatest(1, least(days, 3650))
     group by b.kind, b.value
     order by b.kind, 3 desc;
end;
$$;

revoke all on function public.record_visit(text, text, text) from public;
revoke all on function public.site_analytics_breakdown(integer) from public, anon;
grant execute on function public.record_visit(text, text, text) to anon, authenticated, service_role;
grant execute on function public.site_analytics_breakdown(integer) to authenticated, service_role;
