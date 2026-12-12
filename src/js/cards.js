// Theme card markup, shared by the build (cards rendered into index.html) and
// the browser (cards added at runtime for approved uploads).
//
// Theme names and other user text only ever reach the page escaped (build) or
// through textContent / setAttribute (runtime): never parsed as HTML.

import { SWATCH_KEYS, cssVar, isSlug } from './theme-format.js';
import { cssVars, miniMarkup } from './preview.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

/** Link to a theme's page, relative to the site root. */
export const themeUrl = (slug, root = '') => `${root}theme.html?theme=${encodeURIComponent(slug)}`;

/** File name offered by the Download link. */
export const downloadName = (slug) => `${slug}.json`;

const swatchStrip = () =>
  `<div class="theme-swatch" aria-hidden="true">${SWATCH_KEYS.map((k) => `<i style="background:var(${cssVar(k)})"></i>`).join('')}</div>`;

/**
 * HTML for one card. `theme` is a manifest entry:
 * { slug, name, author, palette, file } where file is the download URL and
 * author (optional) is the creator's name, shown under the theme name.
 */
export function cardHTML(theme, { root = '' } = {}) {
  if (!isSlug(theme.slug)) throw new Error(`Invalid slug: ${theme.slug}`);
  const name = escapeHtml(theme.name);
  const href = escapeHtml(themeUrl(theme.slug, root));
  const file = escapeHtml(theme.file.startsWith('http') ? theme.file : root + theme.file);
  return `<article class="theme-card mini-host" data-name="${name}" data-slug="${theme.slug}" style="${cssVars(theme.palette)}">
  <a class="theme-link" href="${href}" aria-label="Preview ${name}">
    <div class="theme-field">
      ${miniMarkup()}
      ${swatchStrip()}
    </div>
  </a>
  <a class="theme-name-link" href="${href}" tabindex="-1"><h2 class="theme-name">${name}</h2></a>
${theme.author ? `  <p class="theme-author">by <span>${escapeHtml(theme.author)}</span></p>
` : ''}  <a class="btn-card-download" href="${file}" download="${downloadName(theme.slug)}" aria-label="Download ${name}">Download</a>
</article>`;
}

/**
 * The same card as a DOM element, for themes loaded at runtime. The name is
 * filled in with textContent and attributes, never as HTML.
 */
export function createCard(theme, { root = '' } = {}) {
  const tpl = document.createElement('template');
  tpl.innerHTML = cardHTML({ ...theme, name: '', author: theme.author ? '-' : null, file: '#' }, { root });
  const card = tpl.content.firstElementChild;
  card.dataset.name = theme.name;
  card.querySelector('.theme-link').setAttribute('aria-label', `Preview ${theme.name}`);
  card.querySelector('.theme-name').textContent = theme.name;
  if (theme.author) card.querySelector('.theme-author span').textContent = theme.author;
  const dl = card.querySelector('.btn-card-download');
  dl.setAttribute('href', theme.file);
  dl.setAttribute('aria-label', `Download ${theme.name}`);
  return card;
}
