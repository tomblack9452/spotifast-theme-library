// Behaviour shared by every page: header search pill and Login button,
// scroll reveals, the visit counter, and reading the theme manifest the build
// inlines into pages.

import { SUPABASE_KEY, SUPABASE_URL } from './config.js';
import { backendConfigured, pendingEmail, storedAdmin, storedUser } from './backend.js';
import { visitSource, visitorKind } from './visitor-kind.js';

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
    // "/" jumps to search from anywhere, unless typing somewhere already. On
    // the home page that is the gallery's own search box.
    document.addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const t = e.target;
      if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest('dialog[open], [popover]:popover-open')) return;
      const target = document.getElementById('gallery-search');
      const box = target && target.offsetParent ? target : input;
      e.preventDefault();
      box.focus();
      box.select();
    });
    input.setAttribute('aria-keyshortcuts', '/');
  }
  initLogin();
  initThemeSwitch();
  onceVisible(document.getElementById('site-footer'), (el) => el.classList.add('is-visible'), 0.1);
  countVisit();
}

// One page view for the analytics page. The database keeps daily totals only
// (see the visits migration). Admin pages and automated browsers aren't counted.
function countVisit() {
  if (!backendConfigured || navigator.webdriver || location.pathname.includes('/admin/')) return;
  const send = () => fetch(`${SUPABASE_URL}/rest/v1/rpc/record_visit`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...visitorKind(), source: visitSource() }),
    keepalive: true,
  }).catch(() => {});
  if ('requestIdleCallback' in window) requestIdleCallback(send, { timeout: 3000 });
  else setTimeout(send, 1000);
}

/**
 * Header Login button: a link to the profile page, which offers the sign-in
 * choices (GitHub, Google, email) when signed out. Signed in, it reads
 * "Profile"; logged in to an email account that is not confirmed yet,
 * "Confirm email". Upload theme sits beside it.
 */
function initLogin() {
  const link = document.querySelector('[data-login]');
  if (!link) return;
  if (!backendConfigured) {
    link.hidden = true;
    const upload = document.querySelector('[data-upload-link]');
    if (upload) upload.hidden = true;
    return;
  }
  // A sign-in email link that landed on a page without the sign-in block (for
  // example the home page, if Supabase fell back to the Site URL): finish it on
  // the profile page.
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
  // An email account waiting for confirmation counts as logged in, with
  // nothing to do until the address is confirmed.
  link.querySelector('.link-underline').textContent = storedUser() ? 'Profile' : pendingEmail() ? 'Confirm email' : 'Login';
  // Admins get a link to the admin page (remembered on this device once the
  // database has said so; the admin page itself checks again).
  const admin = document.querySelector('[data-admin-link]');
  if (admin) admin.hidden = !storedAdmin();
}

// --- light and dark mode ---

const THEME_KEY = 'sf-theme';

/**
 * Header switch between light and dark mode. The script in partials/head.html
 * applies the saved choice (or the system setting) before first paint; this
 * keeps the switch in step, saves changes, and follows the system setting
 * until the visitor picks one.
 */
function initThemeSwitch() {
  const root = document.documentElement;
  const btn = document.querySelector('[data-theme-switch]');
  if (!btn) return;
  const sync = () => {
    const light = root.dataset.theme === 'light';
    btn.setAttribute('aria-checked', String(light));
    btn.title = light ? 'Switch to dark mode' : 'Switch to light mode';
  };
  sync();
  const flip = () => {
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    try { localStorage.setItem(THEME_KEY, root.dataset.theme); } catch { /* private mode */ }
    sync();
  };
  btn.addEventListener('click', () => {
    // Cross-fade two snapshots of the page (one cheap animation on the GPU)
    // rather than animating the colours of every element. Browsers without
    // view transitions switch at once.
    if (!reducedMotion && document.startViewTransition) document.startViewTransition(flip);
    else flip();
  });
  const system = matchMedia('(prefers-color-scheme: light)');
  system.addEventListener('change', (e) => {
    let saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch { /* private mode */ }
    if (saved) return;
    root.dataset.theme = e.matches ? 'light' : 'dark';
    sync();
  });
}

/** The current colour mode, for widgets that need to be told (Turnstile). */
export const colorMode = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
