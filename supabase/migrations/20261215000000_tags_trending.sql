-- Tags and trending.
--
--   themes.tags            up to 4 styles from a fixed list, chosen by the
--                          uploader (same list as TAGS in
--                          src/js/theme-format.js)
--   theme_downloads_daily  downloads per theme per day, kept for 30 days
--   theme_trending()       downloads per theme over the last 7 days, for the
--                          "Trending" sort
--
-- Who can do what:
--   anyone    read the tags of approved themes, call theme_trending()
--   nobody    writes theme_downloads_daily directly (record_download does)

-- ---------------------------------------------------------------------------
-- Tags
-- ---------------------------------------------------------------------------

create function public.is_valid_tags(tags text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select tags is not null
     and cardinality(tags) <= 4
     and tags <@ array['pastel', 'vibrant', 'muted', 'neon', 'warm', 'cool',
                       'monochrome', 'high-contrast', 'oled', 'retro', 'nature', 'cozy']::text[];
$$;

alter table public.themes
  add column tags text[] not null default '{}' check (public.is_valid_tags(tags));

comment on column public.themes.tags is 'Up to 4 style tags from a fixed list (see is_valid_tags).';

-- A waiting update may change the tags too.
create function public.is_valid_tags_json(tags jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(tags) = 'array'
     and not exists (select 1 from jsonb_array_elements(tags) e where jsonb_typeof(e) <> 'string')
     and public.is_valid_tags(array(select jsonb_array_elements_text(tags)));
$$;

alter table public.themes
  add constraint themes_revision_tags_valid check (
    revision is null or not (revision ? 'tags') or public.is_valid_tags_json(revision -> 'tags'));

grant select (tags) on public.themes to anon;

-- The profile list, now with tags. The return type changes, so it is
-- dropped and created again.
drop function public.themes_by_author(text);

create function public.themes_by_author(author text)
returns table (slug text, name text, base text, palette jsonb, author_name text, description text, tags text[], created_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.slug, t.name, t.base, t.palette, t.author_name, t.description, t.tags, t.created_at
    from public.themes t
   where t.status = 'approved'
     and lower(t.author_name) = lower(author)
   order by t.created_at desc
   limit 500;
$$;

revoke execute on function public.themes_by_author(text) from public;
grant execute on function public.themes_by_author(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Trending
-- ---------------------------------------------------------------------------

create table public.theme_downloads_daily (
  slug       text not null
             check (char_length(slug) <= 64 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  day        date not null default current_date,
  downloads  integer not null default 0 check (downloads >= 0),
  primary key (slug, day)
);

comment on table public.theme_downloads_daily is 'Counted downloads per theme per day (the same ones as theme_stats). Rows older than 30 days are removed.';

create index theme_downloads_daily_day_idx on public.theme_downloads_daily (day);

alter table public.theme_downloads_daily enable row level security;
revoke all on public.theme_downloads_daily from anon, authenticated;
grant all on public.theme_downloads_daily to service_role;

-- record_download() as before, now also adding to today's row.
create or replace function public.record_download(theme_slug text)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  headers  json;
  address  text;
  v_hash   text;
  total    bigint;
begin
  if theme_slug is null or char_length(theme_slug) > 64
     or theme_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    return null;
  end if;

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
    delete from public.download_counts where day < current_date - 1;
    delete from public.theme_downloads_daily where day < current_date - 30;
  end if;

  if (select count(*) from public.download_counts where day = current_date and visitor = v_hash) >= 200 then
    return null;
  end if;

  insert into public.download_counts (day, visitor, slug) values (current_date, v_hash, theme_slug)
  on conflict do nothing;
  if not found then
    return null;
  end if;

  insert into public.theme_downloads_daily as d (slug, day, downloads) values (theme_slug, current_date, 1)
  on conflict (slug, day) do update set downloads = d.downloads + 1;

  insert into public.theme_stats as s (slug, downloads) values (theme_slug, 1)
  on conflict (slug) do update set downloads = s.downloads + 1, updated_at = now()
  returning s.downloads into total;
  return total;
end;
$$;

-- Downloads per theme over the last 7 days (today included).
create function public.theme_trending()
returns table (slug text, downloads bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select d.slug, sum(d.downloads)::bigint
    from public.theme_downloads_daily d
   where d.day > current_date - 7
   group by d.slug
   order by 2 desc
   limit 10000;
$$;

revoke execute on function public.theme_trending() from public;
grant execute on function public.theme_trending() to anon, authenticated;

-- A deleted upload takes its daily counts with it, like its totals.
create or replace function public.themes_after_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.theme_likes where slug = old.slug;
  delete from public.theme_stats where slug = old.slug;
  delete from public.theme_downloads_daily where slug = old.slug;
  return old;
end;
$$;
