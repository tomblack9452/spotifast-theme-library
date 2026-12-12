# Spotifast Theme Library

A community site for custom themes for [Spotifast](https://github.com/crmne/spotifast),
the desktop Spotify client. Browse themes with a live preview, download the
`.json` file, and upload your own for review.

- **Front end:** plain HTML, CSS and JavaScript, built by a small Node script and
  hosted on GitHub Pages.
- **Backend:** Supabase. GitHub login, Postgres for uploaded theme metadata,
  Storage for the files, and two edge functions.

## Project layout

```
themes/                    The library's own themes: one .json per theme
  _meta.json               Display names (and optional author) per slug
src/
  pages/, partials/        Page templates (admin/index.html is the review queue)
  css/                     site.css (site) and preview.css (Spotifast mock)
  js/theme-format.js       The theme format rules, shared by everything
  js/preview.js            Reusable Spotifast preview component
scripts/                   build, validate, local server, DB tests
supabase/
  migrations/              Tables, row-level security, storage buckets
  functions/               upload-theme and manage-theme edge functions
  tests/                   RLS tests
test/                      Node tests (npm test)
dev/preview.html           Preview component playground
```

## Local development

Needs Node.js 20 or newer. Building, serving and testing need no `npm install`;
the two dev dependencies are only for `npm run vendor`.

```bash
npm run dev
```

Then open <http://127.0.0.1:8080/>. The preview playground is at
<http://127.0.0.1:8080/dev/preview.html>.

| Command | What it does |
| --- | --- |
| `npm run validate` | Check every file in `themes/` (or `npm run validate -- a.json b.json`) |
| `npm run build` | Validate, write the manifest and build the site into `dist/` |
| `npm run dev` | Build, then serve `dist/` on port 8080 |
| `npm test` | Unit tests: format rules, cards, preview, edge function logic |
| `npm run test:db` | Migration and RLS tests against a local PostgreSQL (see below) |
| `npm run vendor` | Re-bundle supabase-js into `src/js/vendor/supabase.js` (after `npm install`) |

## Site settings

Public settings live in `site.config.json`. Each can be overridden with an
environment variable at build time:

| `site.config.json` | Environment variable | Purpose |
| --- | --- | --- |
| `supabaseUrl` | `SUPABASE_URL` | Supabase project URL |
| `supabasePublishableKey` | `SUPABASE_PUBLISHABLE_KEY` | Publishable (anon) key |
| `appDownloadUrl` | `APP_DOWNLOAD_URL` | Where the "Download" buttons for the Spotifast app point |
| `turnstileSiteKey` | `TURNSTILE_SITE_KEY` | Cloudflare Turnstile site key for the email sign-in CAPTCHA (the secret key goes in Supabase, never here) |

The project URL and publishable key are public by design: they are shipped to
every visitor, and row-level security protects the data. The build refuses a
secret or service-role key. Leave both empty to build the site without logins
and uploads.

## Adding a theme to the library

1. Put `your-theme.json` in `themes/`. The file name is the slug: lower case,
   digits and single hyphens.
2. Add its display name to `themes/_meta.json`:
   `"your-theme": { "name": "Your Theme", "author": "you" }`.
3. Run `npm run validate`.

The build fails on unknown keys, invalid hex colours, a `base` other than
`dark` or `light`, a see-through `overlay`, and files over 64 KiB.

## Backend setup (Supabase)

You need a Supabase account and a GitHub account. Commands use the Supabase CLI
through `npx`, so nothing has to be installed globally.

### 1. Create the Supabase project

Create a project at <https://supabase.com/dashboard>. From **Project Settings →
API** (or **Data API**), note:

- the **Project URL**, `https://<project-ref>.supabase.co`
- the **anon / publishable key**

Both are public and end up in the site's JavaScript. Never put the
**service role / secret key** in the site or in this repository.

### 2. Create the GitHub OAuth app

On GitHub: **Settings → Developer settings → OAuth Apps → New OAuth App**.

- **Homepage URL:** your GitHub Pages URL, for example
  `https://<your-user>.github.io/spotifast-theme-library/`
- **Authorization callback URL:** `https://<project-ref>.supabase.co/auth/v1/callback`

Generate a client secret. In Supabase, open **Authentication → Sign In /
Providers → GitHub**, turn it on, and paste the client ID and secret.

### 3. Allow the site's URLs to receive logins

In Supabase, **Authentication → URL Configuration**:

- **Site URL:** your GitHub Pages URL
- **Redirect URLs:** add your GitHub Pages URL followed by `**`, plus
  `http://127.0.0.1:8080/**` and `http://localhost:8080/**` for local testing

### 4. Create the database tables and deploy the functions

From the repository folder:

```bash
npx supabase login
```

```bash
npx supabase link --project-ref <project-ref>
```

```bash
npx supabase db push --remote
```

```bash
npx supabase functions deploy --use-api
```

```bash
npx supabase secrets set SITE_URL=https://<your-user>.github.io/spotifast-theme-library ALLOWED_ORIGINS=https://<your-user>.github.io,http://127.0.0.1:8080,http://localhost:8080
```

`db push` asks for the database password you chose when creating the project.

Function settings (`supabase secrets set`):

| Name | Purpose |
| --- | --- |
| `SITE_URL` | Deployed site address. Uploads cannot reuse a name already in `themes/`. |
| `ALLOWED_ORIGINS` | Comma-separated browser origins allowed to call the functions. Empty allows any. |

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are
provided to the functions by Supabase automatically.

### 5. Point the site at your project

Put your Project URL and publishable key in `site.config.json` (or set the
environment variables above), then rebuild.

### 6. Make yourself admin

Sign in to the site once with GitHub, so your profile exists. Then in Supabase's
**SQL Editor**, run this with your numeric GitHub user ID (shown at
`https://api.github.com/users/<your-user>`):

```sql
update public.profiles
   set role = 'admin'
 where id = (select id from auth.users
              where raw_user_meta_data ->> 'provider_id' = '<your-github-id>');
```

Admin rights are checked by the database itself (row-level security), not by
hiding pages. There is deliberately no way to change a role through the API.

Once you are an admin, the upload page shows a **Review queue** link, which
goes to `/admin/`.

## How uploads work

1. A signed-in user uploads a `.json` file and a name. The page validates it
   first, for quick feedback.
2. The `upload-theme` function validates it again with the same rules
   (`theme-format.js`). It checks the name is free, limits each user to 10
   pending uploads, and stores the theme as **pending**: a row in
   `public.themes` and the file in the private `theme-uploads` bucket.
   Clients cannot insert themes any other way.
3. An admin approves or rejects it through the `manage-theme` function. The
   status change runs with the admin's own login, so row-level security
   decides whether it is allowed. On approval, the file is copied to the
   public `themes` bucket.
4. Owners can delete their own themes; admins can delete any.

### Reviewing uploads

The review queue (`/admin/`) lists uploads by status: pending (oldest first),
approved and not approved. Selecting one shows:

- the full interactive preview and the 17-colour palette;
- the format checks, run again with the current rules, including contrast
  warnings;
- an error if a theme in `themes/` already uses the same address. Approving is
  blocked until the uploader renames it;
- a note field. The uploader sees the note on their upload page.

From there you can **approve**, **reject** (or **unpublish** an approved
theme), **delete**, or download the file to inspect it. After each decision the
queue moves on to the next upload. The page address includes `?id=<theme id>`,
so you can link straight to one upload.

Anyone can open the page, but it only works for admins: everyone else gets
just their own uploads from the database, and `manage-theme` refuses their
review actions.

The database repeats the key format checks (allowed keys, hex values, solid
overlay, size, slug), so even the service role cannot store an invalid theme.

## Testing the database rules locally

`npm run test:db` creates a throwaway database on a local PostgreSQL, adds a
small stand-in for Supabase's `auth` schema and roles
(`supabase/tests/supabase-stub.sql`), applies the migrations and runs
`supabase/tests/rls.test.sql`. Point it at your server with the usual
variables, for example:

```bash
PGHOST=localhost PGUSER=postgres npm run test:db
```

On a local Supabase stack (`npx supabase start`), run the test file directly
with `psql`. It rolls back everything it creates.
