-- Row-level security tests. Runs inside a transaction and rolls back, so it
-- leaves no data behind. Works on a local Supabase stack
-- (psql "$DB_URL" -f supabase/tests/rls.test.sql) and on the plain-Postgres
-- stand-in used by `npm run test:db`. Any failed check raises an error.

begin;
set local client_min_messages = warning;

-- Three users: an admin, an uploader and someone else.
insert into auth.users (id, raw_app_meta_data, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', '{"provider":"github"}', '{"user_name":"admin-user"}'),
  ('00000000-0000-0000-0000-00000000000b', '{"provider":"github"}', '{"user_name":"uploader","avatar_url":"https://avatars.githubusercontent.com/u/2"}'),
  ('00000000-0000-0000-0000-00000000000c', '{"provider":"github"}', '{"user_name":"someone-else"}');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';

-- Themes as the upload function would insert them (service role).
insert into public.themes (id, slug, name, base, colors, palette, file_size, owner_id, author_name, status) values
  ('10000000-0000-0000-0000-000000000001', 'pending-one', 'Pending One', 'dark', '{"accent":"#ff0000"}', '{}', 30, '00000000-0000-0000-0000-00000000000b', 'uploader', 'pending'),
  ('10000000-0000-0000-0000-000000000002', 'approved-one', 'Approved One', 'light', '{}', '{}', 30, '00000000-0000-0000-0000-00000000000b', 'uploader', 'approved'),
  ('10000000-0000-0000-0000-000000000003', 'other-pending', 'Other Pending', 'dark', '{}', '{}', 30, '00000000-0000-0000-0000-00000000000c', 'someone-else', 'pending');

create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'RLS TEST FAILED: %', label; end if;
end $$;

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  if uid is null then
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '', true);
  else
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  end if;
end $$;

-- Profiles are created by the trigger, as 'user'.
select pg_temp.check((select count(*) from public.profiles where role = 'user') = 2, 'new profiles default to role user');
select pg_temp.check((select username from public.profiles where id = '00000000-0000-0000-0000-00000000000b') = 'uploader', 'profile takes GitHub username');

-- ---- anonymous visitor ----
select pg_temp.as_user(null);
select pg_temp.check((select count(*) from public.themes) = 1, 'anon sees only approved themes');
select pg_temp.check((select slug from public.themes) = 'approved-one', 'anon sees the approved theme');
do $$ begin
  perform owner_id from public.themes;
  raise exception 'RLS TEST FAILED: anon read owner_id';
exception when insufficient_privilege then null; end $$;
do $$ begin
  insert into public.themes (slug, name, base, palette, file_size, owner_id) values ('x', 'x', 'dark', '{}', 1, '00000000-0000-0000-0000-00000000000b');
  raise exception 'RLS TEST FAILED: anon inserted a theme';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform 1 from public.profiles;
  raise exception 'RLS TEST FAILED: anon read profiles';
exception when insufficient_privilege then null; end $$;

-- ---- uploader ----
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from public.themes) = 2, 'uploader sees own pending + approved');
select pg_temp.check(not exists (select 1 from public.themes where slug = 'other-pending'), 'uploader cannot see others'' pending');
select pg_temp.check((select count(*) from public.profiles) = 1, 'uploader sees only own profile');
select pg_temp.check(not public.is_admin(), 'uploader is not admin');
do $$ begin
  insert into public.themes (slug, name, base, palette, file_size, owner_id) values ('sneaky', 'Sneaky', 'dark', '{}', 1, '00000000-0000-0000-0000-00000000000b');
  raise exception 'RLS TEST FAILED: user inserted a theme directly';
exception when insufficient_privilege then null; end $$;
update public.themes set status = 'approved' where id = '10000000-0000-0000-0000-000000000001';
do $$ begin
  update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000b';
  raise exception 'RLS TEST FAILED: user changed own role';
exception when insufficient_privilege then null; end $$;
do $$ begin
  update public.themes set owner_id = '00000000-0000-0000-0000-00000000000c' where id = '10000000-0000-0000-0000-000000000001';
  raise exception 'RLS TEST FAILED: user changed owner_id';
