// Spotifast preview component.
//
// A recreated Spotifast home screen, coloured entirely by the 17 theme keys
// through CSS custom properties (see src/css/preview.css). Two sizes:
//
//   miniMarkup() / hydrateArt(root)  static miniature used on theme cards
//   createPreview(host, options)     full interactive 1280x720 mock, scaled
//                                    to fit its host
//
// The music shown is real (src/js/preview-data.js); each preview picks its
// own selection, seeded by the theme, with real covers from img/covers and
// generated SVG art for anything without one. No user text is ever placed in
// the mock.
//
// This module touches the DOM only inside its functions, so the build script
// can import it in Node to render card markup ahead of time.

import { THEME_KEYS, cssVar, resolvePalette } from './theme-format.js';
import { FEATURED, ALBUMS, ARTISTS, PODCASTS, EPISODES, TRACKS, DAILY_MIXES, TOP_MIXES } from './preview-data.js';
import {
  MORE_ALBUMS, MORE_ARTISTS, MORE_EPISODES, MORE_PODCASTS, MORE_TRACKS, GENRES,
} from './preview-catalog.js';

export { resolvePalette };

// --- theme -> CSS variables ---

/** Inline style text for a resolved palette: "--window:#0b0909;--panel:..." */
export const cssVars = (palette) => THEME_KEYS.map((k) => `${cssVar(k)}:${palette[k]}`).join(';');

function applyPalette(el, palette, base = 'dark') {
  for (const k of THEME_KEYS) el.style.setProperty(cssVar(k), palette[k]);
  el.style.colorScheme = base === 'light' ? 'light' : 'dark';
}

const applyTheme = (el, theme) => applyPalette(el, resolvePalette(theme), theme && theme.base);

// --- icons ---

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

// --- generated artwork ---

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
export function hydrateArt(root, cardCovers = null) {
  // Cards built into the page carry the build's picks: draw this visit's instead.
  if (SALT) {
    root.querySelectorAll('[data-slug] .mini:not([data-fresh])').forEach((el) => {
      el.outerHTML = miniMarkup(el.closest('[data-slug]').dataset.slug);
    });
  }
  root.querySelectorAll('[data-s]').forEach((el) => {
    const gen = art(+el.dataset.s);
    el.style.backgroundImage = gen;
    if (!el.dataset.img) return;
    // Shelf cards in a full preview load as they scroll into view.
    if (cardCovers && el.closest('.card')) { cardCovers.observe(el); return; }
    // Card miniatures fetch their covers only when the card is near the
    // screen; everything else gets its cover straight away.
    const mini = lazyCovers && el.closest('.mini');
    if (mini) {
      if (!mini.dataset.lazy) { mini.dataset.lazy = '1'; lazyCovers.observe(mini); }
    } else {
      paintCover(el);
    }
  });
}

// Covers shown at 80px or less (card miniatures, quick picks, library rows,
// the player) use the 160px copies in img/covers/sm/, a quarter of the bytes,
// sharp even on 2x screens. Only the shelf cards and the now-playing art,
// which are bigger, load the full-size originals.
function coverUrl(el) {
  const big = !el.closest('.mini') && (el.closest('.card') || el.classList.contains('nowart'));
  return `${big ? COVERS : `${COVERS}sm/`}${el.dataset.img}.webp`;
}

function paintCover(el) {
  el.style.backgroundImage = `url("${coverUrl(el)}"), ${art(+el.dataset.s)}`;
}

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Download and decode images, resolving when all are ready or after `timeout` ms. */
function preload(urls, timeout) {
  const all = Promise.all([...new Set(urls)].map((url) => {
    const img = new Image();
    img.src = url;
    return img.decode().catch(() => {});
  }));
  return Promise.race([all, wait(timeout)]);
}

/**
 * Paint every real cover under `roots` (an element or a list) at once: download them all first (up to
 * `timeout` ms), so they appear together instead of one by one.
 */
export function loadCovers(roots, { timeout = 1500 } = {}) {
  const els = [roots].flat().flatMap((root) => [...root.querySelectorAll('[data-img]')]);
  return preload(els.map(coverUrl), timeout).then(() => els.forEach(paintCover));
}

