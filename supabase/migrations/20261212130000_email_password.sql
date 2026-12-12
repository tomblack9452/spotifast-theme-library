-- Email and password accounts.
--
-- People who create an account with email and password choose a username in
-- the same form. Supabase keeps it in the user's metadata ("username") until
-- they confirm their email address; only then does it become their display
-- name, if it is still valid and free. Unconfirmed sign-ups therefore cannot
-- reserve names. If the name was taken in the meantime, they choose another
-- after signing in, like Google users.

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
  elsif new.raw_app_meta_data ->> 'provider' = 'email' and new.email_confirmed_at is not null then
    -- Only when Supabase is set not to require confirmation.
    wanted := new.raw_user_meta_data ->> 'username';
  end if;
  if wanted is null or not public.is_valid_username(wanted)
     or exists (select 1 from public.profiles where lower(username) = lower(wanted)) then
    wanted := null;
  end if;
  begin
    insert into public.profiles (id, username, avatar_url)
    values (new.id, wanted, public.safe_avatar_url(new.raw_user_meta_data ->> 'avatar_url'))
    on conflict (id) do nothing;
  exception when unique_violation then
    insert into public.profiles (id, username, avatar_url)
    values (new.id, null, public.safe_avatar_url(new.raw_user_meta_data ->> 'avatar_url'))
    on conflict (id) do nothing;
  end;
  return new;
end;
$$;

-- Email confirmed: give the username chosen at sign-up, if still free.
create function public.handle_user_confirmed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  wanted text := new.raw_user_meta_data ->> 'username';
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null
     and new.raw_app_meta_data ->> 'provider' = 'email'
     and wanted is not null and public.is_valid_username(wanted)
     and not exists (select 1 from public.profiles where lower(username) = lower(wanted)) then
    begin
      update public.profiles set username = wanted where id = new.id and username is null;
    exception when unique_violation then
      null; -- taken at the same moment; they choose another after signing in
    end;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_confirmed
  after update of email_confirmed_at on auth.users
  for each row execute function public.handle_user_confirmed();

-- For the sign-up form: is this username valid and not taken? Display names
-- are public (they are shown on themes), so this reveals nothing private.
create function public.is_username_available(name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_valid_username(name)
     and not exists (select 1 from public.profiles where lower(username) = lower(name));
$$;

revoke execute on function public.handle_user_confirmed() from public, anon, authenticated;
revoke execute on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;
