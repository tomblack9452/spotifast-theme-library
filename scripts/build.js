#!/usr/bin/env node
// Build the static site into dist/.
//
// 1. Validate every file in themes/ (the build stops on any error).
// 2. Write dist/data/themes.json, the manifest the pages render from.
// 3. Copy the theme files to dist/themes/ for the Download links.
// 4. Render src/pages/**/*.html: partials, theme cards and the inlined manifest.
// 5. Copy static assets (src/js, src/css, logo) and write js/config.js.
// 6. Sync src/js/theme-format.js into supabase/functions/_shared/.

import { createHash } from 'node:crypto';
import { cp, copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatProblems, loadThemes } from './lib/load-themes.js';
import { cardHTML } from '../src/js/cards.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const THEMES_DIR = path.join(ROOT, 'themes');
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');

/**
 * Public settings: site.config.json, overridden by environment variables.
 * The Supabase URL and publishable (anon) key are public by design; row-level
 * security protects the data. Never put a secret or service-role key here.
 */
async function loadConfig() {
  const file = JSON.parse(await readFile(path.join(ROOT, 'site.config.json'), 'utf8'));
  const config = {
    supabaseUrl: process.env.SUPABASE_URL ?? file.supabaseUrl ?? '',
    supabaseKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? file.supabasePublishableKey ?? '',
    appDownloadUrl: process.env.APP_DOWNLOAD_URL ?? file.appDownloadUrl ?? '',
    turnstileSiteKey: process.env.TURNSTILE_SITE_KEY ?? file.turnstileSiteKey ?? '',
    googleClientId: process.env.GOOGLE_CLIENT_ID ?? file.googleClientId ?? '',
  };
  // The OAuth client ID of the Google sign-in (public, not the client secret).
  if (config.googleClientId && !/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(config.googleClientId)) {
    throw new Error(`GOOGLE_CLIENT_ID looks wrong: ${config.googleClientId}`);
  }
  if (config.supabaseUrl && !/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$|^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(config.supabaseUrl)) {
    throw new Error(`SUPABASE_URL looks wrong: ${config.supabaseUrl}`);
  }
  if (/^(sb_secret_|eyJ)/.test(config.supabaseKey) && !isAnonJwt(config.supabaseKey)) {
    throw new Error('The Supabase key in the site config is a secret/service-role key. Use the publishable (anon) key.');
  }
  // Turnstile site keys look like 0x4AAAAAAA...; the secret key (also 0x...) belongs in Supabase only.
  if (config.turnstileSiteKey && !/^[0-3]x[0-9A-Za-z_-]{10,40}$/.test(config.turnstileSiteKey)) {
    throw new Error(`TURNSTILE_SITE_KEY looks wrong: ${config.turnstileSiteKey}`);
  }
  return config;
}

function isAnonJwt(key) {
  if (!key.startsWith('eyJ')) return false;
  try {
    return JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'anon';
  } catch {
    return false;
  }
}

/** JSON that is safe inside <script type="application/json">. */
const scriptJson = (value) =>
  JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

async function renderTemplate(file, vars) {
  let html = await readFile(file, 'utf8');
  html = await replaceAsync(html, /\{\{> ([a-z-]+)\}\}/g, (_, name) =>
    readFile(path.join(SRC, 'partials', `${name}.html`), 'utf8').then((s) => s.replace(/\n$/, '')));
  html = html.replace(/\{\{([a-zA-Z]+)\}\}/g, (m, name) => {
    if (!(name in vars)) throw new Error(`${path.relative(ROOT, file)}: unknown placeholder ${m}`);
    return vars[name];
  });
  if (html.includes('{{')) throw new Error(`${path.relative(ROOT, file)}: unrendered placeholder`);
  return html;
}

/** HTML pages under `dir`, as forward-slash paths relative to it. */
async function pagesIn(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.html'))
    .map((e) => path.relative(dir, path.join(e.parentPath ?? e.path, e.name)).split(path.sep).join('/'))
    .sort();
}

async function replaceAsync(str, re, fn) {
  const parts = await Promise.all([...str.matchAll(re)].map((m) => fn(...m)));
  let i = 0;
  return str.replace(re, () => parts[i++]);
}

