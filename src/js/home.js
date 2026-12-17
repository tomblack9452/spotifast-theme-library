// Home page: the gallery (search, Dark/Light filter, styles, sort, pages of
// four rows), like and download counts, install-step reveal, and approved
// uploads added after the built-in themes. The cards show as skeletons until
// the counts, uploads and on-screen covers are in, then appear all at once.

import { canReveal, initHeader, onceVisible, readManifest } from './site.js';
import { hydrateArt, loadCovers } from './preview.js';
import { createCard, setCardStats, themeHref } from './cards.js';
import { TAG_LABELS } from './theme-format.js';
import { loadApprovedThemes, loadStats, recordSearch, statsFor } from './library.js';
import { showStats, trackDownloads } from './gallery.js';

initHeader();

const grid = document.getElementById('theme-grid');
const empty = document.getElementById('empty-search');
const allCards = () => Array.from(grid.querySelectorAll('.theme-card'));
hydrateArt(grid);

// --- showing the cards: all at once, once everything for them is in ---
let ready = false;
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Cards added after the page is ready show straight away.
function revealCard(card) {
  if (ready) card.classList.add('is-visible', 'is-settled');
}

/** Cards on the current page that are on screen or just below it. */
const cardsInView = () => allCards().filter((c) => {
  if (c.classList.contains('is-hidden') || c.classList.contains('is-off-page')) return false;
  const r = c.getBoundingClientRect();
  return r.bottom > 0 && r.top < innerHeight + 400;
});

// --- install steps: 100ms ring stagger ---
const install = document.getElementById('install');
if (install && canReveal) {
  install.querySelectorAll('.step-ring circle').forEach((c, i) => { c.style.transitionDelay = `${i * 100}ms`; });
  install.querySelectorAll('.step-text').forEach((t, i) => { t.style.transitionDelay = `${i * 100 + 80}ms`; });
}
onceVisible(install, (el) => el.classList.add('is-visible'), 0.2);

// --- the gallery: every theme with its card ---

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

// --- toolbar ---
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
    if (e.card.classList.contains('is-hidden') || e.card.classList.contains('is-off-page')) continue;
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
    if (card.classList.contains('is-hidden') || card.classList.contains('is-off-page') || !card.classList.contains('is-visible')) continue;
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

// --- pages ---
const PAGE_ROWS = 4;
const pager = document.getElementById('gallery-pager');
let page = Math.max(1, parseInt(new URLSearchParams(location.search).get('page'), 10) || 1);
let pages = 1;
// The page asked for in the address, kept until uploads arrive (they can add pages).
let askedPage = page;
const columns = () => getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
const perPage = () => columns() * PAGE_ROWS;

const ARROW = (d) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;

/** Page numbers to offer: first, last, and the current one with its neighbours. */
function pageList() {
  const want = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  const out = [];
  let last = 0;
  for (const n of [...want].sort((x, y) => x - y)) {
    if (n - last > 1) out.push(n - last === 2 ? last + 1 : null); // null: a gap
    out.push(n);
    last = n;
  }
  return out;
}

function renderPager() {
  pager.hidden = pages <= 1;
  if (pages <= 1) { pager.replaceChildren(); return; }
  const button = (label, target, { current = false, disabled = false, html = null, aria = null } = {}) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pager-btn';
    if (html) b.innerHTML = html; else b.textContent = label;
    if (aria) b.setAttribute('aria-label', aria);
    if (current) b.setAttribute('aria-current', 'page');
    b.disabled = disabled;
    if (!disabled && !current) b.dataset.page = String(target);
    return b;
  };
  const items = [button('', page - 1, { disabled: page === 1, aria: 'Previous page', html: `${ARROW('M10 3.5 5.5 8l4.5 4.5')}<span class="pager-label">Previous</span>` })];
  for (const n of pageList()) {
    if (n === null) {
      const gap = document.createElement('span');
      gap.className = 'pager-gap';
      gap.setAttribute('aria-hidden', 'true');
      gap.textContent = '…';
      items.push(gap);
    } else {
      items.push(button(String(n), n, { current: n === page, aria: `Page ${n}${n === page ? ', current page' : ''}` }));
    }
  }
  items.push(button('', page + 1, { disabled: page === pages, aria: 'Next page', html: `<span class="pager-label">Next</span>${ARROW('M6 3.5 10.5 8 6 12.5')}` }));
  pager.replaceChildren(...items);
}

/** Keep ?page= in the address (left out on page 1), so a page can be shared. */
function syncPageParam() {
  const url = new URL(location.href);
  if (page > 1) url.searchParams.set('page', String(page)); else url.searchParams.delete('page');
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
}

/** Go to a page: skeletons while its on-screen covers load (if that takes a moment), then all at once. */
async function goToPage(n) {
  page = n;
  askedPage = 0;
  update({ announce: false, animate: false, keepPage: true });
  syncPageParam();
  status.textContent = `Page ${page} of ${pages}`;
  // Back to the first row if it has scrolled away (the toolbar is sticky, so go by the grid).
  if (grid.getBoundingClientRect().top < 0) document.getElementById('themes').scrollIntoView({ behavior: canReveal ? 'smooth' : 'auto', block: 'start' });
  pager.querySelector('[aria-current]')?.focus({ preventScroll: true });
  const covers = loadCovers(cardsInView().map((c) => c.querySelector('.mini')).filter(Boolean), { timeout: 1500 });
  const slow = setTimeout(() => grid.classList.remove('is-ready'), 120);
  await covers;
  clearTimeout(slow);
  grid.classList.add('is-ready');
}

