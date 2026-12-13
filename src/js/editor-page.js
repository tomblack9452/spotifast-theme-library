// Theme editor: all 17 colours in a compact panel next to a live preview,
// with tools to generate a theme from one colour, adjust many colours at
// once, pick a random theme, fix contrast, import a file and share a link.
// Undo and redo cover every colour change. Output: download the file, copy
// it, or hand it to the upload page.
//
// Starts from (in order): a theme handed over by the upload page, a share
// link (#t=...), ?from=<slug> (any built-in theme or approved upload), the
// work saved in this browser, or the dark defaults. Work is saved to
// localStorage as it changes. All text from themes is set with textContent.

import { showInstallHint } from './download-hint.js';
import { initHeader, readManifest } from './site.js';
import { createPreview } from './preview.js';
import {
  DEFAULTS, THEME_KEYS, isHex, parseHex, resolvePalette, serializeTheme, slugify, validateName, validateThemeBytes,
  validateThemeObject,
} from './theme-format.js';
import { loadApprovedThemes } from './library.js';
import { saveDraft, takeDraft } from './editor-draft.js';
import { foldContrast, renderChecks } from './checks.js';
import { renderContrast } from './contrast.js';
import {
  ADJUST_SCOPES, HARMONIES, INTENSITIES, adjustPalette, contrastFixes, decodeShare, encodeShare, fixAllContrast,
  generatePalette, randomPalette,
} from './palette-tools.js';

initHeader();

const $ = (id) => document.getElementById(id);
const SAVE_KEY = 'sf-editor';
const builtIn = readManifest();

/** The colours, grouped as Spotifast uses them: key, label, what it colours. */
const GROUPS = [
  ['Backgrounds', [
    ['window', 'Window', 'The outermost background, behind everything else.'],
    ['panel', 'Panels', 'The sidebar, the main page and the player bar.'],
    ['surface', 'Surfaces', 'Cards, tiles, buttons and fields.'],
    ['surface_hover', 'Hover', 'A surface under the pointer.'],
    ['surface_active', 'Selected', 'A surface that is pressed or selected.'],
    ['outline', 'Outlines', 'Borders and dividers.'],
  ]],
  ['Text', [
    ['text', 'Text', 'Titles and most of the words.'],
    ['secondary', 'Secondary', 'Artists, captions and labels.'],
    ['dim', 'Dim', 'Times, counts and hints.'],
  ]],
  ['Accent', [
    ['accent', 'Accent', 'Progress, active items and highlights.'],
    ['accent_hover', 'Accent hover', 'The accent under the pointer.'],
    ['on_accent', 'On accent', 'Text and icons drawn on the accent.'],
  ]],
  ['Alerts', [
    ['danger', 'Danger', 'Errors and actions that remove things.'],
    ['warning', 'Warning', 'Cautions and notices.'],
  ]],
  ['Menus and effects', [
    ['overlay', 'Menus', 'Menus, tooltips and dialogs. Must be solid.'],
    ['shadow', 'Shadow', 'Under menus and popups. Its opacity is the strength.'],
    ['tint', 'Header tint', 'The colour page headers fade from when album art does not tint them. Its opacity is the strength; 0 turns it off.'],
  ]],
];
// Keys whose alpha has a slider. Any other key may still be given #RRGGBBAA
// in its text field (except overlay, which must be solid).
const ALPHA_KEYS = ['shadow', 'tint'];

let state = { base: 'dark', colors: { ...DEFAULTS.dark } };
let name = '';
let update = null; // an upload being updated, when the upload page sent us here
let preview = null;
const rows = new Map(); // key -> { picker, hex, alpha, reset, lock, row }
const locked = new Set(); // keys that Random, Generate, Adjust and Fix contrast leave alone

const HISTORY_MAX = 100;
const past = [];
let at = -1;
let previewing = false; // a tool is showing a preview that is not kept yet
let frame = 0;
let commitTimer = 0;
const startOptions = new Map(); // option value -> theme entry