/**
 * Content-Security-Policy for a page: only this site's own scripts (plus the
 * inline light/dark script, by hash, and Cloudflare Turnstile), requests only
 * to this site and Supabase. A second line of defence should user text ever
 * reach a page as HTML. frame-ancestors cannot be set from a meta tag.
 */
function contentSecurityPolicy(html, supabaseUrl) {
  const hashes = [];
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    hashes.push(`'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  }
  const supabase = supabaseUrl ? ` ${new URL(supabaseUrl).origin}` : '';
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(' ')} https://challenges.cloudflare.com`.replace(/ {2,}/g, ' '),
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "img-src 'self' data: https://avatars.githubusercontent.com https://lh3.googleusercontent.com",
    `connect-src 'self'${supabase}`,
    'frame-src https://challenges.cloudflare.com',
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

async function main() {
  const config = await loadConfig();
  const { themes, problems } = await loadThemes(THEMES_DIR);
  if (problems.length) console.log(formatProblems(problems));
  const errors = problems.filter((p) => p.level === 'error');
  if (errors.length) {
    console.error(`\n✗ Build failed: ${errors.length} theme error(s).`);
    process.exit(1);
  }

  await rm(DIST, { recursive: true, force: true });
  await mkdir(path.join(DIST, 'data'), { recursive: true });
  await mkdir(path.join(DIST, 'themes'), { recursive: true });

  for (const t of themes) {
    await copyFile(path.join(THEMES_DIR, `${t.slug}.json`), path.join(DIST, t.file));
  }

  const manifest = { version: 1, themes };
  await writeFile(path.join(DIST, 'data', 'themes.json'), JSON.stringify(manifest, null, 2) + '\n');

  const shared = {
    appDownloadUrl: config.appDownloadUrl,
    cards: themes.map((t) => cardHTML(t).replace(/^/gm, '        ')).join('\n\n'),
    manifest: scriptJson(manifest),
  };
  // Pages in subfolders (admin/index.html) link back up with {{root}} = "../".
  for (const page of await pagesIn(path.join(SRC, 'pages'))) {
    const depth = page.split('/').length - 1;
    const root = '../'.repeat(depth);
    let html = await renderTemplate(path.join(SRC, 'pages', page), { ...shared, root, home: root || './' });
    const csp = contentSecurityPolicy(html, config.supabaseUrl);
    html = html.replace('<meta charset="UTF-8">',
      `<meta charset="UTF-8">\n  <meta http-equiv="Content-Security-Policy" content="${csp}">`);
    await mkdir(path.dirname(path.join(DIST, page)), { recursive: true });
    await writeFile(path.join(DIST, page), html);
  }

  for (const dir of ['js', 'css']) {
    await cp(path.join(SRC, dir), path.join(DIST, dir), { recursive: true });
  }
  await copyFile(path.join(SRC, 'logo.svg'), path.join(DIST, 'logo.svg'));
  await copyFile(path.join(SRC, 'logo.png'), path.join(DIST, 'logo.png'));
  await writeFile(path.join(DIST, 'js', 'config.js'),
    '// Generated by scripts/build.js from site.config.json / environment variables.\n' +
    `export const SUPABASE_URL = ${JSON.stringify(config.supabaseUrl)};\n` +
    `export const SUPABASE_KEY = ${JSON.stringify(config.supabaseKey)};\n` +
    `export const TURNSTILE_SITE_KEY = ${JSON.stringify(config.turnstileSiteKey)};\n` +
    `export const GOOGLE_CLIENT_ID = ${JSON.stringify(config.googleClientId)};\n`);
  await writeFile(path.join(DIST, '.nojekyll'), ''); // serve files as-is on GitHub Pages

  // Keep the edge functions' copy of the format rules identical to the site's.
  await copyFile(path.join(SRC, 'js', 'theme-format.js'), path.join(ROOT, 'supabase', 'functions', '_shared', 'theme-format.js'));

  console.log(`✓ Built ${themes.length} theme(s) into ${path.relative(process.cwd(), DIST) || DIST}/`);
}

main().catch((e) => { console.error(e); process.exit(1); });
