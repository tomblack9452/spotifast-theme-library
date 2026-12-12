// Theme page: theme.html?theme=<slug>. Renders the name, download link,
// interactive preview, palette and previous/next links from the manifest.
// All theme text is set with textContent or attributes, never as HTML.

import { initHeader, readManifest } from './site.js';
import { createPreview } from './preview.js';
import { THEME_KEYS } from './theme-format.js';
import { downloadName, themeUrl } from './cards.js';

initHeader();

const $ = (id) => document.getElementById(id);
const themes = readManifest();
const slug = new URLSearchParams(location.search).get('theme') || '';
const theme = themes.find((t) => t.slug === slug);

if (!theme) renderMissing();
else render(theme);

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
  $('d-meta').textContent = `Community theme${t.author ? ` by ${t.author}` : ''}, ${t.base} base. All 17 colours are set in a single .json file.`;

  const dl = $('d-dl');
  dl.setAttribute('href', t.file);
  dl.setAttribute('download', downloadName(t.slug));
  dl.setAttribute('aria-label', `Download ${t.name}`);

  createPreview($('d-wrap'), { palette: p, base: t.base, label: `Interactive preview of ${t.name}` });

  /* palette: 17 swatches, click to copy */
  const pal = $('d-palette');
  const status = $('d-copy-status');
  pal.replaceChildren(...THEME_KEYS.map((k) => {
    const hex = p[k].toUpperCase();
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'd-sw';
    b.setAttribute('aria-label', `Copy ${k} colour ${hex}`);
    const chip = document.createElement('div');
    chip.className = 'chip';
    const fill = document.createElement('b');
    fill.style.background = p[k];
    chip.appendChild(fill);
    const box = document.createElement('div');
    const nm = document.createElement('strong');
    nm.textContent = k;
    const code = document.createElement('code');
    code.textContent = hex;
    box.append(nm, code);
    b.append(chip, box);
    let timer;
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(hex);
        nm.textContent = 'Copied';
        status.textContent = `Copied ${k} ${hex}`;
      } catch {
        nm.textContent = 'Copy failed';
        status.textContent = `Could not copy ${hex}`;
      }
      clearTimeout(timer);
      timer = setTimeout(() => { nm.textContent = k; }, 900);
    });
    return b;
  }));

  /* previous / next (wraps around) */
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
