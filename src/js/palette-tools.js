// Palette tools for the theme editor: generate a whole theme from one colour,
// shift every colour at once, fix all low contrast, and pack a theme into a
// link. Pure functions on { base, colors } objects with all 17 keys, so the
// tests run them in Node.

import {
  CONTRAST_PAIRS, DEFAULTS, THEME_KEYS, contrastRatio, contrastReport, hslToHex, isHex, parseHex, resolvePalette,
  rgbToHsl, suggestContrast,
} from './theme-format.js';

export const HARMONIES = {
  mono: 'One hue',
  analogous: 'Neighbouring',
  complementary: 'Opposite',
  triadic: 'Three-way',
};

export const INTENSITIES = { muted: 'Muted', balanced: 'Balanced', vivid: 'Vivid' };

const HUE_OFFSET = { mono: 0, analogous: 30 / 360, complementary: 0.5, triadic: 1 / 3 };
const SATURATION = { muted: 0.45, balanced: 1, vivid: 1.7 };

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const wrap = (h) => ((h % 1) + 1) % 1;
const hsl = (hex) => rgbToHsl(parseHex(hex));
const alphaOf = (hex) => (hex.length === 9 ? hex.slice(7) : '');

/** The colour (of black and white) that reads best on `bg`. */
const inkOn = (bg) => (contrastRatio('#000000', bg) >= contrastRatio('#ffffff', bg) ? '#0b0b0b' : '#ffffff');

/**
 * A full theme from one colour. The colour becomes the accent; backgrounds
 * and text take a hue from the harmony, at a strength from the intensity.
 * Text colours are then moved until they reach their contrast targets.
 */
export function generatePalette({ seed, base = 'dark', harmony = 'analogous', intensity = 'balanced' }) {
  const s0 = hsl(isHex(seed) ? seed.slice(0, 7) : '#1ed760');
  const k = SATURATION[intensity] || 1;
  const bgHue = wrap(s0.h + (HUE_OFFSET[harmony] || 0));
  const dark = base !== 'light';
  // Greys (no saturation) stay grey rather than turning red.
  const tone = s0.s < 0.04 ? 0 : 1;
  const bg = (l, s) => hslToHex({ h: bgHue, s: clamp(s * k * tone, 0, 0.6), l });
  const ink = (l, s) => hslToHex({ h: bgHue, s: clamp(s * Math.min(k, 1.2) * tone), l });

  const accentS = tone ? clamp(Math.max(s0.s, 0.5) * Math.min(k, 1.15), 0.25, 1) : 0;
  const accentL = dark ? clamp(s0.l, 0.5, 0.68) : clamp(s0.l, 0.36, 0.48);
  const accent = hslToHex({ h: s0.h, s: accentS, l: accentL });
  const accentHover = hslToHex({ h: s0.h, s: accentS, l: clamp(accentL + (dark ? 0.08 : -0.07)) });

  const colors = dark ? {
    window: bg(0.055, 0.22), panel: bg(0.085, 0.2), surface: bg(0.125, 0.18),
    surface_hover: bg(0.165, 0.17), surface_active: bg(0.205, 0.16), outline: bg(0.24, 0.15),
    text: ink(0.95, 0.12), secondary: ink(0.74, 0.14), dim: ink(0.54, 0.12),
    accent, accent_hover: accentHover, on_accent: inkOn(accent),
    danger: hslToHex({ h: 355 / 360, s: 0.78, l: 0.66 }), warning: hslToHex({ h: 38 / 360, s: 0.86, l: 0.63 }),
    overlay: bg(0.14, 0.18), shadow: '#0000008c', tint: `${accent}14`,
  } : {
    window: bg(0.975, 0.3), panel: bg(0.955, 0.28), surface: bg(0.915, 0.26),
    surface_hover: bg(0.88, 0.24), surface_active: bg(0.845, 0.22), outline: bg(0.8, 0.2),
    text: ink(0.12, 0.25), secondary: ink(0.36, 0.2), dim: ink(0.5, 0.15),
    accent, accent_hover: accentHover, on_accent: inkOn(accent),
    danger: hslToHex({ h: 355 / 360, s: 0.66, l: 0.46 }), warning: hslToHex({ h: 35 / 360, s: 0.9, l: 0.36 }),
    overlay: bg(0.99, 0.3), shadow: '#00000032', tint: `${accent}14`,
  };
  return fixAllContrast({ base: dark ? 'dark' : 'light', colors });
}

