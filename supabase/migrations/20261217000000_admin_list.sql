-- The admin list, managed from the admin page.
--
--   list_admins()                    every admin: id, display name, avatar
--   set_admin(username, make_admin)  add a user to the admin list by their
--                                    display name, or take one off it
--
-- Who can do what:
--   admin    see the list, add anyone with a display name, remove another
--            admin (not themselves, and never the last one)
--   nobody   else; profiles.role still can't be changed through the API

create function public.list_admins()
returns table (id uuid, username text, avatar_url text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can see the admin list.' using errcode = '42501';
  end if;
  return query
    select p.id, p.username, p.avatar_url, p.created_at
      from public.profiles p
     where p.role = 'admin'
     order by lower(p.username) nulls last;
end;
$$;

create function public.set_admin(target_username text, make_admin boolean)
returns table (id uuid, username text, avatar_url text, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.profiles;
begin
  if not public.is_admin() then
    raise exception 'Only admins can change the admin list.' using errcode = '42501';
  end if;
  select * into target from public.profiles p
   where lower(p.username) = lower(trim(leading '@' from trim(coalesce(target_username, ''))));
  if target.id is null then
    raise exception 'There is no user with that display name.' using errcode = 'P0002';
  end if;
  if not make_admin then
    if target.id = (select auth.uid()) then
      raise exception 'You can''t remove yourself. Ask another admin.' using errcode = '42501';
    end if;
    if (select count(*) from public.profiles p where p.role = 'admin') <= 1 then
      raise exception 'There has to be at least one admin.' using errcode = '42501';
    end if;
  end if;
  update public.profiles p
     set role = case when make_admin then 'admin' else 'user' end
   where p.id = target.id;
  return query select p.id, p.username, p.avatar_url, p.created_at from public.profiles p where p.id = target.id;
end;
$$;

revoke all on function public.list_admins() from public, anon;
revoke all on function public.set_admin(text, boolean) from public, anon;
grant execute on function public.list_admins() to authenticated, service_role;
grant execute on function public.set_admin(text, boolean) to authenticated, service_role;