const lazyCovers = typeof IntersectionObserver === 'function'
  ? new IntersectionObserver((entries, io) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      loadCovers(e.target, { timeout: 2500 }); // a miniature's covers appear together
    }
  }, { rootMargin: '600px 0px' })
  : null;

/** data-s (and data-img when a real cover exists) for one cover element. */
const coverAttrs = (seed, img) => `data-s="${seed}"${img ? ` data-img="${img}"` : ''}`;

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// --- content ---

// In the browser every page load picks different music; at build time (and in
// tests) the same key always gives the same picks.
const SALT = typeof window === 'undefined' ? '' : Math.random().toString(36).slice(2, 8);

/** Small seeded random generator (mulberry32) from a string. */
function seededRandom(key) {
  let h = 1779033703;
  for (const ch of String(key) + SALT) h = Math.imul(h ^ ch.charCodeAt(0), 3432918353), h = (h << 13) | (h >>> 19);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const shuffled = (list, rand) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

// Everything a preview shows, as { title, sub, cover, round, tag }.
const album = (x) => ({ title: x.title, sub: `${x.kind} · ${x.artist}`, cover: x.cover, by: x.artist });
const artist = (x) => ({ title: x.name, sub: 'Artist', cover: x.cover, round: true, by: 'Artist mix' });
const podcast = (x) => ({ title: x.title, sub: `Podcast · ${x.by}`, cover: x.cover, by: x.by });
const show = (x) => ({ title: x.title, sub: x.by, cover: x.cover, by: x.by });
const episode = (x) => ({ title: x.title, sub: `Episode · ${x.show}`, cover: x.cover, by: x.show });
const mix = ([title, sub, tag]) => ({ title, sub, tag, by: tag === 'RADAR' || tag === 'NEW' ? 'Made for you' : sub.split(',')[0].replace(/ and more$/, '') });

/**
 * The selection for one preview. Within a page load the same key always
 * gives the same music, so a theme's card and full preview match. The featured album is
 * always one of the first six quick picks, so the miniatures show it too.
 */
export function pickContent(key = 'spotifast') {
  const rand = seededRandom(key);
  const others = ALBUMS.filter((x) => x !== FEATURED);
  // The library's own shows plus a few more from the wider pool.
  const shows = [...PODCASTS, ...shuffled(MORE_PODCASTS, rand).slice(0, 6)];
  const episodes = [...EPISODES, ...shuffled(MORE_EPISODES, rand).slice(0, 4)];
  const quick = shuffled([
    ...shuffled([...others.map(album), ...shows.map(podcast)], rand).slice(0, 4),
    ...shuffled(MORE_ALBUMS, rand).slice(0, 3).map(album),
  ], rand);
  quick.splice(Math.floor(rand() * 6), 0, album(FEATURED));
  const lib = [
    { title: 'Liked Songs', sub: 'Playlist · 214 songs', pinned: true },
    { title: 'Your Episodes', sub: 'Saved & downloaded episodes' },
    ...shuffled([...ALBUMS.map(album), ...ARTISTS.map(artist), ...shows.map(podcast)], rand).slice(0, 8),
  ];
  // "More like <artist>": an artist from the library with enough related music.
  const seeds = shuffled([...new Set(MORE_ALBUMS.map((x) => x.like).filter(Boolean))], rand);
  const likeShelves = seeds.slice(0, 2).map((name) => [`More like ${name}`, shuffled([
    ...MORE_ALBUMS.filter((x) => x.like === name).map(album),
    ...MORE_ARTISTS.filter((x) => x.like === name).map(artist),
  ], rand).slice(0, 7)]).filter(([, items]) => items.length >= 3);
  const genreShelves = GENRES.map(([genre, heading]) => [heading, shuffled(MORE_ALBUMS.filter((x) => x.genre === genre), rand).slice(0, 7).map(album)])
    .filter(([, items]) => items.length >= 3);
  const extra = shuffled([
    ['Your shows', shuffled(shows, rand).slice(0, 7).map(show)],
    ['Your favorite artists', shuffled(ARTISTS.filter((x) => x.cover), rand).slice(0, 7).map(artist)],
    ['Made for you', [mix(['Release Radar', 'Catch all the latest music from artists you follow, plus new picks.', 'RADAR']), ...shuffled(DAILY_MIXES, rand).slice(0, 5).map(mix), mix(['Discover Weekly', 'Your shortcut to hidden gems, deep cuts and new finds.', 'NEW'])]],
    ['Your top mixes', shuffled(TOP_MIXES, rand).slice(0, 7).map(mix)],
    ['Albums featuring songs you like', shuffled(others, rand).slice(0, 7).map(album)],
    ['Artists you might like', shuffled(MORE_ARTISTS, rand).slice(0, 7).map(artist)],
    ...likeShelves,
    ...genreShelves,
  ], rand).slice(0, 4);
  const recents = shuffled([...ALBUMS.map(album), ...episodes.map(episode), ...shows.map(podcast)], rand).slice(0, 8);
  return {
    quick,
    lib,
    shelves: [['Recents', recents], ...extra],
    tracks: shuffled([...TRACKS, ...shuffled(MORE_TRACKS, rand).slice(0, 14)], rand),
  };
}

// --- miniature ---

/**
 * Markup for the card miniature. Colours come from the 17 CSS variables on
 * any ancestor; call hydrateArt() on it (or an ancestor) to paint the art.
 * Hover/focus effects apply when an ancestor has the class "mini-host".
 * `key` (the theme slug) picks the music, as in the full preview.
 */
export function miniMarkup(key) {
  const c = pickContent(key);
  const side = c.lib.slice(2, 5).map((x, i) => `<u ${coverAttrs(i + 1, x.cover)}${x.round ? ' class="round"' : ''}></u>`).join('');
  const cards = c.shelves[0][1].slice(0, 2).map((x, i) => `<div class="m-card"><u ${coverAttrs(31 + i, x.cover)}${x.round ? ' class="round"' : ''}></u><b>${esc(x.title)}</b><s>${esc(x.sub)}</s></div>`).join('');
  return `<div class="mini"${SALT ? ' data-fresh' : ''} aria-hidden="true"><div class="m-body"><div class="m-side">${ic('home', 'm-nav')}${ic('search', 'm-nav')}${side}</div>` +
    '<div class="m-main"><div class="m-h">Good afternoon</div><div class="m-tiles">' +
    c.quick.slice(0, 6).map((x, i) => `<div class="m-tile"><u ${coverAttrs(11 + i, x.cover)}></u><span>${esc(x.title)}</span><em></em></div>`).join('') +
    `</div><div class="m-cards">${cards}</div></div></div>` +
    `<div class="m-player"><u ${coverAttrs(1, c.tracks[0].cover)}></u><div class="m-meta"><b>${esc(c.tracks[0].title)}</b><s>${esc(c.tracks[0].artist)}</s></div>${ic('heart', 'm-heart')}<span class="m-play">${ic('play', 'ic')}</span><div class="m-prog"></div></div></div>`;
}

// --- full preview ---

function appMarkup(c) {
  let seed = 3;
  const cov = (x, n, extra = '') => `<div class="cov${x.round ? ' round' : ''}" ${coverAttrs(n, x.cover)}>${extra}</div>`;
  const rows = c.lib.map((x, i) => `<div class="row">${cov(x, i + 1)}<div class="t"><b>${esc(x.title)}</b><span>${esc(x.sub)}</span></div>${x.pinned ? ic('pin', 'ic pin') : ''}</div>`).join('');
  const chips = ['Playlists', 'Albums', 'Artists', 'Podcasts'].map((ch, i) => `<button type="button" class="softbtn${i ? '' : ' sel'}" aria-pressed="${!i}">${ch}</button>`).join('');
  const quick = c.quick.map((x, i) => `<div class="tile" data-by="${esc(x.by || '')}">${cov(x, i + 11)}<b>${esc(x.title)}</b><button type="button" class="playbtn" aria-label="Play ${esc(x.title)}">${ic('play')}</button></div>`).join('');
  const shelves = c.shelves.map(([h, items]) => `<div class="shelf"><h3>${h}</h3><div class="cards">${items.map((x) => `<div class="card" data-by="${esc(x.by || '')}">${cov(x, (seed += 1) + 20, `${x.tag ? `<span class="tag">${x.tag}</span>` : ''}<button type="button" class="playbtn" aria-label="Play ${esc(x.title)}">${ic('play')}</button>`)}<b>${esc(x.title)}</b><span>${esc(x.sub)}</span></div>`).join('')}</div></div>`).join('');
  const t = c.tracks[0];
  return `
<div class="titlebar"><div class="logo"><i>${ic('play', 'ic', 'width:8px;height:8px')}</i>Spotifast</div><div class="win"><span>${ic('min')}</span><span>${ic('max')}</span><span>${ic('x')}</span></div></div>
<div class="body">
 <aside class="side">
  <div class="nav" role="group" aria-label="Preview navigation"><button type="button" class="on" aria-pressed="true">${ic('home')}Home</button><button type="button" aria-pressed="false">${ic('search')}Search</button></div>
  <div class="lib">
   <div class="lib-head">${ic('library')}<b>Library</b><button type="button" aria-label="Search library">${ic('search')}</button><button type="button" aria-label="Create">${ic('plus')}</button><button type="button" aria-label="Grid view">${ic('grid')}</button><button type="button" aria-label="Collapse">${ic('sidebar')}</button></div>
   <div class="chips" data-r="chips">${chips}</div>
   <div class="sortrow"><button type="button" class="softbtn">Recently played</button><button type="button" class="softbtn">By You</button></div>
   <div class="rows" tabindex="0" role="region" aria-label="Library in the preview">${rows}</div>
  </div>
  <div class="nowart" data-r="nowart" ${coverAttrs(1, t.cover)}></div>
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
 <div class="np"><div class="cov" data-r="npcov" ${coverAttrs(1, t.cover)}></div><div><b data-r="nptitle">${esc(t.title)}</b><span data-r="npartist">${esc(t.artist)}</span></div><button type="button" class="heart" data-r="heart" aria-label="Like" aria-pressed="false">${ic('heart')}</button></div>
 <div class="center">
  <div class="ctrls"><button type="button" data-r="shuffle" aria-label="Shuffle" aria-pressed="false">${ic('shuffle')}</button><button type="button" data-r="prev" aria-label="Previous">${ic('prev')}</button><button type="button" class="pbtn" data-r="play" aria-label="Pause">${ic('pause')}</button><button type="button" data-r="next" aria-label="Next">${ic('next')}</button><button type="button" data-r="repeat" aria-label="Repeat" aria-pressed="false">${ic('repeat')}</button></div>
  <div class="seek"><span data-r="elapsed">0:00</span><div class="bar" data-r="seek" style="--p:40%" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuemax="100" aria-valuenow="40"><i></i><u></u></div><span data-r="total">${fmtTime(t.seconds)}</span></div>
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
 * @param {{ palette?: object, base?: 'dark'|'light', theme?: object, label?: string, seed?: string }} [options]
 *   Pass a resolved `palette` (+ `base`) or a raw `theme` file object.
 *   `seed` (the theme slug) picks the music shown; see pickContent.
 * @returns {{ app: HTMLElement, setPalette(p: object, base?: string): void, setTheme(t: object): void, destroy(): void }}
 */
export function createPreview(host, options = {}) {
  const stage = document.createElement('div');
  stage.className = 'sf-stage';
  const app = document.createElement('div');
  app.className = 'sf-app';
  app.setAttribute('role', 'region');
  app.setAttribute('aria-label', options.label || 'Interactive Spotifast preview');
  const content = pickContent(options.seed);
  app.innerHTML = appMarkup(content);
  // Name the library list after its preview, so two previews on a page differ.
  app.querySelector('.rows').setAttribute('aria-label', `Library: ${options.label || 'Spotifast preview'}`);
  stage.appendChild(app);
  host.replaceChildren(stage);
  const $ = (r) => app.querySelector(`[data-r="${r}"]`);
  const cleanups = [];

  // Covers on the shelves load as they scroll into view in the preview (down
  // or sideways), a little early so they are there by the time they show.
  const cardCovers = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries, io) => {
      for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); paintCover(e.target); }
    }, { root: $('scroll'), rootMargin: '300px' })
    : null;
  if (cardCovers) cleanups.push(() => cardCovers.disconnect());
  hydrateArt(app, cardCovers);

  // Show a skeleton until the covers on screen at first (quick picks, library,
  // player, the first shelf) have downloaded, then fade the preview in whole.
  host.classList.add('sf-host-loading');
  const firstShelf = app.querySelector('.shelf');
  const firstCovers = [...app.querySelectorAll('[data-img]')].filter((el) => !el.closest('.card') || el.closest('.shelf') === firstShelf);
  preload(firstCovers.map(coverUrl), 1200).then(() => host.classList.remove('sf-host-loading'));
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
      host.classList.remove('sf-host-loading');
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

  /* now playing: Next and Previous step through this preview's tracks */
  let trackAt = 0;
  const track = () => content.tracks[trackAt];

  /* seek and volume */
  const seek = $('seek'), vol = $('vol'), elapsed = $('elapsed');
  const setBar = (bar, pct) => {
    const p = Math.max(0, Math.min(100, pct));
    bar.style.setProperty('--p', `${p.toFixed(1)}%`);
    bar.setAttribute('aria-valuenow', String(Math.round(p)));
    if (bar === seek) {
      const t = fmtTime((p / 100) * track().seconds);
      elapsed.textContent = t;
      bar.setAttribute('aria-valuetext', `${t} of ${fmtTime(track().seconds)}`);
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

  const playTrack = (i) => {
    trackAt = (i + content.tracks.length) % content.tracks.length;
    const t = track();
    $('nptitle').textContent = t.title;
    $('npartist').textContent = t.artist;
    $('total').textContent = fmtTime(t.seconds);
    for (const el of [$('npcov'), $('nowart')]) {
      if (t.cover) el.dataset.img = t.cover; else delete el.dataset.img;
      el.dataset.s = String(t.art || 1);
    }
    hydrateArt(app.querySelector('.np'));
    hydrateArt($('nowart').parentElement);
    setBar(seek, 0);
  };
  // Previous restarts the track unless it has only just begun, as in the app.
  on($('prev'), 'click', () => (barValue(seek) > 5 ? setBar(seek, 0) : playTrack(trackAt - 1)));
  on($('next'), 'click', () => playTrack(trackAt + 1));

  /* play / pause: the seek bar advances once a second while playing */
  const pp = $('play');
  let playing = true;
  const tick = setInterval(() => {
    if (!playing || document.hidden || !app.isConnected) return;
    const next = barValue(seek) + 100 / track().seconds;
    if (next >= 100) playTrack(trackAt + 1);
    else setBar(seek, next);
  }, 1000);
  cleanups.push(() => clearInterval(tick));
  const setPlaying = (v) => {
    playing = v;
    pp.innerHTML = ic(playing ? 'pause' : 'play');
    pp.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  };
  on(pp, 'click', () => setPlaying(!playing));

  /* play buttons on tiles and cards: that item goes next in the queue and
     starts, the way the app plays an album, playlist or show */
  on(app, 'click', (e) => {
    const btn = e.target.closest('.playbtn');
    if (!btn || !app.contains(btn)) return;
    const item = btn.closest('.tile, .card');
    const cov = item.querySelector('.cov');
    const title = item.querySelector('b').textContent;
    const artist = item.dataset.by || 'Spotifast';
    // A stable, plausible length from the title.
    let h = 0;
    for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    content.tracks.splice(trackAt + 1, 0, { title, artist, cover: cov.dataset.img || '', art: Number(cov.dataset.s) || 1, seconds: 150 + (h % 150) });
    playTrack(trackAt + 1);
    setPlaying(true);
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
  // Each shelf scrolls sideways on its own, as in the app.
  scr.querySelectorAll('.cards').forEach((row) => on(row, 'scroll', () => closeMenu(), { passive: true }));

  return api;
}
