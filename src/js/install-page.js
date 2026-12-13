// Install guide: show the steps for the visitor's operating system (they can
// switch), and copy buttons for folder paths and commands.
import { initHeader } from './site.js';

initHeader();

const OS_KEY = 'install-os';
const guide = document.getElementById('install-guide');
const buttons = [...document.querySelectorAll('[data-os-pick]')];

function detectOs() {
  const p = (navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || '').toLowerCase();
  if (p.includes('mac') || p.includes('iphone') || p.includes('ipad')) return 'mac';
  if (p.includes('linux') || p.includes('x11') || p.includes('cros')) return 'linux';
  return 'windows';
}

function setOs(os) {
  guide.dataset.os = os;
  for (const b of buttons) {
    const on = b.dataset.osPick === os;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  }
  // An element tagged for several systems ("windows mac") shows for each.
  document.querySelectorAll('[data-os]').forEach((el) => {
    if (el === guide) return;
    el.hidden = !el.dataset.os.split(' ').includes(os);
  });
}

let saved = null;
try { saved = localStorage.getItem(OS_KEY); } catch { /* storage blocked */ }
setOs(['windows', 'mac', 'linux'].includes(saved) ? saved : detectOs());

for (const b of buttons) {
  b.addEventListener('click', () => {
    setOs(b.dataset.osPick);
    try { localStorage.setItem(OS_KEY, b.dataset.osPick); } catch { /* storage blocked */ }
  });
}

for (const btn of document.querySelectorAll('[data-copy]')) {
  btn.addEventListener('click', async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(btn.dataset.copy); ok = true; } catch { /* clipboard blocked */ }
    if (!ok) {
      // Fallback: select the text so it can be copied by hand.
      const code = btn.previousElementSibling;
      const range = document.createRange();
      range.selectNodeContents(code);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    btn.textContent = ok ? 'Copied' : 'Selected';
    btn.classList.toggle('is-done', ok);
    clearTimeout(btn._t);
    btn._t = setTimeout(() => { btn.textContent = 'Copy'; btn.classList.remove('is-done'); }, 1600);
  });
}

// "On this page": mark the section being read.
const links = new Map([...document.querySelectorAll('.ig-toc a')].map((a) => [a.getAttribute('href').slice(1), a]));
if ('IntersectionObserver' in window) {
  const visible = new Set();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) (e.isIntersecting ? visible.add(e.target.id) : visible.delete(e.target.id));
    const first = [...links.keys()].find((id) => visible.has(id));
    if (!first) return;
    for (const [id, a] of links) {
      a.classList.toggle('is-current', id === first);
      if (id === first) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    }
  }, { rootMargin: '-20% 0px -55% 0px' });
  for (const id of links.keys()) { const el = document.getElementById(id); if (el) io.observe(el); }
}
