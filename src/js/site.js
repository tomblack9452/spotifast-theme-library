// Behaviour shared by every page: header search pill, scroll reveals, and
// reading the theme manifest that the build inlines into each page.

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
  onceVisible(document.getElementById('site-footer'), (el) => el.classList.add('is-visible'), 0.1);
}
