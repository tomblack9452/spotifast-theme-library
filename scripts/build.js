#!/usr/bin/env node
// Build the static site into dist/.
//
// 1. Validate every file in themes/ (the build stops on any error).
// 2. Write dist/data/themes.json, the manifest the pages render from.
// 3. Copy the theme files to dist/themes/ for the Download links.
// 4. Render src/pages/*.html: partials, theme cards and the inlined manifest.
// 5. Copy static assets (src/js, src/css, favicon).
// 6. Sync src/js/theme-format.js into supabase/functions/_shared/.

import { cp, copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatProblems, loadThemes } from './lib/load-themes.js';
import { cardHTML } from '../src/js/cards.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const THEMES_DIR = path.join(ROOT, 'themes');
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');

// Where the site's "Download" buttons for the Spotifast app itself point.
const APP_DOWNLOAD_URL = 'https://github.com/crmne/spotifast/releases/latest';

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

async function replaceAsync(str, re, fn) {
  const parts = await Promise.all([...str.matchAll(re)].map((m) => fn(...m)));
  let i = 0;
  return str.replace(re, () => parts[i++]);
}

async function main() {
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

  const vars = {
    root: '',
    home: './',
    appDownloadUrl: APP_DOWNLOAD_URL,
    cards: themes.map((t) => cardHTML(t).replace(/^/gm, '        ')).join('\n\n'),
    manifest: scriptJson(manifest),
  };
  for (const page of (await readdir(path.join(SRC, 'pages'))).filter((f) => f.endsWith('.html'))) {
    const html = await renderTemplate(path.join(SRC, 'pages', page), vars);
    await writeFile(path.join(DIST, page), html);
  }

  for (const dir of ['js', 'css']) {
    await cp(path.join(SRC, dir), path.join(DIST, dir), { recursive: true });
  }
  await copyFile(path.join(SRC, 'favicon.svg'), path.join(DIST, 'favicon.svg'));
  await writeFile(path.join(DIST, '.nojekyll'), ''); // serve files as-is on GitHub Pages

  // Keep the edge functions' copy of the format rules identical to the site's.
  await copyFile(path.join(SRC, 'js', 'theme-format.js'), path.join(ROOT, 'supabase', 'functions', '_shared', 'theme-format.js'));

  console.log(`✓ Built ${themes.length} theme(s) into ${path.relative(process.cwd(), DIST) || DIST}/`);
}

main().catch((e) => { console.error(e); process.exit(1); });
