// Behaviour shared by every page: header search pill and Login button,
// scroll reveals, and reading the theme manifest the build inlines into pages.

import { backendConfigured, storedUser } from './backend.js';

export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const canReveal = !reducedMotion && 'IntersectionObserver' in window;

/** Run `fn` once when `el` scrolls into view (immediately if reveals are off). */
export function onceVisible(el, fn, threshold = 0.1) {
  if (!el) return;
  if (!canReveal) { fn(el); return; }
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      io.disconnect();
      fn(el);
    }
  }, { threshold });
  io.observe(el);
}

/** Manifest entries inlined by the build: [{ slug, name, base, palette, file, ... }] */
export function readManifest() {
  const el = document.getElementById('theme-manifest');
  try {
    return JSON.parse(el.textContent).themes || [];
  } catch {
    return [];
  }
}

export function initHeader() {
  const form = document.querySelector('[data-search-form]');
  const input = form && form.querySelector('input');
  if (form && input) {
    // The pill is a form so Enter can search from any page; keep the design's
    // "click anywhere on the pill to type" behaviour.
    form.addEventListener('click', (e) => { if (e.target !== input) input.focus(); });
  }
  initLogin();
  onceVisible(document.getElementById('site-footer'), (el) => el.classList.add('is-visible'), 0.1);
}

/**
 * Header Login button: a link to the upload page, which offers the sign-in
 * choices (GitHub, Google, email). Signed in, it reads "My themes".
 */
function initLogin() {
  const link = document.querySelector('[data-login]');
  if (!link) return;
  if (!backendConfigured) { link.hidden = true; return; }
  // A sign-in email link that landed on a page without the sign-in block (for
  // example the home page, if Supabase fell back to the Site URL): finish it on
  // the upload page.
  const params = new URLSearchParams(location.search);
  if (params.has('token_hash') && !document.querySelector('[data-signin]')) {
    location.replace(link.href.replace(/[?#].*$/, '') + location.search);
    return;
  }
  refreshLogin();
}

/**
 * Update the header button from the stored session. Pages that finish a
 * sign-in (the GitHub redirect lands on them) call this once it is saved.
 */
export function refreshLogin() {
  const link = document.querySelector('[data-login]');
  if (!link || !backendConfigured) return;
  link.querySelector('.link-underline').textContent = storedUser() ? 'My themes' : 'Login';
}
