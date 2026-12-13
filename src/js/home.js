// Home page: card reveals, the gallery toolbar (search, Dark/Light filter,
// sort), like and download counts, install-step reveal, and approved uploads
// added after the built-in themes.

import { canReveal, initHeader, onceVisible, readManifest } from './site.js';
import { hydrateArt } from './preview.js';
import { createCard, setCardStats, themeHref } from './cards.js';
import { TAG_LABELS } from './theme-format.js';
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
    // Stagger along each row: the delay follows the card's column, however
    // many columns the screen has (1 on phones, up to 6 on wide screens).
    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length || 1;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const card = entry.target;
      const fieldDelay = columns > 1 ? (Math.max(0, cards.indexOf(card)) % columns) * 70 : 0;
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
let statsLoaded = false; // stats stays null when counts are unavailable

function addEntry(theme, card) {
  const tags = theme.tags || [];
  const text = [theme.name, theme.author ? `@${theme.author}` : '', theme.description || '', ...tags.map((t) => TAG_LABELS[t] || t)]
    .join('\n').toLowerCase();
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
const tagChips = Array.from(document.querySelectorAll('[data-tag]'));
let base = 'all';
let tag = '';

const count = (e, kind) => (stats ? statsFor(stats, e.theme.slug)[kind] || 0 : 0);
const SORTS = {
  featured: (a, b) => a.order - b.order,
  trending: (a, b) => count(b, 'recent') - count(a, 'recent') || count(b, 'downloads') - count(a, 'downloads') || a.order - b.order,
  downloads: (a, b) => count(b, 'downloads') - count(a, 'downloads') || a.order - b.order,
  likes: (a, b) => count(b, 'likes') - count(a, 'likes') || a.order - b.order,
  newest: (a, b) => b.time - a.time || a.order - b.order,
  oldest: (a, b) => a.time - b.time || a.order - b.order,
  name: (a, b) => a.theme.name.localeCompare(b.theme.name, 'en', { sensitivity: 'base' }) || a.order - b.order,
};

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** Where each shown card is now, to animate from after a change. */
function positions() {
  const map = new Map();
  for (const e of entries) {
    if (e.card.classList.contains('is-hidden')) continue;
    map.set(e.card, e.card.getBoundingClientRect());
    for (const a of e.card.getAnimations()) a.cancel();
  }
  return map;
}

/**
 * Animate cards from their old places to their new ones (FLIP), and fade in
 * cards that were filtered out. Only cards near the screen move; the rest
 * just appear in place.
 */
function glide(before) {
  const near = (r) => r.bottom > -200 && r.top < innerHeight + 200;
  for (const e of entries) {
    const card = e.card;
    if (card.classList.contains('is-hidden') || !card.classList.contains('is-visible')) continue;
    const now = card.getBoundingClientRect();
    const old = before.get(card);
    if (!old) {
      if (near(now)) card.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE });
      continue;
    }
    const dx = old.left - now.left;
    const dy = old.top - now.top;
    if ((dx || dy) && (near(old) || near(now))) {
      card.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 380, easing: EASE });
    }
  }
}

const viewAll = document.getElementById('view-all-link');

/** Filter, sort and show the cards from the toolbar's state. */
function update({ announce = true, animate = true } = {}) {
  const before = animate && canReveal ? positions() : null;
  const query = search.value.trim().toLowerCase();
  const words = query.split(/\s+/).filter(Boolean);
  const sorted = [...entries].sort(SORTS[sort.value] || SORTS.featured);
  let visible = 0;
  for (const e of sorted) {
    const match = (base === 'all' || e.theme.base === base) && (!tag || (e.theme.tags || []).includes(tag))
      && words.every((w) => e.text.includes(w));
    e.card.classList.toggle('is-hidden', !match);
    if (match) visible += 1;
    grid.insertBefore(e.card, empty); // reorder; the "no themes" message stays last
  }
  empty.classList.toggle('is-shown', visible === 0);
  if (before) glide(before);
  // "Show all themes" under the grid, while a search or filter hides some.
  const filtered = Boolean(query || base !== 'all' || tag);
  if (viewAll) viewAll.parentElement.hidden = !filtered;
  if (announce) {
    status.textContent = filtered ? `${visible} ${visible === 1 ? 'theme' : 'themes'} found` : '';
  }
}

