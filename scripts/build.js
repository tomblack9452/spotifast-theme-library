#!/usr/bin/env node
// Build the static site into dist/.
//
// 1. Validate every file in themes/ (the build stops on any error).
// 2. Write dist/data/themes.json, the manifest the pages render from.
// 3. Copy the theme files to dist/themes/ for the Download links.
// 4. Copy static assets (src/js, src/css) to dist/.
//
// Page rendering is added in a later step.

import { cp, copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatProblems, loadThemes } from './lib/load-themes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const THEMES_DIR = path.join(ROOT, 'themes');
const DIST = path.join(ROOT, 'dist');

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

  for (const dir of ['js', 'css']) {
    await cp(path.join(ROOT, 'src', dir), path.join(DIST, dir), { recursive: true });
  }

  const manifest = { version: 1, generated: new Date().toISOString(), themes };
  await writeFile(path.join(DIST, 'data', 'themes.json'), JSON.stringify(manifest, null, 2) + '\n');

  console.log(`✓ Built ${themes.length} theme(s) into ${path.relative(process.cwd(), DIST) || DIST}/`);
}

main().catch((e) => { console.error(e); process.exit(1); });
