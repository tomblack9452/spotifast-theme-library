#!/usr/bin/env node
// Validate theme files. Exits 1 if any file has errors.
//
//   node scripts/validate.js              check every file in themes/
//   node scripts/validate.js a.json b.json  check individual files

import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_BYTES, validateThemeBytes } from '../src/js/theme-format.js';
import { formatProblems, loadThemes } from './lib/load-themes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const THEMES_DIR = path.join(ROOT, 'themes');

async function checkFiles(files) {
  const problems = [];
  for (const f of files) {
    const file = path.relative(process.cwd(), f) || f;
    let st;
    try { st = await lstat(f); } catch { problems.push({ level: 'error', file, path: '', message: 'File not found.' }); continue; }
    if (!st.isFile()) { problems.push({ level: 'error', file, path: '', message: 'Theme must be a regular file.' }); continue; }
    if (st.size > MAX_BYTES) { problems.push({ level: 'error', file, path: '', message: `File is ${st.size} bytes; the limit is ${MAX_BYTES} bytes (64 KiB).` }); continue; }
    const r = validateThemeBytes(new Uint8Array(await readFile(f)));
    for (const e of r.errors) problems.push({ level: 'error', file, ...e });
    for (const w of r.warnings) problems.push({ level: 'warning', file, ...w });
  }
  return { count: files.length, problems };
}

async function main() {
  const args = process.argv.slice(2);
  const { count, problems } = args.length
    ? await checkFiles(args)
    : await loadThemes(THEMES_DIR).then((r) => ({ count: r.themes.length, problems: r.problems }));

  const errors = problems.filter((p) => p.level === 'error');
  if (problems.length) console.log(formatProblems(problems));
  if (errors.length) {
    console.error(`\n✗ ${errors.length} error(s). Fix them before building.`);
    process.exit(1);
  }
  console.log(`✓ ${args.length ? count + ' file(s)' : count + ' theme(s) in themes/'} valid` +
    (problems.length ? ` (${problems.length} warning(s))` : ''));
}

main().catch((e) => { console.error(e); process.exit(1); });