exception when insufficient_privilege then null; end $$;
delete from public.themes where id = '10000000-0000-0000-0000-000000000003'; -- someone else's: no effect
reset role;
select pg_temp.check((select status from public.themes where id = '10000000-0000-0000-0000-000000000001') = 'pending', 'user cannot approve own theme');
select pg_temp.check((select role from public.profiles where id = '00000000-0000-0000-0000-00000000000b') = 'user', 'role unchanged');
select pg_temp.check(exists (select 1 from public.themes where id = '10000000-0000-0000-0000-000000000003'), 'user cannot delete others'' themes');

-- ---- admin ----
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check(public.is_admin(), 'admin is admin');
select pg_temp.check((select count(*) from public.themes) = 3, 'admin sees all themes');
select pg_temp.check((select count(*) from public.profiles) = 3, 'admin sees all profiles');
update public.themes set status = 'approved', review_note = 'Nice' where id = '10000000-0000-0000-0000-000000000001';
update public.themes set status = 'rejected' where id = '10000000-0000-0000-0000-000000000003';
do $$ begin
  update public.themes set name = 'Renamed' where id = '10000000-0000-0000-0000-000000000001';
  raise exception 'RLS TEST FAILED: admin edited a column other than status/review_note';
exception when insufficient_privilege then null; end $$;
reset role;
select pg_temp.check((select status from public.themes where id = '10000000-0000-0000-0000-000000000001') = 'approved', 'admin approved');
select pg_temp.check((select reviewed_by from public.themes where id = '10000000-0000-0000-0000-000000000001') = '00000000-0000-0000-0000-00000000000a', 'reviewed_by recorded');
select pg_temp.check((select reviewed_at from public.themes where id = '10000000-0000-0000-0000-000000000003') is not null, 'reviewed_at recorded');

-- ---- owner deletes own theme; admin deletes any ----
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
delete from public.themes where id = '10000000-0000-0000-0000-000000000002';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.themes where id = '10000000-0000-0000-0000-000000000003';
reset role;
select pg_temp.check((select count(*) from public.themes) = 1, 'owner and admin deletes worked');

-- ---- data rules hold even for the service role ----
do $$ begin
  insert into public.themes (slug, name, base, colors, palette, file_size, owner_id) values ('bad-key', 'Bad', 'dark', '{"background":"#000000"}', '{}', 1, '00000000-0000-0000-0000-00000000000b');
  raise exception 'RLS TEST FAILED: unknown colour key stored';
exception when check_violation then null; end $$;
do $$ begin
  insert into public.themes (slug, name, base, colors, palette, file_size, owner_id) values ('bad-hex', 'Bad', 'dark', '{"text":"#fff"}', '{}', 1, '00000000-0000-0000-0000-00000000000b');
  raise exception 'RLS TEST FAILED: invalid hex stored';
exception when check_violation then null; end $$;
do $$ begin
  insert into public.themes (slug, name, base, colors, palette, file_size, owner_id) values ('see-through', 'Bad', 'dark', '{"overlay":"#22272ecc"}', '{}', 1, '00000000-0000-0000-0000-00000000000b');
  raise exception 'RLS TEST FAILED: translucent overlay stored';
exception when check_violation then null; end $$;
do $$ begin
  insert into public.themes (slug, name, base, palette, file_size, owner_id) values ('Bad Slug', 'Bad', 'dark', '{}', 1, '00000000-0000-0000-0000-00000000000b');
  raise exception 'RLS TEST FAILED: bad slug stored';
exception when check_violation then null; end $$;
do $$ begin
  insert into public.themes (slug, name, base, palette, file_size, owner_id) values ('too-big', 'Bad', 'dark', '{}', 70000, '00000000-0000-0000-0000-00000000000b');
  raise exception 'RLS TEST FAILED: oversize file stored';
