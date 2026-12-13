// Theme editor: pick the 17 colours with live preview and checks, then
// download the file, copy it, or hand it to the upload page.
//
// Starts from (in order): a theme handed over by the upload page, ?from=<slug>
// (any built-in theme or approved upload), the work saved in this browser,
// or the dark defaults. Work is saved to localStorage as it changes.
// All text from themes is set with textContent.

import { initHeader, readManifest } from './site.js';
import { createPreview } from './preview.js';
import {
  DEFAULTS, THEME_KEYS, isHex, parseHex, resolvePalette, serializeTheme, slugify, validateName, validateThemeObject,
} from './theme-format.js';
import { loadApprovedThemes } from './library.js';
import { saveDraft, takeDraft } from './editor-draft.js';
import { foldContrast, renderChecks } from './checks.js';
import { renderContrast } from './contrast.js';

initHeader();

const $ = (id) => document.getElementById(id);
const SAVE_KEY = 'sf-editor';
const builtIn = readManifest();

/** The colours, grouped as Spotifast uses them. */
const GROUPS = [
  ['Backgrounds', [
    ['window', 'Window', 'The outermost background, behind everything else.'],
    ['panel', 'Panels', 'The sidebar, the main page and the player bar.'],
    ['surface', 'Surfaces', 'Cards, tiles, buttons and fields.'],
    ['surface_hover', 'Surface hover', 'A surface under the pointer.'],
    ['surface_active', 'Surface selected', 'A surface that is pressed or selected.'],
    ['outline', 'Outlines', 'Borders and dividers.'],
  ]],
  ['Text', [
    ['text', 'Text', 'Titles and most of the words.'],
    ['secondary', 'Secondary text', 'Artists, captions and labels.'],
    ['dim', 'Dim text', 'Times, counts and hints.'],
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
    ['shadow', 'Shadow', 'Under menus and popups. Its alpha is the strength.'],
    ['tint', 'Header tint', 'The colour page headers fade from when album art does not tint them. Its alpha is the strength; transparent turns it off.'],
  ]],
];
// Keys whose alpha has a slider. Any other key may still be given #RRGGBBAA
// in its text field (except overlay, which must be solid).
const ALPHA_KEYS = ['shadow', 'tint'];

let state = { base: 'dark', colors: { ...DEFAULTS.dark } };
let name = '';
let update = null; // an upload being updated, when the upload page sent us here
let preview = null;
const rows = new Map(); // key -> { picker, hex, alpha, reset }

function init() {
  $('editor').hidden = false;
  buildControls();
  preview = createPreview($('d-wrap'), { palette: resolvePalette(state), base: state.base, label: 'Live preview of your theme' });

  const draft = takeDraft();
  const from = new URLSearchParams(location.search).get('from');
  if (draft) {
    load(draft.theme, draft.name);
    update = draft.update;
    if (update) $('ed-upload').textContent = 'Back to your update';
    say('Opened your theme from the upload page.', 'ok');
  } else if (from) {
    const t = builtIn.find((x) => x.slug === from);
    if (t) startFrom(t);
    else {
      loadApprovedThemes(builtIn.map((x) => x.slug)).then((list) => {
        const u = list.find((x) => x.slug === from);
        if (u) startFrom(u);
        else say(`There is no theme called “${from}”, so you are starting from the dark defaults.`, 'error');
      });
    }
  } else if (!restore()) {
    render();
  }
  fillStartList();

  $('ed-name').addEventListener('input', () => { name = $('ed-name').value; save(); });
  for (const b of document.querySelectorAll('[data-base]')) {
    b.addEventListener('click', () => { state.base = b.dataset.base; render(); save(); });
  }
  $('ed-start').addEventListener('change', onStart);
  $('ed-download').addEventListener('click', download);
  $('ed-copy').addEventListener('click', copy);
  $('ed-upload').addEventListener('click', toUpload);
  $('ed-reset').addEventListener('click', () => {
    if (!window.confirm('Start over from the dark defaults? Your colours and name will be cleared.')) return;
    load({ base: 'dark', colors: {} }, '');
    update = null;
    $('ed-upload').textContent = 'Upload to the library';
    say('Started over.');
  });
}

/* ---------------- controls ---------------- */

function buildControls() {
  const groups = GROUPS.map(([title, keys]) => {
    const fs = document.createElement('fieldset');
    fs.className = 'ed-group';
    const legend = document.createElement('legend');
    legend.textContent = title;
    fs.appendChild(legend);
    for (const [key, label, hint] of keys) fs.appendChild(colourRow(key, label, hint));
    return fs;
  });
  $('ed-groups').replaceChildren(...groups);
}

