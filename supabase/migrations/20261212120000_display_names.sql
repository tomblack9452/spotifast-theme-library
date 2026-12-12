-- Display names, for sign-in with Google and email as well as GitHub.
--
-- profiles.username is the public "@name" shown as a theme's author.
--   GitHub users    start with their GitHub username (if it is valid and free)
--   everyone else   starts with none and chooses one before uploading
--   all users       may change their own username, and nothing else
-- Names are unique ignoring case. themes.author_name follows renames.
--
-- Before this migration, usernames were copied from user metadata on every
-- login. User metadata can be edited by the user themselves (auth.updateUser),
-- so it is no longer trusted for names: only the GitHub username at sign-up,
-- read from the provider recorded in app metadata, which users cannot edit.

-- Same rules as validateDisplayName() in src/js/theme-format.js.
create function public.is_valid_username(name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select name ~ '^[A-Za-z0-9][A-Za-z0-9_-]*[A-Za-z0-9]$'
     and char_length(name) between 2 and 39
     and name !~ '[-_]{2}'
     and lower(name) not in (
       'admin', 'administrator', 'anonymous', 'mod', 'moderator', 'null', 'official', 'root',
       'spotifast', 'spotify', 'staff', 'support', 'system', 'unknown', 'you'
     );
$$;

-- Avatars only from the sign-in providers' own image hosts.
create function public.safe_avatar_url(url text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when char_length(url) <= 500
     and (url like 'https://avatars.githubusercontent.com/%' or url like 'https://lh3.googleusercontent.com/%')
    then url
  end;
$$;

-- Tidy existing rows so the new rules hold: drop invalid or duplicate names
-- (keeping the oldest holder) and avatars from other hosts.
update public.profiles set username = null
 where username is not null and not public.is_valid_username(username);
update public.profiles p set username = null
 where username is not null
   and exists (select 1 from public.profiles q
                where lower(q.username) = lower(p.username)
                  and (q.created_at, q.id) < (p.created_at, p.id));
update public.profiles set avatar_url = public.safe_avatar_url(avatar_url);

alter table public.profiles
  add constraint profiles_username_valid check (username is null or public.is_valid_username(username));
create unique index profiles_username_unique on public.profiles (lower(username));

comment on column public.profiles.username is 'Public display name (shown as @name). Unique ignoring case. Users may change their own.';

-- New user: GitHub sign-ups get their GitHub username when it is valid and
-- free; otherwise, and for Google and email sign-ups, the name stays empty
-- until the user chooses one. Never fails because of a name clash, which
-- would block the sign-in.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  wanted text;
begin
  if new.raw_app_meta_data ->> 'provider' = 'github' then
    wanted := new.raw_user_meta_data ->> 'user_name';
    if wanted is null or not public.is_valid_username(wanted)
       or exists (select 1 from public.profiles where lower(username) = lower(wanted)) then
      wanted := null;
    end if;
  end if;
  begin
    insert into public.profiles (id, username, avatar_url)
    values (new.id, wanted, public.safe_avatar_url(new.raw_user_meta_data ->> 'avatar_url'))
    on conflict (id) do nothing;
  exception when unique_violation then
    -- Someone took the name in the meantime.
    insert into public.profiles (id, username, avatar_url)
    values (new.id, null, public.safe_avatar_url(new.raw_user_meta_data ->> 'avatar_url'))
    on conflict (id) do nothing;
  end;
  return new;
end;
$$;

-- Later logins refresh the avatar only; the name is the user's own choice now.
create or replace function public.handle_user_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
     set avatar_url = public.safe_avatar_url(new.raw_user_meta_data ->> 'avatar_url')
   where id = new.id;
  return new;
end;
$$;

-- Keep the author shown on a user's themes in step with their name.
create function public.sync_author_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.username is distinct from old.username then
    update public.themes set author_name = new.username where owner_id = new.id;
  end if;
  return new;
end;
$$;

create trigger profiles_sync_author_name
  after update of username on public.profiles
  for each row execute function public.sync_author_name();

-- Users may set their own username (to a valid, free one) and nothing else:
-- the column grant leaves role, avatar_url and id untouchable.
create policy "Users choose their own display name"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()) and username is not null);

grant update (username) on public.profiles to authenticated;

revoke execute on function public.sync_author_name() from public, anon, authenticated;
