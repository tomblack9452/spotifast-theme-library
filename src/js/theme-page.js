// Theme page: theme.html?theme=<slug>. Renders the name, creator, description,
// download link, like button and counts, interactive preview, palette and
// previous/next links, for a built-in theme (from the manifest in the page) or
// an approved upload (loaded at runtime).
// All theme text is set with textContent or attributes, never as HTML.

import { initHeader, readManifest } from './site.js';
import { showInstallHint } from './download-hint.js';
import { createPreview } from './preview.js';
import { renderPalette } from './palette.js';
import { downloadName, fullCount, profileUrl, themeHref } from './cards.js';
import { loadApprovedThemes, loadStats, recordDownload, recordThemeView, statsFor } from './library.js';
import {
  REPORT_REASONS, accessToken, backendConfigured, callFunction, getClient, hasOpenReport, hasSession, isLiked, reportTheme,
  setLiked, setReturnTo, storedAdmin, storedUser,
} from './backend.js';
import { TAG_LABELS, isSlug, parseHex, rgbToHsl } from './theme-format.js';

initHeader();

const $ = (id) => document.getElementById(id);
const builtIn = readManifest();
// theme.html?theme=<slug>, or a built-in theme's own page t/<slug>/ (two
// folders down, so links start from ROOT).
const ROOT = document.body.dataset.root || '';
const slug = document.body.dataset.themeSlug || new URLSearchParams(location.search).get('theme') || '';
const theme = builtIn.find((t) => t.slug === slug);
const uploads = loadApprovedThemes(builtIn.map((t) => t.slug));

if (theme) {
  render(theme);
  renderNav(theme, builtIn);
  renderPairs(theme, builtIn);
  // Previous / next and pairs also run through the approved uploads.
  uploads.then((list) => { if (list.length) { renderNav(theme, [...builtIn, ...list]); renderPairs(theme, [...builtIn, ...list]); } });
} else if (isSlug(slug)) {
  $('view-theme').classList.add('d-missing');
  $('d-name').textContent = 'Loading theme…';
  uploads.then((list) => {
    const upload = list.find((t) => t.slug === slug);
    if (!upload) { renderMissing(); return; }
    $('view-theme').classList.remove('d-missing');
    render(upload);
    renderNav(upload, [...builtIn, ...list]);
    renderPairs(upload, [...builtIn, ...list]);
  });
} else {
  renderMissing();
}

function renderMissing() {
  $('view-theme').classList.add('d-missing');
  $('d-name').textContent = 'Theme not found';
  $('d-meta').textContent = slug
    ? `There is no theme called “${slug}”. It may have been renamed or removed.`
    : 'No theme was chosen.';
  document.title = 'Theme not found — spotifast themes';
}

function render(t) {
  recordThemeView(t.slug);
  const p = t.palette;
  document.title = `${t.name} — spotifast themes`;
  $('d-name').textContent = t.name;

  const author = $('d-author');
  author.hidden = !t.author;
  if (t.author) {
    const link = document.createElement('a');
    link.className = 'author-link';
    link.href = profileUrl(t.author, ROOT);
    link.textContent = `@${t.author}`;
    author.replaceChildren('by ', link);
  }

  $('d-desc').textContent = t.description || '';
  $('d-desc').hidden = !t.description;
  const tags = t.tags || [];
  $('d-tags').hidden = !tags.length;
  $('d-tags').replaceChildren(...tags.map((tag) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.className = 'tag-chip';
    a.href = `${ROOT || './'}?tag=${encodeURIComponent(tag)}#themes`;
    a.textContent = TAG_LABELS[tag] || tag;
    a.setAttribute('aria-label', `More ${TAG_LABELS[tag] || tag} themes`);
    li.appendChild(a);
    return li;
  }));
  const added = t.created ? new Date(t.created) : null;
  const when = added && !Number.isNaN(added.getTime())
    ? ` Added ${added.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.` : '';
  const ff = document.createElement('a');
  ff.href = `${ROOT}install.html#fastframe`;
  ff.textContent = 'fastframe apps';
  $('d-meta').replaceChildren(`${t.base === 'light' ? 'Light' : 'Dark'} theme. Works in Spotifast and other `, ff, `.${when}`);

  const dl = $('d-dl');
  dl.setAttribute('href', /^https?:/.test(t.file) ? t.file : ROOT + t.file);
  dl.setAttribute('download', downloadName(t));
  dl.setAttribute('aria-label', `Download ${t.name}`);
  const remix = $('d-remix');
  remix.href = `${ROOT}editor.html?from=${encodeURIComponent(t.slug)}`;
  $('d-compare').href = `${ROOT}compare.html?a=${encodeURIComponent(t.slug)}`;
  $('d-compare').setAttribute('aria-label', `Compare ${t.name} with another theme`);
  initShare(t);
  remix.setAttribute('aria-label', `Customise ${t.name} in the theme editor`);

  createPreview($('d-wrap'), { palette: p, base: t.base, label: `Interactive preview of ${t.name}`, seed: t.slug });

  renderPalette($('d-palette'), p, $('d-copy-status'));
  initStats(t);
  initReport(t);
  initOwner(t);
}

