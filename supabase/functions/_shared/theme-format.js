// Spotifast theme format: the one definition of what a valid theme file is.
//
// Plain ES module with no Node, DOM or Deno APIs, so the same file runs in
// the build scripts (Node), the upload and admin pages (browser) and the
// Supabase edge function (Deno).

export const MAX_BYTES = 64 * 1024;

export const BASES = ['dark', 'light'];

export const TOP_LEVEL_KEYS = ['base', 'colors'];

export const THEME_KEYS = [
  'window', 'panel', 'surface', 'surface_hover', 'surface_active', 'outline',
  'text', 'secondary', 'dim', 'accent', 'accent_hover', 'on_accent',
  'danger', 'warning', 'overlay', 'shadow', 'tint',
];

// The five colours shown in the strip under each card, left to right.
export const SWATCH_KEYS = ['accent', 'accent_hover', 'surface_hover', 'panel', 'text'];

export const DEFAULTS = {
  dark: {
    window: '#0f1114', panel: '#15181c', surface: '#1d2127', surface_hover: '#262b33',
    surface_active: '#2f353f', outline: '#2a3038', text: '#f2f4f6', secondary: '#a9b1bc',
    dim: '#6e7784', accent: '#1ed760', accent_hover: '#3ce87a', on_accent: '#0a140e',
    danger: '#f5717f', warning: '#f2b85c', overlay: '#22272e', shadow: '#0000008c',
    tint: '#00000000',
  },
  light: {
    window: '#f8f9fb', panel: '#ffffff', surface: '#eef0f3', surface_hover: '#e3e6eb',
    surface_active: '#d7dbe1', outline: '#dde1e6', text: '#14171a', secondary: '#535b66',
    dim: '#8b939e', accent: '#15a64a', accent_hover: '#128f40', on_accent: '#ffffff',
    danger: '#d63b4c', warning: '#b87a14', overlay: '#ffffff', shadow: '#00000032',
    tint: '#00000000',
  },
};

const HEX_RE = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const NAME_MAX_LENGTH = 48;
export const SLUG_MAX_LENGTH = 64;

/** CSS custom property for a theme key: surface_hover -> --surface-hover */
export const cssVar = (key) => '--' + key.replace(/_/g, '-');

export const isHex = (v) => typeof v === 'string' && HEX_RE.test(v);

export const isSlug = (s) => typeof s === 'string' && s.length <= SLUG_MAX_LENGTH && SLUG_RE.test(s);

export function slugify(name) {
  return String(name)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, '');
}

/** Title-case a slug, used when a repo theme has no name in _meta.json. */
export const nameFromSlug = (slug) =>
  slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/**
 * Check a user-supplied theme name. Names are always rendered as plain text,
 * this only keeps them short and printable.
 */
export function validateName(raw) {
  const errors = [];
  const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (!name) errors.push('Name is required.');
  else if ([...name].length > NAME_MAX_LENGTH) errors.push(`Name must be at most ${NAME_MAX_LENGTH} characters.`);
  // eslint-disable-next-line no-control-regex
  else if (/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/.test(name)) {
    errors.push('Name contains control or invisible characters.');
  } else if (!slugify(name)) errors.push('Name must contain at least one letter or digit.');
  return { ok: errors.length === 0, name, slug: slugify(name), errors };
}

/*
 * Theme descriptions: optional plain text from the uploader, shown on the
 * theme page with line breaks kept. The database checks the same limit
 * (themes.description). Returns the tidied text, or '' for none.
 */
export const DESCRIPTION_MAX_LENGTH = 500;

export function validateDescription(raw) {
  const errors = [];
  const text = typeof raw === 'string'
    ? raw.replace(/\r\n?/g, '\n').replace(/\t/g, ' ')
      .split('\n').map((line) => line.replace(/\s+$/u, '')).join('\n')
      .replace(/\n{3,}/g, '\n\n').trim()
    : '';
  if ([...text].length > DESCRIPTION_MAX_LENGTH) {
    errors.push(`Description must be at most ${DESCRIPTION_MAX_LENGTH} characters.`);
  // eslint-disable-next-line no-control-regex
  } else if (/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(text)) {
    errors.push('Description contains control or invisible characters.');
  }
  return { ok: errors.length === 0, description: text, errors };
}

