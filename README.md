# Spotifast Themes

**Live site: [spotifast-themes.tomblack.online](https://spotifast-themes.tomblack.online)**

A community site for custom themes for [Spotifast](https://github.com/crmne/spotifast),
the desktop Spotify client. Browse themes with a live preview, download the
`.json` file, and upload your own for review.

> **Not affiliated with Spotifast.** This is an independent, community-run
> library of custom themes. It has no connection to the Spotifast project or
> its developers, or to Spotify. For the app itself, see
> [spotifast.rocks](https://spotifast.rocks/).

- **Front end:** plain HTML, CSS and JavaScript, built by a small Node script and
  hosted on GitHub Pages.
- **Backend:** Supabase: sign-in with GitHub, Google or email, Postgres for uploaded theme metadata,
  Storage for the files, and two edge functions.

## Project layout

```
themes/                    The library's own themes: one .json per theme
  _meta.json               Name, creator, description and date added per slug
src/
  pages/, partials/        Page templates (admin/index.html is the review queue)
  css/                     site.css (site) and preview.css (Spotifast mock)
  js/theme-format.js       The theme format rules, shared by everything
  js/preview.js            Reusable Spotifast preview component
scripts/                   build, validate, local server, DB tests
supabase/
  migrations/              Tables, row-level security, storage buckets
  functions/               upload-theme and manage-theme edge functions
  templates/               Confirmation and password reset emails, pasted into Supabase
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
| `appDownloadUrl` | `APP_DOWNLOAD_URL` | Where the "Get Spotifast" buttons point |
| `siteUrl` | `SITE_URL` | The site's public address, used for link previews (`og:url`, `og:image`) |
| `turnstileSiteKey` | `TURNSTILE_SITE_KEY` | Cloudflare Turnstile site key for the email sign-in CAPTCHA (the secret key goes in Supabase, never here) |

The project URL and publishable key are public by design: they are shipped to
every visitor, and row-level security protects the data. The build refuses a
secret or service-role key. Leave both empty to build the site without logins
and uploads.

## Adding a theme to the library

1. Put `your-theme.json` in `themes/`. The file name is the slug: lower case,
   digits and single hyphens.
2. Add it to `themes/_meta.json`:

   ```json
   "your-theme": {
     "name": "Your Theme",
     "author": "your-display-name",
     "description": "One or two sentences, at most 500 characters.",
     "added": "2026-12-12",
     "tags": ["warm", "cozy"]
   }
   ```

   Only `name` is needed. `author` is a display name (same rules as the site's
   usernames) and links to that creator's profile page, which also lists their
   uploads, so use the name they have on the site. `added` (YYYY-MM-DD) is used
   by the **Newest** and **Oldest** sorts. `tags` is up to four of `pastel`,
   `vibrant`, `muted`, `neon`, `warm`, `cool`, `monochrome`, `high-contrast`,
   `oled`, `retro`, `nature` and `cozy` (the list is `TAGS` in
   `src/js/theme-format.js`). The order of `_meta.json` is the **Featured**
   order.
3. Run `npm run validate`.

Each built-in theme gets its own page at `t/<slug>/` with a link preview
image (`og/<slug>.png`, drawn at build time from the theme's colours), so a
shared link shows the theme in chats and on social sites. Uploaded themes use
`theme.html?theme=<slug>` and the site-wide preview image.

The build fails on unknown keys, invalid hex colours, a `base` other than
`dark` or `light`, a see-through `overlay`, and files over 64 KiB.

## Publishing on GitHub Pages

`.github/workflows/deploy.yml` tests and builds the site on every push to
`main` and publishes `dist/` on GitHub Pages. It can also be run by hand from
the **Actions** tab. Set it up once:

1. **Settings → Pages → Build and deployment → Source:** choose
   **GitHub Actions**.
2. At your DNS provider, add a **CNAME** record for the subdomain (for
   example `spotifast-themes`) pointing at `<your-user>.github.io`.
3. **Settings → Pages → Custom domain:** enter the domain (for example
   `spotifast-themes.tomblack.online`) and save. Once the DNS check passes,
   tick **Enforce HTTPS** (the certificate can take a little while).
4. Push to `main`, or run **Deploy site** from the Actions tab.

All links in the site are relative, so it also works at
`https://<your-user>.github.io/<repo>/` before the domain is set up.

Each page carries a Content-Security-Policy, written by the build: scripts
only from the site itself (plus the inline light/dark script, by hash, and
Cloudflare Turnstile), and requests only to the site and the Supabase project
in the config. If you add a script or call another service, update
`contentSecurityPolicy()` in `scripts/build.js`.

When the domain changes, update it in Supabase (Site URL and Redirect URLs,
step 6 below), the function secrets `SITE_URL` and `ALLOWED_ORIGINS` (step 7),
the Turnstile widget's hostnames, and the Google OAuth branding.

## Backend setup (Supabase)

You need a Supabase account and a GitHub account. Google and email sign-in
(steps 3 to 5) are optional extras. Commands use the Supabase CLI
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

- **Homepage URL:** your site's address, for example
  `https://spotifast-themes.tomblack.online`
- **Authorization callback URL:** `https://<project-ref>.supabase.co/auth/v1/callback`

Generate a client secret. In Supabase, open **Authentication → Sign In /
Providers → GitHub**, turn it on, and paste the client ID and secret.

### 3. Add Google sign-in (optional)

In Google Cloud Console (<https://console.cloud.google.com>), create a project,
then open **Google Auth Platform** and click **Get started**:

1. **Audience:** External.
2. **Branding:**
   - Home page: your site's URL
   - Privacy policy: your site's URL followed by `/privacy.html`
   - Authorized domains: your site's domain and `<project-ref>.supabase.co`
   - Leave the logo empty: a logo needs Google's brand verification.
3. **Data Access:** add the scopes `openid`, `.../auth/userinfo.email` and
   `.../auth/userinfo.profile`.
4. **Clients → Create client:** type **Web application**, authorized redirect
   URI `https://<project-ref>.supabase.co/auth/v1/callback`. Copy the client
   ID and secret.
5. **Audience → Publish app**, so that anyone can sign in, not only test users.
   These basic scopes need no Google review.

In Supabase, open **Authentication → Sign In / Providers → Google**, turn it on,
and paste the client ID and secret.

**Show your own site on Google's sign-in screen (recommended).** By default
Google's account chooser says "to continue to `<project-ref>.supabase.co`",
because Google returns visitors to Supabase. The site can instead ask Google
for an ID token itself and return to its own profile page, so the chooser
names your site:

1. In the Google client (**Clients →** your client), add these **Authorized
   redirect URIs**: `https://<your-domain>/profile.html`, and for local
   testing `http://127.0.0.1:8080/profile.html` and
   `http://localhost:8080/profile.html`. Keep the Supabase one.
2. Put the client ID (not the secret) in `site.config.json` as
   `"googleClientId"`, or set `GOOGLE_CLIENT_ID` when building.

The site then sends the token to Supabase (`signInWithIdToken`), which checks
it was issued for that client ID, with a one-time nonce. Leave
`googleClientId` empty to use Supabase's own Google flow. Once Google has
verified your branding, the chooser shows the app name instead of the domain.

### 4. Add email and password accounts (optional)

People can create an account with an email address, a username and a
password. Supabase emails a link to confirm the address, and sends password
reset links. Its built-in sender only allows a few emails an hour, so send
through your own domain with an SMTP provider. These steps use Resend.

1. In Resend, add and verify your sending domain (for example a subdomain of
   your site's domain), then create an API key with **Sending access** only.
2. In Supabase, open **Authentication → Emails → SMTP Settings** and turn on
   custom SMTP: host `smtp.resend.com`, port `465`, username `resend`,
   password the API key, plus your sender address and the name
   `Spotifast Themes`.
3. Under **Authentication → Emails → Templates**, replace two templates. For
   each, set the subject and replace the whole body with the file:

   | Template | Subject | Body |
   | --- | --- | --- |
   | **Confirm signup** | `Confirm your Spotifast Themes account` | [`supabase/templates/confirm-signup.html`](supabase/templates/confirm-signup.html) |
   | **Reset password** | `Reset your Spotifast Themes password` | [`supabase/templates/reset-password.html`](supabase/templates/reset-password.html) |

   Their links open the page the person was on, which finishes the
   confirmation or asks for the new password. This works in any browser,
   unlike Supabase's default links, which only work in the browser that asked.
4. Under **Authentication → Sign In / Providers → Email**: keep the provider
   on, turn **Confirm email** on, and set **Minimum password length** to `8`
   (the site asks for at least 8). **Email OTP Expiration** sets how long the
   links last; the emails say an hour, the default.
5. Under **Authentication → Rate Limits**, set the email limit to suit your
   SMTP plan (Resend's free plan sends 100 a day).

### 5. Protect email sign-in from spam (optional)

The check covers creating an account, signing in with a password, and
password reset emails.

1. In Cloudflare, go to **Turnstile → Add widget**. Add your site's domain as
   a hostname, plus `localhost` for local testing, and choose **Managed** mode.
2. Put the **site key** in `site.config.json` as `turnstileSiteKey` (it is
   public), then rebuild and deploy. The email form then shows the check.
3. Once that version of the site is live, open Supabase's **Authentication →
   Attack Protection**, turn on **CAPTCHA protection**, choose **Turnstile**,
   and paste the **secret key**. From then on, Supabase refuses email sign-in
   requests without a valid check. GitHub and Google sign-in are not affected.

Turn the CAPTCHA on in Supabase only after the site sends the token, or email
sign-in stops working.

On `localhost` and `127.0.0.1` the page uses Cloudflare's testing site key
instead, because real keys only work on the widget's registered hostnames. The
testing key always passes, but Supabase rejects its tokens, so test email
sign-in locally with the CAPTCHA turned off in Supabase. Check the real widget
on the deployed site.

### 6. Allow the site's URLs to receive logins

In Supabase, **Authentication → URL Configuration**:

- **Site URL:** your site's address, for example
  `https://spotifast-themes.tomblack.online`
- **Redirect URLs:** add your site's address followed by `/**` (for example
  `https://spotifast-themes.tomblack.online/**`), plus
  `http://127.0.0.1:8080/**` and `http://localhost:8080/**` for local testing

### 7. Create the database tables and deploy the functions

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
npx supabase secrets set SITE_URL=https://spotifast-themes.tomblack.online ALLOWED_ORIGINS=https://spotifast-themes.tomblack.online,http://127.0.0.1:8080,http://localhost:8080
```

`db push` asks for the database password you chose when creating the project.

To keep track of every key and where it is set, copy `secrets.template.md` to
`secrets.md` (which git ignores) and fill it in.

Function settings (`supabase secrets set`):

| Name | Purpose |
| --- | --- |
| `SITE_URL` | Deployed site address. Uploads cannot reuse a name already in `themes/`. |
| `ALLOWED_ORIGINS` | Comma-separated browser origins allowed to call the functions. Empty allows any. |
| `RESEND_API_KEY` | Optional. A [Resend](https://resend.com) API key, for the emails to uploaders when their theme is reviewed. Without it, no review emails are sent. |
| `EMAIL_FROM` | Optional, needed with `RESEND_API_KEY`. The sender, on a domain verified in Resend, for example `Spotifast Themes <themes@tomblack.online>`. |

Review emails can use the same Resend account as the sign-in emails in step
4. Each user can turn them off on their profile ("Email me about reviews").

```bash
npx supabase secrets set RESEND_API_KEY=re_... "EMAIL_FROM=Spotifast Themes <themes@your-domain>"
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are
provided to the functions by Supabase automatically.

### 8. Point the site at your project

Put your Project URL and publishable key in `site.config.json` (or set the
environment variables above), then rebuild.

### 9. Make yourself admin

Sign in to the site once, and choose a display name if asked, so your profile
exists. Then in Supabase's **SQL Editor**, run this with your display name (for
GitHub sign-ins, your GitHub username):

```sql
update public.profiles set role = 'admin' where username = '<your-display-name>';
```

Supabase reports "Success. No rows returned" whether or not a row changed, so
check it worked:

```sql
select username, role from public.profiles where role = 'admin';
```

Admin rights are checked by the database itself (row-level security), not by
hiding pages. Roles can't be written through the API directly.

Once you are an admin, the header shows an **Admin** link (on wider screens;
your profile page has one too), which goes to `/admin/`. Only this first admin
needs SQL: at the bottom of the admin page, the **Admins** list adds anyone by
their display name and removes other admins. It goes through the
`list_admins` and `set_admin` database functions, which only admins can call;
nobody can remove themselves, and there is always at least one admin.

## Accounts and display names

People sign in with GitHub, Google, or an email and password account. The
sign-in box (on the profile page, which the header's **Login** button opens,
and on the upload and admin pages) has **Log in** and **Create account**
tabs; link to `profile.html#create-account` to open the second one. Signed
in, **Login** reads **Profile**: `profile.html` then shows **Your themes**,
with the account, totals, published themes and every upload with its review
status. **Upload theme**, beside it in the header, opens the upload form.
Email accounts can log in before confirming their address: the site shows
them as logged in, waiting for confirmation, with a button to resend the
email. Supabase gives them no session until they follow the link, so they
cannot upload or change anything before then.
The theme author shown on the site is their **display name**, stored in
`public.profiles.username`:

- GitHub users start with their GitHub username, if it is valid and nobody
  has it yet.
- Email accounts choose one when they sign up. It is claimed when they
  confirm their email address, so unconfirmed sign-ups cannot reserve names;
  if someone else took it in the meantime, they choose another after signing
  in.
- Google users choose one before their first upload. Anyone can change
  theirs on their profile page. Their uploaded themes follow the change.
- Names are 2 to 39 letters, numbers, hyphens or underscores, unique ignoring
  case. A few, like `admin` and `spotifast`, are reserved.

The database enforces all of this. Users can change their own display name
and nothing else on their profile. Names are never taken from user metadata
after sign-up, because users can edit that themselves.

## How uploads work

1. A signed-in user with a display name uploads a `.json` file, a name and an
   optional description (plain text, at most 500 characters). The page
   validates it first, for quick feedback.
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
5. Owners can send a **new version** from their profile (**Update** on an
   upload: `upload.html?update=<id>`): a new file, a new description, or
   both. The name and address stay the same, so likes and downloads carry
   over.
   - A pending or not approved upload is replaced and goes back into the
     review queue.
   - An approved theme stays live as it is. The new version waits in
     `themes.revision` (file: `theme-uploads/<id>.next.json`) and shows in the
     review queue's **Updates** tab. Approving it publishes the new file under
     the same address; rejecting it keeps the published version and shows the
     note to the owner. The owner can withdraw it until then.
6. Approved themes appear on the site straight away, with no rebuild: the home
   page and theme pages load them from Supabase (`src/js/library.js`) and add
   them after the built-in themes in `themes/`, showing the creator's display
   name. Visitors can read only approved rows and their public columns, and
   the page checks every row again before showing it. If a slug matches a
   built-in theme, the built-in one wins. Unpublishing or deleting a theme
   removes it from the site on the next page load.

## Install guide

`install.html` walks through installing a theme step by step, with the paths
and commands for the visitor's system (Windows, macOS or Linux, detected and
switchable), copy buttons, a light/dark section, updating and removing, and
troubleshooting. Step 1 uses a real screenshot of a theme page
(`src/img/install/`); the Spotifast steps use labelled illustrations drawn in
HTML. It is linked from the footer, the home page's install section and every
theme page.

## Preview content

The previews show real music: albums, artists, podcasts, mixes and tracks from
`src/js/preview-data.js`, with covers in `src/img/covers/` (WebP, from Deezer
and iTunes). Each theme's preview and card picks its own selection, seeded by
its slug; Crowquill's *Slept with Cannula* is always among the quick picks. In
the full preview, Next and Previous step through the tracks, and each shelf
scrolls sideways on its own, as in the app.

`src/js/preview-catalog.js` adds more: artists related to the ones in the
library, well-known metalcore, deathcore, emo and electronic acts, and
artists from the library's own playlists (Drain Gang, night drive, UK garage,
drum & bass, hardcore), with their albums and tracks (covers from Deezer).
These fill the "More like …", genre and "Artists you might like" shelves, and
a few of the quick picks. The card miniatures use 160px copies of the covers
in `src/img/covers/sm/`; add one there for every new cover.

## Speed

- Pages show skeletons (grey shimmering shapes) while they load, then
  everything at once. The home gallery waits for the like and download
  counts, uploaded themes and the covers of the cards on screen (at most about
  1.8 seconds), and theme previews wait for their first covers, so nothing
  pops in bit by bit.
- The home gallery shows four rows a page, with numbered pages under it. The
  page is kept in the address (`?page=2`), and a new search, filter or sort
  goes back to page 1.

- The build tags every script and stylesheet with `?v=<hash>` (imports
  between modules too), so a deploy never mixes cached old files with new
  ones, and lists each page's modules as `modulepreload` links so they all
  download at once.
- Speculation rules prefetch a page of the site when a link to it is hovered
  (Chrome and Edge), so moving between pages is near instant.
- Built-in theme pages have their name, author, description and tags in the
  HTML; previews reserve their 16:9 box; the footer starts below the fold.
  Nothing moves as a page finishes loading.
- Signed-out pages answer "who is signed in" without loading supabase-js.

## Theme editor

`editor.html` makes a theme in the browser. On a desktop screen everything
fits without scrolling: the live preview and its checks on the left, the tools
and all 17 colours (grouped by what they colour, with hex fields and opacity
sliders for `shadow` and `tint`) on the right, and naming, Dark/Light, undo
and the outputs in the bar above. On small screens the parts stack.

Ways in: **Create a theme** in the site header, the hero button and the
"Make your own theme" band on the home page, and **Customise** on every theme
page (`editor.html?from=<slug>`).

Tools:

- **Start from** loads the dark or light defaults or any library theme.
- **Generate** builds a full palette from one colour, with a background hue
  (one hue, neighbouring, opposite or three-way) and an intensity (muted,
  balanced or vivid). The preview updates as you choose; Cancel puts it back.
- **Adjust** shifts hue, saturation and lightness for all colours, or just
  the backgrounds, text or accent.
- **Random** makes a fresh readable palette. **Fix contrast** lifts every
  pair below target in one go.
- **Locks**: the padlock on a colour keeps it as it is through Random,
  Generate, Adjust and Fix contrast.
- **Import** takes a `.json` file, pasted JSON or a share link.
- **Share link** copies a link with the theme in it (`editor.html#t=...`);
  opening it loads that theme into the editor.
- **Undo** and **Redo** (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y) keep the last 100
  steps.

Work is kept in the browser's local storage as you go.

The **Contrast** panel shows each colour pair the checks look at (text on
the window, panels, cards and menus, secondary text, text on accent buttons)
with a sample, its ratio and the target. For a pair below target it offers
the nearest colour that passes everywhere it is used, in one click. The upload
page and the review queue show the same panel.

When it looks right, **Download .json** saves the file for Spotifast, and
**Upload to the library** opens the upload page with the theme already
chosen. From the upload page (including when updating a theme), the editor
link takes the current colours along and brings them back.

## Likes, downloads and profiles

Every theme, built-in or uploaded, has a like count and a download count
(`public.theme_stats`, keyed by slug). The cards and theme pages show them,
and the home page can sort by them.

- **Downloads** are counted by `public.record_download(slug)` when someone
  presses Download. Anyone may call it, but each internet address counts once
  per theme per day and at most 200 themes a day. Only a hash of the address
  mixed with the date is kept, in `public.download_counts`, and it is pruned
  after two days.
- **Likes** need an account. Signed-in users add and remove their own rows in
  `public.theme_likes`, and a trigger keeps the totals in step. Nobody can see
  who liked what; only totals are public. Pressing Like while logged out sends
  you to log in and then back to the theme.
- **Profiles:** clicking a creator's name opens `profile.html?user=<name>`:
  their built-in themes (by `author` in `_meta.json`) and approved uploads
  (`public.themes_by_author`, matched ignoring case), with total likes and
  downloads.
- **Your own profile** (`profile.html`) has three tabs: **Published**,
  **Liked** (the themes you like, newest like first; only you can see it) and
  **Uploads** (every upload with its review status, and Update, Withdraw
  update and Delete). Link to a tab with `#published`, `#liked` or `#uploads`.
- Deleting an upload deletes its likes and counts too, so a later theme with
  the same name starts from zero.

The home page toolbar searches names, creators, descriptions and tags (it
stays in step with the header search), filters by Dark or Light and by a
style tag (link to one with `?tag=warm`), and sorts by Featured, Trending
this week, Most downloaded, Most liked, Newest, Oldest or Name.
**Surprise me** opens a random theme from the ones on show.

- **Trending** ranks by downloads over the last seven days, from
  `public.theme_trending()`. Daily totals per theme are kept in
  `public.theme_downloads_daily` (not readable directly) for 30 days.
- **Tags:** uploaders pick up to four on the upload page; they are checked by
  the database as well as the upload function. An update can change them.
- **Compare** (`compare.html?a=<slug>&b=<slug>`, linked from each theme page)
  shows two themes side by side with all 17 colours in a table.
- **Share** on a theme page copies its link (or opens the phone's share
  sheet).

Until the `stats_descriptions` migration has run, the site still works: it
hides the counts and the Like button and reads uploads without descriptions.
Likewise, before `tags_trending` it reads uploads without tags and disables
the Trending sort, and before `reports_emails` the review queue has no
Reports tab and the profile has no email setting.

### Reviewing uploads

The review queue (`/admin/`) lists uploads by status: pending (oldest first),
approved, not approved, and **Updates** (new versions of published themes,
oldest first; each shows the published and new colours side by side).
Selecting one shows:

- the uploader's description, if any;
- the full interactive preview and the 17-colour palette;
- the format checks, run again with the current rules, including contrast
  warnings;
- an error if a theme in `themes/` already uses the same address. Approving is
  blocked until the uploader renames it;
- a **Contrast** panel: text samples for each checked colour pair, with the
  ratio and the target;
- a note field. The uploader sees the note on their profile page, and in the
  review email when emails are set up.

From there you can **approve**, **reject** (or **unpublish** an approved
theme), **delete**, or download the file to inspect it. After each decision the
queue moves on to the next upload. The page address includes `?id=<theme id>`,
so you can link straight to one upload.

**Reports.** Signed-in visitors can report any theme from its page
(offensive, copied, broken, spam or something else, with optional details).
Reports go into `public.theme_reports`: each person can have one open report
per theme and send at most 20 a day, and only admins can read them. The
**Reports** tab groups open reports by theme, most reported first. For an
approved upload you can **Take down** (unpublish it with a note, which also
resolves its reports); for any theme you can **Mark resolved** or
**Dismiss**. Deleting an upload resolves its reports. Built-in themes are
taken down by removing them from `themes/`.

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
