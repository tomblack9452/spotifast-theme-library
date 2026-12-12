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
  BASES, DISPLAY_NAME_MAX, NAME_MAX_LENGTH, SWATCH_KEYS, THEME_KEYS, isHex, isSlug,
} from './theme-format.js';

const TIMEOUT_MS = 8000;
const MAX_THEMES = 500;

/** Public download URL of an approved upload. Supabase serves it as an attachment with ?download. */
export const uploadFileUrl = (slug) =>
  `${SUPABASE_URL}/storage/v1/object/public/themes/${encodeURIComponent(slug)}.json?download=${encodeURIComponent(slug)}.json`;

/** A manifest entry for one database row, or null if anything about it is off. */
export function themeFromRow(row) {
  if (!row || typeof row !== 'object') return null;
  const { slug, name, base, palette, author_name: author } = row;
  if (!isSlug(slug) || !BASES.includes(base)) return null;
  if (typeof name !== 'string' || !name.trim() || name.length > NAME_MAX_LENGTH) return null;
  if (author != null && (typeof author !== 'string' || author.length > DISPLAY_NAME_MAX)) return null;
  if (!palette || typeof palette !== 'object') return null;
  const clean = {};
  for (const key of THEME_KEYS) {
    if (!isHex(palette[key])) return null;
    clean[key] = palette[key].toLowerCase();
  }
  return {
    slug,
    name: name.trim(),
    author: author ? `@${author}` : null,
    base,
    accent: clean.accent,
    palette: clean,
    swatch: SWATCH_KEYS.map((k) => clean[k]),
    file: uploadFileUrl(slug),
    source: 'upload',
  };
}

/**
 * Approved uploads, oldest first, leaving out any slug in `skip` (the built-in
 * themes win a clash). Resolves to [] when the backend is not set up or cannot
 * be reached: the built-in themes still show.
 */
export async function loadApprovedThemes(skip = []) {
  if (!SUPABASE_URL || !SUPABASE_KEY) return [];
  const url = `${SUPABASE_URL}/rest/v1/themes?select=slug,name,base,palette,author_name`
    + `&status=eq.approved&order=created_at.asc&limit=${MAX_THEMES}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: { apikey: SUPABASE_KEY, accept: 'application/json' }, signal: controller.signal });
    if (!res.ok) return [];
    const rows = await res.json();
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
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