/*
 * Tags: a fixed set of styles a theme can be filed under, at most MAX_TAGS
 * each. The database checks the same list (themes.tags), so keep the two in
 * step: test/theme-format.test.js compares them.
 */
export const TAGS = [
  'pastel', 'vibrant', 'muted', 'neon', 'warm', 'cool',
  'monochrome', 'high-contrast', 'oled', 'retro', 'nature', 'cozy',
];
export const TAG_LABELS = {
  pastel: 'Pastel', vibrant: 'Vibrant', muted: 'Muted', neon: 'Neon', warm: 'Warm', cool: 'Cool',
  monochrome: 'Monochrome', 'high-contrast': 'High contrast', oled: 'OLED black', retro: 'Retro',
  nature: 'Nature', cozy: 'Cozy',
};
export const MAX_TAGS = 4;

/**
 * Check tags: an array of tag ids, or a comma-separated string. Returns
 * { ok, tags, errors } with the tags unique and in TAGS order.
 */
export function validateTags(raw) {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : raw == null ? [] : null;
  if (!list) return { ok: false, tags: [], errors: ['Tags must be a list.'] };
  const wanted = new Set(list.map((t) => (typeof t === 'string' ? t.trim().toLowerCase() : '')).filter(Boolean));
  const unknown = [...wanted].filter((t) => !TAGS.includes(t));
  const tags = TAGS.filter((t) => wanted.has(t));
  const errors = [];
  if (unknown.length) errors.push(`Unknown tag${unknown.length > 1 ? 's' : ''}: ${unknown.slice(0, 3).join(', ')}.`);
  else if (tags.length > MAX_TAGS) errors.push(`Choose at most ${MAX_TAGS} tags.`);
  return { ok: errors.length === 0, tags: errors.length ? [] : tags, errors };
}

/*
 * Display names: the public "@name" shown as a theme's author. GitHub users
 * start with their GitHub username; others choose one. The database repeats
 * these rules (public.is_valid_username), so keep the two in step:
 * test/theme-format.test.js checks the reserved list against the migration.
 */
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 39;
export const RESERVED_NAMES = [
  'admin', 'administrator', 'anonymous', 'mod', 'moderator', 'null', 'official', 'root',
  'spotifast', 'spotify', 'staff', 'support', 'system', 'unknown', 'you',
];
const DISPLAY_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*[A-Za-z0-9]$/;

/** Check a display name. Returns { ok, name, error }. */
export function validateDisplayName(raw) {
  const name = typeof raw === 'string' ? raw.trim().replace(/^@+/, '') : '';
  let error = null;
  if (!name) error = 'Choose a display name.';
  else if (name.length < DISPLAY_NAME_MIN) error = `Use at least ${DISPLAY_NAME_MIN} characters.`;
  else if (name.length > DISPLAY_NAME_MAX) error = `Use at most ${DISPLAY_NAME_MAX} characters.`;
  else if (!DISPLAY_NAME_RE.test(name)) error = 'Use letters, numbers, hyphens and underscores only, starting and ending with a letter or number.';
  else if (/[-_]{2}/.test(name)) error = 'Do not put two hyphens or underscores in a row.';
  else if (RESERVED_NAMES.includes(name.toLowerCase())) error = 'That name is reserved. Choose another.';
  return { ok: !error, name, error };
}

/** A display-name suggestion from a full name or email ("Tom Black" -> "tom-black"), or "". */
export function suggestDisplayName(text) {
  const base = slugify(String(text || '').split('@')[0]).slice(0, DISPLAY_NAME_MAX).replace(/-+$/, '');
  return validateDisplayName(base).ok ? base : '';
}

/** Parse #RRGGBB or #RRGGBBAA into {r,g,b,a} with a in 0..1. */
export function parseHex(hex) {
  const n = hex.slice(1);
  return {
    r: parseInt(n.slice(0, 2), 16),
    g: parseInt(n.slice(2, 4), 16),
    b: parseInt(n.slice(4, 6), 16),
    a: n.length === 8 ? parseInt(n.slice(6, 8), 16) / 255 : 1,
  };
}

