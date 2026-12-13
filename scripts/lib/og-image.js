// Link preview images (Open Graph, 1200x630 PNG) for the theme pages, drawn
// from each theme's palette: a simplified Spotifast window in the theme's
// colours. No text and no image libraries: shapes are rasterised here and
// written as a PNG with node:zlib.

import { deflateSync } from 'node:zlib';
import { parseHex } from '../../src/js/theme-format.js';

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

/* ---------- PNG ---------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** Encode an RGB canvas (Buffer, 3 bytes a pixel) as PNG. */
export function encodePNG(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0; // filter: none
    rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- drawing ---------- */

class Canvas {
  constructor(width, height) {
    this.w = width;
    this.h = height;
    this.px = Buffer.alloc(width * height * 3);
  }

  /** Blend colour {r,g,b,a} into one pixel with extra coverage (0..1). */
  blend(x, y, c, cover = 1) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const a = c.a * cover;
    if (a <= 0) return;
    const i = (y * this.w + x) * 3;
    this.px[i] = Math.round(this.px[i] * (1 - a) + c.r * a);
    this.px[i + 1] = Math.round(this.px[i + 1] * (1 - a) + c.g * a);
    this.px[i + 2] = Math.round(this.px[i + 2] * (1 - a) + c.b * a);
  }

  /** Rounded rectangle with anti-aliased corners. */
  rect(x, y, w, h, c, r = 0) {
    r = Math.min(r, w / 2, h / 2);
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.ceil(x + w);
    const y1 = Math.ceil(y + h);
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const cx = px + 0.5;
        const cy = py + 0.5;
        // Distance outside the rounded shape: <= 0 inside.
        const dx = Math.max(x + r - cx, cx - (x + w - r), 0);
        const dy = Math.max(y + r - cy, cy - (y + h - r), 0);
        const edgeX = Math.min(cx - x, x + w - cx);
        const edgeY = Math.min(cy - y, y + h - cy);
        let cover;
        if (dx > 0 && dy > 0) cover = Math.min(1, Math.max(0, r - Math.hypot(dx, dy) + 0.5));
        else cover = Math.min(1, Math.max(0, Math.min(edgeX, edgeY) + 0.5));
        if (cover > 0) this.blend(px, py, c, cover);
      }
    }
  }

  circle(cx, cy, r, c) {
    this.rect(cx - r, cy - r, r * 2, r * 2, c, r);
  }

  /**
   * Vertical fade of colour c from full strength at y to none at y + h,
   * following top corners of radius r.
   */
  fade(x, y, w, h, c, r = 0) {
    for (let py = Math.floor(y); py < y + h; py++) {
      const t = 1 - (py - y) / h;
      const dy = py + 0.5 - y;
      const inset = dy < r ? r - Math.sqrt(r * r - (r - dy) ** 2) : 0;
      for (let px = Math.ceil(x + inset); px < x + w - inset; px++) this.blend(px, py, c, t);
    }
  }
}

const rgba = (hex) => parseHex(hex);
const withAlpha = (c, a) => ({ ...c, a });

/**
 * Draw a Spotifast-like window in `palette` onto `cv`, inside the box at
 * (ox, oy) scaled by `s` (1 fills 1200x630).
 */
