# Spotifast Themes

A community library of themes for [Spotifast](https://github.com/crmne/spotifast),
the desktop Spotify client. Browse themes with a live preview of the app, make
your own in the theme editor, and upload them for others to use.

Live at [spotifast-themes.tomblack.online](https://spotifast-themes.tomblack.online).
Not affiliated with Spotifast or Spotify.

## Run it locally

You need Node.js 20 or newer. There's nothing to install.

```bash
npm run dev
```

Then open <http://127.0.0.1:8080/>.

Other commands:

- `npm test`: run the unit tests
- `npm run build`: build the site into `dist/`
- `npm run validate`: check the theme files in `themes/`

Without Supabase settings the site still works: browsing, previews and the
editor run entirely in the browser, and sign-in and uploads are hidden.

## Stack

- **Front end:** plain HTML, CSS and JavaScript, with no framework. A small
  Node script (`scripts/build.js`) builds the pages into `dist/`.
- **Hosting:** GitHub Pages, deployed by GitHub Actions on every push to `main`.
- **Backend:** [Supabase](https://supabase.com):
  - Auth: sign-in with GitHub, Google or email
  - Postgres: uploaded themes, profiles, likes, download and visitor counts, and reports,
    protected by row-level security
  - Storage: the uploaded `.json` files
  - Edge functions: `upload-theme` and `manage-theme` check and store uploads
    and handle reviews
- **Email:** Resend, for review emails. **CAPTCHA:** Cloudflare Turnstile, on email sign-in.

## Project layout

```
themes/        the built-in themes (.json) and their names and tags (_meta.json)
src/           pages, styles and scripts for the site
scripts/       build, local server and checks
supabase/      database migrations, edge functions and email templates
test/          unit tests
```

## More

[docs/setup.md](docs/setup.md) covers the rest: settings, adding a built-in
theme, deploying to GitHub Pages, and setting up Supabase from scratch.

## Licence

The site's code is under the [MIT License](LICENSE). Theme files, both the
built-in ones and the ones people publish, are public domain under
[CC0 1.0](LICENSE-THEMES), so anyone can use, change and share them. The one
exception is Katsu, which belongs to its creator.
