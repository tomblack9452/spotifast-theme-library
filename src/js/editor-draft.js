// Handing a theme between the theme editor and the upload page, in this tab
// only (sessionStorage). The theme is checked again when it is read back.

import { validateThemeObject } from './theme-format.js';

const KEY = 'sf-editor-draft';
const TTL_MS = 60 * 60 * 1000;

/** Keep { theme: { base, colors }, name, update } for the next page. */
export function saveDraft({ theme, name = '', update = null }) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ theme, name, update, at: Date.now() }));
  } catch { /* private mode: nothing is carried over */ }
}

/**
 * The draft saved in the last hour, removed once read, or null. `theme` has
 * passed the format checks; `update` is an upload id or null.
 */
export function takeDraft() {
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    sessionStorage.removeItem(KEY);
  } catch {
    return null;
  }
  if (!saved || !(Date.now() - saved.at < TTL_MS)) return null;
  const check = validateThemeObject(saved.theme);
  if (!check.ok) return null;
  return {
    theme: check.theme,
    name: typeof saved.name === 'string' ? saved.name.slice(0, 48) : '',
    update: typeof saved.update === 'string' && /^[0-9a-f-]{36}$/i.test(saved.update) ? saved.update : null,
  };
}