function drawTheme(cv, palette, ox = 0, oy = 0, s = 1) {
  const P = Object.fromEntries(Object.entries(palette).map(([k, v]) => [k, rgba(v)]));
  const X = (v) => ox + v * s;
  const Y = (v) => oy + v * s;
  const S = (v) => v * s;
  const box = (x, y, w, h, c, r = 0) => cv.rect(X(x), Y(y), S(w), S(h), c, S(r));
  const line = (x, y, w, c, h = 12) => box(x, y, w, h, c, h / 2);

  box(0, 0, 1200, 630, { ...P.window, a: 1 }, s < 1 ? 28 : 0);

  // Sidebar
  box(28, 28, 270, 494, P.panel, 18);
  line(56, 60, 92, P.text, 14);
  line(56, 92, 74, P.secondary, 14);
  box(46, 128, 234, 1, P.outline);
  line(56, 150, 84, P.text, 14);
  for (let i = 0; i < 5; i++) {
    const y = 186 + i * 64;
    const art = [P.accent, P.accent_hover, P.warning, P.danger, P.secondary][i];
    box(56, y, 46, 46, withAlpha(art, 1), 8);
    line(116, y + 8, 120 - i * 8, P.text);
    line(116, y + 28, 80, P.dim, 10);
  }

  // Main panel, with the header tint fading down from the top
  box(312, 28, 860, 494, P.panel, 18);
  if (P.tint.a > 0) cv.fade(X(312), Y(28), S(860), S(220), P.tint, S(18));
  line(344, 62, 260, P.text, 22);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const x = 344 + col * 272;
      const y = 108 + row * 72;
      box(x, y, 256, 58, P.surface, 8);
      const art = [P.accent, P.accent_hover, P.warning, P.danger, P.secondary, P.on_accent][row * 3 + col];
      box(x, y, 58, 58, withAlpha(art, 1), 8);
      line(x + 74, y + 23, 110 - col * 14, P.text);
    }
  }
  line(344, 268, 150, P.text, 16);
  for (let i = 0; i < 5; i++) {
    const x = 344 + i * 162;
    const cardFill = i === 1 ? P.surface_hover : P.surface;
    box(x, 300, 148, 200, cardFill, 10);
    const art = [P.accent, P.accent_hover, P.warning, P.danger, P.secondary][i];
    box(x + 12, 312, 124, 124, withAlpha(art, 1), 8);
    if (i === 1) cv.circle(X(x + 112), Y(412), S(18), P.accent); // play button on hover
    line(x + 12, 450, 96, P.text, 10);
    line(x + 12, 470, 112, P.dim, 8);
  }

  // Player bar
  box(28, 536, 1144, 66, P.panel, 18);
  box(44, 547, 44, 44, withAlpha(P.accent, 1), 8);
  line(100, 556, 120, P.text, 10);
  line(100, 574, 84, P.secondary, 8);
  cv.circle(X(600), Y(560), S(16), P.text);
  box(593, 552, 5, 16, P.panel, 1);
  box(602, 552, 5, 16, P.panel, 1);
  line(440, 586, 320, P.outline, 6);
  line(440, 586, 190, P.accent, 6);
  line(1010, 566, 120, P.outline, 6);
  line(1010, 566, 80, P.secondary, 6);

  // A menu, to show the overlay and its shadow
  if (s >= 0.5) {
    cv.rect(X(912) + S(8), Y(316) + S(12), S(214), S(150), withAlpha(P.shadow, Math.min(1, P.shadow.a * 0.9)), S(12));
    box(912, 316, 214, 150, { ...P.overlay, a: 1 }, 12);
    for (let i = 0; i < 4; i++) {
      if (i === 1) box(920, 324 + i * 34, 198, 30, P.surface_hover, 6);
      line(936, 334 + i * 34, 110 - i * 12, i === 3 ? P.danger : P.text, 10);
    }
  }
}

/** PNG link preview for one theme. */
export function themeImage(palette) {
  const cv = new Canvas(OG_WIDTH, OG_HEIGHT);
  drawTheme(cv, palette);
  return encodePNG(OG_WIDTH, OG_HEIGHT, cv.px);
}

/** PNG link preview for the site: up to six themes in a 3 x 2 grid. */
export function siteImage(palettes, background = '#0b0b0c') {
  const cv = new Canvas(OG_WIDTH, OG_HEIGHT);
  cv.rect(0, 0, OG_WIDTH, OG_HEIGHT, rgba(background));
  const gap = 24;
  const w = (OG_WIDTH - gap * 4) / 3;
  const s = w / OG_WIDTH;
  const h = OG_HEIGHT * s;
  const top = (OG_HEIGHT - (h * 2 + gap)) / 2;
  palettes.slice(0, 6).forEach((p, i) => {
    const x = gap + (i % 3) * (w + gap);
    const y = top + Math.floor(i / 3) * (h + gap);
    drawTheme(cv, p, x, y, s);
  });
  return encodePNG(OG_WIDTH, OG_HEIGHT, cv.px);
}
