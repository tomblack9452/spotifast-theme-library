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

/**
 * The best link to a theme: the built-in themes have their own page, t/<slug>/
 * (written by the build, with a link preview image for sharing); uploads use
 * theme.html?theme=<slug>.
 */
export const themeHref = (theme, root = '') =>
  (theme.source === 'repo' ? `${root}t/${theme.slug}/` : themeUrl(theme.slug, root));

/** File name offered by the Download link. */
export const downloadName = (slug) => `${slug}.json`;

const swatchStrip = () =>
  `<div class="theme-swatch" aria-hidden="true">${SWATCH_KEYS.map((k) => `<i style="background:var(${cssVar(k)})"></i>`).join('')}</div>`;

/** Link to a creator's profile page. */
export const profileUrl = (name, root = '') => `${root}profile.html?user=${encodeURIComponent(name)}`;

const COMPACT = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const FULL = new Intl.NumberFormat('en');
/** 1234 -> "1.2K", for the counts on cards. */
export const compactCount = (n) => COMPACT.format(n);
export const fullCount = (n) => FULL.format(n);

export const HEART_SVG = '<svg class="stat-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 13.6 2.9 8.7a3.1 3.1 0 0 1 4.4-4.4l.7.7.7-.7a3.1 3.1 0 0 1 4.4 4.4z"/></svg>';
export const DOWNLOAD_SVG = '<svg class="stat-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 2.5v7.5m-3.2-3.2L8 10l3.2-3.2M3 13h10"/></svg>';

const stat = (kind, icon) =>
  `<span class="stat" data-stat="${kind}">${icon}<span class="stat-n" aria-hidden="true">0</span><span class="sr-only">0 ${kind}</span></span>`;

/**
 * HTML for one card. `theme` is a manifest entry:
 * { slug, name, base, author, palette, file } where file is the download URL
 * and author (optional) is the creator's display name, without the "@".
 * The counts row keeps its space (invisible) until setCardStats() fills it
 * in, so cards do not jump when the counts arrive.
 */
export function cardHTML(theme, { root = '' } = {}) {
  if (!isSlug(theme.slug)) throw new Error(`Invalid slug: ${theme.slug}`);
  const name = escapeHtml(theme.name);
  const href = escapeHtml(themeHref(theme, root));
  const tags = escapeHtml((theme.tags || []).join(' '));
  const file = escapeHtml(theme.file.startsWith('http') ? theme.file : root + theme.file);
  const base = theme.base === 'light' ? 'light' : 'dark';
  const author = theme.author
    ? `  <p class="theme-author">by <a class="author-link" href="${escapeHtml(profileUrl(theme.author, root))}">@${escapeHtml(theme.author)}</a></p>\n`
    : '';
  return `<article class="theme-card mini-host" data-name="${name}" data-slug="${theme.slug}" data-base="${base}" data-tags="${tags}" style="${cssVars(theme.palette)}">
  <a class="theme-link" href="${href}">
    <span class="sr-only">Preview ${name}</span>
    <div class="theme-field">
      ${miniMarkup(theme.slug)}
      ${swatchStrip()}
    </div>
  </a>
  <div class="theme-card-info">
  <div class="theme-card-head">
    <a class="theme-name-link" href="${href}" tabindex="-1"><h2 class="theme-name">${name}</h2></a>
    <span class="theme-base">${base === 'light' ? 'Light' : 'Dark'}</span>
  </div>
${author}  <p class="theme-stats is-loading">${stat('likes', HEART_SVG)}${stat('downloads', DOWNLOAD_SVG)}</p>
  </div>
  <a class="btn-card-download" href="${file}" download="${downloadName(theme.slug)}" data-download="${theme.slug}" aria-label="Download ${name}">Download</a>
</article>`;
}

/** Show a card's like and download counts. `stats` is { likes, downloads } or null to hide them. */
export function setCardStats(card, stats) {
  const row = card.querySelector('.theme-stats');
  if (!row) return;
  row.classList.remove('is-loading');
  row.hidden = !stats;
  if (!stats) return;
  for (const kind of ['likes', 'downloads']) {
    const n = Number(stats[kind]) || 0;
    const el = row.querySelector(`[data-stat="${kind}"]`);
    el.querySelector('.stat-n').textContent = compactCount(n);
    el.querySelector('.sr-only').textContent = `${fullCount(n)} ${n === 1 ? kind.slice(0, -1) : kind}`;
  }
}

/**
 * The same card as a DOM element, for themes loaded at runtime. The name and
 * creator are filled in with textContent and attributes, never as HTML.
 */
export function createCard(theme, { root = '' } = {}) {
  const tpl = document.createElement('template');
  tpl.innerHTML = cardHTML({ ...theme, name: '', author: theme.author ? 'x' : null, file: '#' }, { root });
  const card = tpl.content.firstElementChild;
  card.dataset.name = theme.name;
  card.querySelector('.theme-link .sr-only').textContent = `Preview ${theme.name}`;
  card.querySelector('.theme-name').textContent = theme.name;
  if (theme.author) {
    const link = card.querySelector('.author-link');
    link.textContent = `@${theme.author}`;
    link.setAttribute('href', profileUrl(theme.author, root));
  }
  const dl = card.querySelector('.btn-card-download');
  dl.setAttribute('href', theme.file);
  dl.setAttribute('aria-label', `Download ${theme.name}`);
  return card;
}
