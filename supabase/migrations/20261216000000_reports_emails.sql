-- Reports and review emails.
--
--   theme_reports          a signed-in user flags a theme (built-in or
--                          uploaded) for the admins: offensive, copied from
--                          someone else, broken, spam or other
--   profiles.review_emails whether the manage-theme function emails a user
--                          when one of their themes is approved or rejected
--
-- Who can do what:
--   signed-in user   report a theme (once while their report is open, at
--                    most 20 a day), see their own reports, and turn review
--                    emails on or off for themselves
--   admin            read every report and close it (resolved or dismissed)
--   nobody           edits or deletes a report, or sees who else reported

create table public.theme_reports (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null
              check (char_length(slug) <= 64 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  reporter_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  reason      text not null check (reason in ('offensive', 'copied', 'broken', 'spam', 'other')),
  details     text check (details is null or char_length(details) between 1 and 500),
  status      text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at  timestamptz not null default now(),
  closed_at   timestamptz,
  closed_by   uuid references auth.users (id) on delete set null
);

comment on table public.theme_reports is 'Reports of themes for the admins. Reporters add and see their own; admins see and close all.';

-- One open report per person per theme.
create unique index theme_reports_one_open on public.theme_reports (slug, reporter_id) where status = 'open';
create index theme_reports_open_idx on public.theme_reports (created_at) where status = 'open';
create index theme_reports_reporter_idx on public.theme_reports (reporter_id, created_at);

-- New reports: always open, from the caller, at most 20 a day each.
create function public.theme_reports_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.reporter_id := (select auth.uid());
  new.status := 'open';
  new.created_at := now();
  new.closed_at := null;
  new.closed_by := null;
  new.details := nullif(btrim(new.details), '');
  if (select count(*) from public.theme_reports
       where reporter_id = new.reporter_id and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Too many reports today. Try again tomorrow.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger theme_reports_before_insert
  before insert on public.theme_reports
  for each row execute function public.theme_reports_before_insert();

-- Closing a report records who closed it and when. Only the status changes
-- (the column grant below), and a closed report stays closed.
create function public.theme_reports_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status <> 'open' then
    raise exception 'This report is already closed.' using errcode = 'P0001';
  end if;
  if new.status <> 'open' then
    new.closed_at := now();
    new.closed_by := (select auth.uid());
  end if;
  return new;
end;
$$;

create trigger theme_reports_before_update
  before update on public.theme_reports
  for each row execute function public.theme_reports_before_update();

alter table public.theme_reports enable row level security;

create policy "Signed-in users report themes"
  on public.theme_reports for insert to authenticated
  with check (reporter_id = (select auth.uid()) and status = 'open');

create policy "Reporters see their own reports; admins see all"
  on public.theme_reports for select to authenticated
  using (reporter_id = (select auth.uid()) or (select public.is_admin()));

create policy "Admins close reports"
  on public.theme_reports for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

revoke all on public.theme_reports from anon, authenticated;
grant select on public.theme_reports to authenticated;
grant insert (slug, reason, details) on public.theme_reports to authenticated;
grant update (status) on public.theme_reports to authenticated;
grant all on public.theme_reports to service_role;

revoke execute on function public.theme_reports_before_insert() from public, anon, authenticated;
revoke execute on function public.theme_reports_before_update() from public, anon, authenticated;

-- Deleting an uploaded theme settles its open reports.
create function public.themes_close_reports()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.theme_reports
     set status = 'resolved', closed_at = now(), closed_by = (select auth.uid())
   where slug = old.slug and status = 'open';
  return old;
end;
$$;

revoke execute on function public.themes_close_reports() from public, anon, authenticated;

create trigger themes_close_reports
  after delete on public.themes
  for each row execute function public.themes_close_reports();

-- ---------------------------------------------------------------------------
-- Review emails: on unless the user turns them off.
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column review_emails boolean not null default true;

comment on column public.profiles.review_emails is 'Email this user when one of their themes is approved or rejected. Users may change their own.';

grant update (review_emails) on public.profiles to authenticated;
