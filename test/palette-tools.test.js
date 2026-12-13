import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HARMONIES, INTENSITIES, adjustPalette, contrastFixes, decodeShare, encodeShare, fixAllContrast, generatePalette, randomPalette,
} from '../src/js/palette-tools.js';
import { THEME_KEYS, contrastReport, parseHex, resolvePalette, validateThemeObject } from '../src/js/theme-format.js';

const valid = (theme) => {
  const r = validateThemeObject(theme);
  assert.ok(r.ok, JSON.stringify(r.errors));
  return r;
};

test('generatePalette makes valid, readable themes for every option', () => {
  for (const base of ['dark', 'light']) {
    for (const harmony of Object.keys(HARMONIES)) {
      for (const intensity of Object.keys(INTENSITIES)) {
        for (const seed of ['#1ed760', '#ff00aa', '#3355ff', '#ffcc00', '#808080', '#000000', '#ffffff']) {
          const t = generatePalette({ seed, base, harmony, intensity });
          assert.equal(t.base, base);
          assert.deepEqual(Object.keys(t.colors).sort(), [...THEME_KEYS].sort());
          const r = valid(t);
          assert.equal(r.warnings.length, 0, `${seed} ${base} ${harmony} ${intensity}: ${JSON.stringify(r.warnings)}`);
          assert.equal(parseHex(t.colors.overlay).a, 1);
        }
      }
    }
  }
});

test('generatePalette keeps the seed hue as the accent and grey stays grey', () => {
  const t = generatePalette({ seed: '#ff0000', base: 'dark' });
  const { r, g, b } = parseHex(t.colors.accent);
  assert.ok(r > g && r > b);
  const grey = generatePalette({ seed: '#777777', base: 'dark' });
  const w = parseHex(grey.colors.window);
  assert.ok(Math.abs(w.r - w.b) <= 1 && Math.abs(w.r - w.g) <= 1);
});

test('adjustPalette shifts only the chosen colours and keeps alpha', () => {
  const start = resolvePalette({ base: 'dark', colors: {} });
  const theme = { base: 'dark', colors: start };
  assert.deepEqual(adjustPalette(theme, {}).colors, Object.fromEntries(Object.entries(start).map(([k, v]) => [k, k === 'shadow' ? v : adjustPalette({ base: 'dark', colors: { [k]: v } }, { scope: 'all' }).colors[k]])));
  const lighter = adjustPalette(theme, { lightness: 50, scope: 'backgrounds' });
  assert.ok(parseHex(lighter.colors.window).r > parseHex(start.window).r);
  assert.equal(lighter.colors.accent, start.accent);
  const hue = adjustPalette({ base: 'dark', colors: { ...start, tint: '#ff000080' } }, { hue: 120, scope: 'accent' });
  assert.match(hue.colors.tint, /80$/);
  assert.ok(parseHex(hue.colors.tint).g > parseHex(hue.colors.tint).r);
  assert.equal(adjustPalette(theme, { lightness: -100 }).colors.window, '#000000');
  assert.equal(adjustPalette(theme, { saturation: -100, scope: 'accent' }).colors.accent.slice(1, 3), adjustPalette(theme, { saturation: -100, scope: 'accent' }).colors.accent.slice(3, 5));
  valid(adjustPalette(theme, { hue: 90, saturation: 40, lightness: 10 }));
});

test('fixAllContrast clears every contrast warning it can', () => {
  const bad = { base: 'dark', colors: { text: '#333333', secondary: '#222222', on_accent: '#1ed760' } };
  assert.ok(contrastFixes(resolvePalette(bad)).size === 3);
  const fixed = fixAllContrast(bad);
  assert.ok(contrastReport(fixed.colors).every((r) => r.pass));
  assert.equal(fixed.colors.window, resolvePalette(bad).window, 'backgrounds are left alone');
});

test('randomPalette is valid and uses the given base', () => {
  let n = 0;
  const rand = () => { n = (n * 9301 + 49297) % 233280; return n / 233280; };
  for (let i = 0; i < 20; i += 1) {
    const r = randomPalette(i % 2 ? 'light' : 'dark', rand);
    assert.equal(r.theme.base, i % 2 ? 'light' : 'dark');
    valid(r.theme);
  }
});

test('share links round-trip and refuse anything else', () => {
  const theme = generatePalette({ seed: '#ff00aa', base: 'light' });
  theme.colors.tint = '#ff00aa20';
  const code = encodeShare(theme, 'Pink “Fizz” ✨');
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  const back = decodeShare(code);
  assert.deepEqual(back.theme, { base: 'light', colors: resolvePalette(theme) });
  assert.equal(back.name, 'Pink “Fizz” ✨');
  for (const junk of ['', 'abc', '!!!', encodeShare(theme).slice(0, 20)]) assert.equal(decodeShare(junk), null);
  const solid = JSON.parse(Buffer.from(code.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
  solid.c[THEME_KEYS.indexOf('overlay')] = 'ffffff80';
  assert.equal(decodeShare(Buffer.from(JSON.stringify(solid)).toString('base64url')), null, 'see-through overlay refused');
});
