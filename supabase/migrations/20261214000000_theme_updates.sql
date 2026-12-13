-- Updating an uploaded theme.
--
-- Owners can send a new version of a theme they uploaded, through the
-- upload-theme function (with "replace" set to the theme's id):
--
--   pending or not approved   the row is replaced and goes back into review
--   approved                  the new version waits in themes.revision; the
--                             published one stays in the library until an
--                             admin approves the update (manage-theme,
--                             approve_update), which keeps the address,
--                             likes and downloads
--
-- The new file waits in the private bucket as theme-uploads/<id>.next.json.
-- Only the service role writes these columns: the functions check who may.

alter table public.themes
  add column revision jsonb
    check (revision is null or (
      jsonb_typeof(revision) = 'object'
      and revision ->> 'base' in ('dark', 'light')
      and public.is_valid_theme_colors(coalesce(revision -> 'colors', '{}'))
      and jsonb_typeof(revision -> 'palette') = 'object'
      and (revision ->> 'description' is null or char_length(revision ->> 'description') between 1 and 500)
    )),
  add column revision_note text check (char_length(revision_note) <= 500),
  add column revised_at timestamptz;

comment on column public.themes.revision is 'An update waiting for review: { base, colors, palette, file_size, description, validation, submitted_at }. File: theme-uploads/<id>.next.json.';
comment on column public.themes.revision_note is 'Reviewer note when an update was not approved.';
comment on column public.themes.revised_at is 'When an approved update was last published.';

create index themes_revision_idx on public.themes ((revision is not null)) where revision is not null;
