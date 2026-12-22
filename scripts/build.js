#!/usr/bin/env node
// Build the static site into dist/.
//
// 1. Validate every file in themes/ (the build stops on any error).
// 2. Write dist/data/themes.json, the manifest the pages render from.
// 3. Copy the theme files to dist/themes/ for the Download links.
// 4. Render src/pages/**/*.html: partials, theme cards and the inlined manifest.
// 5. Copy static assets (src/js, src/css, src/img, logo) and write js/config.js.
// 6. Sync src/js/theme-format.js into supabase/functions/_shared/.

import { createHash } from 'node:crypto';
import { cp, copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatProblems, loadThemes } from './lib/load-themes.js';
import { OG_HEIGHT, OG_WIDTH, siteImage, themeImage } from './lib/og-image.js';
import { cardHTML, escapeHtml, profileUrl } from '../src/js/cards.js';
import { TAGS, TAG_LABELS } from '../src/js/theme-format.js';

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
    siteUrl: (process.env.SITE_URL ?? file.siteUrl ?? '').replace(/\/+$/, ''),
    supabaseUrl: process.env.SUPABASE_URL ?? file.supabaseUrl ?? '',
    supabaseKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? file.supabasePublishableKey ?? '',
    appDownloadUrl: process.env.APP_DOWNLOAD_URL ?? file.appDownloadUrl ?? '',
    turnstileSiteKey: process.env.TURNSTILE_SITE_KEY ?? file.turnstileSiteKey ?? '',
    googleClientId: process.env.GOOGLE_CLIENT_ID ?? file.googleClientId ?? '',
  };
  // The public address of the site, for link previews (absolute image URLs).
  if (config.siteUrl && !/^https?:\/\/[a-z0-9.-]+(:\d+)?(\/[\w.-]+)*$/i.test(config.siteUrl)) {
    throw new Error(`SITE_URL looks wrong: ${config.siteUrl}`);
  }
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
  // Inline scripts (the light/dark script and the speculation rules, which
  // prefetch a same-site page when a link is hovered) are allowed by hash.
  for (const m of html.matchAll(/<script(?: type="speculationrules")?>([\s\S]*?)<\/script>/g)) {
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

/**
 * Link preview tags (Open Graph and Twitter). `page` is { title, description,
 * path, image } for a theme page; without it, the site's own preview image.
 * Image and page URLs must be absolute, so they need siteUrl.
 */
function previewMeta(siteUrl, page = null) {
  const tags = [
    '<meta property="og:site_name" content="spotifast themes">',
    `<meta property="og:type" content="${page ? 'article' : 'website'}">`,
    '<meta name="twitter:card" content="summary_large_image">',
  ];
  if (page) {
    tags.push(`<meta property="og:title" content="${escapeHtml(page.title)}">`);
    tags.push(`<meta property="og:description" content="${escapeHtml(page.description)}">`);
  }
  if (siteUrl) {
    if (page) {
      tags.push(`<meta property="og:url" content="${escapeHtml(siteUrl + page.path)}">`);
      tags.push(`<link rel="canonical" href="${escapeHtml(siteUrl + page.path)}">`);
    }
    tags.push(`<meta property="og:image" content="${escapeHtml(siteUrl + (page ? page.image : '/og/site.png'))}">`);
    tags.push(`<meta property="og:image:width" content="${OG_WIDTH}">`, `<meta property="og:image:height" content="${OG_HEIGHT}">`);
    tags.push(`<meta property="og:image:alt" content="${escapeHtml(page ? `The ${page.name} theme in Spotifast` : 'Spotifast themes from the library')}">`);
  }
  return tags.map((t) => `  ${t}`).join('\n');
}

/** The theme page's line under the description (as theme-page.js writes it). */
function themeMeta(t) {
  const added = t.created ? new Date(t.created) : null;
  const when = added && !Number.isNaN(added.getTime())
    ? ` Added ${added.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.` : '';
  return `${t.base === 'light' ? 'Light' : 'Dark'} theme. Works in Spotifast and other <a href="../../install.html#fastframe">fastframe apps</a>.${escapeHtml(when)}`;
}

/** A built-in theme's one-line summary for link previews. */
const themeSummary = (t) => t.description
  || `A ${t.base} theme for Spotifast${t.author ? ` by @${t.author}` : ''}. Preview it and download the .json file.`;

/**
 * One version for this build's scripts and styles: a hash of src/js, src/css
 * and the config. Every page loads its scripts and stylesheets with ?v=<it>,
 * and every module imports the others with it too, so a browser never mixes
 * a cached file from the last deploy with new ones from this deploy.
 */
async function assetVersion(config) {
  const h = createHash('sha256');
  for (const dir of ['js', 'css']) {
    const entries = await readdir(path.join(SRC, dir), { recursive: true, withFileTypes: true });
    const files = entries.filter((e) => e.isFile()).map((e) => path.join(e.parentPath ?? e.path, e.name)).sort();
    for (const f of files) h.update(path.relative(SRC, f)).update(await readFile(f));
  }
  h.update(JSON.stringify(config));
  return h.digest('hex').slice(0, 10);
}

/** Add ?v= to the page's own scripts and stylesheets (not other sites'). */
export const versionPage = (html, v) =>
  html.replace(/\b(src|href)="((?!https?:|\/\/)[^"?#]+\.(?:js|css))"/g, `$1="$2?v=${v}"`);

/** Add ?v= to a module's relative imports: from './x.js', import('./x.js'), import './x.js'. */
export const versionImports = (code, v) =>
  code.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"?#]+\.js)\2/g, `$1$2$3?v=${v}$2`);

/**
 * Every module a page's entry script loads up front (static imports, followed
 * through), so the page can ask for them all at once with modulepreload
 * instead of discovering them one level at a time. Dynamic import() is left
 * out: those load only when needed.
 */
async function staticGraph(entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  const code = await readFile(path.join(SRC, 'js', entry), 'utf8').catch(() => '');
  for (const m of code.matchAll(/(?:^|\n)\s*(?:import|export)\s[^;]*?\bfrom\s*['"](\.\/[^'"]+\.js)['"]|(?:^|\n)\s*import\s*['"](\.\/[^'"]+\.js)['"]/g)) {
    const dep = path.posix.normalize(path.posix.join(path.posix.dirname(entry), m[1] || m[2]));
    await staticGraph(dep, seen);
  }
  return seen;
}

/** <link rel="modulepreload"> for each page script's static imports. */
async function addModulePreloads(html) {
  const links = [];
  for (const m of html.matchAll(/<script type="module" src="((?:\.\.\/)*)js\/([^"?]+\.js)"><\/script>/g)) {
    const [, prefix, entry] = m;
    for (const dep of await staticGraph(entry)) {
      links.push(`  <link rel="modulepreload" href="${prefix}js/${dep}">`);
    }
  }
  return links.length ? html.replace('</head>', `${[...new Set(links)].join('\n')}\n</head>`) : html;
}

async function versionModules(dir, v) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  for (const e of entries) {
    const file = path.join(e.parentPath ?? e.path, e.name);
    if (!e.isFile() || !e.name.endsWith('.js') || file.includes(`${path.sep}vendor${path.sep}`)) continue;
    await writeFile(file, versionImports(await readFile(file, 'utf8'), v));
  }
}