exception when check_violation then null; end $$;
do $$ begin
  for i in 1..11 loop
    insert into public.themes (slug, name, base, palette, file_size, owner_id) values ('flood-' || i, 'Flood ' || i, 'dark', '{}', 1, '00000000-0000-0000-0000-00000000000c');
  end loop;
  raise exception 'RLS TEST FAILED: pending limit not enforced';
exception when raise_exception then
  if sqlerrm like 'RLS TEST FAILED%' then raise; end if;
end $$;

-- ---- display names ----
-- Sign-ups: only GitHub names are taken from metadata, and only when valid and free.
insert into auth.users (id, raw_app_meta_data, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', '{"provider":"github"}', '{"user_name":"Uploader"}'),
  ('00000000-0000-0000-0000-0000000000d2', '{"provider":"github"}', '{"user_name":"admin"}'),
  ('00000000-0000-0000-0000-0000000000d3', '{"provider":"google"}', '{"user_name":"sneaky","full_name":"Sneaky Person","avatar_url":"https://lh3.googleusercontent.com/a/x"}'),
  ('00000000-0000-0000-0000-0000000000d4', '{"provider":"email"}', '{"user_name":"sneaky2","avatar_url":"https://evil.example/x.png"}');
select pg_temp.check((select username from public.profiles where id = '00000000-0000-0000-0000-0000000000d1') is null, 'GitHub name taken (ignoring case) -> no name, sign-up still works');
select pg_temp.check((select username from public.profiles where id = '00000000-0000-0000-0000-0000000000d2') is null, 'reserved GitHub name -> no name');
select pg_temp.check((select username from public.profiles where id = '00000000-0000-0000-0000-0000000000d3') is null, 'Google sign-up does not take user_name from metadata');
select pg_temp.check((select avatar_url from public.profiles where id = '00000000-0000-0000-0000-0000000000d3') = 'https://lh3.googleusercontent.com/a/x', 'Google avatar kept');
select pg_temp.check((select username from public.profiles where id = '00000000-0000-0000-0000-0000000000d4') is null, 'email sign-up does not take user_name from metadata');
select pg_temp.check((select avatar_url from public.profiles where id = '00000000-0000-0000-0000-0000000000d4') is null, 'avatar from another host dropped');

-- Editing your own metadata (auth.updateUser) does not rename you.
update auth.users set raw_user_meta_data = '{"user_name":"admin-user","avatar_url":"https://avatars.githubusercontent.com/u/9"}'
 where id = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check((select username from public.profiles where id = '00000000-0000-0000-0000-00000000000b') = 'uploader', 'metadata change does not change the name');
select pg_temp.check((select avatar_url from public.profiles where id = '00000000-0000-0000-0000-00000000000b') = 'https://avatars.githubusercontent.com/u/9', 'metadata change refreshes the avatar');

-- A user renames themselves; their themes follow.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
update public.profiles set username = 'Up-Loader_2' where id = '00000000-0000-0000-0000-00000000000b';
reset role;
select pg_temp.check((select username from public.profiles where id = '00000000-0000-0000-0000-00000000000b') = 'Up-Loader_2', 'user renamed themselves');
select pg_temp.check((select count(*) from public.themes where owner_id = '00000000-0000-0000-0000-00000000000b' and author_name <> 'Up-Loader_2') = 0, 'author_name follows the rename');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin
  update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000b';
  raise exception 'RLS TEST FAILED: user changed their role';
exception when insufficient_privilege then null; end $$;
do $$ begin
  update public.profiles set avatar_url = 'https://evil.example/x.png' where id = '00000000-0000-0000-0000-00000000000b';
  raise exception 'RLS TEST FAILED: user set their avatar directly';
exception when insufficient_privilege then null; end $$;
do $$ begin
  update public.profiles set username = 'SOMEONE-ELSE' where id = '00000000-0000-0000-0000-00000000000b';
  raise exception 'RLS TEST FAILED: took a name in use';
exception when unique_violation then null; end $$;
do $$ begin
  update public.profiles set username = 'Support' where id = '00000000-0000-0000-0000-00000000000b';
  raise exception 'RLS TEST FAILED: took a reserved name';
exception when check_violation then null; end $$;
do $$ begin
  update public.profiles set username = 'bad name!' where id = '00000000-0000-0000-0000-00000000000b';
  raise exception 'RLS TEST FAILED: invalid name stored';
exception when check_violation then null; end $$;
do $$ begin
  update public.profiles set username = null where id = '00000000-0000-0000-0000-00000000000b';
  raise exception 'RLS TEST FAILED: cleared own name';
exception when insufficient_privilege then null; end $$;
update public.profiles set username = 'hijacked' where id = '00000000-0000-0000-0000-00000000000c';
reset role;
select pg_temp.check((select username from public.profiles where id = '00000000-0000-0000-0000-00000000000c') = 'someone-else', 'cannot rename someone else');
select pg_temp.as_user(null);
do $$ begin
  update public.profiles set username = 'anon-name';
  raise exception 'RLS TEST FAILED: anon updated profiles';
exception when insufficient_privilege then null; end $$;
reset role;

-- ---- email and password accounts ----
-- The username chosen at sign-up is claimed only when the email is confirmed.
insert into auth.users (id, raw_app_meta_data, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', '{"provider":"email"}', '{"username":"Fresh_Name"}'),
  ('00000000-0000-0000-0000-0000000000e2', '{"provider":"email"}', '{"username":"fresh_name"}'),
  ('00000000-0000-0000-0000-0000000000e3', '{"provider":"email"}', '{"username":"admin"}');
select pg_temp.check((select username from public.profiles where id = '00000000-0000-0000-0000-0000000000e1') is null, 'unconfirmed sign-up holds no name');
select pg_temp.as_user(null);
select pg_temp.check(public.is_username_available('fresh_name'), 'name of an unconfirmed sign-up is still available');
reset role;
update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-0000000000e1';
select pg_temp.check((select username from public.profiles where id = '00000000-0000-0000-0000-0000000000e1') = 'Fresh_Name', 'confirming the email claims the chosen name');
update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-0000000000e2';
select pg_temp.check((select username from public.profiles where id = '00000000-0000-0000-0000-0000000000e2') is null, 'name taken before confirming -> no name, confirmation still works');
update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-0000000000e3';
select pg_temp.check((select username from public.profiles where id = '00000000-0000-0000-0000-0000000000e3') is null, 'reserved name not claimed on confirmation');
-- Confirming again (e.g. an email change) does not rename anyone.
update public.profiles set username = 'renamed-later' where id = '00000000-0000-0000-0000-0000000000e1';
update auth.users set email_confirmed_at = now() + interval '1 minute' where id = '00000000-0000-0000-0000-0000000000e1';
select pg_temp.check((select username from public.profiles where id = '00000000-0000-0000-0000-0000000000e1') = 'renamed-later', 'later confirmations keep the current name');
-- Sign-up without confirmation (if Supabase is set that way) takes the name at once.
insert into auth.users (id, raw_app_meta_data, raw_user_meta_data, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000e4', '{"provider":"email"}', '{"username":"instant-name"}', now());
select pg_temp.check((select username from public.profiles where id = '00000000-0000-0000-0000-0000000000e4') = 'instant-name', 'confirmed-at-sign-up takes the name');

-- Availability check, callable by visitors.
select pg_temp.as_user(null);
select pg_temp.check(public.is_username_available('free-name'), 'free name is available');
select pg_temp.check(not public.is_username_available('Instant-Name'), 'taken name (any case) is not available');
select pg_temp.check(not public.is_username_available('support'), 'reserved name is not available');
select pg_temp.check(not public.is_username_available('bad name'), 'invalid name is not available');
reset role;

-- ---- likes, downloads, descriptions ----
reset role;
update public.themes set description = 'A calm light theme.' where slug = 'pending-one';
do $$ begin
  update public.themes set description = repeat('x', 501) where slug = 'pending-one';
  raise exception 'RLS TEST FAILED: description over 500 characters';
exception when check_violation then null; end $$;

select pg_temp.as_user(null);
select pg_temp.check((select description from public.themes where slug = 'pending-one') = 'A calm light theme.', 'anon reads descriptions');
select pg_temp.check((select count(*) from public.themes_by_author('UP-LOADER_2')) = 1, 'themes_by_author: approved only, any case');
select pg_temp.check((select count(*) from public.themes_by_author('up-loader-2')) = 0, 'themes_by_author: _ is not a wildcard');
select pg_temp.check(public.record_download('pending-one') = 1, 'anon records a download');
select pg_temp.check(public.record_download('pending-one') is null, 'same address counts once a day');
select pg_temp.check(public.record_download('Bad Slug') is null, 'invalid slug is ignored');
select pg_temp.check((select downloads from public.theme_stats where slug = 'pending-one') = 1, 'anon reads stats');
do $$ begin
  update public.theme_stats set downloads = 999;
  raise exception 'RLS TEST FAILED: anon changed stats';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform 1 from public.download_counts;
  raise exception 'RLS TEST FAILED: anon read download_counts';
exception when insufficient_privilege then null; end $$;
do $$ begin
  insert into public.theme_likes (slug) values ('pending-one');
  raise exception 'RLS TEST FAILED: anon liked a theme';
exception when insufficient_privilege then null; end $$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into public.theme_likes (slug) values ('pending-one');
select pg_temp.check((select likes from public.theme_stats where slug = 'pending-one') = 1, 'like counted');
do $$ begin
  insert into public.theme_likes (slug) values ('pending-one');
  raise exception 'RLS TEST FAILED: liked twice';
exception when unique_violation then null; end $$;
do $$ begin
  insert into public.theme_likes (slug, user_id) values ('blood-slab', '00000000-0000-0000-0000-00000000000b');
  raise exception 'RLS TEST FAILED: liked as someone else';
exception when insufficient_privilege then null; end $$;
insert into public.theme_likes (slug) values ('blood-slab');
select pg_temp.check((select count(*) from public.theme_likes) = 2, 'user sees own likes');
do $$ begin
  update public.theme_stats set likes = 999;
  raise exception 'RLS TEST FAILED: user changed stats';
exception when insufficient_privilege then null; end $$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from public.theme_likes) = 0, 'user does not see others'' likes');
delete from public.theme_likes where slug = 'pending-one';
select pg_temp.as_user(null);
select pg_temp.check((select likes from public.theme_stats where slug = 'pending-one') = 1, 'deleting others'' likes does nothing');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
delete from public.theme_likes where slug = 'blood-slab';
select pg_temp.as_user(null);
select pg_temp.check((select likes from public.theme_stats where slug = 'blood-slab') = 0, 'unlike counted');

-- Deleting an upload removes its counts and likes.
reset role;
delete from public.themes where slug = 'pending-one';
select pg_temp.check(not exists (select 1 from public.theme_stats where slug = 'pending-one'), 'stats removed with the theme');
select pg_temp.check(not exists (select 1 from public.theme_likes where slug = 'pending-one'), 'likes removed with the theme');

-- ---- theme updates (20261214000000_theme_updates) ----
reset role;
insert into public.themes (id, slug, name, base, colors, palette, file_size, owner_id, author_name, status) values
  ('10000000-0000-0000-0000-000000000009', 'updated-one', 'Updated One', 'dark', '{}', '{}', 30, '00000000-0000-0000-0000-00000000000b', 'uploader', 'approved');
update public.themes set revision = '{"base":"dark","colors":{"accent":"#00ff88"},"palette":{},"description":"New"}'
 where slug = 'updated-one';
do $$ begin
  update public.themes set revision = '{"base":"dark","colors":{"accent":"red"},"palette":{}}' where slug = 'updated-one';
  raise exception 'RLS TEST FAILED: stored a revision with a bad colour';
exception when check_violation then null; end $$;
do $$ begin
  update public.themes set revision = '{"base":"dim","colors":{},"palette":{}}' where slug = 'updated-one';
  raise exception 'RLS TEST FAILED: stored a revision with a bad base';
exception when check_violation then null; end $$;

select pg_temp.as_user(null);
do $$ begin
  perform revision from public.themes;
  raise exception 'RLS TEST FAILED: anon read a waiting update';
exception when insufficient_privilege then null; end $$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select revision ->> 'description' from public.themes where slug = 'updated-one') = 'New', 'owner sees their waiting update');
do $$ begin
  update public.themes set revision = null where slug = 'updated-one';
  raise exception 'RLS TEST FAILED: owner changed revision directly';
