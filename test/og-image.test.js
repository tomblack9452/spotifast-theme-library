// Link preview images: valid PNGs of the right size, drawn from the palette.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { OG_HEIGHT, OG_WIDTH, encodePNG, siteImage, themeImage } from '../scripts/lib/og-image.js';
import { DEFAULTS } from '../src/js/theme-format.js';
import { cardHTML, themeHref } from '../src/js/cards.js';

/** Width, height and the RGB pixels of a PNG written by encodePNG. */
function decode(png) {
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let at = 8;
  let width = 0;
  let height = 0;
  const idat = [];
  while (at < png.length) {
    const len = png.readUInt32BE(at);
    const type = png.subarray(at + 4, at + 8).toString('ascii');
    const data = png.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); }
    if (type === 'IDAT') idat.push(data);
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const pixel = (x, y) => {
    const i = y * (width * 3 + 1) + 1 + x * 3;
    return `#${[raw[i], raw[i + 1], raw[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  };
  return { width, height, pixel };
}

test('og images: PNG encoder round-trips pixels', () => {
  const px = Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]);
  const img = decode(encodePNG(2, 2, px));
  assert.equal(img.width, 2);
  assert.equal(img.pixel(0, 0), '#ff0000');
  assert.equal(img.pixel(1, 1), '#ffffff');
});

test('og images: a theme image uses its window and panel colours', () => {
  const palette = { ...DEFAULTS.dark, window: '#102030', panel: '#405060' };
  const img = decode(themeImage(palette));
  assert.equal(img.width, OG_WIDTH);
  assert.equal(img.height, OG_HEIGHT);
  assert.equal(img.pixel(5, 5), '#102030', 'window in the corner');
  assert.equal(img.pixel(150, 120), '#405060', 'sidebar panel');
  const site = decode(siteImage([palette, palette]));
  assert.equal(site.width, OG_WIDTH);
});

test('cards: built-in themes link to their own page; uploads to theme.html', () => {
  const t = { slug: 'neon', name: 'Neon', base: 'dark', palette: DEFAULTS.dark, file: 'themes/neon.json', source: 'repo', tags: ['neon', 'retro'] };
  assert.equal(themeHref(t), 't/neon/');
  assert.equal(themeHref({ ...t, source: 'upload' }, '../'), '../theme.html?theme=neon');
  const html = cardHTML(t);
  assert.match(html, /href="t\/neon\/"/);
  assert.match(html, /data-tags="neon retro"/);
});