function init() {
  $('editor').hidden = false;
  buildControls();
  preview = createPreview($('d-wrap'), { palette: resolvePalette(state), base: state.base, label: 'Live preview of your theme' });

  const draft = takeDraft();
  const shared = location.hash.startsWith('#t=') ? decodeShare(location.hash.slice(3)) : null;
  const from = new URLSearchParams(location.search).get('from');
  if (draft) {
    load(draft.theme, draft.name);
    update = draft.update;
    if (update) $('ed-upload').textContent = 'Back to your update';
    say('Opened your theme from the upload page.', 'ok');
  } else if (shared) {
    load(shared.theme, shared.name);
    say(`Opened ${shared.name ? `“${shared.name}”` : 'a theme'} from a shared link. Change anything you like.`, 'ok');
  } else if (from) {
    const t = builtIn.find((x) => x.slug === from);
    if (t) startFrom(t);
    else {
      render();
      loadApprovedThemes(builtIn.map((x) => x.slug)).then((list) => {
        const u = list.find((x) => x.slug === from);
        if (u) startFrom(u);
        else say(`There is no theme called “${from}”, so you are starting from the dark defaults.`, 'error');
      });
    }
  } else if (!restore()) {
    render();
  }
  if (location.hash.startsWith('#t=')) {
    if (!shared) say('That share link is not a valid theme, so it was not opened.', 'error');
    history.replaceState(null, '', location.pathname + location.search);
  }
  commit();
  fillStartList();

  $('ed-name').addEventListener('input', () => { name = $('ed-name').value; save(); });
  for (const b of document.querySelectorAll('[data-base]')) {
    b.addEventListener('click', () => {
      if (state.base === b.dataset.base) return;
      state.base = b.dataset.base;
      render();
      save();
      commit();
    });
  }
  $('ed-start').addEventListener('change', onStart);
  $('ed-download').addEventListener('click', download);
  $('ed-copy').addEventListener('click', copy);
  $('ed-share').addEventListener('click', share);
  $('ed-upload').addEventListener('click', toUpload);
  $('ed-undo').addEventListener('click', undo);
  $('ed-redo').addEventListener('click', redo);
  $('ed-random').addEventListener('click', random);
  $('ed-fix').addEventListener('click', fixAll);
  $('ed-reset').addEventListener('click', () => {
    if (!window.confirm('Start over from the dark defaults? Your colours and name will be cleared.')) return;
    for (const k of [...locked]) toggleLock(k, false);
    load({ base: 'dark', colors: {} }, '');
    update = null;
    $('ed-upload').textContent = 'Upload to the library';
    say('Started over. Undo brings your colours back.');
  });
  document.addEventListener('keydown', onKey);
  setupGenerate();
  setupAdjust();
  setupImport();
}

/* ---------------- colour controls ---------------- */

function buildControls() {
  const groups = GROUPS.map(([title, keys]) => {
    const fs = document.createElement('fieldset');
    fs.className = 'ed-group';
    const legend = document.createElement('legend');
    legend.textContent = title;
    const grid = document.createElement('div');
    grid.className = 'ed-grid';
    for (const [key, label, hint] of keys) grid.appendChild(colourTile(key, label, hint));
    fs.append(legend, grid);
    return fs;
  });
  $('ed-groups').replaceChildren(...groups);
}