exception when insufficient_privilege then null; end $$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
do $$ begin
  update public.themes set revision = null where slug = 'updated-one';
  raise exception 'RLS TEST FAILED: admin changed revision directly';
exception when insufficient_privilege then null; end $$;

-- ---- tags and trending (20261215000000_tags_trending) ----
reset role;
update public.themes set tags = '{warm,retro}' where slug = 'updated-one';
do $$ begin
  update public.themes set tags = '{spooky}' where slug = 'updated-one';
  raise exception 'RLS TEST FAILED: stored an unknown tag';
exception when check_violation then null; end $$;
do $$ begin
  update public.themes set tags = '{warm,cool,neon,retro,cozy}' where slug = 'updated-one';
  raise exception 'RLS TEST FAILED: stored five tags';
exception when check_violation then null; end $$;
do $$ begin
  update public.themes set revision = '{"base":"dark","colors":{},"palette":{},"tags":["spooky"]}' where slug = 'updated-one';
  raise exception 'RLS TEST FAILED: stored a revision with an unknown tag';
exception when check_violation then null; end $$;
update public.themes set revision = '{"base":"dark","colors":{},"palette":{},"tags":["cool"]}' where slug = 'updated-one';

select pg_temp.as_user(null);
select pg_temp.check((select tags from public.themes where slug = 'updated-one') = '{warm,retro}', 'anon reads tags');
select pg_temp.check((select tags from public.themes_by_author('UPLOADER') where slug = 'updated-one') = '{warm,retro}', 'profile list has tags');
select pg_temp.check(public.record_download('updated-one') = 1, 'download counted');
select pg_temp.check((select downloads from public.theme_trending() where slug = 'updated-one') = 1, 'trending counts this week');
do $$ begin
  perform 1 from public.theme_downloads_daily;
  raise exception 'RLS TEST FAILED: anon read daily downloads';
