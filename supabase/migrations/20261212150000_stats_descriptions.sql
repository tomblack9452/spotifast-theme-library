-- Likes, download counts, descriptions and creator profiles.
--
--   themes.description   optional text the uploader writes (at most 500
--                        characters), shown on the theme page
--   theme_stats          one row per theme slug: downloads and likes. Covers
--                        the themes in the site's repository as well as
--                        approved uploads, so it is keyed by slug, not by id
--   theme_likes          who liked what. Signed-in users add and remove their
--                        own likes; a trigger keeps theme_stats.likes in step
--   record_download()    counts a download. Anyone may call it; each address
--                        counts once per theme per day, and at most 200
--                        themes a day, so counts are hard to inflate
--   themes_by_author()   a creator's approved themes, for their profile page
--
-- Who can do what:
--   anyone           read theme_stats, call record_download, read approved
--                    themes by author
--   signed-in user   read, add and delete their own likes
--   nobody           writes theme_stats or download_counts directly

-- ---------------------------------------------------------------------------
-- Descriptions
-- ---------------------------------------------------------------------------

alter table public.themes
  add column description text
  check (description is null or (char_length(description) between 1 and 500
         and description !~ '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]'));

comment on column public.themes.description is 'Optional description from the uploader, plain text, at most 500 characters.';

grant select (description) on public.themes to anon;

-- ---------------------------------------------------------------------------
-- Stats
-- ---------------------------------------------------------------------------

create table public.theme_stats (
  slug        text primary key
              check (char_length(slug) <= 64 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  downloads   bigint not null default 0 check (downloads >= 0),
  likes       integer not null default 0 check (likes >= 0),
  updated_at  timestamptz not null default now()
);

comment on table public.theme_stats is 'Download and like counts per theme slug. Written only by record_download() and the like trigger.';

create table public.theme_likes (
  slug        text not null
              check (char_length(slug) <= 64 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (slug, user_id)
);

create index theme_likes_user_idx on public.theme_likes (user_id);

comment on table public.theme_likes is 'One row per like. Users see and change only their own.';

-- One row per (day, address, theme) that has been counted. The address is
-- stored only as a hash mixed with the day, and rows older than two days are
-- removed, so this cannot be used to follow anyone.
create table public.download_counts (
  day      date not null default current_date,
  visitor  text not null,
  slug     text not null,
  primary key (day, visitor, slug)
);

comment on table public.download_counts is 'De-duplication for record_download(): hashed address per day. Pruned after two days.';

-- Keep theme_stats.likes in step with theme_likes. Also caps each user at
-- 1000 likes, so nobody can fill the table with likes for made-up slugs.
create function public.theme_likes_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.theme_likes where user_id = new.user_id) > 1000 then
      raise exception 'Too many likes.' using errcode = 'P0001';
    end if;
    insert into public.theme_stats as s (slug, likes) values (new.slug, 1)
    on conflict (slug) do update set likes = s.likes + 1, updated_at = now();
    return new;
  else
    update public.theme_stats set likes = greatest(likes - 1, 0), updated_at = now() where slug = old.slug;
    return old;
  end if;
end;
$$;

create trigger theme_likes_count
  after insert or delete on public.theme_likes
  for each row execute function public.theme_likes_count();

-- Count one download of `slug`. Returns the new total, or null when this
-- address already counted it today or has hit the daily limit. Only counts
-- themes that can be downloaded: an approved upload, or any slug that already
-- has stats (the repository's themes get a row on their first download from
-- an address the limit allows; garbage slugs are bounded by the daily limit).
create function public.record_download(theme_slug text)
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
  -- The address as the proxies in front of the database saw it. Clients can
  -- add to x-forwarded-for, so only its last entry (added by the nearest
  -- proxy) is used when the other headers are missing.
  address := coalesce(
    nullif(headers ->> 'cf-connecting-ip', ''),
    nullif(headers ->> 'x-real-ip', ''),
    nullif(trim(regexp_replace(headers ->> 'x-forwarded-for', '^.*,', '')), ''),
    'unknown');
  v_hash := md5(current_date::text || '|' || address);

  -- Prune old rows now and then (about one call in fifty).
  if random() < 0.02 then
    delete from public.download_counts where day < current_date - 1;
  end if;

  if (select count(*) from public.download_counts where day = current_date and visitor = v_hash) >= 200 then
    return null;
  end if;

  insert into public.download_counts (day, visitor, slug) values (current_date, v_hash, theme_slug)
  on conflict do nothing;
  if not found then
    return null;
  end if;

  insert into public.theme_stats as s (slug, downloads) values (theme_slug, 1)
  on conflict (slug) do update set downloads = s.downloads + 1, updated_at = now()
  returning s.downloads into total;
  return total;
end;
$$;

-- A deleted upload takes its counts and likes with it, so a later theme that
-- reuses the name starts from zero.
create function public.themes_after_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.theme_likes where slug = old.slug;
  delete from public.theme_stats where slug = old.slug;
  return old;
end;
$$;

create trigger themes_after_delete
  after delete on public.themes
  for each row execute function public.themes_after_delete();

-- A creator's approved themes, matched ignoring case (names are unique that
-- way). Runs as the caller, so row-level security and column grants apply.
create function public.themes_by_author(author text)
returns table (slug text, name text, base text, palette jsonb, author_name text, description text, created_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.slug, t.name, t.base, t.palette, t.author_name, t.description, t.created_at
    from public.themes t
   where t.status = 'approved'
     and lower(t.author_name) = lower(author)
   order by t.created_at desc
   limit 500;
$$;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.theme_stats enable row level security;
alter table public.theme_likes enable row level security;
alter table public.download_counts enable row level security;

create policy "Anyone reads theme stats"
  on public.theme_stats for select to anon, authenticated
  using (true);

create policy "Users read their own likes"
  on public.theme_likes for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Users like as themselves"
  on public.theme_likes for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "Users remove their own likes"
  on public.theme_likes for delete to authenticated
  using (user_id = (select auth.uid()));

-- download_counts: no policies, so only the functions above touch it.

revoke all on public.theme_stats, public.theme_likes, public.download_counts from anon, authenticated;
grant select on public.theme_stats to anon, authenticated;
grant select, delete on public.theme_likes to authenticated;
grant insert (slug) on public.theme_likes to authenticated;
grant all on public.theme_stats, public.theme_likes, public.download_counts to service_role;

revoke execute on function public.theme_likes_count() from public, anon, authenticated;
revoke execute on function public.themes_after_delete() from public, anon, authenticated;
revoke execute on function public.record_download(text) from public;
grant execute on function public.record_download(text) to anon, authenticated;
revoke execute on function public.themes_by_author(text) from public;
grant execute on function public.themes_by_author(text) to anon, authenticated;