function colourTile(key, label, hint) {
  const row = document.createElement('div');
  row.className = 'ed-swatch';
  row.dataset.key = key;
  row.title = `${label} (${key}): ${hint}`;

  const picker = document.createElement('input');
  picker.type = 'color';
  picker.className = 'ed-picker';
  picker.id = `ed-${key}`;
  picker.setAttribute('aria-describedby', `ed-${key}-hint`);

  const meta = document.createElement('div');
  meta.className = 'ed-meta';
  const lab = document.createElement('label');
  lab.htmlFor = picker.id;
  lab.textContent = label;
  const h = document.createElement('span');
  h.className = 'sr-only';
  h.id = `ed-${key}-hint`;
  h.textContent = `${key}. ${hint}`;
  const hex = document.createElement('input');
  hex.type = 'text';
  hex.className = 'ed-hex';
  hex.spellcheck = false;
  hex.autocomplete = 'off';
  hex.maxLength = 9;
  hex.setAttribute('aria-label', `${label} hex value`);
  meta.append(lab, h, hex);

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'ed-reset-key';
  reset.textContent = '↺';
  reset.title = 'Back to the base colour';
  reset.setAttribute('aria-label', `Reset ${label} to the base colour`);

  const lock = document.createElement('button');
  lock.type = 'button';
  lock.className = 'ed-lock';
  lock.setAttribute('aria-pressed', 'false');
  lock.setAttribute('aria-label', `Lock ${label}`);
  lock.title = 'Lock: Random, Generate, Adjust and Fix contrast leave it alone';
  lock.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path class="shackle" d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>';
  lock.addEventListener('click', () => { toggleLock(key); save(); });

  row.append(picker, meta, reset, lock);

  let alpha = null;
  if (ALPHA_KEYS.includes(key)) {
    alpha = document.createElement('input');
    alpha.type = 'range';
    alpha.min = '0';
    alpha.max = '100';
    alpha.className = 'ed-alpha';
    alpha.setAttribute('aria-label', `${label} strength (opacity)`);
    row.appendChild(alpha);
    row.classList.add('has-alpha');
  }

  picker.addEventListener('input', () => set(key, picker.value + currentAlpha(key), { from: 'picker' }));
  hex.addEventListener('input', () => {
    let v = hex.value.trim();
    if (v && v[0] !== '#') v = `#${v}`;
    const ok = isHex(v) && !(key === 'overlay' && parseHex(v).a < 1);
    hex.setAttribute('aria-invalid', String(!ok));
    if (ok) set(key, v.toLowerCase(), { from: 'hex' });
  });
  hex.addEventListener('blur', () => { hex.value = state.colors[key]; hex.removeAttribute('aria-invalid'); });
  if (alpha) {
    alpha.addEventListener('input', () => {
      const a = Math.round((Number(alpha.value) / 100) * 255).toString(16).padStart(2, '0');
      set(key, state.colors[key].slice(0, 7) + a, { from: 'alpha' });
    });
  }
  reset.addEventListener('click', () => set(key, DEFAULTS[state.base][key], {}));

  rows.set(key, { picker, hex, alpha, reset, lock, row });
  return row;
}

/** Lock or unlock one colour (force: true/false to set it). */
function toggleLock(key, force) {
  const on = force ?? !locked.has(key);
  if (on) locked.add(key); else locked.delete(key);
  const r = rows.get(key);
  r.lock.setAttribute('aria-pressed', String(on));
  r.row.classList.toggle('is-locked', on);
}

/** A tool's result with the locked colours kept as they are now. */
function withLocks(t) {
  if (!locked.size) return t;
  const colors = { ...t.colors };
  for (const k of locked) colors[k] = state.colors[k];
  return { ...t, colors };
}

/** The alpha suffix of a key's colour ('' when opaque). */
const currentAlpha = (key) => (state.colors[key].length === 9 ? state.colors[key].slice(7) : '');

function set(key, value, { from }) {
  state.colors[key] = value;
  paintRow(key, from);
  schedule();
}

function paintRow(key, from) {
  const r = rows.get(key);
  const v = state.colors[key];
  if (from !== 'picker') r.picker.value = v.slice(0, 7);
  if (from !== 'hex') { r.hex.value = v; r.hex.removeAttribute('aria-invalid'); }
  if (r.alpha && from !== 'alpha') r.alpha.value = String(Math.round(parseHex(v).a * 100));
  r.reset.hidden = v.toLowerCase() === DEFAULTS[state.base][key];
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; refresh(); save(); });
  // A drag or typing run becomes one undo step.
  clearTimeout(commitTimer);
  if (!previewing) commitTimer = setTimeout(commit, 400);
}

