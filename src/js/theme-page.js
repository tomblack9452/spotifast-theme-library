// Theme page: theme.html?theme=<slug>. Renders the name, download link,
// interactive preview, palette and previous/next links, for a built-in theme
// (from the manifest in the page) or an approved upload (loaded at runtime).
// All theme text is set with textContent or attributes, never as HTML.

import { initHeader, readManifest } from './site.js';
import { createPreview } from './preview.js';
import { renderPalette } from './palette.js';
import { downloadName, themeUrl } from './cards.js';
import { loadApprovedThemes } from './library.js';
import { isSlug } from './theme-format.js';

initHeader();

const $ = (id) => document.getElementById(id);
const builtIn = readManifest();
const slug = new URLSearchParams(location.search).get('theme') || '';
const theme = builtIn.find((t) => t.slug === slug);
const uploads = loadApprovedThemes(builtIn.map((t) => t.slug));

if (theme) {
  render(theme);
  renderNav(theme, builtIn);
  // Previous / next also run through the approved uploads.
  uploads.then((list) => { if (list.length) renderNav(theme, [...builtIn, ...list]); });
} else if (isSlug(slug)) {
  $('view-theme').classList.add('d-missing');
  $('d-name').textContent = 'Loading theme…';
  uploads.then((list) => {
    const upload = list.find((t) => t.slug === slug);
    if (!upload) { renderMissing(); return; }
    $('view-theme').classList.remove('d-missing');
    render(upload);
    renderNav(upload, [...builtIn, ...list]);
  });
} else {
  renderMissing();
}

function renderMissing() {
  $('view-theme').classList.add('d-missing');
  $('d-name').textContent = 'Theme not found';
  $('d-meta').textContent = slug
    ? `There is no theme called “${slug}”. It may have been renamed or removed.`
    : 'No theme was chosen.';
  document.title = 'Theme not found — spotifast themes';
}

function render(t) {
  const p = t.palette;
  document.title = `${t.name} — spotifast themes`;
  $('d-name').textContent = t.name;
  $('d-author').textContent = t.author ? `by ${t.author}` : '';
  $('d-author').hidden = !t.author;
  $('d-meta').textContent = `Community theme, ${t.base} base. All 17 colours are set in a single .json file.`;

  const dl = $('d-dl');
  dl.setAttribute('href', t.file);
  dl.setAttribute('download', downloadName(t.slug));
  dl.setAttribute('aria-label', `Download ${t.name}`);

  createPreview($('d-wrap'), { palette: p, base: t.base, label: `Interactive preview of ${t.name}` });

  renderPalette($('d-palette'), p, $('d-copy-status'));
}

/** Previous / next links through `themes` (wraps around). */
function renderNav(t, themes) {
  const i = themes.indexOf(t);
  const prev = themes[(i + themes.length - 1) % themes.length];
  const next = themes[(i + 1) % themes.length];
  const nav = $('d-nav');
  nav.replaceChildren(...[[prev, 'Previous', 'prev'], [next, 'Next', 'next']].map(([x, label, rel]) => {
    const a = document.createElement('a');
    a.href = themeUrl(x.slug);
    a.rel = rel;
    const s = document.createElement('span');
    s.textContent = `${label}: `;
    const u = document.createElement('span');
    u.className = 'link-underline';
    u.style.color = 'inherit';
    u.textContent = x.name;
    a.append(s, u);
    return a;
  }));
}