exception when insufficient_privilege then null; end $$;
reset role;
update public.theme_downloads_daily set day = current_date - 8 where slug = 'updated-one';
select pg_temp.as_user(null);
select pg_temp.check(not exists (select 1 from public.theme_trending() where slug = 'updated-one'), 'old downloads leave trending');
reset role;
delete from public.themes where slug = 'updated-one';
select pg_temp.check(not exists (select 1 from public.theme_downloads_daily where slug = 'updated-one'), 'daily counts removed with the theme');

-- ---- reports and review emails (20261216000000_reports_emails) ----
reset role;
insert into public.themes (id, slug, name, base, colors, palette, file_size, owner_id, author_name, status) values
  ('10000000-0000-0000-0000-000000000010', 'reported-one', 'Reported One', 'dark', '{}', '{}', 30, '00000000-0000-0000-0000-00000000000b', 'uploader', 'approved');

select pg_temp.as_user(null);
do $$ begin
  insert into public.theme_reports (slug, reason) values ('reported-one', 'spam');
  raise exception 'RLS TEST FAILED: anon reported a theme';
exception when insufficient_privilege then null; end $$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
-- reporter_id, status and dates are set by the database, whatever is sent.
insert into public.theme_reports (slug, reason, details) values ('reported-one', 'copied', '  Same as another theme.  ');
insert into public.theme_reports (slug, reason) values ('katsu', 'broken');
select pg_temp.check((select count(*) from public.theme_reports) = 2, 'reporter sees their own reports');
select pg_temp.check((select reporter_id from public.theme_reports where slug = 'reported-one') = '00000000-0000-0000-0000-00000000000c', 'reporter is the caller');
select pg_temp.check((select details from public.theme_reports where slug = 'reported-one') = 'Same as another theme.', 'details trimmed');
do $$ begin
  insert into public.theme_reports (slug, reason, status) values ('approved-one', 'spam', 'resolved');
  raise exception 'RLS TEST FAILED: reporter set the status';