// --- your own theme: Edit and Delete ---

/**
 * Show Edit and Delete when the signed-in user uploaded this theme, and
 * Delete for admins. The database decides who may really delete it; these
 * buttons only appear for the people it allows.
 */
async function initOwner(t) {
  if (t.source !== 'upload' || !storedUser()) return;
  let row = null;
  try {
    if (!(await hasSession())) return;
    const client = await getClient();
    const { data, error } = await client.from('themes').select('id, owner_id, name').eq('slug', t.slug).maybeSingle();
    if (error) return;
    row = data;
  } catch {
    return;
  }
  const user = storedUser();
  const mine = row && user && row.owner_id === user.id;
  if (!row || !(mine || storedAdmin())) return;

  const status = $('d-owner-status');
  const say = (text, kind = '') => {
    status.textContent = text;
    status.dataset.kind = kind;
    status.hidden = !text;
  };

  if (mine) {
    const edit = $('d-edit');
    edit.href = `${ROOT}upload.html?update=${encodeURIComponent(row.id)}`;
    edit.setAttribute('aria-label', `Edit ${t.name}: change its description, tags or colours`);
    edit.hidden = false;
  }

  const del = $('d-delete');
  del.setAttribute('aria-label', `Delete ${t.name}`);
  del.hidden = false;
  del.addEventListener('click', async () => {
    const whose = mine ? '' : ' This is not your theme: you are deleting it as an admin.';
    if (!window.confirm(`Delete “${t.name}”? It is removed from the site with its likes and downloads, and this cannot be undone.${whose}`)) return;
    del.disabled = true;
    del.textContent = 'Deleting…';
    say('');
    const res = await callFunction('manage-theme', { id: row.id, action: 'delete' }, await accessToken());
    if (res.ok) {
      say(`Deleted “${t.name}”. Taking you back…`, 'ok');
      setTimeout(() => { location.href = mine ? `${ROOT}profile.html` : `${ROOT}index.html`; }, 1200);
    } else {
      del.disabled = false;
      del.textContent = 'Delete';
      say(res.data.error || 'Could not delete the theme. Please try again.', 'error');
    }
  });
}

// --- reports ---

function initReport(t) {
  if (!backendConfigured) return;
  const btn = $('d-report');
  const dialog = $('report-dialog');
  if (!btn || !dialog || typeof dialog.showModal !== 'function') return;
  btn.hidden = false;
  let sent = false;
  let busy = false;

  const markSent = (text) => {
    sent = true;
    btn.textContent = 'Reported';
    btn.setAttribute('aria-label', `You reported ${t.name}`);
    btn.title = text;
  };

  $('report-options').replaceChildren(...Object.entries(REPORT_REASONS).map(([value, label]) => {
    const wrap = document.createElement('label');
    wrap.className = 'report-option';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'report-reason';
    input.value = value;
    input.addEventListener('change', () => { $('report-reason-error').hidden = true; });
    wrap.append(input, ` ${label}`);
    return wrap;
  }));
  $('report-title').textContent = `Report “${t.name}”`;

  if (storedUser()) {
    hasSession().then((ok) => (ok ? hasOpenReport(t.slug) : false)).then((open) => {
      if (open) markSent('You have reported this theme. A reviewer will look at it.');
    }).catch(() => {});
  }

  const open = async () => {
    if (!storedUser() || !(await hasSession())) {
      // Log in, then come back here with the form open.
      setReturnTo(`${location.pathname}${location.search}#report`);
      location.href = `${ROOT}profile.html`;
      return;
    }
    $('report-status').textContent = sent ? 'You have already reported this theme. A reviewer will look at it.' : '';
    $('report-status').dataset.kind = '';
    $('report-send').disabled = sent;
    dialog.showModal();
  };
  btn.addEventListener('click', open);
  $('report-cancel').addEventListener('click', () => dialog.close());
  // A click on the backdrop closes the dialog.
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => btn.focus());

  $('report-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy || sent) return;
    const picked = dialog.querySelector('input[name="report-reason"]:checked');
    if (!picked) {
      $('report-reason-error').hidden = false;
      dialog.querySelector('input[name="report-reason"]').focus();
      return;
    }
    busy = true;
    $('report-send').disabled = true;
    $('report-send').textContent = 'Sending…';
    const res = await reportTheme(t.slug, picked.value, $('report-details').value.trim()).catch(() => ({ ok: false }));
    busy = false;
    $('report-send').textContent = 'Send report';
    if (!res.ok) {
      $('report-send').disabled = false;
      $('report-status').textContent = res.error || 'Could not send your report. Please try again.';
      $('report-status').dataset.kind = 'error';
      return;
    }
    const text = res.already
      ? 'You have already reported this theme. A reviewer will look at it.'
      : 'Thanks. Your report was sent, and a reviewer will look at it.';
    markSent(text);
    $('report-status').textContent = text;
    $('report-status').dataset.kind = 'ok';
    $('report-cancel').textContent = 'Close';
    $('report-cancel').focus();
  });

  if (location.hash === '#report') {
    history.replaceState(null, '', location.pathname + location.search);
    open();
  }
}