function setTag(value) {
  tag = tagChips.some((c) => c.dataset.tag === value) ? value : '';
  tagChips.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.tag === tag)));
}

/** Hide style chips no theme uses (uploads can add some later). */
function pruneTagChips() {
  const used = new Set(entries.flatMap((e) => e.theme.tags || []));
  for (const c of tagChips) if (c.dataset.tag) c.hidden = !used.has(c.dataset.tag) && c.dataset.tag !== tag;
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

for (const chip of tagChips) {
  chip.addEventListener('click', () => {
    setTag(chip.dataset.tag === tag ? '' : chip.dataset.tag);
    update();
  });
}

/* ---- surprise me: a random theme among the ones shown ---- */
const surprise = document.getElementById('surprise');
if (surprise) {
  surprise.addEventListener('click', () => {
    const shown = entries.filter((e) => !e.card.classList.contains('is-hidden'));
    const pool = shown.length ? shown : entries;
    if (!pool.length) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    location.href = themeHref(pick.theme);
  });
}

if (headerInput) {
  headerInput.addEventListener('input', () => setQuery(headerInput.value, headerInput));
  headerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    document.getElementById('themes').scrollIntoView({ behavior: canReveal ? 'smooth' : 'auto' });
  });
}

if (viewAll) {
  viewAll.querySelector('span').textContent = 'Show all themes';
  viewAll.addEventListener('click', (e) => {
    e.preventDefault();
    base = 'all';
    chips.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.baseFilter === 'all')));
    setTag('');
    setQuery('', null);
    document.getElementById('themes').scrollIntoView({ behavior: canReveal ? 'smooth' : 'auto' });
    search.focus({ preventScroll: true });
  });
  viewAll.parentElement.hidden = true;
}

/* ---- the toolbar stays at the top of the screen while scrolling the gallery ---- */
const toolbar = document.getElementById('gallery-toolbar');
if (toolbar && 'IntersectionObserver' in window) {
  const sentinel = document.createElement('div');
  sentinel.setAttribute('aria-hidden', 'true');
  toolbar.before(sentinel);
  new IntersectionObserver(([e]) => toolbar.classList.toggle('is-stuck', !e.isIntersecting && e.boundingClientRect.top < 0))
    .observe(sentinel);
}

// Arriving from another page's search or a tag: /?q=term#themes, /?tag=warm#themes
const params = new URLSearchParams(location.search);
const q = params.get('q');
if (params.get('tag')) { setTag(params.get('tag')); update({ animate: false }); }
if (q) { search.value = q.slice(0, 100); setQuery(search.value, null); }
pruneTagChips();

/* ---- counts ---- */
trackDownloads(grid, (slug, total) => {
  const entry = bySlug.get(slug);
  if (!stats || !entry) return;
  stats.set(slug, { ...statsFor(stats, slug), downloads: total });
  setCardStats(entry.card, stats.get(slug));
});

loadStats().then((map) => {
  stats = map;
  statsLoaded = true;
  showStats(grid, stats);
  // Without counts, sorting by them would do nothing.
  const off = !stats ? ['trending', 'downloads', 'likes'] : stats.trending ? [] : ['trending'];
  for (const value of off) sort.querySelector(`option[value="${value}"]`).disabled = true;
  if (off.includes(sort.value)) sort.value = 'featured';
  if (sort.value !== 'featured') update({ announce: false, animate: false });
});

/* ---- approved uploads ---- */
loadApprovedThemes(readManifest().map((t) => t.slug)).then((uploads) => {
  if (!uploads.length) return;
  for (const theme of uploads) {
    const card = createCard(theme);
    hydrateArt(card);
    grid.insertBefore(card, empty);
    addEntry(theme, card);
    if (statsLoaded) setCardStats(card, stats && statsFor(stats, theme.slug));
    revealCard(card);
  }
  pruneTagChips();
  update({ announce: false, animate: false });
});