/* ---------------- state ---------------- */

/** Load a theme ({ base, colors }) as one undo step; missing keys take the base's defaults. */
function load(theme, newName) {
  setTheme(theme);
  if (newName !== undefined) name = newName || '';
  $('ed-name').value = name;
  save();
  commit();
}

/** Show a theme without touching the name or the history. */
function setTheme(t) {
  state = { base: t.base === 'light' ? 'light' : 'dark', colors: { ...resolvePalette(t) } };
  render();
  save();
}

function render() {
  $('ed-name').value = name;
  for (const b of document.querySelectorAll('[data-base]')) b.setAttribute('aria-pressed', String(b.dataset.base === state.base));
  for (const key of THEME_KEYS) paintRow(key, null);
  refresh();
}

/** Preview and checks for the current colours. */
function refresh() {
  const palette = resolvePalette(state);
  preview.setPalette(palette, state.base);
  const low = renderContrast($('ed-contrast'), palette, { onFix: fixOne, compact: true });
  $('ed-contrast-title').textContent = low ? `Contrast: ${low} below target` : 'Contrast: all pass';
  $('ed-fix').disabled = contrastFixes(palette).size === 0;
  const check = validateThemeObject(theme());
  renderChecks($('ed-check-list'), { ...check, warnings: foldContrast(check.warnings) }, { okText: 'Valid theme file.' });
  for (const b of ['ed-download', 'ed-copy', 'ed-upload', 'ed-share']) $(b).disabled = !check.ok;
}

/** The theme file object: every colour is written out, so it looks the same everywhere. */
const theme = () => ({ base: state.base, colors: { ...state.colors } });

function save() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ theme: theme(), name, locked: [...locked], at: Date.now() }));
  } catch { /* private mode: not kept */ }
}

/** Work saved in this browser; true when there was some. */
function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    const check = saved && validateThemeObject(saved.theme);
    if (!check || !check.ok) return false;
    load(check.theme, typeof saved.name === 'string' ? saved.name.slice(0, 48) : '');
    if (Array.isArray(saved.locked)) for (const k of saved.locked) if (rows.has(k)) toggleLock(k, true);
    return true;
  } catch {
    return false;
  }
}

/* ---------------- undo and redo ---------------- */

const snapshot = () => JSON.stringify({ base: state.base, colors: state.colors });

function commit() {
  clearTimeout(commitTimer);
  const s = snapshot();
  if (past[at] === s) return;
  past.splice(at + 1);
  past.push(s);
  if (past.length > HISTORY_MAX) past.shift();
  at = past.length - 1;
  paintHistory();
}

function restoreSnapshot(s) {
  setTheme(JSON.parse(s));
  paintHistory();
}

function undo() {
  commit(); // anything still waiting to be recorded
  if (at <= 0) return;
  at -= 1;
  restoreSnapshot(past[at]);
  say('Undone.');
}

function redo() {
  if (at >= past.length - 1) return;
  at += 1;
  restoreSnapshot(past[at]);
  say('Redone.');
}

function paintHistory() {
  $('ed-undo').disabled = at <= 0;
  $('ed-redo').disabled = at >= past.length - 1;
}

function onKey(e) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const t = e.target;
  // Text fields keep their own undo.
  if (t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && /^(text|search|email|url)$/.test(t.type)))) return;
  const k = e.key.toLowerCase();
  if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); } else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
}

/* ---------------- tools ---------------- */

function random() {
  const r = randomPalette(state.base);
  setTheme(withLocks(r.theme));
  commit();
  say(`Random ${INTENSITIES[r.intensity].toLowerCase()} theme from ${r.seed} (${HARMONIES[r.harmony].toLowerCase()} background hue). Press again for another, or Undo.`, 'ok');
}