// --- likes and downloads ---

function initStats(t) {
  const loaded = () => ['d-like', 'd-stats'].forEach((id) => $(id).classList.remove('is-loading'));
  if (!backendConfigured) { loaded(); $('d-like').hidden = true; $('d-stats').hidden = true; return; }
  let counts = null;
  let liked = false;
  let busy = false;
  const btn = $('d-like');
  const label = $('d-like-label');

  const paint = () => {
    btn.setAttribute('aria-pressed', String(liked));
    label.textContent = liked ? 'Liked' : 'Like';
    btn.setAttribute('aria-label', liked ? `Unlike ${t.name}` : `Like ${t.name}`);
    const out = $('d-stats');
    out.hidden = !counts;
    if (counts) {
      const { likes, downloads } = counts;
      out.textContent = `${fullCount(likes)} ${likes === 1 ? 'like' : 'likes'} · ${fullCount(downloads)} ${downloads === 1 ? 'download' : 'downloads'}`;
    }
  };

  loadStats().then((map) => {
    counts = statsFor(map, t.slug);
    // The like button needs the stats table: without it (backend down, or not
    // migrated yet) it stays hidden.
    btn.hidden = !counts;
    loaded();
    paint();
  });

  // Signed in: show whether this theme is already liked (loads supabase-js).
  if (storedUser()) {
    hasSession().then((ok) => (ok ? isLiked(t.slug) : false)).then((v) => { liked = v; paint(); }).catch(() => {});
  }

  btn.addEventListener('click', async () => {
    if (busy) return;
    if (!storedUser() || !(await hasSession())) {
      // Log in on the upload page, then come back here.
      setReturnTo(location.href);
      location.href = `${ROOT}profile.html`;
      return;
    }
    busy = true;
    btn.disabled = true;
    const want = !liked;
    try {
      await setLiked(t.slug, want);
      liked = want;
      if (counts) counts = { ...counts, likes: Math.max(0, counts.likes + (want ? 1 : -1)) };
      $('d-like-status').textContent = want ? `You liked ${t.name}.` : `You no longer like ${t.name}.`;
    } catch {
      $('d-like-status').textContent = 'Could not save your like. Please try again.';
      // Visible too, not only to screen readers.
      label.textContent = 'Try again';
      setTimeout(paint, 2500);
      return;
    } finally {
      busy = false;
      btn.disabled = false;
    }
    paint();
  });

  $('d-dl').addEventListener('click', () => {
    showInstallHint(downloadName(t));
    recordDownload(t.slug).then((n) => {
      if (n && counts) { counts = { ...counts, downloads: n }; paint(); }
    });
  });
}

// --- sharing ---

/**
 * Share the theme's address: the phone's share sheet where there is one,
 * otherwise copy it. Built-in themes share their own page (t/<slug>/), which
 * has a link preview image.
 */
