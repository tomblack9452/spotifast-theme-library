// Spotifast preview component.
//
// A recreated Spotifast home screen, coloured entirely by the 17 theme keys
// through CSS custom properties (see src/css/preview.css). Two sizes:
//
//   miniMarkup() / hydrateArt(root)  static miniature used on theme cards
//   createPreview(host, options)     full interactive 1280x720 mock, scaled
//                                    to fit its host
//
// Artwork is generated SVG and every name is a placeholder. No user text is
// ever placed in the mock, so the markup strings below are constants.
//
// This module touches the DOM only inside its functions, so the build script
// can import it in Node to render card markup ahead of time.

import { THEME_KEYS, cssVar, resolvePalette } from './theme-format.js';

export { resolvePalette };

/* ---------- theme -> CSS variables ---------- */

/** Inline style text for a resolved palette: "--window:#0b0909;--panel:..." */
export const cssVars = (palette) => THEME_KEYS.map((k) => `${cssVar(k)}:${palette[k]}`).join(';');

/** Apply a resolved palette (all 17 keys) to an element. */
export function applyPalette(el, palette, base = 'dark') {
  for (const k of THEME_KEYS) el.style.setProperty(cssVar(k), palette[k]);
  el.style.colorScheme = base === 'light' ? 'light' : 'dark';
}

/** Apply a theme file object ({ base, colors }) to an element. */
export const applyTheme = (el, theme) => applyPalette(el, resolvePalette(theme), theme && theme.base);

/* ---------- icons ---------- */

const I = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16.5 16.5L21 21',
  library: 'M5 4v16M10 4v16M15 5l4 15', plus: 'M12 5v14M5 12h14', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  sidebar: 'M4 5h16v14H4zM9 5v14', cl: 'M15 5l-7 7 7 7', cr: 'M9 5l7 7-7 7',
  shuffle: 'M3 7h4c4 0 5 10 9 10h5M3 17h4c1.5 0 2.5-1.5 3.5-3M14 8c.8-.9 1.2-1 2-1h5M18 4l3 3-3 3M18 14l3 3-3 3',
  repeat: 'M4 11V9a3 3 0 013-3h12M16 3l3 3-3 3M20 13v2a3 3 0 01-3 3H5M8 21l-3-3 3-3',
  heart: 'M12 20s-7-4.5-7-10a4 4 0 017-2.5A4 4 0 0119 10c0 5.5-7 10-7 10z',
  pin: 'M9 3h6l-1 6 3 3v2H7v-2l3-3zM12 14v7', vol: 'M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 010 6M19 7a7 7 0 010 10',
  mic: 'M12 3a3 3 0 013 3v6a3 3 0 01-6 0V6a3 3 0 013-3zM6 11a6 6 0 0012 0M12 17v4',
  queue: 'M4 6h12M4 11h12M4 16h7M16 14l5 3-5 3z', dev: 'M3 5h18v10H3zM8 19h8M12 15v4',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', shrink: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  gear: 'M12 9a3 3 0 100 6 3 3 0 000-6zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M17.7 6.3l-1.4 1.4M7.7 16.3l-1.4 1.4',
  min: 'M5 12h14', max: 'M6 6h12v12H6z', x: 'M6 6l12 12M18 6L6 18', warn: 'M12 4l9 16H3zM12 10v4M12 17v.5',
  add: 'M4 6h12M4 11h12M4 16h7M18 14v6M15 17h6', user: 'M12 4a4 4 0 100 8 4 4 0 000-8zM5 20c0-4 3-6 7-6s7 2 7 6',
  share: 'M12 4v11M7 9l5-5 5 5M5 14v6h14v-6', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
};
const FILLED = {
  play: 'M8 5v14l11-7z', pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
  prev: 'M7 5h2v14H7zM20 5v14L10 12z', next: 'M15 5h2v14h-2zM4 5v14l10-7z',
};

const ic = (n, cls = 'ic', style = '') => {
  const s = style ? ` style="${style}"` : '';
  return FILLED[n]
    ? `<span class="${cls}"${s} aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="${FILLED[n]}"/></svg></span>`
    : `<span class="${cls}"${s} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${I[n]}"/></svg></span>`;
};

/* ---------- generated artwork ---------- */

const artCache = new Map();