function fixAll() {
  const all = contrastFixes(resolvePalette(state));
  if (!all.size) { say('All text already reaches its contrast target.'); return; }
  const fixes = new Map([...all].filter(([k]) => !locked.has(k)));
  if (!fixes.size) { say('The colours that need fixing are locked. Unlock one to fix it.'); return; }
  setTheme(withLocks(fixAllContrast(theme())));
  commit();
  flash([...fixes.keys()]);
  const skipped = all.size - fixes.size;
  say(`Fixed contrast: ${[...fixes].map(([k, v]) => `${k} is now ${v}`).join(', ')}.${skipped ? ` ${skipped} locked ${skipped === 1 ? 'colour was' : 'colours were'} left alone.` : ''}`, 'ok');
}

/** Apply a suggested colour from the contrast panel. */
function fixOne(key, hex) {
  set(key, hex, { from: null });
  commit();
  say(`Set ${key} to ${hex}.`, 'ok');
  // The button goes away once the pair passes, so keep focus in the panel.
  setTimeout(() => $('ed-contrast-title').focus({ preventScroll: true }), 50);
  flash([key]);
}

function flash(keys) {
  for (const key of keys) {
    const r = rows.get(key);
    if (!r) continue;
    r.row.classList.remove('is-flash');
    void r.row.offsetWidth; // restart the animation
    r.row.classList.add('is-flash');
    setTimeout(() => r.row.classList.remove('is-flash'), 900);
  }
}

/** Move focus into a popover that has just opened. */
const focusFirst = (pop) => {
  const first = pop.querySelector('input, select, textarea, button');
  if (first) first.focus({ preventScroll: true });
};

/** Put a popover under its button, inside the window. */
function place(pop, button, align = 'left') {
  const r = button.getBoundingClientRect();
  const w = Math.min(380, innerWidth - 24);
  const left = align === 'right' ? r.right - w : r.left;
  pop.style.top = `${Math.round(Math.min(r.bottom + 8, Math.max(12, innerHeight - pop.offsetHeight - 12)))}px`;
  pop.style.left = `${Math.round(Math.max(12, Math.min(left, innerWidth - 12 - w)))}px`;
}

/**
 * A tool popover that previews changes live: opening it remembers the
 * colours, Cancel puts them back, and Keep (or closing it any other way)
 * keeps the change as one undo step.
 */
function toolPopover(popId, buttonId, { onOpen, keepId, cancelId, done }) {
  const pop = $(popId);
  const button = $(buttonId);
  let before = null;
  let cancelled = false;
  // beforetoggle runs at once (toggle is queued and can be merged), so the
  // tool is ready before anything can be clicked in it.
  pop.addEventListener('beforetoggle', (e) => {
    if (e.newState === 'open') {
      before = snapshot();
      cancelled = false;
      previewing = true;
      onOpen();
      return;
    }
    previewing = false;
    if (cancelled) restoreSnapshot(before);
    else if (snapshot() !== before) { commit(); if (done) say(done(), 'ok'); }
  });
  pop.addEventListener('toggle', (e) => {
    if (e.newState === 'open') {
      place(pop, button);
      focusFirst(pop);
    } else button.focus({ preventScroll: true });
  });
  $(keepId).addEventListener('click', () => pop.hidePopover());
  $(cancelId).addEventListener('click', () => { cancelled = true; pop.hidePopover(); });
}

/** A row of toggle chips; calls onPick(value). Returns a function that marks the chosen one. */
function chips(el, options, onPick) {
  const buttons = Object.entries(options).map(([value, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'toolbar-chip';
    b.dataset.value = value;
    b.textContent = label;
    b.addEventListener('click', () => onPick(value));
    return b;
  });
  el.replaceChildren(...buttons);
  return (value) => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === value)));
}