function initShare(t) {
  const btn = $('d-share');
  const url = new URL(themeHref(t, ROOT), location.href).href;
  btn.setAttribute('aria-label', `Share ${t.name}`);
  btn.addEventListener('click', async () => {
    const say = (text) => {
      $('d-share-status').textContent = text;
      btn.textContent = text === 'Link copied.' ? 'Link copied' : 'Share';
      setTimeout(() => { btn.textContent = 'Share'; }, 1800);
    };
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: `${t.name} — Spotifast theme`, url });
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      say('Link copied.');
    } catch {
      window.prompt('Copy this link:', url);
    }
  });
}

/** Previous / next links through `themes` (wraps around). */
function renderNav(t, themes) {
  const i = themes.indexOf(t);
  const prev = themes[(i + themes.length - 1) % themes.length];
  const next = themes[(i + 1) % themes.length];
  const nav = $('d-nav');
  nav.replaceChildren(...[[prev, 'Previous', 'prev'], [next, 'Next', 'next']].map(([x, label, rel]) => {
    const a = document.createElement('a');
    a.href = themeHref(x, ROOT);
    a.rel = rel;
    a.setAttribute('aria-keyshortcuts', rel === 'prev' ? 'ArrowLeft' : 'ArrowRight');
    const s = document.createElement('span');
    s.textContent = `${label}: `;
    const u = document.createElement('span');
    u.className = 'link-underline';
    u.style.color = 'inherit';
    u.textContent = x.name;
    a.append(s, u);
    return a;
  }));
}

// --- pairs ---

/**
 * Themes of the other base with the closest accent: a light theme to go with
 * a dark one, for Spotifast's Follow system setting, or the other way round.
 */
function renderPairs(t, themes) {
  const box = $('d-pairs');
  const hsl = (hex) => rgbToHsl(parseHex(hex));
  const a = hsl(t.palette.accent);
  const score = (x) => {
    const b = hsl(x.palette.accent);
    const dh = Math.min(Math.abs(a.h - b.h), 1 - Math.abs(a.h - b.h)) * 2; // hue runs 0..1, so 0.5 is opposite
    // Greys have no real hue: compare them on saturation instead.
    const grey = Math.min(a.s, b.s) < 0.12;
    return (grey ? Math.abs(a.s - b.s) * 2 : dh) + Math.abs(a.l - b.l) * 0.5;
  };
  const picks = themes.filter((x) => x.base !== t.base && x.palette)
    .map((x) => [score(x), x]).sort((m, n) => m[0] - n[0]).slice(0, 3).map(([, x]) => x);
  box.hidden = !picks.length;
  if (!picks.length) return;
  const other = t.base === 'light' ? 'dark' : 'light';
  $('d-pairs-lead').textContent = `Set Spotifast’s Theme to Follow system and use one of these as the ${other} mode theme, with ${t.name} for ${t.base} mode.`;
  $('d-pairs-list').replaceChildren(...picks.map((x) => {
    const li = document.createElement('li');
    li.className = 'pair';
    const link = document.createElement('a');
    link.className = 'pair-link';
    link.href = themeHref(x, ROOT);
    const strip = document.createElement('span');
    strip.className = 'pair-strip';
    strip.setAttribute('aria-hidden', 'true');
    for (const k of ['window', 'panel', 'surface_hover', 'accent', 'text']) {
      const i = document.createElement('i');
      i.style.background = x.palette[k];
      strip.append(i);
    }
    const name = document.createElement('b');
    name.textContent = x.name;
    const base = document.createElement('span');
    base.className = 'theme-base';
    base.textContent = x.base === 'light' ? 'Light' : 'Dark';
    link.append(strip, name, base);
    const cmp = document.createElement('a');
    cmp.className = 'text-btn pair-compare';
    cmp.href = `${ROOT}compare.html?a=${encodeURIComponent(t.slug)}&b=${encodeURIComponent(x.slug)}`;
    cmp.textContent = 'Compare';
    cmp.setAttribute('aria-label', `Compare ${t.name} with ${x.name}`);
    li.append(link, cmp);
    return li;
  }));
}

/* ← and → go to the previous and next theme, unless something else uses them. */
document.addEventListener('keydown', (e) => {
  if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.defaultPrevented) return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  const t = e.target;
  if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
  if (t.closest('.sf-app, dialog[open], [role="slider"], [role="menu"]')) return;
  const link = document.querySelector(`#d-nav a[rel="${e.key === 'ArrowLeft' ? 'prev' : 'next'}"]`);
  if (link) location.href = link.href;
});
