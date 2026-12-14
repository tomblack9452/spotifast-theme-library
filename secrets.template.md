# Secrets tracker

Copy this file to `secrets.md` and fill it in. `secrets.md` is gitignored, so
your filled-in copy never gets committed. Better still, keep the values in a
password manager and use the "Stored in" column to note which entry holds
each one.

Public values (marked **public**) end up in the site's JavaScript anyway and
are already in `site.config.json`. Everything else is a real secret: never
put it in the site, this repository, a screenshot or a chat.

## Supabase (project `bfmuebkjvvfbuftmeiox`)

| Name | Public? | Where it's set | Value / stored in | Created | Last rotated |
| --- | --- | --- | --- | --- | --- |
| Project URL | **public** | `site.config.json` → `supabaseUrl` | `https://bfmuebkjvvfbuftmeiox.supabase.co` | | n/a |
| Publishable (anon) key | **public** | `site.config.json` → `supabasePublishableKey` | | | |
| Secret / service-role key | secret | not used by the site; Supabase dashboard only | | | |
| Database password | secret | Supabase → Project Settings → Database | | | |
| CLI access token (`npx supabase login`) | secret | your computer only | | | |

## Sign-in providers (set in Supabase → Authentication → Sign In / Providers)

| Name | Public? | Where it's set | Value / stored in | Created | Last rotated |
| --- | --- | --- | --- | --- | --- |
| GitHub OAuth client ID | public | Supabase → GitHub provider | | | n/a |
| GitHub OAuth client secret | secret | Supabase → GitHub provider | | | |
| Google OAuth client ID | **public** | Supabase → Google provider, and `site.config.json` → `googleClientId` | | | n/a |
| Google OAuth client secret | secret | Supabase → Google provider | | | |

## Email (Resend)

| Name | Public? | Where it's set | Value / stored in | Created | Last rotated |
| --- | --- | --- | --- | --- | --- |
| Resend API key (sign-in emails) | secret | Supabase → Authentication → Emails → SMTP password | | | |
| Resend API key (review emails) | secret | `npx supabase secrets set RESEND_API_KEY=...` | | | |
| `EMAIL_FROM` | public | `npx supabase secrets set "EMAIL_FROM=..."` | `Spotifast Themes <themes@...>` | | n/a |

The two Resend keys can be the same key. If you rotate it, update **both**
places, then delete the old key in Resend.

## Cloudflare Turnstile (spam check on email sign-in)

| Name | Public? | Where it's set | Value / stored in | Created | Last rotated |
| --- | --- | --- | --- | --- | --- |
| Site key | **public** | `site.config.json` → `turnstileSiteKey` | | | n/a |
| Secret key | secret | Supabase → Authentication → Attack Protection | | | |

## Function settings (`npx supabase secrets set`)

| Name | Public? | Value |
| --- | --- | --- |
| `SITE_URL` | public | `https://spotifast-themes.tomblack.online` |
| `ALLOWED_ORIGINS` | public | `https://spotifast-themes.tomblack.online,http://127.0.0.1:8080,http://localhost:8080` |

## Domains and hosting

| Name | Where | Notes |
| --- | --- | --- |
| Domain registrar login | | renewal date: |
| DNS provider login | | |
| GitHub account (Pages + OAuth app) | | 2FA on? |

## Rotation checklist

1. Create the new key at the provider (keep the old one working for now).
2. Update it everywhere listed in "Where it's set".
3. For Supabase function secrets, run `npx supabase secrets set NAME=new-value`
   (functions pick it up without a redeploy).
4. Test: sign in with each method, and send a test review email.
5. Revoke the old key at the provider, and fill in "Last rotated" above.
