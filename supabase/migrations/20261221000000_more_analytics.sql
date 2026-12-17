-- More analytics for the admin page: where visitors come from, what people
-- search for, and which themes they look at. Daily totals only, like the
-- visit counts.
--
--   site_sources_daily   visitors per day by where they came from (Reddit,
--                        Google, Direct...), counted on their first page of the day
--   site_searches_daily  searches per day by term, and how many found nothing
--   theme_views_daily    theme page views per day, once per visitor per theme
--   theme_view_counts    which themes each visitor has viewed today, by daily hash; kept two days
--   site_search_counts   the same for search terms
--
-- site_insights() returns all three to admins.

create table public.site_sources_daily (
  day       date not null default current_date,
  source    text not null check (char_length(source) <= 24),
  visitors  integer not null default 0 check (visitors >= 0),
  primary key (day, source)
);

create table public.site_searches_daily (
  day       date not null default current_date,
  term      text not null check (char_length(term) between 2 and 40),
  searches  integer not null default 0 check (searches >= 0),
  misses    integer not null default 0 check (misses >= 0),
  primary key (day, term)
);

create table public.theme_views_daily (
  slug   text not null check (char_length(slug) <= 64),
  day    date not null default current_date,
  views  integer not null default 0 check (views >= 0),
  primary key (slug, day)
);

create table public.theme_view_counts (
  day      date not null default current_date,
  visitor  text not null,
  slug     text not null,
  primary key (day, visitor, slug)
);

create table public.site_search_counts (
  day      date not null default current_date,
  visitor  text not null,
  term     text not null,
  primary key (day, visitor, term)
);

alter table public.site_search_counts enable row level security;
alter table public.site_sources_daily enable row level security;
alter table public.site_searches_daily enable row level security;
alter table public.theme_views_daily enable row level security;
alter table public.theme_view_counts enable row level security;
revoke all on public.site_sources_daily, public.site_searches_daily, public.theme_views_daily,
  public.theme_view_counts, public.site_search_counts from anon, authenticated;
grant all on public.site_sources_daily, public.site_searches_daily, public.theme_views_daily,
  public.theme_view_counts, public.site_search_counts to service_role;

-- The visitor's daily hash, as record_visit() and record_download() work it out.
create function public.visitor_hash()
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  headers  json;
begin
  begin
    headers := current_setting('request.headers', true)::json;
  exception when others then
    headers := null;
  end;
  return md5(current_date::text || '|' || coalesce(
    nullif(headers ->> 'cf-connecting-ip', ''),
    nullif(headers ->> 'x-real-ip', ''),
    nullif(trim(regexp_replace(headers ->> 'x-forwarded-for', '^.*,', '')), ''),
    'unknown'));
end;
$$;

revoke all on function public.visitor_hash() from public, anon, authenticated;

-- record_visit() now also takes where the visitor came from, worked out in the
-- page from document.referrer. Anything not on the list counts as 'Other site'.
drop function public.record_visit(text, text, text);

create function public.record_visit(browser text default null, device text default null, os text default null,
                                    source text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_hash  text := public.visitor_hash();
  n       integer;
  is_new  boolean;
begin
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

    insert into public.site_sources_daily as s (day, source, visitors)
    values (current_date, case
      when source is null or source = '' then 'Direct'
      when source in ('Reddit', 'Google', 'Bing', 'DuckDuckGo', 'GitHub', 'YouTube', 'X', 'Facebook', 'Instagram',
                      'LinkedIn', 'Discord', 'Spotifast', 'Direct') then source
      else 'Other site' end, 1)
    on conflict on constraint site_sources_daily_pkey do update set visitors = s.visitors + 1;
  end if;
end;
$$;

-- One search. term is what was typed, tidied in the page; matched is whether
-- any theme matched. Only letters, digits and spaces are kept. Each visitor
-- counts each term once a day, and at most 50 terms a day.
create function public.record_search(term text, matched boolean default true)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_hash  text := public.visitor_hash();
  t       text;
begin
  t := left(trim(regexp_replace(lower(coalesce(term, '')), '[^a-z0-9 ]+', ' ', 'g')), 40);
  t := regexp_replace(t, '\s+', ' ', 'g');
  if char_length(t) < 2 then
    return;
  end if;

  if random() < 0.02 then
    delete from public.site_search_counts where day < current_date - 1;
    delete from public.site_searches_daily where day < current_date - 90;
  end if;

  if (select count(*) from public.site_search_counts where day = current_date and visitor = v_hash) >= 50 then
    return;
  end if;
  insert into public.site_search_counts (day, visitor, term) values (current_date, v_hash, t)
  on conflict do nothing;
  if not found then
    return;
  end if;

  insert into public.site_searches_daily as s (day, term, searches, misses)
  values (current_date, t, 1, case when matched then 0 else 1 end)
  on conflict on constraint site_searches_daily_pkey do update set searches = s.searches + 1, misses = s.misses + excluded.misses;
end;
$$;

-- One theme page view, counted once per visitor per theme per day.
create function public.record_theme_view(theme_slug text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_hash  text := public.visitor_hash();
begin
  if theme_slug is null or char_length(theme_slug) > 64 or theme_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    return;
  end if;

  if random() < 0.02 then
    delete from public.theme_view_counts where day < current_date - 1;
    delete from public.theme_views_daily where day < current_date - 90;
  end if;

  if (select count(*) from public.theme_view_counts where day = current_date and visitor = v_hash) >= 300 then
    return;
  end if;
  insert into public.theme_view_counts (day, visitor, slug) values (current_date, v_hash, theme_slug)
  on conflict do nothing;
  if not found then
    return;
  end if;

  insert into public.theme_views_daily as v (slug, day, views) values (theme_slug, current_date, 1)
  on conflict (slug, day) do update set views = v.views + 1;
end;
$$;

-- Sources, searches and theme views over the last `days` days. Admins only.
create function public.site_insights(days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  since date;
begin
  if not public.is_admin() then
    raise exception 'Only admins can see analytics.' using errcode = '42501';
  end if;
  since := current_date - greatest(1, least(days, 3650));
  return jsonb_build_object(
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('source', source, 'visitors', n) order by n desc)
        from (select s.source, sum(s.visitors) as n from public.site_sources_daily s
               where s.day > since group by s.source) x), '[]'::jsonb),
    'searches', coalesce((
      select jsonb_agg(jsonb_build_object('term', term, 'searches', n, 'misses', m) order by n desc, term)
        from (select s.term, sum(s.searches) as n, sum(s.misses) as m from public.site_searches_daily s
               where s.day > since group by s.term order by 2 desc, 1 limit 100) x), '[]'::jsonb),
    'views', coalesce((
      select jsonb_agg(jsonb_build_object('slug', slug, 'views', n) order by n desc, slug)
        from (select v.slug, sum(v.views) as n from public.theme_views_daily v
               where v.day > since group by v.slug order by 2 desc, 1 limit 100) x), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.record_visit(text, text, text, text) from public;
revoke all on function public.record_search(text, boolean) from public;
revoke all on function public.record_theme_view(text) from public;
revoke all on function public.site_insights(integer) from public, anon;
grant execute on function public.record_visit(text, text, text, text) to anon, authenticated, service_role;
grant execute on function public.record_search(text, boolean) to anon, authenticated, service_role;
grant execute on function public.record_theme_view(text) to anon, authenticated, service_role;
grant execute on function public.site_insights(integer) to authenticated, service_role;