pager.addEventListener('click', (e) => {
  const b = e.target.closest('[data-page]');
  if (b) goToPage(Number(b.dataset.page));
});

// A different number of columns changes how many cards fit on a page: stay
// on the page that holds the first card shown.
let lastPer = 0;
addEventListener('resize', () => {
  const per = perPage();
  if (!lastPer) { lastPer = per; return; }
  if (per === lastPer) return;
  const first = (page - 1) * lastPer;
  lastPer = per;
  page = Math.floor(first / per) + 1;
  update({ announce: false, animate: false, keepPage: true });
  syncPageParam();
});

function update({ announce = true, animate = true, keepPage = false } = {}) {
  const before = animate && canReveal ? positions() : null;
  const query = search.value.trim().toLowerCase();
  const words = query.split(/\s+/).filter(Boolean);
  const sorted = [...entries].sort(SORTS[sort.value] || SORTS.featured);
  const matches = [];
  for (const e of sorted) {
    const match = (base === 'all' || e.theme.base === base) && (!tag || (e.theme.tags || []).includes(tag))
      && words.every((w) => e.text.includes(w));
    e.card.classList.toggle('is-hidden', !match);
    if (match) matches.push(e);
    else e.card.classList.remove('is-off-page');
    grid.insertBefore(e.card, empty); // reorder; the "no themes" message stays last
  }
  const visible = matches.length;
  // Pages of four rows: a new search, filter or sort starts at page 1.
  const per = perPage();
  if (!keepPage) askedPage = 0;
  pages = Math.max(1, Math.ceil(visible / per));
  if (!keepPage) page = 1;
  page = Math.min(Math.max(1, page), pages);
  matches.forEach((e, i) => e.card.classList.toggle('is-off-page', i < (page - 1) * per || i >= page * per));
  renderPager();
  if (!keepPage) syncPageParam();
  empty.classList.toggle('is-shown', visible === 0);
  if (before) glide(before);
  countSearch(query, visible > 0);
  // "Show all themes" under the grid, while a search or filter hides some.
  const filtered = Boolean(query || base !== 'all' || tag);
  if (viewAll) viewAll.parentElement.hidden = !filtered;
  if (announce) {
    status.textContent = filtered ? `${visible} ${visible === 1 ? 'theme' : 'themes'} found${pages > 1 ? `, page 1 of ${pages}` : ''}` : '';
  }
}

// A search is counted once the visitor stops typing for a moment, so "h",
// "ho", "hor"... on the way to "horror" don't all count.
let searchTimer = 0;
let lastSearch = '';
function countSearch(query, matched) {
  clearTimeout(searchTimer);
  if (query.length < 2 || query === lastSearch) return;
  searchTimer = setTimeout(() => {
    lastSearch = query;
    recordSearch(query, matched);
  }, 1500);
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

// --- surprise me: a random theme among the ones shown ---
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

// --- the toolbar stays at the top of the screen while scrolling the gallery ---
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
if (params.get('tag')) setTag(params.get('tag'));
if (q) { search.value = q.slice(0, 100); if (headerInput) headerInput.value = search.value; }
update({ announce: Boolean(q || params.get('tag')), animate: false, keepPage: true });
lastPer = perPage();
pruneTagChips();

// --- counts ---
trackDownloads(grid, (slug, total) => {
  const entry = bySlug.get(slug);
  if (!stats || !entry) return;
  stats.set(slug, { ...statsFor(stats, slug), downloads: total });
  setCardStats(entry.card, stats.get(slug));
});

const statsReady = loadStats().then((map) => {
  stats = map;
  statsLoaded = true;
  showStats(grid, stats);
  // Without counts, sorting by them would do nothing.
  const off = !stats ? ['trending', 'downloads', 'likes'] : stats.trending ? [] : ['trending'];
  for (const value of off) sort.querySelector(`option[value="${value}"]`).disabled = true;
  if (off.includes(sort.value)) sort.value = 'featured';
  if (sort.value !== 'featured') update({ announce: false, animate: false, keepPage: true });
});

// --- approved uploads ---
const uploadsReady = loadApprovedThemes(readManifest().map((t) => t.slug)).then((uploads) => {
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
  if (askedPage) page = askedPage;
  update({ announce: false, animate: false, keepPage: true });
});

// --- the gate: everything at once ---
// Wait for the counts and uploads (they can change the order and fill in each
// card), then for the covers of the cards on screen, at most about 1.8s in
// all, so a slow connection still sees the page promptly.
(async () => {
  const deadline = performance.now() + 1800;
  await Promise.race([Promise.all([statsReady, uploadsReady]).catch(() => {}), wait(1200)]);
  const minis = cardsInView().map((c) => c.querySelector('.mini')).filter(Boolean);
  await loadCovers(minis, { timeout: Math.max(150, deadline - performance.now()) });
  ready = true;
  allCards().forEach(revealCard);
  grid.classList.add('is-ready');
})();