exception when insufficient_privilege then null; end $$;
do $$ begin
  insert into public.theme_reports (slug, reason) values ('reported-one', 'spam');
  raise exception 'RLS TEST FAILED: two open reports for one theme';
exception when unique_violation then null; end $$;
do $$ begin
  insert into public.theme_reports (slug, reason) values ('reported-one', 'rude');
  raise exception 'RLS TEST FAILED: unknown reason';
exception when check_violation then null; end $$;
do $$ begin
  insert into public.theme_reports (slug, reason) values ('Bad Slug', 'spam');
  raise exception 'RLS TEST FAILED: invalid slug';
exception when check_violation then null; end $$;
update public.theme_reports set status = 'dismissed' where slug = 'reported-one';
reset role;
select pg_temp.check((select status from public.theme_reports where slug = 'reported-one') = 'open', 'reporter cannot close a report');

-- Someone else sees none of them.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from public.theme_reports) = 0, 'others cannot see reports');
insert into public.theme_reports (slug, reason) values ('reported-one', 'offensive');

-- At most 20 a day.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin
  for i in 1..18 loop
    insert into public.theme_reports (slug, reason) values ('rate-' || i, 'spam');
  end loop;
end $$;
do $$ begin
  insert into public.theme_reports (slug, reason) values ('rate-19', 'spam');
  raise exception 'RLS TEST FAILED: 21 reports in a day';
