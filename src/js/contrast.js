// Contrast panel: one tile per colour pair the checks look at, with a text
// sample in the real colours, the ratio and whether it reaches the target.
// Used by the editor (with a one-click fix), the upload page and the review
// queue. Text is set with textContent.

import { contrastReport } from './theme-format.js';
import { contrastFixes } from './palette-tools.js';

/**
 * Fill `el` with the contrast tiles for a full palette. With `onFix`, a
 * failing pair gets a button that calls onFix(key, hex) with the nearest
 * colour that passes. Returns the number of pairs below target.
 */
export function renderContrast(el, palette, { onFix = null, compact = false } = {}) {
  const report = contrastReport(palette);
  // One fix per colour, on its first low pair, that passes all of that colour's pairs.
  const fixes = new Map();
  if (onFix) {
    for (const [key, hex] of contrastFixes(palette)) fixes.set(key, { hex, at: report.find((r) => r.fg === key && !r.pass) });
  }
  const tiles = report.map((r) => tile(r, palette, onFix, fixes.get(r.fg), compact));
  el.replaceChildren(...tiles);
  return report.filter((r) => !r.pass).length;
}

function tile(r, palette, onFix, fix, compact) {
  const li = document.createElement('li');
  const state = r.ratio === null ? 'skip' : r.pass ? 'pass' : 'low';
  li.className = `contrast-tile is-${state}`;
  if (compact) li.title = `${r.label}: ${r.fg} on ${r.bg}`;

  const sample = document.createElement('span');
  sample.className = 'contrast-sample';
  sample.setAttribute('aria-hidden', 'true');
  sample.style.background = palette[r.bg];
  sample.style.color = palette[r.fg];
  sample.textContent = 'Aa';

  const body = document.createElement('span');
  body.className = 'contrast-body';
  const label = document.createElement('span');
  label.className = 'contrast-label';
  label.textContent = r.label;
  const keys = document.createElement('span');
  keys.className = 'contrast-keys';
  keys.textContent = `${r.fg} on ${r.bg}`;
  const result = document.createElement('span');
  result.className = 'contrast-result';
  const ratio = document.createElement('strong');
  ratio.textContent = r.ratio === null ? 'Not checked' : `${r.ratio.toFixed(1)}:1`;
  const verdict = document.createElement('span');
  verdict.className = 'contrast-verdict';
  verdict.textContent = state === 'skip' ? 'see-through colour' : state === 'pass' ? `passes ${r.min}:1` : `aim for ${r.min}:1`;
  result.append(ratio, ' ', verdict);
  body.append(label, keys, result);
  li.append(sample, body);

  if (state === 'low' && onFix && fix && fix.at === r) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'text-btn contrast-fix';
    const chip = document.createElement('i');
    chip.style.background = fix.hex;
    chip.setAttribute('aria-hidden', 'true');
    btn.append(chip, compact ? 'Fix' : `Use ${fix.hex} for ${r.fg}`);
    if (compact) btn.setAttribute('aria-label', `Use ${fix.hex} for ${r.fg}`);
    btn.title = `Use ${fix.hex} for ${r.fg}`;
    btn.addEventListener('click', () => onFix(r.fg, fix.hex));
    li.appendChild(btn);
  }
  return li;
}