/** CSS background-image value for placeholder cover art number `seed`. */
export function art(seed) {
  if (artCache.has(seed)) return artCache.get(seed);
  const h1 = (seed * 47 + 20) % 360, h2 = (h1 + 40 + (seed * 13) % 90) % 360, t = seed % 4;
  const c1 = `hsl(${h1} 55% 30%)`, c2 = `hsl(${h2} 65% 52%)`, c3 = `hsl(${(h2 + 30) % 360} 85% 72%)`;
  let s = '';
  if (t === 0) s = `<circle cx="66" cy="60" r="28" fill="${c3}" opacity=".85"/><circle cx="66" cy="60" r="14" fill="${c1}" opacity=".7"/>`;
  if (t === 1) s = `<polygon points="0,70 100,20 100,45 0,95" fill="${c3}" opacity=".8"/><polygon points="0,40 100,-10 100,10 0,60" fill="${c3}" opacity=".45"/>`;
  if (t === 2) s = `<circle cx="50" cy="50" r="38" fill="none" stroke="${c3}" stroke-width="5" opacity=".8"/><circle cx="50" cy="50" r="24" fill="none" stroke="${c3}" stroke-width="5" opacity=".6"/><circle cx="50" cy="50" r="10" fill="${c3}" opacity=".9"/>`;
  if (t === 3) s = `<polygon points="0,100 0,62 28,38 50,66 74,30 100,64 100,100" fill="${c1}" opacity=".85"/><circle cx="72" cy="24" r="10" fill="${c3}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/>${s}</svg>`;
  const v = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  artCache.set(seed, v);
  return v;
}

const COVERS = new URL('../img/covers/', import.meta.url).href;

/** Paint art into every [data-s] element under root: the real cover named by
 * data-img layered over generated art number data-s, which shows instead if
 * the cover file is missing. */
export function hydrateArt(root) {
  root.querySelectorAll('[data-s]').forEach((el) => {
    const gen = art(+el.dataset.s);
    el.style.backgroundImage = el.dataset.img ? `url("${COVERS}${el.dataset.img}.webp"), ${gen}` : gen;
  });
}

/** data-s (and data-img when a real cover exists) for one cover element. */
const coverAttrs = (seed, img) => `data-s="${seed}"${img ? ` data-img="${img}"` : ''}`;

/* ---------- placeholder content ---------- */