function luminance({ r, g, b }) {
  const ch = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

/** WCAG contrast ratio between two opaque colours. */
export function contrastRatio(hexA, hexB) {
  const la = luminance(parseHex(hexA));
  const lb = luminance(parseHex(hexB));
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Merge a theme's colours over its base defaults: all 17 keys, lower-case. */
export function resolvePalette(theme) {
  const base = theme && BASES.includes(theme.base) ? theme.base : 'dark';
  const out = { ...DEFAULTS[base] };
  const colors = (theme && theme.colors) || {};
  for (const k of THEME_KEYS) if (isHex(colors[k])) out[k] = colors[k].toLowerCase();
  return out;
}

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/**
 * Validate an already parsed theme object.
 * Errors make the theme invalid; warnings are advice shown to reviewers.
 */
export function validateThemeObject(obj) {
  const errors = [];
  const warnings = [];
  const err = (path, message) => errors.push({ path, message });
  const warn = (path, message) => warnings.push({ path, message });

  if (typeOf(obj) !== 'object') {
    err('', `Theme must be a JSON object, got ${typeOf(obj)}.`);
    return { ok: false, errors, warnings, theme: null };
  }

  for (const key of Object.keys(obj)) {
    if (!TOP_LEVEL_KEYS.includes(key)) err(key, `Unknown key "${key}". Allowed: ${TOP_LEVEL_KEYS.join(', ')}.`);
  }

  if ('base' in obj && !BASES.includes(obj.base)) {
    err('base', `"base" must be "dark" or "light", got ${JSON.stringify(obj.base)}.`);
  }

  if ('colors' in obj) {
    if (typeOf(obj.colors) !== 'object') {
      err('colors', `"colors" must be an object, got ${typeOf(obj.colors)}.`);
    } else {
      for (const [key, value] of Object.entries(obj.colors)) {
        const path = `colors.${key}`;
        if (!THEME_KEYS.includes(key)) {
          err(path, `Unknown colour key "${key}".`);
          continue;
        }
        if (!isHex(value)) {
          err(path, `${JSON.stringify(value)} is not a valid colour. Use #RRGGBB or #RRGGBBAA.`);
          continue;
        }
        if (key === 'overlay' && parseHex(value).a < 1) {
          err(path, 'overlay is the fill of popup menus and must be solid (no alpha, or alpha ff).');
        }
      }
    }
  }

  if (errors.length) return { ok: false, errors, warnings, theme: null };

  const theme = { base: obj.base || 'dark', colors: { ...(obj.colors || {}) } };
  const p = resolvePalette(theme);

  // Contrast advice. Translucent colours are skipped: their result depends on
  // what is behind them.
  const pairs = [
    ['text', 'window', 4.5], ['text', 'panel', 4.5], ['text', 'surface', 4.5],
    ['secondary', 'window', 3], ['on_accent', 'accent', 3], ['text', 'overlay', 4.5],
  ];
  for (const [fg, bg, min] of pairs) {
    if (parseHex(p[fg]).a < 1 || parseHex(p[bg]).a < 1) continue;
    const ratio = contrastRatio(p[fg], p[bg]);
    if (ratio < min) {
      warn(`colors.${fg}`, `Low contrast: ${fg} on ${bg} is ${ratio.toFixed(2)}:1 (aim for ${min}:1 or more).`);
    }
  }
  if (parseHex(p.tint).a > 0.5) {
    warn('colors.tint', 'tint is more than 50% opaque; the wash at the top of the main panel may hide content.');
  }

  return { ok: true, errors, warnings, theme };
}

/**
 * Validate raw file bytes: size, UTF-8, JSON syntax, then the format.
 * @param {Uint8Array} bytes
 */
export function validateThemeBytes(bytes) {
  const fail = (message) => ({ ok: false, errors: [{ path: '', message }], warnings: [], theme: null });

  if (!(bytes instanceof Uint8Array)) return fail('No file data.');
  if (bytes.byteLength === 0) return fail('File is empty.');
  if (bytes.byteLength > MAX_BYTES) {
    return fail(`File is ${bytes.byteLength} bytes; the limit is ${MAX_BYTES} bytes (64 KiB).`);
  }
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return fail('File starts with a UTF-8 byte order mark. Save it as UTF-8 without BOM.');
  }

  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return fail('File is not valid UTF-8.');
  }

  let obj;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    return fail(`Not valid JSON: ${e.message}`);
  }

  return validateThemeObject(obj);
}

/** Canonical file contents for a validated theme, as served for download. */
export const serializeTheme = (theme) => JSON.stringify(theme, null, 2) + '\n';
