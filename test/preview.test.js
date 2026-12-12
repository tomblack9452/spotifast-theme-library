import { test } from 'node:test';
import assert from 'node:assert/strict';
import { art, cssVars, miniMarkup, resolvePalette } from '../src/js/preview.js';
import { THEME_KEYS } from '../src/js/theme-format.js';

test('preview module imports without a DOM (build can use it)', () => {
  assert.equal(typeof globalThis.document, 'undefined');
  assert.match(miniMarkup(), /^<div class="mini" aria-hidden="true">/);
});

test('cssVars maps all 17 keys one-to-one', () => {
  const p = resolvePalette({ base: 'dark', colors: { surface_hover: '#123456' } });
  const vars = cssVars(p).split(';');
  assert.equal(vars.length, THEME_KEYS.length);
  assert.ok(vars.includes('--surface-hover:#123456'));
  assert.ok(vars.includes('--on-accent:#0a140e'));
});

test('artwork is deterministic', () => {
  assert.equal(art(7), art(7));
  assert.notEqual(art(7), art(8));
  assert.match(art(1), /^url\("data:image\/svg\+xml,/);
});
