import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  MAX_BYTES, RESERVED_NAMES, TAGS, TAG_LABELS, resolvePalette, slugify, suggestDisplayName, validateDisplayName,
  validateName, validateTags, validateThemeBytes, validateThemeObject,
} from '../src/js/theme-format.js';
import { loadThemes } from '../scripts/lib/load-themes.js';

const bytes = (s) => new TextEncoder().encode(s);
const firstError = (r) => r.errors[0]?.message ?? '';

test('accepts a minimal theme and fills defaults', () => {
  const r = validateThemeObject({ base: 'light', colors: { accent: '#FF0000' } });
  assert.equal(r.ok, true);
  const p = resolvePalette(r.theme);
  assert.equal(Object.keys(p).length, 17);
  assert.equal(p.accent, '#ff0000');
  assert.equal(p.window, '#f8f9fb');
});

test('empty object is valid and defaults to dark', () => {
  const r = validateThemeObject({});
  assert.equal(r.ok, true);
  assert.equal(r.theme.base, 'dark');
});

test('rejects unknown top-level keys', () => {
  const r = validateThemeObject({ name: 'x', colors: {} });
  assert.equal(r.ok, false);
  assert.match(firstError(r), /Unknown key "name"/);
});

test('rejects unknown colour keys', () => {
  const r = validateThemeObject({ colors: { background: '#000000' } });
  assert.equal(r.ok, false);
  assert.match(firstError(r), /Unknown colour key "background"/);
});

test('rejects invalid hex values', () => {
  for (const v of ['#fff', '000000', '#00000g', '#0000000', 'red', 123, null, '#000000 ']) {
    const r = validateThemeObject({ colors: { text: v } });
    assert.equal(r.ok, false, `expected ${JSON.stringify(v)} to fail`);
  }
  assert.equal(validateThemeObject({ colors: { text: '#AbCdEf', shadow: '#00000099' } }).ok, true);
});

test('rejects bad base values', () => {
  for (const v of ['Dark', 'auto', '', null, 1]) {
    assert.equal(validateThemeObject({ base: v }).ok, false, `expected base ${JSON.stringify(v)} to fail`);
  }
});

test('rejects non-object colours and non-object roots', () => {
  assert.equal(validateThemeObject({ colors: [] }).ok, false);
  assert.equal(validateThemeObject([]).ok, false);
  assert.equal(validateThemeObject('x').ok, false);
});

test('overlay must be solid', () => {
  assert.equal(validateThemeObject({ colors: { overlay: '#22272ecc' } }).ok, false);
  assert.equal(validateThemeObject({ colors: { overlay: '#22272eff' } }).ok, true);
});

test('rejects files over 64 KiB', () => {
  const big = '{"colors":{}}' + ' '.repeat(MAX_BYTES);
  const r = validateThemeBytes(bytes(big));
  assert.equal(r.ok, false);
  assert.match(firstError(r), /limit is 65536 bytes/);
  const exact = '{}' + ' '.repeat(MAX_BYTES - 2);
  assert.equal(validateThemeBytes(bytes(exact)).ok, true);
});

test('rejects invalid UTF-8, BOM, empty and malformed JSON', () => {
  assert.equal(validateThemeBytes(new Uint8Array([0x7b, 0xff, 0x7d])).ok, false);
  assert.equal(validateThemeBytes(new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x7d])).ok, false);
  assert.equal(validateThemeBytes(new Uint8Array()).ok, false);
  assert.equal(validateThemeBytes(bytes('{"base":"dark",}')).ok, false);
});

test('warns, without failing, on low contrast', () => {
  const r = validateThemeObject({ colors: { text: '#111111', window: '#121212' } });
  assert.equal(r.ok, true);
  assert.ok(r.warnings.some((w) => /Low contrast: text on window/.test(w.message)));
});

test('names and slugs', () => {
  assert.equal(slugify('PS2 Blue Screen'), 'ps2-blue-screen');
  assert.equal(slugify('Café  Noir!'), 'cafe-noir');
  assert.equal(validateName('  Bone   and Ink ').name, 'Bone and Ink');
  assert.equal(validateName('').ok, false);
  assert.equal(validateName('x'.repeat(49)).ok, false);
  assert.equal(validateName('bad‮name').ok, false);
  assert.equal(validateName('!!!').ok, false);
});

test('folder loader: catches bad files, symlinks, names and meta', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'themes-'));
  await writeFile(path.join(dir, 'good.json'), '{"base":"dark"}');
  await writeFile(path.join(dir, 'bad-key.json'), '{"colours":{}}');
  await writeFile(path.join(dir, 'Bad Name.json'), '{}');
  await writeFile(path.join(dir, 'notes.txt'), 'hi');
  await mkdir(path.join(dir, 'folder.json'));
  await symlink(path.join(dir, 'good.json'), path.join(dir, 'link.json'));
  await writeFile(path.join(dir, '_meta.json'), JSON.stringify({ good: { name: 'Good One', extra: 1 }, missing: { name: 'Gone' } }));

  const { themes, problems } = await loadThemes(dir);
  const errs = problems.filter((p) => p.level === 'error').map((p) => `${p.file}: ${p.message}`).join('\n');
  assert.deepEqual(themes.map((t) => t.slug), ['good']);
  assert.equal(themes[0].name, 'Good One');
  assert.equal(themes[0].swatch.length, 5);
  assert.match(errs, /bad-key\.json: Unknown key "colours"/);
  assert.match(errs, /Bad Name\.json: File name must be/);
  assert.match(errs, /notes\.txt/);
  assert.match(errs, /folder\.json: Theme must be a regular file/);
  assert.match(errs, /link\.json: .*symlink/);
  assert.match(errs, /Unknown key "extra"/);
  assert.match(errs, /"missing" has no matching/);
});