exception when raise_exception then null; end $$;

-- Admins see and close every report; closing is final.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select count(*) from public.theme_reports where slug = 'reported-one') = 2, 'admin sees all reports');
update public.theme_reports set status = 'dismissed' where slug = 'katsu';
select pg_temp.check((select closed_by from public.theme_reports where slug = 'katsu') = '00000000-0000-0000-0000-00000000000a', 'closing records who');
select pg_temp.check((select closed_at is not null from public.theme_reports where slug = 'katsu'), 'closing records when');
do $$ begin
  update public.theme_reports set status = 'open' where slug = 'katsu';
  raise exception 'RLS TEST FAILED: reopened a report';
exception when raise_exception then null; end $$;
do $$ begin
  update public.theme_reports set reason = 'spam' where slug = 'katsu';
  raise exception 'RLS TEST FAILED: admin edited a report';
exception when insufficient_privilege then null; end $$;
do $$ begin
  delete from public.theme_reports where slug = 'katsu';
  raise exception 'RLS TEST FAILED: deleted a report';
exception when insufficient_privilege then null; end $$;

-- Deleting the theme resolves its open reports.
reset role;
delete from public.themes where slug = 'reported-one';
select pg_temp.check((select count(*) from public.theme_reports where slug = 'reported-one' and status = 'resolved') = 2, 'deleting a theme resolves its reports');

-- Review emails: on by default; each user changes only their own.
select pg_temp.check((select review_emails from public.profiles where id = '00000000-0000-0000-0000-00000000000b'), 'review emails on by default');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
update public.profiles set review_emails = false where id = '00000000-0000-0000-0000-00000000000b';
update public.profiles set review_emails = false where id = '00000000-0000-0000-0000-00000000000c';
reset role;
select pg_temp.check(not (select review_emails from public.profiles where id = '00000000-0000-0000-0000-00000000000b'), 'user turns review emails off');
select pg_temp.check((select review_emails from public.profiles where id = '00000000-0000-0000-0000-00000000000c'), 'cannot change someone else''s');

select 'All RLS tests passed' as result;
rollback;