function colourRow(key, label, hint) {
  const row = document.createElement('div');
  row.className = 'ed-row';
  row.dataset.key = key;

  const picker = document.createElement('input');
  picker.type = 'color';
  picker.className = 'ed-picker';
  picker.id = `ed-${key}`;
  picker.setAttribute('aria-describedby', `ed-${key}-hint`);

  const text = document.createElement('div');
  text.className = 'ed-text';
  const lab = document.createElement('label');
  lab.htmlFor = picker.id;
  lab.textContent = label;
  const code = document.createElement('code');
  code.textContent = key;
  lab.append(' ', code);
  const h = document.createElement('span');
  h.className = 'ed-hint';
  h.id = `ed-${key}-hint`;
  h.textContent = hint;
  text.append(lab, h);

  const hex = document.createElement('input');
  hex.type = 'text';
  hex.className = 'input ed-hex';
  hex.spellcheck = false;
  hex.autocomplete = 'off';
  hex.maxLength = 9;
  hex.setAttribute('aria-label', `${label} hex value`);

  const tools = document.createElement('div');
  tools.className = 'ed-tools';
  tools.appendChild(hex);

  let alpha = null;
  if (ALPHA_KEYS.includes(key)) {
    alpha = document.createElement('input');
    alpha.type = 'range';
    alpha.min = '0';
    alpha.max = '100';
    alpha.className = 'ed-alpha';
    alpha.setAttribute('aria-label', `${label} strength (opacity)`);
    tools.appendChild(alpha);
  }

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'ed-reset-key';
  reset.textContent = '↺';
  reset.title = 'Back to the base colour';
  reset.setAttribute('aria-label', `Reset ${label} to the base colour`);
  tools.appendChild(reset);

  row.append(picker, text, tools);

  picker.addEventListener('input', () => {
    const a = currentAlpha(key);
    set(key, picker.value + a, { from: 'picker' });
  });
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

  rows.set(key, { picker, hex, alpha, reset, row });
  return row;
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

let frame = 0;
function schedule() {
  if (frame) return;
  frame = requestAnimationFrame(() => { frame = 0; refresh(); save(); });
}

/* ---------------- state ---------------- */

/** Load a theme ({ base, colors }): missing keys take the base's defaults. */
function load(theme, newName) {
  const palette = resolvePalette(theme);
  state = { base: theme.base === 'light' ? 'light' : 'dark', colors: { ...palette } };
  name = newName || '';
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
  const low = renderContrast($('ed-contrast'), palette, { onFix: fixContrast });
  $('ed-contrast-title').textContent = low ? `Contrast: ${low} below target` : 'Contrast';
  const check = validateThemeObject(theme());
  renderChecks($('ed-check-list'), { ...check, warnings: foldContrast(check.warnings) }, {
    okText: check.warnings.length ? 'Valid theme file.' : 'Valid theme: no contrast or readability warnings.',
  });
  $('ed-checks-title').textContent = check.ok ? (check.warnings.length ? 'Checks: look at the warnings' : 'Checks') : 'This theme needs fixing';
  for (const b of ['ed-download', 'ed-copy', 'ed-upload']) $(b).disabled = !check.ok;
}

/** Apply a suggested colour from the contrast panel. */
function fixContrast(key, hex) {
  set(key, hex, { from: null });
  say(`Set ${key} to ${hex}.`, 'ok');
  // The button goes away once the pair passes, so keep focus in the panel.
  setTimeout(() => $('ed-contrast-title').focus({ preventScroll: true }), 50);
  const r = rows.get(key);
  if (r) r.row.classList.add('is-flash');
  setTimeout(() => r && r.row.classList.remove('is-flash'), 900);
}

/** The theme file object: every colour is written out, so it looks the same everywhere. */
const theme = () => ({ base: state.base, colors: { ...state.colors } });

function save() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ theme: theme(), name, at: Date.now() }));
  } catch { /* private mode: not kept */ }
}

/** Work saved in this browser; true when there was some. */
function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    const check = saved && validateThemeObject(saved.theme);
    if (!check || !check.ok) return false;
    load(check.theme, typeof saved.name === 'string' ? saved.name.slice(0, 48) : '');
    return true;
  } catch {
    return false;
  }
}

/* ---------------- start from ---------------- */

const startOptions = new Map(); // option value -> theme entry or base defaults

function fillStartList() {
  const select = $('ed-start');
  const opt = (value, text) => {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = text;
    return o;
  };
  const head = opt('', 'Choose a starting point…');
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
    load({ base: value.slice(5), colors: {} }, name);
    say(`Started from the ${value.slice(5)} defaults.`);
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
  say(`Downloaded ${fileName()}. Put it in Spotifast's themes folder to use it.`, 'ok');
}

async function copy() {
  try {
    await navigator.clipboard.writeText(serializeTheme(theme()));
    say('Copied the theme file to the clipboard.', 'ok');
  } catch {
    say('Could not copy. Use Download instead.', 'error');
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