async function main() {
  const config = await loadConfig();
  const version = await assetVersion(config);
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
    tagChips: TAGS.map((t) => `        <button type="button" class="tag-chip" data-tag="${t}" aria-pressed="false">${escapeHtml(TAG_LABELS[t])}</button>`).join('\n'),
    meta: previewMeta(config.siteUrl),
    themeSlug: '',
  };
  const writePage = async (page, html) => {
    html = versionPage(await addModulePreloads(html), version);
    const csp = contentSecurityPolicy(html, config.supabaseUrl);
    html = html.replace('<meta charset="UTF-8">',
      `<meta charset="UTF-8">\n  <meta http-equiv="Content-Security-Policy" content="${csp}">`);
    await mkdir(path.dirname(path.join(DIST, page)), { recursive: true });
    await writeFile(path.join(DIST, page), html);
  };
  // Pages in subfolders (admin/index.html) link back up with {{root}} = "../".
  for (const page of await pagesIn(path.join(SRC, 'pages'))) {
    const depth = page.split('/').length - 1;
    const root = '../'.repeat(depth);
    await writePage(page, await renderTemplate(path.join(SRC, 'pages', page), { ...shared, root, home: root || './' }));
  }

  // Each built-in theme also gets its own page, t/<slug>/, with a link
  // preview: title, description and an image drawn from its colours.
  await mkdir(path.join(DIST, 'og'), { recursive: true });
  await writeFile(path.join(DIST, 'og', 'site.png'), siteImage(themes.slice(0, 6).map((t) => t.palette)));
  for (const t of themes) {
    await writeFile(path.join(DIST, 'og', `${t.slug}.png`), themeImage(t.palette));
    const title = `${t.name}${t.author ? ` by @${t.author}` : ''} — Spotifast theme`;
    const meta = previewMeta(config.siteUrl, {
      name: t.name, title, description: themeSummary(t), path: `/t/${t.slug}/`, image: `/og/${t.slug}.png`,
    });
    let html = await renderTemplate(path.join(SRC, 'pages', 'theme.html'),
      { ...shared, root: '../../', home: '../../', themeSlug: t.slug, meta });
    html = html
      .replace('<title>Theme — spotifast themes</title>', `<title>${escapeHtml(t.name)} — spotifast themes</title>`)
      .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${escapeHtml(themeSummary(t))}">`)
      // Fill in the hero as theme-page.js would, so nothing moves when it runs.
      .replace('<h1 class="hero-title" id="d-name">Theme</h1>', `<h1 class="hero-title" id="d-name">${escapeHtml(t.name)}</h1>`)
      .replace('<p class="d-author" id="d-author" hidden></p>', t.author
        ? `<p class="d-author" id="d-author">by <a class="author-link" href="${escapeHtml(profileUrl(t.author, '../../'))}">@${escapeHtml(t.author)}</a></p>`
        : '<p class="d-author" id="d-author" hidden></p>')
      .replace('<p class="d-desc" id="d-desc" hidden></p>', t.description
        ? `<p class="d-desc" id="d-desc">${escapeHtml(t.description)}</p>` : '<p class="d-desc" id="d-desc" hidden></p>')
      .replace('<ul class="d-tags" id="d-tags" aria-label="Tags" hidden></ul>', (t.tags || []).length
        ? `<ul class="d-tags" id="d-tags" aria-label="Tags">${t.tags.map((tag) => `<li><a class="tag-chip" href="../../?tag=${encodeURIComponent(tag)}#themes" aria-label="More ${escapeHtml(TAG_LABELS[tag] || tag)} themes">${escapeHtml(TAG_LABELS[tag] || tag)}</a></li>`).join('')}</ul>`
        : '<ul class="d-tags" id="d-tags" aria-label="Tags" hidden></ul>')
      .replace('<p class="hero-desc" id="d-meta"></p>', `<p class="hero-desc" id="d-meta">${themeMeta(t)}</p>`);
    await writePage(`t/${t.slug}/index.html`, html);
  }

  for (const dir of ['js', 'css', 'img']) {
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
  await versionModules(path.join(DIST, 'js'), version);
  await writeFile(path.join(DIST, '.nojekyll'), ''); // serve files as-is on GitHub Pages

  // Keep the edge functions' copy of the format rules identical to the site's.
  await copyFile(path.join(SRC, 'js', 'theme-format.js'), path.join(ROOT, 'supabase', 'functions', '_shared', 'theme-format.js'));

  console.log(`✓ Built ${themes.length} theme(s) into ${path.relative(process.cwd(), DIST) || DIST}/`);
}

// Build when run (node scripts/build.js); importing it, as the tests do, only loads the helpers.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