function setupGenerate() {
  const gen = { seed: '#1ed760', harmony: 'analogous', intensity: 'balanced' };
  let markHarmony = () => {};
  let markIntensity = () => {};
  const apply = () => setTheme(withLocks(generatePalette({ ...gen, base: state.base })));
  const run = () => {
    $('gen-seed').value = gen.seed;
    $('gen-seed-hex').value = gen.seed;
    $('gen-seed-hex').removeAttribute('aria-invalid');
    markHarmony(gen.harmony);
    markIntensity(gen.intensity);
    apply();
  };
  markHarmony = chips($('gen-harmony'), HARMONIES, (v) => { gen.harmony = v; run(); });
  markIntensity = chips($('gen-intensity'), INTENSITIES, (v) => { gen.intensity = v; run(); });
  $('gen-seed').addEventListener('input', () => { gen.seed = $('gen-seed').value; run(); });
  $('gen-seed-hex').addEventListener('input', () => {
    let v = $('gen-seed-hex').value.trim();
    if (v && v[0] !== '#') v = `#${v}`;
    const ok = /^#[0-9a-f]{6}$/i.test(v);
    $('gen-seed-hex').setAttribute('aria-invalid', String(!ok));
    if (ok) { gen.seed = v.toLowerCase(); $('gen-seed').value = gen.seed; apply(); }
  });
  $('gen-use-accent').addEventListener('click', () => { gen.seed = state.colors.accent.slice(0, 7); run(); });
  toolPopover('ed-pop-generate', 'ed-tool-generate', {
    keepId: 'gen-keep',
    cancelId: 'gen-cancel',
    onOpen: () => {
      $('gen-base').textContent = state.base;
      gen.seed = state.colors.accent.slice(0, 7);
      run();
    },
    done: () => `Generated a ${state.base} theme from ${gen.seed}. Fine-tune any colour, or Undo.`,
  });
}

function setupAdjust() {
  const scope = $('adj-scope');
  scope.replaceChildren(...Object.entries(ADJUST_SCOPES).map(([value, { label }]) => {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = label;
    return o;
  }));
  let start = null;
  const sliders = [['adj-hue', '°'], ['adj-sat', '%'], ['adj-light', '%']];
  const run = () => {
    if (!start) return;
    for (const [id, unit] of sliders) $(`${id}-out`).textContent = `${Number($(id).value) > 0 ? '+' : ''}${$(id).value}${unit}`;
    setTheme(withLocks(adjustPalette(start, {
      hue: Number($('adj-hue').value), saturation: Number($('adj-sat').value), lightness: Number($('adj-light').value), scope: scope.value,
    })));
  };
  for (const [id] of sliders) $(id).addEventListener('input', run);
  scope.addEventListener('change', run);
  toolPopover('ed-pop-adjust', 'ed-tool-adjust', {
    keepId: 'adj-keep',
    cancelId: 'adj-cancel',
    onOpen: () => {
      start = theme();
      for (const [id] of sliders) $(id).value = '0';
      run();
    },
    done: () => `Adjusted ${ADJUST_SCOPES[scope.value].label.toLowerCase()}.`,
  });
}