// Real albums, podcasts and playlists. Covers live in img/covers (the last
// field of an entry); an entry without one gets generated art. Crowquill's
// "Slept with Cannula" is the featured album and what's playing.
// cover: file name in img/covers without .webp; empty uses generated art.
const FEATURED = { album: 'Slept with Cannula', artist: 'Crowquill', cover: '' };
// [title, subtitle, art seed, pinned, cover]
const LIB = [['Liked Songs', 'Playlist · 214 songs', 1, true], [FEATURED.album, `Album · ${FEATURED.artist}`, 2, false, FEATURED.cover], ['Your Episodes', 'Saved episodes', 3], ['The AutoAlex Podcast', 'Podcast · The AutoAlex Podcast', 4, false, 'autoalex'], ['[id]', 'Album · Veil Of Maya', 5, false, 'id'], ['The WAN Show', 'Podcast · Linus Tech Tips', 6, false, 'wan-show'], ['Cold Visions', 'Album · Bladee', 7, false, 'cold-visions'], ['Beyond Cops. Beyond God.', 'Album · Waking the Cadaver', 8, false, 'beyond-cops'], ['JaackMaate’s Happy Hour', 'Podcast · Spotify Studios', 9, false, 'happy-hour'], ['The Weak’s End', 'Album · Emery', 10, false, 'weaks-end']];
// [title, cover]
const QUICK = [[FEATURED.album, FEATURED.cover], ['The Weak’s End', 'weaks-end'], ['Cold Visions', 'cold-visions'], ['[id]', 'id'], ['Sulfur Surfer 3Dlux', 'sulfur-surfer'], ['Beyond Cops. Beyond God.', 'beyond-cops'], ['Foreshadowing Our Demise', 'foreshadowing'], ['PROTOTYPE', 'prototype']];
// [title, subtitle, tag, cover]
const SHELVES = [
  ['Recents', [[FEATURED.album, `Album · ${FEATURED.artist}`, 'NEW', FEATURED.cover], ['PROTOTYPE', 'Single · Bring Me The Horizon', '', 'prototype'], ['The Weak’s End', 'Album · Emery', '', 'weaks-end'], ['Cold Visions', 'Album · Bladee', '', 'cold-visions'], ['Is Jensen Going To Jail?', 'Episode · The WAN Show', '', 'wan-show'], ['Sulfur Surfer 3Dlux', 'Album · Bladee', '', 'sulfur-surfer'], ['Beyond Cops. Beyond God.', 'Album · Waking the Cadaver', '', 'beyond-cops'], ['Alan Carr: Castle Life, Chatty Man & a Great Big Bucket List', 'Episode · The Romesh Ranganathan Show', '', 'alan-carr'], ['Foreshadowing Our Demise', 'Album · Skinless', '', 'foreshadowing'], ['Demo 2006', 'Album · Waking the Cadaver', '', 'demo-2006'], ['Authority Through Intimidation', 'Album · Waking the Cadaver', '', 'authority'], ['[id]', 'Album · Veil Of Maya', '', 'id']]],
  ['Your shows', [['JaackMaate’s Happy Hour', 'Spotify Studios', '', 'happy-hour'], ['C.R.E.A.M. (The TDC Podcast)', 'Cars Rule Ltd', '', 'cream'], ['The WAN Show', 'Linus Tech Tips', '', 'wan-show'], ['100 Questions with Tom Simons', 'Tom Simons', '', '100-questions'], ['jackass the podcast', 'Headgum', '', 'jackass'], ['The AutoAlex Podcast', 'The AutoAlex Podcast', '', 'autoalex']]],
  ['Made for you', [['Release Radar', 'Catch all the latest music from artists you follow, plus new picks.', 'RADAR'], ['Daily Mix 1', 'Veil Of Maya, Bring Me The Horizon, Emery and more', '01'], ['Daily Mix 2', 'Skinless, Waking the Cadaver, Disengagement and more', '02'], ['Daily Mix 3', 'Kreator, Type O Negative and more', '03'], ['Daily Mix 4', 'Bladee and more', '04'], ['Discover Weekly', 'Your shortcut to hidden gems, deep cuts and new finds.', 'NEW']]],
];
const TRACK_SECONDS = 342; // 5:42

/* ---------- miniature ---------- */

const MINI_TILES = [[11, FEATURED.album, FEATURED.cover], [12, 'The Weak’s End', 'weaks-end'], [13, 'Cold Visions', 'cold-visions'], [14, '[id]', 'id'], [15, 'Sulfur Surfer 3Dlux', 'sulfur-surfer'], [16, 'PROTOTYPE', 'prototype']];

/**
 * Markup for the card miniature. Colours come from the 17 CSS variables on
 * any ancestor; call hydrateArt() on it (or an ancestor) to paint the art.
 * Hover/focus effects apply when an ancestor has the class "mini-host".
 */
export function miniMarkup() {
  return '<div class="mini" aria-hidden="true"><div class="m-body"><div class="m-side"><i class="m-nav"></i><i class="m-nav"></i><u data-s="1"></u><u data-s="2"></u><u data-s="3"></u></div>' +
    '<div class="m-main"><div class="m-h">Good afternoon</div><div class="m-tiles">' +
    MINI_TILES.map(([s, n, img]) => `<div class="m-tile"><u ${coverAttrs(s, img)}></u><span>${n}</span><em></em></div>`).join('') +
    '</div><div class="m-cards"><div class="m-card"><u data-s="31" data-img="happy-hour"></u><b></b><s></s></div><div class="m-card"><u data-s="32" data-img="wan-show"></u><b></b><s></s></div></div></div></div>' +
    '<div class="m-player"><u ' + coverAttrs(1, FEATURED.cover) + '></u><div class="m-meta"><b></b><s></s></div><i class="m-heart"></i><i class="m-play"></i><div class="m-prog"></div></div></div>';
}

/* ---------- full preview ---------- */

