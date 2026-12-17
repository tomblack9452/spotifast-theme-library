// Approved uploads, loaded at runtime so they appear on the site as soon as
// they are approved, without a rebuild. The themes in the repository's
// themes/ folder are built into the pages; these are added after them.
//
// Read with one plain request (no supabase-js): visitors may read approved
// themes, and only their public columns (see the init migration). Every row
// is checked again here before it reaches the page: names only ever go in as
// text, and colours must be plain hex values.

import { SUPABASE_KEY, SUPABASE_URL } from './config.js';
import {
  BASES, DESCRIPTION_MAX_LENGTH, NAME_MAX_LENGTH, SWATCH_KEYS, THEME_KEYS, isHex, isSlug, validateDisplayName,
  themeFileName, validateTags,
} from './theme-format.js';

const TIMEOUT_MS = 8000;
const MAX_THEMES = 500;

/** Public download URL of an approved upload. Supabase serves it as an attachment with ?download. */
const uploadFileUrl = (slug, name) =>
  `${SUPABASE_URL}/storage/v1/object/public/themes/${encodeURIComponent(slug)}.json?download=${encodeURIComponent(themeFileName(name, slug))}`;

/** A manifest entry for one database row, or null if anything about it is off. */
function themeFromRow(row) {
  if (!row || typeof row !== 'object') return null;
  const { slug, name, base, palette, author_name: author, description, tags, created_at: created } = row;
  if (!isSlug(slug) || !BASES.includes(base)) return null;
  if (typeof name !== 'string' || !name.trim() || name.length > NAME_MAX_LENGTH) return null;
  // Names in the database already follow these rules; anything else is left out.
  const creator = typeof author === 'string' && validateDisplayName(author).ok ? author : null;
  if (!palette || typeof palette !== 'object') return null;
  const clean = {};
  for (const key of THEME_KEYS) {
    if (!isHex(palette[key])) return null;
    clean[key] = palette[key].toLowerCase();
  }
  return {
    slug,
    name: name.trim(),
    author: creator,
    description: typeof description === 'string' && description.trim() && [...description].length <= DESCRIPTION_MAX_LENGTH
      ? description.trim() : null,
    created: typeof created === 'string' && !Number.isNaN(Date.parse(created)) ? created : null,
    tags: validateTags(Array.isArray(tags) ? tags : []).tags,
    base,
    accent: clean.accent,
    palette: clean,
    swatch: SWATCH_KEYS.map((k) => clean[k]),
    file: uploadFileUrl(slug, name.trim()),
    source: 'upload',
  };
}

/** GET a PostgREST path with the publishable key. Resolves to the parsed JSON, or throws. */
async function rest(path, { method = 'GET', body, keepalive = false } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const headers = { apikey: SUPABASE_KEY, accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      method, headers, keepalive, signal: controller.signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// Columns visitors may read. The later lists are for a database that has not
// had the tags_trending or stats_descriptions migrations yet.
const COLUMNS = [
  'slug,name,base,palette,author_name,description,tags,created_at',
  'slug,name,base,palette,author_name,description,created_at',
  'slug,name,base,palette,author_name,created_at',
];

/** Rows to manifest entries: invalid rows, repeats and slugs in `skip` are left out. */
function toThemes(rows, skip) {
  if (!Array.isArray(rows)) return [];
  const seen = new Set(skip);
  const themes = [];
  for (const row of rows) {
    const theme = themeFromRow(row);
    if (!theme || seen.has(theme.slug)) continue;
    seen.add(theme.slug);
    themes.push(theme);
  }
  return themes;
}

let approved = null;

/**
 * Approved uploads, oldest first, leaving out any slug in `skip` (the built-in
 * themes win a clash). Resolves to [] when the backend is not set up or cannot
 * be reached: the built-in themes still show. Loaded once per page.
 */
export function loadApprovedThemes(skip = []) {
  if (!SUPABASE_URL || !SUPABASE_KEY) return Promise.resolve([]);
  approved ??= (async () => {
    for (const columns of COLUMNS) {
      try {
        return await rest(`themes?select=${columns}&status=eq.approved&order=created_at.asc&limit=${MAX_THEMES}`);
      } catch (e) {
        if (e.status !== 400) return []; // 400: a column is missing; try the older list
      }
    }
    return [];
  })();
  return approved.then((rows) => toThemes(rows, skip));
}

/** A creator's approved uploads (name matched ignoring case), newest first. [] on any failure. */
export async function loadAuthorThemes(name, skip = []) {
  if (!SUPABASE_URL || !SUPABASE_KEY || !validateDisplayName(name).ok) return [];
  try {
    return toThemes(await rest(`rpc/themes_by_author?author=${encodeURIComponent(name)}`), skip);
  } catch {
    // Before the migration: the same rows from the full list.
    const lower = name.toLowerCase();
    return (await loadApprovedThemes(skip)).filter((t) => t.author && t.author.toLowerCase() === lower).reverse();
  }
}

let stats = null;

const count = (n) => Math.max(0, Number(n) || 0);

/**
 * Like and download counts: Map slug -> { likes, downloads, recent }, where
 * recent is downloads over the last 7 days. Resolves to null when they cannot
 * be loaded, and the counts stay hidden. map.trending is false when recent
 * downloads are unavailable (before the tags_trending migration).
 */
export function loadStats() {
  if (!SUPABASE_URL || !SUPABASE_KEY) return Promise.resolve(null);
  stats ??= Promise.all([
    rest('theme_stats?select=slug,likes,downloads&limit=10000'),
    rest('rpc/theme_trending').catch(() => null),
  ]).then(([rows, trending]) => {
    if (!Array.isArray(rows)) return null;
    const map = new Map();
    for (const r of rows) {
      if (r && isSlug(r.slug)) map.set(r.slug, { likes: count(r.likes), downloads: count(r.downloads), recent: 0 });
    }
    map.trending = Array.isArray(trending);
    for (const r of map.trending ? trending : []) {
      const s = r && map.get(r.slug);
      if (s) s.recent = count(r.downloads);
    }
    return map;
  }).catch(() => null);
  return stats;
}

/** Counts for one theme from loaded stats: zeros when it has none yet, null when stats are unavailable. */
export const statsFor = (map, slug) => (map ? map.get(slug) || { likes: 0, downloads: 0, recent: 0 } : null);

/** Count a theme page view for the analytics page: once a day per visitor per theme. */
export function recordThemeView(slug) {
  if (!SUPABASE_URL || !SUPABASE_KEY || !isSlug(slug) || navigator.webdriver) return;
  rest('rpc/record_theme_view', { method: 'POST', body: { theme_slug: slug }, keepalive: true }).catch(() => {});
}

/**
 * Count a search for the analytics page: what was typed (tidied again in the
 * database) and whether any theme matched. Once a day per visitor per term.
 */
export function recordSearch(term, matched) {
  if (!SUPABASE_URL || !SUPABASE_KEY || navigator.webdriver) return;
  rest('rpc/record_search', { method: 'POST', body: { term: String(term).slice(0, 60), matched }, keepalive: true })
    .catch(() => {});
}

/**
 * Count a download. The database counts each visitor once a day per theme, so
 * this resolves to the new total, or null when it did not count (or failed).
 * keepalive lets the request finish while the browser starts the download.
 */
export async function recordDownload(slug) {
  if (!SUPABASE_URL || !SUPABASE_KEY || !isSlug(slug)) return null;
  try {
    const n = await rest('rpc/record_download', { method: 'POST', body: { theme_slug: slug }, keepalive: true });
    return typeof n === 'number' && n > 0 ? n : null;
  } catch {
    return null;
  }
}