test('display names: format, length and reserved names', () => {
  for (const ok of ['tomblack9452', 'Tom_Black', 'a1', 'x-y_z', 'A'.repeat(39)]) assert.ok(validateDisplayName(ok).ok, ok);
  for (const bad of ['', 'a', 'A'.repeat(40), '-x', 'x-', 'ab--c', 'a_-b', 'has space', 'héllo', 'Admin', 'SPOTIFAST', '<b>x</b>']) {
    assert.ok(!validateDisplayName(bad).ok, bad);
  }
  assert.equal(validateDisplayName('  @boss ').name, 'boss');
  assert.equal(suggestDisplayName('Tom Black'), 'tom-black');
  assert.equal(suggestDisplayName('jane.doe@example.com'), 'jane-doe');
  assert.equal(suggestDisplayName('Ж'), '');
});

test('display names: the database uses the same reserved list', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261212120000_display_names.sql', import.meta.url), 'utf8');
  const list = sql.match(/lower\(name\) not in \(([^)]*)\)/)[1].match(/'([^']+)'/g).map((q) => q.slice(1, -1));
  assert.deepEqual([...list].sort(), [...RESERVED_NAMES].sort());
});

test('tags: fixed list, at most four, tidied into list order', () => {
  assert.deepEqual(validateTags(['Warm', 'retro', 'warm']).tags, ['warm', 'retro']);
  assert.deepEqual(validateTags('cool, pastel').tags, ['pastel', 'cool']);
  assert.deepEqual(validateTags(undefined), { ok: true, tags: [], errors: [] });
  assert.equal(validateTags(['warm', 'cool', 'neon', 'retro', 'cozy']).ok, false);
  assert.match(validateTags(['spooky']).errors[0], /Unknown tag: spooky/);
  assert.equal(validateTags({ a: 1 }).ok, false);
  for (const t of TAGS) assert.ok(TAG_LABELS[t], `label for ${t}`);
});

test('tags: the database uses the same list', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261215000000_tags_trending.sql', import.meta.url), 'utf8');
  const list = sql.match(/tags <@ array\[([^\]]*)\]/)[1].match(/'([^']+)'/g).map((q) => q.slice(1, -1));
  assert.deepEqual(list, TAGS);
});

test('contrastReport rates every pair and skips see-through colours', async () => {
  const { contrastReport, CONTRAST_PAIRS, resolvePalette } = await import('../src/js/theme-format.js');
  const dark = contrastReport(resolvePalette({ base: 'dark', colors: {} }));
  assert.equal(dark.length, CONTRAST_PAIRS.length);
  assert.ok(dark.every((r) => r.pass && r.ratio > 1));
  const low = contrastReport(resolvePalette({ base: 'dark', colors: { text: '#333333', overlay: '#22272e80' } }));
  const win = low.find((r) => r.fg === 'text' && r.bg === 'window');
  assert.equal(win.pass, false);
  assert.ok(win.ratio < 4.5);
  const menu = low.find((r) => r.bg === 'overlay');
  assert.equal(menu.ratio, null);
  assert.equal(menu.pass, true);
});

test('suggestContrast finds the nearest passing colour', async () => {
  const { suggestContrast, contrastRatio } = await import('../src/js/theme-format.js');
  for (const [fg, bg, min] of [['#555555', '#111111', 4.5], ['#e08080', '#ffffff', 4.5], ['#88aa00', '#99bb11', 3], ['#ffffff', '#ffffff', 4.5]]) {
    const out = suggestContrast(fg, bg, min);
    assert.match(out, /^#[0-9a-f]{6}$/);
    assert.ok(contrastRatio(out, bg) >= min, `${fg} on ${bg} -> ${out}`);
  }
  // Lighter on a dark background, darker on a light one.
  assert.ok(contrastRatio(suggestContrast('#555555', '#111111', 4.5), '#ffffff') < contrastRatio('#555555', '#ffffff'));
  assert.equal(suggestContrast('#ffffff', '#000000', 4.5), '#ffffff');
  // 21:1 is the most there is.
  assert.equal(suggestContrast('#777777', '#777777', 22), null);
});

test('themeFileName keeps the theme name as typed', async () => {
  const { themeFileName } = await import('../src/js/theme-format.js');
  assert.equal(themeFileName('Bone and Ink'), 'Bone and Ink.json');
  assert.equal(themeFileName('  AC/DC: Live?  '), 'ACDC Live.json');
  assert.equal(themeFileName('...', 'dots'), 'dots.json');
  assert.equal(themeFileName('', undefined), 'my-theme.json');
  assert.equal(themeFileName('con'), 'con theme.json');
  assert.equal(themeFileName('Café Noir'), 'Café Noir.json');
});