function appMarkup() {
  let seed = 3;
  const rows = LIB.map((r) => `<div class="row"><div class="cov" ${coverAttrs(r[2], r[4])}></div><div class="t"><b>${r[0]}</b><span>${r[1]}</span></div>${r[3] ? ic('pin', 'ic pin') : ''}</div>`).join('');
  const chips = ['Playlists', 'Albums', 'Artists', 'Podcasts'].map((c, i) => `<button type="button" class="softbtn${i ? '' : ' sel'}" aria-pressed="${!i}">${c}</button>`).join('');
  const quick = QUICK.map(([q, img], i) => `<div class="tile"><div class="cov" ${coverAttrs(i + 11, img)}></div><b>${q}</b><button type="button" class="playbtn" aria-label="Play ${q}">${ic('play')}</button></div>`).join('');
  const shelves = SHELVES.map(([h, items]) => `<div class="shelf"><h3>${h}</h3><div class="cards">${items.map((it) => `<div class="card"><div class="cov" ${coverAttrs((seed += 1) + 20, it[3])}>${it[2] ? `<span class="tag">${it[2]}</span>` : ''}<button type="button" class="playbtn" aria-label="Play ${it[0]}">${ic('play')}</button></div><b>${it[0]}</b><span>${it[1]}</span></div>`).join('')}</div></div>`).join('');

  return `
<div class="titlebar"><div class="logo"><i>${ic('play', 'ic', 'width:8px;height:8px')}</i>Spotifast</div><div class="win"><span>${ic('min')}</span><span>${ic('max')}</span><span>${ic('x')}</span></div></div>
<div class="body">
 <aside class="side">
  <nav class="nav" aria-label="Preview navigation"><button type="button" class="on" aria-pressed="true">${ic('home')}Home</button><button type="button" aria-pressed="false">${ic('search')}Search</button></nav>
  <div class="lib">
   <div class="lib-head">${ic('library')}<b>Library</b><button type="button" aria-label="Search library">${ic('search')}</button><button type="button" aria-label="Create">${ic('plus')}</button><button type="button" aria-label="Grid view">${ic('grid')}</button><button type="button" aria-label="Collapse">${ic('sidebar')}</button></div>
   <div class="chips" data-r="chips">${chips}</div>
   <div class="sortrow"><button type="button" class="softbtn">Recently played</button><button type="button" class="softbtn">By You</button></div>
   <div class="rows">${rows}</div>
  </div>
  <div class="nowart" ${coverAttrs(1, FEATURED.cover)}></div>
 </aside>
 <section class="main">
  <div class="wash" data-r="wash"></div>
  <div class="topbar">
   <button type="button" class="circ" aria-label="Back">${ic('cl')}</button><button type="button" class="circ" aria-label="Forward">${ic('cr')}</button>
   <label class="search">${ic('search')}<input placeholder="What do you want to play?" aria-label="Search the preview"></label>
   <div class="top-r"><button type="button" aria-label="Mini player">${ic('shrink')}</button><button type="button" aria-label="Settings">${ic('gear')}</button><div class="avatar"></div></div>
  </div>
  <div class="scroll" data-r="scroll">
   <h2 class="hello">Good afternoon</h2>
   <div class="quick">${quick}</div>
   <div>${shelves}</div>
  </div>
 </section>
</div>
<footer class="player">
 <div class="np"><div class="cov" ${coverAttrs(1, FEATURED.cover)}></div><div><b>${FEATURED.album}</b><span>${FEATURED.artist}</span></div><button type="button" class="heart" data-r="heart" aria-label="Like" aria-pressed="false">${ic('heart')}</button></div>
 <div class="center">
  <div class="ctrls"><button type="button" data-r="shuffle" aria-label="Shuffle" aria-pressed="false">${ic('shuffle')}</button><button type="button" aria-label="Previous">${ic('prev')}</button><button type="button" class="pbtn" data-r="play" aria-label="Pause">${ic('pause')}</button><button type="button" aria-label="Next">${ic('next')}</button><button type="button" data-r="repeat" aria-label="Repeat" aria-pressed="false">${ic('repeat')}</button></div>
  <div class="seek"><span data-r="elapsed">2:16</span><div class="bar" data-r="seek" style="--p:40%" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuemax="100" aria-valuenow="40"><i></i><u></u></div><span>5:42</span></div>
 </div>
 <div class="right"><button type="button" aria-label="Friends">${ic('user')}</button><button type="button" aria-label="Lyrics">${ic('mic')}</button><button type="button" aria-label="Queue">${ic('queue')}</button><button type="button" aria-label="Devices">${ic('dev')}</button><button type="button" aria-label="Volume">${ic('vol')}</button><div class="bar" data-r="vol" style="--p:65%" role="slider" tabindex="0" aria-label="Volume" aria-valuemin="0" aria-valuemax="100" aria-valuenow="65"><i></i><u></u></div><button type="button" aria-label="Full screen">${ic('full')}</button></div>
</footer>
<div class="menu" data-r="menu" hidden role="menu" aria-label="Card actions">
 <button type="button" role="menuitem" tabindex="-1">${ic('add')}Add to queue</button><button type="button" role="menuitem" tabindex="-1">${ic('user')}Go to artist</button><button type="button" role="menuitem" tabindex="-1">${ic('share')}Share</button><hr>
 <button type="button" role="menuitem" tabindex="-1" class="warn">${ic('warn')}Unavailable offline</button><button type="button" role="menuitem" tabindex="-1" class="bad">${ic('trash')}Remove from library</button>
</div>`;
}

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * Mount the full interactive preview inside `host`. The host keeps its own
 * styling (border, radius); the 1280x720 mock is scaled to its width, up or
 * down, so it always fills the frame.
 *
 * @param {HTMLElement} host
 * @param {{ palette?: object, base?: 'dark'|'light', theme?: object, label?: string }} [options]
 *   Pass a resolved `palette` (+ `base`) or a raw `theme` file object.
 * @returns {{ app: HTMLElement, setPalette(p: object, base?: string): void, setTheme(t: object): void, destroy(): void }}
 */
