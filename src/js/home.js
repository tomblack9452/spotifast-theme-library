// Home page: card reveals, the gallery toolbar (search, Dark/Light filter,
// sort), like and download counts, install-step reveal, and approved uploads
// added after the built-in themes.

import { canReveal, initHeader, onceVisible, readManifest } from './site.js';
import { hydrateArt } from './preview.js';
import { createCard, setCardStats } from './cards.js';
import { loadApprovedThemes, loadStats, statsFor } from './library.js';
import { showStats, trackDownloads } from './gallery.js';

initHeader();

const grid = document.getElementById('theme-grid');
const empty = document.getElementById('empty-search');
const allCards = () => Array.from(grid.querySelectorAll('.theme-card'));
hydrateArt(grid);

/* ---- card reveal: row by row, 80ms left-to-right stagger ---- */
let cardObserver = null;
if (canReveal) {
  cardObserver = new IntersectionObserver((entries) => {
    const cards = allCards().filter((c) => !c.classList.contains('is-hidden'));
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const card = entry.target;
      const fieldDelay = (Math.max(0, cards.indexOf(card)) % 6) * 80;
      const field = card.querySelector('.theme-field');
      const swatch = card.querySelector('.theme-swatch');
      if (field) field.style.transitionDelay = `${fieldDelay}ms`;
      if (swatch) swatch.style.transitionDelay = `${fieldDelay + 200}ms`;
      card.classList.add('is-visible');
      cardObserver.unobserve(card);
      setTimeout(() => {
        if (swatch) swatch.style.transitionDelay = '0ms';
        card.classList.add('is-settled');
      }, fieldDelay + 700);
    }
  }, { threshold: 0.12 });
}

/** Start the reveal for a card (also used for cards added at runtime). */
function revealCard(card) {
  if (cardObserver) cardObserver.observe(card);
  else card.classList.add('is-visible', 'is-settled');
}
allCards().forEach(revealCard);

/* ---- install steps: 100ms ring stagger ---- */
const install = document.getElementById('install');
if (install && canReveal) {
  install.querySelectorAll('.step-ring circle').forEach((c, i) => { c.style.transitionDelay = `${i * 100}ms`; });
  install.querySelectorAll('.step-text').forEach((t, i) => { t.style.transitionDelay = `${i * 100 + 80}ms`; });
}
onceVisible(install, (el) => el.classList.add('is-visible'), 0.2);

/* ---- the gallery: every theme with its card ---- */

// { theme, card, order, text } per theme; order is the featured order.
const entries = [];
const bySlug = new Map();
let stats = null;

function addEntry(theme, card) {
  const text = [theme.name, theme.author ? `@${theme.author}` : '', theme.description || ''].join('\n').toLowerCase();
  const entry = { theme, card, order: entries.length, text, time: Date.parse(theme.created || '') || 0 };
  entries.push(entry);
  bySlug.set(theme.slug, entry);
}

for (const theme of readManifest()) {
  const card = grid.querySelector(`.theme-card[data-slug="${theme.slug}"]`);
  if (card) addEntry(theme, card);
}

/* ---- toolbar ---- */
const headerInput = document.getElementById('theme-search');
const headerForm = document.querySelector('[data-search-form]');
const search = document.getElementById('gallery-search');
const sort = document.getElementById('gallery-sort');
const chips = Array.from(document.querySelectorAll('[data-base-filter]'));
const status = document.getElementById('search-status');
let base = 'all';

const count = (e, kind) => (stats ? statsFor(stats, e.theme.slug)[kind] : 0);
const SORTS = {
  featured: (a, b) => a.order - b.order,
  downloads: (a, b) => count(b, 'downloads') - count(a, 'downloads') || a.order - b.order,
  likes: (a, b) => count(b, 'likes') - count(a, 'likes') || a.order - b.order,
  newest: (a, b) => b.time - a.time || a.order - b.order,
  oldest: (a, b) => a.time - b.time || a.order - b.order,
  name: (a, b) => a.theme.name.localeCompare(b.theme.name, 'en', { sensitivity: 'base' }) || a.order - b.order,
};

/** Filter, sort and show the cards from the toolbar's state. */
function update({ announce = true } = {}) {
  const query = search.value.trim().toLowerCase();
  const words = query.split(/\s+/).filter(Boolean);
  const sorted = [...entries].sort(SORTS[sort.value] || SORTS.featured);
  let visible = 0;
  for (const e of sorted) {
    const match = (base === 'all' || e.theme.base === base) && words.every((w) => e.text.includes(w));
    e.card.classList.toggle('is-hidden', !match);
    if (match) visible += 1;
    grid.insertBefore(e.card, empty); // reorder; the "no themes" message stays last
  }
  empty.classList.toggle('is-shown', visible === 0);
  if (announce) {
    status.textContent = query || base !== 'all' ? `${visible} ${visible === 1 ? 'theme' : 'themes'} found` : '';
  }
}

function setQuery(value, from) {
  if (from !== search) search.value = value;
  if (headerInput && from !== headerInput) headerInput.value = value;
  update();
}

search.addEventListener('input', () => setQuery(search.value, search));
sort.addEventListener('change', () => update({ announce: false }));
for (const chip of chips) {
  chip.addEventListener('click', () => {
    base = chip.dataset.baseFilter;
    chips.forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    update();
  });
}

if (headerInput) {
  headerInput.addEventListener('input', () => setQuery(headerInput.value, headerInput));
  headerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    document.getElementById('themes').scrollIntoView({ behavior: canReveal ? 'smooth' : 'auto' });
  });
}

// Arriving from another page's search: /?q=term#themes
const q = new URLSearchParams(location.search).get('q');
if (q) setQuery(q.slice(0, 100), null);

/* ---- counts ---- */
trackDownloads(grid, (slug, total) => {
  const entry = bySlug.get(slug);
  if (!stats || !entry) return;
  stats.set(slug, { ...statsFor(stats, slug), downloads: total });
  setCardStats(entry.card, stats.get(slug));
});

loadStats().then((map) => {
  stats = map;
  showStats(grid, stats);
  if (!stats) {
    // Without counts, sorting by them would do nothing.
    for (const value of ['downloads', 'likes']) sort.querySelector(`option[value="${value}"]`).disabled = true;
  }
  if (sort.value !== 'featured') update({ announce: false });
});

/* ---- approved uploads ---- */
loadApprovedThemes(readManifest().map((t) => t.slug)).then((uploads) => {
  if (!uploads.length) return;
  for (const theme of uploads) {
    const card = createCard(theme);
    hydrateArt(card);
    grid.insertBefore(card, empty);
    addEntry(theme, card);
    if (stats) setCardStats(card, statsFor(stats, theme.slug));
    revealCard(card);
  }
  update({ announce: false });
});