/** Which keys each Adjust scope changes. */
export const ADJUST_SCOPES = {
  all: { label: 'All colours', keys: THEME_KEYS },
  backgrounds: { label: 'Backgrounds', keys: ['window', 'panel', 'surface', 'surface_hover', 'surface_active', 'outline', 'overlay'] },
  text: { label: 'Text', keys: ['text', 'secondary', 'dim'] },
  accent: { label: 'Accent', keys: ['accent', 'accent_hover', 'tint'] },
};

/**
 * Shift colours: hue in degrees (-180..180), saturation and lightness in
 * percent (-100..100, scaled towards 0 or 1). Alpha is kept. Shadow is only
 * changed when it is in the scope and the scope is not 'all'.
 */
export function adjustPalette(theme, { hue = 0, saturation = 0, lightness = 0, scope = 'all' } = {}) {
  const keys = (ADJUST_SCOPES[scope] || ADJUST_SCOPES.all).keys;
  const colors = { ...theme.colors };
  for (const key of keys) {
    if (key === 'shadow') continue;
    const v = colors[key];
    if (!isHex(v)) continue;
    const c = hsl(v);
    const s = saturation >= 0 ? c.s + (1 - c.s) * (saturation / 100) : c.s * (1 + saturation / 100);
    const l = lightness >= 0 ? c.l + (1 - c.l) * (lightness / 100) : c.l * (1 + lightness / 100);
    colors[key] = hslToHex({ h: wrap(c.h + hue / 360), s: clamp(s), l: clamp(l) }) + alphaOf(v);
  }
  return { base: theme.base, colors };
}

/**
 * For each text colour below target, the nearest colour that passes on every
 * background it is checked against: Map of key -> hex.
 */
export function contrastFixes(palette) {
  const report = contrastReport(palette);
  const fixes = new Map();
  for (const key of new Set(report.filter((r) => !r.pass).map((r) => r.fg))) {
    const pairs = report.filter((r) => r.fg === key && r.ratio !== null);
    const passesAll = (hex) => pairs.every((r) => contrastRatio(hex, palette[r.bg]) >= r.min);
    let hex = palette[key];
    // Each step moves the colour away from the background it fails on; a few
    // rounds settle it when the backgrounds are all on one side.
    for (let round = 0; round < 4 && !passesAll(hex); round += 1) {
      for (const r of pairs) {
        if (contrastRatio(hex, palette[r.bg]) >= r.min) continue;
        hex = suggestContrast(hex, palette[r.bg], r.min) || hex;
      }
    }
    if (passesAll(hex)) fixes.set(key, hex);
  }
  return fixes;
}

/** The theme with every fixable low-contrast colour fixed. */
export function fixAllContrast(theme) {
  const palette = resolvePalette(theme);
  for (const [key, hex] of contrastFixes(palette)) palette[key] = hex;
  return { base: theme.base, colors: palette };
}

/** A random theme on the given base. `rand` is for tests. */
export function randomPalette(base = 'dark', rand = Math.random) {
  const pick = (list) => list[Math.floor(rand() * list.length) % list.length];
  const seed = hslToHex({ h: rand(), s: 0.45 + rand() * 0.5, l: 0.45 + rand() * 0.2 });
  const harmony = pick(Object.keys(HARMONIES));
  const intensity = pick(Object.keys(INTENSITIES));
  return { seed, harmony, intensity, theme: generatePalette({ seed, base, harmony, intensity }) };
}

/* ---------------- share links ---------------- */

const toB64 = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

/** Pack a theme and its name into a short string for a link (#t=...). */
export function encodeShare(theme, name = '') {
  const palette = resolvePalette(theme);
  return toB64(JSON.stringify({ n: String(name).slice(0, 48), b: theme.base === 'light' ? 'l' : 'd', c: THEME_KEYS.map((k) => palette[k].slice(1)) }));
}

/** Unpack a share string: { theme, name }, or null when it is not one. */
export function decodeShare(text) {
  try {
    const data = JSON.parse(fromB64(String(text)));
    if (!data || !Array.isArray(data.c) || data.c.length !== THEME_KEYS.length) return null;
    const colors = {};
    THEME_KEYS.forEach((k, i) => { colors[k] = `#${String(data.c[i]).toLowerCase()}`; });
    if (!THEME_KEYS.every((k) => isHex(colors[k]))) return null;
    if (parseHex(colors.overlay).a < 1) return null;
    return { theme: { base: data.b === 'l' ? 'light' : 'dark', colors }, name: typeof data.n === 'string' ? data.n.slice(0, 48) : '' };
  } catch {
    return null;
  }
}

export { CONTRAST_PAIRS, DEFAULTS };