export function createPreview(host, options = {}) {
  const stage = document.createElement('div');
  stage.className = 'sf-stage';
  const app = document.createElement('div');
  app.className = 'sf-app';
  app.setAttribute('role', 'region');
  app.setAttribute('aria-label', options.label || 'Interactive Spotifast preview');
  app.innerHTML = appMarkup();
  stage.appendChild(app);
  host.replaceChildren(stage);
  hydrateArt(app);

  const $ = (r) => app.querySelector(`[data-r="${r}"]`);
  const cleanups = [];
  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    cleanups.push(() => target.removeEventListener(type, fn, opts));
  };

  /* theme */
  const api = {
    app,
    setPalette(palette, base = 'dark') { applyPalette(app, palette, base); },
    setTheme(theme) { applyTheme(app, theme); },
    destroy() {
      cleanups.forEach((fn) => fn());
      host.replaceChildren();
      host.style.height = '';
    },
  };
  if (options.palette) api.setPalette(options.palette, options.base);
  else if (options.theme) api.setTheme(options.theme);

  /* scaling */
  const fit = () => {
    const w = host.clientWidth;
    if (!w) return;
    const s = w / 1280;
    stage.style.transform = `scale(${s})`;
    const border = host.offsetHeight - host.clientHeight;
    host.style.height = `${720 * s + border}px`;
  };
  const ro = new ResizeObserver(fit);
  ro.observe(host);
  cleanups.push(() => ro.disconnect());
  fit();

  /* toggles */
  const toggle = (btn, cls) => {
    const v = btn.classList.toggle(cls);
    btn.setAttribute('aria-pressed', String(v));
  };
  ['shuffle', 'repeat'].forEach((r) => on($(r), 'click', () => toggle($(r), 'on')));
  on($('heart'), 'click', () => toggle($('heart'), 'on'));
  app.querySelectorAll('.nav button').forEach((b) => on(b, 'click', () => {
    app.querySelectorAll('.nav button').forEach((x) => { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); });
    b.classList.add('on');
    b.setAttribute('aria-pressed', 'true');
  }));
  $('chips').querySelectorAll('.softbtn').forEach((b) => on(b, 'click', () => {
    $('chips').querySelectorAll('.softbtn').forEach((x) => { x.classList.remove('sel'); x.setAttribute('aria-pressed', 'false'); });
    b.classList.add('sel');
    b.setAttribute('aria-pressed', 'true');
  }));

  /* seek and volume */
  const seek = $('seek'), vol = $('vol'), elapsed = $('elapsed');
  const setBar = (bar, pct) => {
    const p = Math.max(0, Math.min(100, pct));
    bar.style.setProperty('--p', `${p.toFixed(1)}%`);
    bar.setAttribute('aria-valuenow', String(Math.round(p)));
    if (bar === seek) {
      const t = fmtTime((p / 100) * TRACK_SECONDS);
      elapsed.textContent = t;
      bar.setAttribute('aria-valuetext', `${t} of ${fmtTime(TRACK_SECONDS)}`);
    } else {
      bar.setAttribute('aria-valuetext', `${Math.round(p)}%`);
    }
  };
  const barValue = (bar) => parseFloat(bar.style.getPropertyValue('--p')) || 0;
  setBar(seek, 40);
  setBar(vol, 65);
  [seek, vol].forEach((bar) => {
    const fromPointer = (e) => {
      const r = bar.getBoundingClientRect(); // already scaled with the stage
      setBar(bar, ((e.clientX - r.left) / r.width) * 100);
    };
    on(bar, 'pointerdown', (e) => {
      fromPointer(e);
      bar.setPointerCapture(e.pointerId);
      bar.onpointermove = fromPointer;
    });
    on(bar, 'pointerup', () => { bar.onpointermove = null; });
    on(bar, 'lostpointercapture', () => { bar.onpointermove = null; });
    on(bar, 'keydown', (e) => {
      const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 10, PageDown: -10 }[e.key];
      if (step) setBar(bar, barValue(bar) + step);
      else if (e.key === 'Home') setBar(bar, 0);
      else if (e.key === 'End') setBar(bar, 100);
      else return;
      e.preventDefault();
    });
  });

  /* play / pause: the seek bar advances once a second while playing */
  const pp = $('play');
  let playing = true;
  const tick = setInterval(() => {
    if (!playing || document.hidden || !app.isConnected) return;
    const next = barValue(seek) + 100 / TRACK_SECONDS;
    setBar(seek, next >= 100 ? 0 : next);
  }, 1000);
  cleanups.push(() => clearInterval(tick));
  on(pp, 'click', () => {
    playing = !playing;
    pp.innerHTML = ic(playing ? 'pause' : 'play');
    pp.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  });

  /* context menu: right-click, the context-menu key or Shift+F10 on a card */
  const menu = $('menu');
  const items = [...menu.querySelectorAll('button')];
  let opener = null;
  const scale = () => app.getBoundingClientRect().width / 1280 || 1;
  const closeMenu = (refocus) => {
    if (menu.hidden) return;
    menu.hidden = true;
    if (refocus && opener) opener.focus();
    opener = null;
  };
  const openMenu = (clientX, clientY, viaKeyboard) => {
    const s = scale(), r = app.getBoundingClientRect();
    menu.hidden = false;
    let x = (clientX - r.left) / s, y = (clientY - r.top) / s;
    x = Math.max(8, Math.min(x, 1280 - menu.offsetWidth - 8));
    y = Math.max(8, Math.min(y, 720 - menu.offsetHeight - 8));
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    if (viaKeyboard) items[0].focus();
  };
  // Browsers report coordinates for keyboard-opened menus too, so remember
  // whether the menu key (or Shift+F10) was just pressed.
  let menuKey = false;
  on(app, 'keydown', (e) => {
    menuKey = e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey);
    if (menuKey) setTimeout(() => { menuKey = false; }, 0);
  });
  on(app, 'contextmenu', (e) => {
    const t = e.target.closest('.card,.tile,.row');
    if (!t) { closeMenu(); return; }
    e.preventDefault();
    const keyboard = menuKey || (e.button !== 2 && e.clientX === 0 && e.clientY === 0);
    menuKey = false;
    opener = keyboard ? document.activeElement : null;
    if (keyboard) {
      const r = t.getBoundingClientRect();
      openMenu(r.left + 12, r.top + r.height / 2, true);
    } else {
      openMenu(e.clientX, e.clientY, false);
    }
  });
  on(menu, 'keydown', (e) => {
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') items[(i + 1) % items.length].focus();
    else if (e.key === 'ArrowUp') items[(i - 1 + items.length) % items.length].focus();
    else if (e.key === 'Home') items[0].focus();
    else if (e.key === 'End') items[items.length - 1].focus();
    else if (e.key === 'Tab') { closeMenu(true); }
    else return;
    e.preventDefault();
  });
  items.forEach((b) => on(b, 'click', () => closeMenu(true)));
  on(document, 'pointerdown', (e) => { if (!menu.contains(e.target)) closeMenu(); });
  on(document, 'keydown', (e) => { if (e.key === 'Escape') closeMenu(true); });

  /* scrolling: close the menu and move the tint wash with the content */
  const scr = $('scroll'), wash = $('wash');
  on(scr, 'scroll', () => {
    closeMenu();
    wash.style.transform = `translateY(${-scr.scrollTop}px)`;
  }, { passive: true });

  return api;
}