function setupImport() {
  const pop = $('ed-pop-import');
  const err = (text) => { $('imp-error').textContent = text; $('imp-error').hidden = !text; };
  const loadResult = (check, newName, where) => {
    if (!check.ok) {
      err(`Not a valid theme. ${check.errors.slice(0, 3).map((e) => (e.path ? `${e.path}: ` : '') + e.message).join(' ')}`);
      return;
    }
    err('');
    load(check.theme, newName === null ? undefined : newName);
    pop.hidePopover();
    say(`Imported ${where}. Undo brings back what you had.`, 'ok');
  };
  $('imp-file').addEventListener('change', async () => {
    const f = $('imp-file').files[0];
    $('imp-file').value = '';
    if (!f) return;
    if (f.size > 64 * 1024) { err('That file is over 64 KiB, so it is not a theme file.'); return; }
    const fromFile = f.name.replace(/\.json$/i, '').replace(/[-_]+/g, ' ').trim();
    loadResult(validateThemeBytes(new Uint8Array(await f.arrayBuffer())), fromFile.slice(0, 48), f.name);
  });
  $('imp-load').addEventListener('click', () => {
    const text = $('imp-text').value.trim();
    if (!text) { err('Paste a theme file or a share link first.'); return; }
    const link = text.match(/#t=([A-Za-z0-9_-]+)/);
    if (link) {
      const s = decodeShare(link[1]);
      if (!s) { err('That share link is not a valid theme.'); return; }
      loadResult({ ok: true, theme: s.theme }, s.name || null, 'the shared theme');
      return;
    }
    loadResult(validateThemeBytes(new TextEncoder().encode(text)), null, 'the pasted theme');
  });
  $('imp-cancel').addEventListener('click', () => pop.hidePopover());
  pop.addEventListener('toggle', (e) => {
    if (e.newState === 'open') { err(''); place(pop, $('ed-tool-import'), 'right'); focusFirst(pop); } else $('ed-tool-import').focus({ preventScroll: true });
  });
}

/* ---------------- start from ---------------- */

function fillStartList() {
  const select = $('ed-start');
  const opt = (value, text) => {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = text;
    return o;
  };
  const head = opt('', 'Start from…');
  const defaults = document.createElement('optgroup');
  defaults.label = 'Blank';
  defaults.append(opt('base:dark', 'Dark defaults'), opt('base:light', 'Light defaults'));
  const library = document.createElement('optgroup');
  library.label = 'Themes in the library';
  const add = (t) => {
    startOptions.set(`theme:${t.slug}`, t);
    library.appendChild(opt(`theme:${t.slug}`, t.author ? `${t.name} by @${t.author}` : t.name));
  };
  builtIn.forEach(add);
  select.replaceChildren(head, defaults, library);
  loadApprovedThemes(builtIn.map((t) => t.slug)).then((list) => list.forEach(add));
}

function onStart() {
  const value = $('ed-start').value;
  $('ed-start').value = '';
  if (!value) return;
  if (value.startsWith('base:')) {
    load({ base: value.slice(5), colors: {} });
    say(`Started from the ${value.slice(5)} defaults. Undo brings back what you had.`);
    return;
  }
  const t = startOptions.get(value);
  if (t) startFrom(t);
}

/** Start from a theme in the library, named as a remix of it. */
function startFrom(t) {
  load({ base: t.base, colors: t.palette }, `${t.name} remix`.slice(0, 48));
  say(`Started from ${t.name}${t.author ? ` by @${t.author}` : ''}. Change anything you like.`, 'ok');
}

/* ---------------- output ---------------- */

const fileName = () => `${slugify(name) || 'my-theme'}.json`;

function download() {
  const url = URL.createObjectURL(new Blob([serializeTheme(theme())], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName();
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  say(`Downloaded ${fileName()}.`, 'ok');
  showInstallHint(fileName());
}

async function copy() {
  try {
    await navigator.clipboard.writeText(serializeTheme(theme()));
    say('Copied the theme file to the clipboard.', 'ok');
  } catch {
    say('Could not copy. Use Download instead.', 'error');
  }
}

async function share() {
  const url = `${location.origin}${location.pathname}#t=${encodeShare(theme(), name)}`;
  try {
    await navigator.clipboard.writeText(url);
    say('Link copied. Anyone who opens it gets these colours in the editor.', 'ok');
  } catch {
    window.prompt('Copy this link to share your theme:', url);
  }
}

function toUpload() {
  const n = validateName(name);
  saveDraft({ theme: theme(), name: n.ok ? n.name : '', update });
  location.href = update ? `upload.html?update=${encodeURIComponent(update)}` : 'upload.html';
}

function say(text, kind = '') {
  $('ed-status').textContent = text;
  $('ed-status').dataset.kind = kind;
}

init();
