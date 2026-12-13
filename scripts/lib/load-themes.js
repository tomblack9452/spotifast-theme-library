// Reads and validates every theme in the themes/ folder.
// Shared by scripts/validate.js and scripts/build.js.

import { lstat, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_BYTES, SWATCH_KEYS, isSlug, nameFromSlug, resolvePalette, validateDescription, validateDisplayName,
  validateName, validateTags, validateThemeBytes,
} from '../../src/js/theme-format.js';

export const META_FILE = '_meta.json';
const META_KEYS = ['name', 'author', 'description', 'added', 'tags'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * @returns {Promise<{themes: object[], problems: {file: string, path: string, message: string, level: 'error'|'warning'}[]}>}
 */
export async function loadThemes(dir) {
  const problems = [];
  const error = (file, p, message) => problems.push({ level: 'error', file, path: p, message });
  const warning = (file, p, message) => problems.push({ level: 'warning', file, path: p, message });

  const entries = (await readdir(dir)).sort();
  const meta = await loadMeta(dir, entries.includes(META_FILE), error);

  const themes = [];
  for (const file of entries) {
    if (file === META_FILE || file.startsWith('.')) continue;
    const full = path.join(dir, file);

    if (!file.endsWith('.json')) {
      error(file, '', 'Only .json theme files (and _meta.json) belong in themes/.');
      continue;
    }
    const slug = file.slice(0, -'.json'.length);
    if (!isSlug(slug)) {
      error(file, '', 'File name must be a lower-case slug such as "my-theme.json" (a-z, 0-9, single hyphens, at most 64 characters).');
      continue;
    }

    const st = await lstat(full);
    if (!st.isFile()) {
      error(file, '', st.isSymbolicLink() ? 'Theme must be a regular file, not a symlink.' : 'Theme must be a regular file.');
      continue;
    }
    if (st.size > MAX_BYTES) {
      error(file, '', `File is ${st.size} bytes; the limit is ${MAX_BYTES} bytes (64 KiB).`);
      continue;
    }

    const bytes = new Uint8Array(await readFile(full));
    const result = validateThemeBytes(bytes);
    for (const e of result.errors) error(file, e.path, e.message);
    for (const w of result.warnings) warning(file, w.path, w.message);
    if (!result.ok) continue;

    const m = meta.get(slug) || {};
    if (!meta.has(slug)) warning(file, '', `No entry in ${META_FILE}; using the name "${nameFromSlug(slug)}".`);
    const palette = resolvePalette(result.theme);
    themes.push({
      slug,
      name: m.name || nameFromSlug(slug),
      author: m.author || null,
      description: m.description || null,
      created: m.added || null,
      tags: m.tags || [],
      base: result.theme.base,
      accent: palette.accent,
      palette,
      swatch: SWATCH_KEYS.map((k) => palette[k]),
      file: `themes/${slug}.json`,
      bytes: bytes.byteLength,
      source: 'repo',
    });
  }

  for (const slug of meta.keys()) {
    if (!themes.some((t) => t.slug === slug) && !entries.includes(`${slug}.json`)) {
      error(META_FILE, slug, `Entry "${slug}" has no matching ${slug}.json.`);
    }
  }

  // Order: as listed in _meta.json, then the rest alphabetically.
  const order = [...meta.keys()];
  const rank = (s) => (order.includes(s) ? order.indexOf(s) : order.length);
  themes.sort((a, b) => rank(a.slug) - rank(b.slug) || a.slug.localeCompare(b.slug));

  const names = new Map();
  for (const t of themes) {
    const key = t.name.toLowerCase();
    if (names.has(key)) error(`${t.slug}.json`, '', `Name "${t.name}" is already used by ${names.get(key)}.json.`);
    else names.set(key, t.slug);
  }

  return { themes, problems };
}

async function loadMeta(dir, exists, error) {
  const meta = new Map();
  if (!exists) return meta;
  let obj;
  try {
    obj = JSON.parse(await readFile(path.join(dir, META_FILE), 'utf8'));
  } catch (e) {
    error(META_FILE, '', `Not valid JSON: ${e.message}`);
    return meta;
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    error(META_FILE, '', 'Must be an object mapping slug to { "name", "author", "description", "added", "tags" }.');
    return meta;
  }
  for (const [slug, entry] of Object.entries(obj)) {
    if (!isSlug(slug)) { error(META_FILE, slug, `"${slug}" is not a valid slug.`); continue; }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      error(META_FILE, slug, 'Entry must be an object.');
      continue;
    }
    for (const k of Object.keys(entry)) {
      if (!META_KEYS.includes(k)) error(META_FILE, `${slug}.${k}`, `Unknown key "${k}". Allowed: ${META_KEYS.join(', ')}.`);
    }
    const out = {};
    if ('name' in entry) {
      const n = validateName(entry.name);
      if (!n.ok) n.errors.forEach((m) => error(META_FILE, `${slug}.name`, m));
      else out.name = n.name;
    }
    if ('author' in entry) {
      // A display name, like an uploader's: shown as @name and linked to
      // their profile, which also lists their uploads.
      const a = validateDisplayName(entry.author);
      if (!a.ok) error(META_FILE, `${slug}.author`, a.error);
      else out.author = a.name;
    }
    if ('description' in entry) {
      const d = validateDescription(entry.description);
      if (!d.ok) d.errors.forEach((m) => error(META_FILE, `${slug}.description`, m));
      else if (d.description) out.description = d.description;
    }
    if ('tags' in entry) {
      const t = Array.isArray(entry.tags) ? validateTags(entry.tags) : { ok: false, errors: ['Tags must be a list, such as ["warm", "retro"].'] };
      if (!t.ok) t.errors.forEach((m) => error(META_FILE, `${slug}.tags`, m));
      else out.tags = t.tags;
    }
    if ('added' in entry) {
      const ok = typeof entry.added === 'string' && DATE_RE.test(entry.added)
        && !Number.isNaN(Date.parse(`${entry.added}T00:00:00Z`));
      if (!ok) error(META_FILE, `${slug}.added`, 'Date added must be YYYY-MM-DD.');
      else out.added = entry.added;
    }
    meta.set(slug, out);
  }
  return meta;
}

export function formatProblems(problems) {
  return problems
    .map((p) => `  ${p.level === 'error' ? 'error  ' : 'warning'} ${p.file}${p.path ? ` (${p.path})` : ''}: ${p.message}`)
    .join('\n');
}
