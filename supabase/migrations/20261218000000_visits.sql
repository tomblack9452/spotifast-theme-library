-- Visitor counts for the analytics page.
--
--   site_visits_daily   page views and unique visitors per day. Nothing about
--                       who visited; kept for good.
--   site_visitors       which (hashed) addresses were seen today, so a visitor
--                       is counted once a day. Same hash as download_counts:
--                       md5 of the date and the address, never the address.
--                       Pruned after two days.
--
-- Who can do what:
--   anyone   record_visit(): add one page view (at most 300 a day per address)
--   admin    site_analytics(): read the daily totals

create table public.site_visits_daily (
  day       date primary key default current_date,
  views     integer not null default 0 check (views >= 0),
  visitors  integer not null default 0 check (visitors >= 0)
);

create table public.site_visitors (
  day      date not null default current_date,
  visitor  text not null,
  views    integer not null default 1,
  primary key (day, visitor)
);

alter table public.site_visits_daily enable row level security;
alter table public.site_visitors enable row level security;
revoke all on public.site_visits_daily, public.site_visitors from anon, authenticated;
grant all on public.site_visits_daily, public.site_visitors to service_role;

create function public.record_visit()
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
end;
$$;

-- Every day with visits, oldest first. Admins only.
create function public.site_analytics()
returns table (day date, views integer, visitors integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can see analytics.' using errcode = '42501';
  end if;
  return query select d.day, d.views, d.visitors from public.site_visits_daily d order by d.day;
end;
$$;

revoke all on function public.record_visit() from public;
revoke all on function public.site_analytics() from public, anon;
grant execute on function public.record_visit() to anon, authenticated, service_role;
grant execute on function public.site_analytics() to authenticated, service_role;
