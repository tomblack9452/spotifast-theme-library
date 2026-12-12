// Home page: card reveals, live search, install-step reveal, and approved
// uploads added after the built-in themes.

import { canReveal, initHeader, onceVisible, readManifest } from './site.js';
import { hydrateArt } from './preview.js';
import { createCard } from './cards.js';
import { loadApprovedThemes } from './library.js';

initHeader();

const grid = document.getElementById('theme-grid');
const allCards = () => Array.from(grid.querySelectorAll('.theme-card'));
hydrateArt(grid);

/* ---- card reveal: row by row, 80ms left-to-right stagger ---- */
let cardObserver = null;
if (canReveal) {
  cardObserver = new IntersectionObserver((entries) => {
    const cards = allCards();
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const card = entry.target;
      const fieldDelay = (cards.indexOf(card) % 4) * 80;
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
export function revealCard(card) {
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

/* ---- live search ---- */
const input = document.getElementById('theme-search');
const form = document.querySelector('[data-search-form]');
const empty = document.getElementById('empty-search');
const status = document.getElementById('search-status');

export function applySearch() {
  const query = input.value.trim().toLowerCase();
  let visible = 0;
  for (const card of allCards()) {
    const match = !query || (card.dataset.name || '').toLowerCase().includes(query);
    card.classList.toggle('is-hidden', !match);
    if (match) visible += 1;
  }
  empty.classList.toggle('is-shown', visible === 0);
  status.textContent = query ? `${visible} ${visible === 1 ? 'theme' : 'themes'} found` : '';
}

/* ---- approved uploads ---- */
loadApprovedThemes(readManifest().map((t) => t.slug)).then((uploads) => {
  if (!uploads.length) return;
  const before = document.getElementById('empty-search');
  for (const theme of uploads) {
    const card = createCard(theme);
    hydrateArt(card);
    grid.insertBefore(card, before);
    revealCard(card);
  }
  if (input && input.value.trim()) applySearch();
});

if (input) {
  input.addEventListener('input', applySearch);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    document.getElementById('themes').scrollIntoView({ behavior: canReveal ? 'smooth' : 'auto' });
  });
  // Arriving from another page's search: /?q=term#themes
  const q = new URLSearchParams(location.search).get('q');
  if (q) {
    input.value = q;
    applySearch();
  }
}
