// Compare two themes: compare.html?a=<slug>&b=<slug>. Two live previews and a
// table of all 17 colours, marking the ones that differ. Either side can be
// any built-in theme or approved upload. All theme text is set with textContent.

import { initHeader, readManifest } from './site.js';
import { createPreview } from './preview.js';
import { downloadName, themeHref } from './cards.js';
import { loadApprovedThemes } from './library.js';
import { THEME_KEYS, contrastRatio, parseHex } from './theme-format.js';

initHeader();

const $ = (id) => document.getElementById(id);
const builtIn = readManifest();
let themes = [...builtIn];
const picked = { a: null, b: null };
const previews = {};

const params = new URLSearchParams(location.search);
$('compare').hidden = false;

const find = (slug) => themes.find((t) => t.slug === slug) || null;

function fillSelects() {
  for (const side of ['a', 'b']) {
    const select = $(`cmp-${side}`);
    select.replaceChildren(...themes.map((t) => {
      const o = document.createElement('option');
      o.value = t.slug;
      o.textContent = t.author ? `${t.name} by @${t.author}` : t.name;
      return o;
    }));
    if (picked[side]) select.value = picked[side].slug;
  }
}

function choose(side, theme, { push = true } = {}) {
  picked[side] = theme;
  $(`cmp-${side}`).value = theme.slug;
  const meta = $(`cmp-${side}-meta`);
  meta.textContent = `${theme.base === 'light' ? 'Light' : 'Dark'} theme${theme.author ? ` by @${theme.author}` : ''}`;
  const label = `Preview of ${theme.name}`;
  if (!previews[side]) previews[side] = createPreview($(`cmp-${side}-wrap`), { palette: theme.palette, base: theme.base, label, seed: 'compare' });
  else {
    previews[side].setPalette(theme.palette, theme.base);
    previews[side].app.setAttribute('aria-label', label);
  }
  $(`cmp-${side}-view`).href = themeHref(theme);
  $(`cmp-${side}-view`).setAttribute('aria-label', `Open the page for ${theme.name}`);
  const dl = $(`cmp-${side}-dl`);
  dl.href = theme.file;
  dl.download = downloadName(theme.slug);
  dl.setAttribute('aria-label', `Download ${theme.name}`);
  renderTable();
  if (push) {
    const url = new URL(location.href);
    url.searchParams.set(side, theme.slug);
    history.replaceState(null, '', url.pathname + url.search);
  }
  document.title = picked.a && picked.b ? `${picked.a.name} vs ${picked.b.name} — spotifast themes` : 'Compare themes — spotifast themes';
}

const swatch = (hex) => {
  const cell = document.createElement('span');
  cell.className = 'cmp-cell';
  const chip = document.createElement('i');
  chip.className = 'cmp-chip';
  chip.style.background = hex;
  const code = document.createElement('code');
  code.textContent = hex.toUpperCase();
  cell.append(chip, code);
  return cell;
};

/** Text-on-background contrast, the pair that matters most for reading. */
const readable = (p) => (parseHex(p.text).a < 1 || parseHex(p.panel).a < 1 ? null : contrastRatio(p.text, p.panel));

function renderTable() {
  const { a, b } = picked;
  if (!a || !b) return;
  $('cmp-colours').hidden = false;
  $('cmp-head-a').textContent = a.name;
  $('cmp-head-b').textContent = b.name;
  let differ = 0;
  $('cmp-rows').replaceChildren(...THEME_KEYS.map((key) => {
    const same = a.palette[key].toLowerCase() === b.palette[key].toLowerCase();
    if (!same) differ += 1;
    const tr = document.createElement('tr');
    if (same) tr.className = 'is-same';
    const th = document.createElement('th');
    th.scope = 'row';
    const code = document.createElement('code');
    code.textContent = key;
    th.appendChild(code);
    if (same) {
      const s = document.createElement('span');
      s.className = 'cmp-same';
      s.textContent = 'same';
      th.append(' ', s);
    }
    const ta = document.createElement('td');
    ta.appendChild(swatch(a.palette[key]));
    const tb = document.createElement('td');
    tb.appendChild(swatch(b.palette[key]));
    tr.append(th, ta, tb);
    return tr;
  }));
  const ra = readable(a.palette);
  const rb = readable(b.palette);
  const contrast = ra && rb ? ` Text on panels: ${ra.toFixed(1)}:1 and ${rb.toFixed(1)}:1.` : '';
  $('cmp-summary').textContent = a.slug === b.slug
    ? 'Both sides show the same theme. Choose another on either side.'
    : `${differ} of 17 colours differ.${contrast}`;
}

function start() {
  const a = find(params.get('a')) || themes[0];
  let b = find(params.get('b'));
  if (!b) b = themes.find((t) => t.slug !== a.slug && t.base === a.base) || themes.find((t) => t.slug !== a.slug) || a;
  fillSelects();
  choose('a', a, { push: false });
  choose('b', b, { push: false });
}

for (const side of ['a', 'b']) {
  $(`cmp-${side}`).addEventListener('change', (e) => {
    const t = find(e.target.value);
    if (t) choose(side, t);
  });
}
$('cmp-swap').addEventListener('click', () => {
  const { a, b } = picked;
  choose('a', b);
  choose('b', a);
});

// Built-in themes first; approved uploads join the lists when they arrive.
const wantsUpload = ['a', 'b'].some((s) => params.get(s) && !builtIn.some((t) => t.slug === params.get(s)));
const uploads = loadApprovedThemes(builtIn.map((t) => t.slug));
if (wantsUpload) {
  uploads.then((list) => { themes = [...builtIn, ...list]; start(); });
} else {
  start();
  uploads.then((list) => {
    if (!list.length) return;
    themes = [...builtIn, ...list];
    fillSelects();
  });
}
