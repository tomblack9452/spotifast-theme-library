-- Spotifast Theme Library: profiles, uploaded themes, row-level security and
-- storage buckets.
--
-- Who can do what (enforced below by RLS and grants, not by the UI):
--   anyone         read approved themes (public columns only)
--   signed-in user read and delete their own themes, any status
--   admin          read every theme, approve / reject, delete any
--   nobody         inserts themes directly: uploads go through the
--                  upload-theme edge function, which validates the file and
--                  inserts with the service role
--   nobody         changes a profile's role through the API

-- ---------------------------------------------------------------------------
-- Profiles: one per auth user, filled from the GitHub login.
-- ---------------------------------------------------------------------------

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text check (char_length(username) <= 39),
  avatar_url  text check (char_length(avatar_url) <= 500),
  role        text not null default 'user' check (role in ('user', 'admin')),
  created_at  timestamptz not null default now()
);

comment on table public.profiles is 'One row per signed-in user. role = admin grants review rights; set it with SQL only.';

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, username, avatar_url)
  values (
    new.id,
    left(new.raw_user_meta_data ->> 'user_name', 39),
    left(new.raw_user_meta_data ->> 'avatar_url', 500)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create function public.handle_user_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
     set username   = left(new.raw_user_meta_data ->> 'user_name', 39),
         avatar_url = left(new.raw_user_meta_data ->> 'avatar_url', 500)
   where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create trigger on_auth_user_updated
  after update of raw_user_meta_data on auth.users
  for each row execute function public.handle_user_updated();

-- True when the current request comes from an admin. Security definer so it
-- can read profiles regardless of the caller's own row-level access.
create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
     where id = (select auth.uid()) and role = 'admin'
  );
$$;

-- ---------------------------------------------------------------------------
-- Themes uploaded by users.
-- ---------------------------------------------------------------------------

-- Same rules as src/js/theme-format.js, repeated here so that not even the
-- service role can store an invalid theme.
create function public.is_valid_theme_colors(colors jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(colors) = 'object'
     and not exists (
       select 1 from jsonb_each(colors) as c(key, value)
        where c.key not in (
                'window', 'panel', 'surface', 'surface_hover', 'surface_active', 'outline',
                'text', 'secondary', 'dim', 'accent', 'accent_hover', 'on_accent',
                'danger', 'warning', 'overlay', 'shadow', 'tint')
           or jsonb_typeof(c.value) <> 'string'
           or (c.value #>> '{}') !~ '^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$'
           or (c.key = 'overlay' and (c.value #>> '{}') ~ '^#[0-9a-fA-F]{6}[0-9a-fA-F]{2}$'
               and lower(right(c.value #>> '{}', 2)) <> 'ff')
     );
$$;

create table public.themes (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique
               check (char_length(slug) <= 64 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name         text not null check (char_length(name) between 1 and 48),
  base         text not null check (base in ('dark', 'light')),
  colors       jsonb not null default '{}' check (public.is_valid_theme_colors(colors)),
  palette      jsonb not null check (jsonb_typeof(palette) = 'object'),
  file_size    integer not null check (file_size between 1 and 65536),
  validation   jsonb not null default '{"warnings": []}' check (jsonb_typeof(validation) = 'object'),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note  text check (char_length(review_note) <= 500),
  owner_id     uuid not null references public.profiles (id) on delete cascade,
  author_name  text check (char_length(author_name) <= 39),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  reviewed_at  timestamptz,
  reviewed_by  uuid references public.profiles (id) on delete set null
);

comment on table public.themes is 'Uploaded themes. Files live in storage: theme-uploads/<id>.json (private), themes/<slug>.json (public, approved only).';

create index themes_status_created_idx on public.themes (status, created_at desc);
create index themes_owner_idx on public.themes (owner_id);

-- Keep timestamps and reviewer in step with status changes.
create function public.themes_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if new.status is distinct from old.status then
    new.reviewed_at := case when new.status = 'pending' then null else now() end;
    new.reviewed_by := case when new.status = 'pending' then null else (select auth.uid()) end;
  end if;
  return new;
end;
$$;

create trigger themes_before_update
  before update on public.themes
  for each row execute function public.themes_before_update();

-- At most 10 pending uploads per user, so the review queue cannot be flooded.
create function public.themes_limit_pending()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.themes where owner_id = new.owner_id and status = 'pending') >= 10 then
    raise exception 'Too many themes waiting for review (limit 10).' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger themes_limit_pending
  before insert on public.themes
  for each row execute function public.themes_limit_pending();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.themes enable row level security;

create policy "Users read their own profile; admins read all"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

create policy "Anyone reads approved themes"
  on public.themes for select to anon, authenticated
  using (status = 'approved');

create policy "Owners read their own themes"
  on public.themes for select to authenticated
  using (owner_id = (select auth.uid()));

create policy "Admins read all themes"
  on public.themes for select to authenticated
  using ((select public.is_admin()));

create policy "Admins review themes"
  on public.themes for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Owners delete their own themes"
  on public.themes for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy "Admins delete any theme"
  on public.themes for delete to authenticated
  using ((select public.is_admin()));

-- No insert policy on themes and no insert/update/delete policy on profiles:
-- those are closed to anon and authenticated.

-- ---------------------------------------------------------------------------
-- Grants (narrower than Supabase's defaults; RLS still applies on top)
-- ---------------------------------------------------------------------------

revoke all on public.profiles from anon, authenticated;
revoke all on public.themes from anon, authenticated;

grant select on public.profiles to authenticated;

-- Visitors see only what the site shows.
grant select (id, slug, name, base, palette, author_name, status, created_at) on public.themes to anon;
grant select on public.themes to authenticated;
grant update (status, review_note) on public.themes to authenticated;
grant delete on public.themes to authenticated;

grant all on public.profiles, public.themes to service_role;

revoke execute on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated, service_role;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.handle_user_updated() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage
--   theme-uploads  private: every upload, written and read by edge functions only
--   themes         public: approved files, served at
--                  /storage/v1/object/public/themes/<slug>.json
-- No policies on storage.objects for these buckets, so clients cannot write,
-- list or (for theme-uploads) read them; only the service role can.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('theme-uploads', 'theme-uploads', false, 65536, array['application/json']),
  ('themes', 'themes', true, 65536, array['application/json'])
on conflict (id) do nothing;
