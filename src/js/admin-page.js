// Review queue (/admin/): uploads by status, a full preview, palette and checks
// for the selected one, and approve / reject / delete.
//
// Showing this page does not grant anything. The database only returns other
// people's uploads to users whose profile has role = 'admin' (row-level
// security), and the manage-theme function makes its changes as the signed-in
// user, so the same rules apply there. All user-provided text is set with
// textContent.

import { initHeader, readManifest, refreshLogin, reducedMotion } from './site.js';
import {
  REPORT_REASONS, accessToken, backendConfigured, callFunction, currentSession, getClient, isAdmin, listAdmins, loadProfile, safeAvatar, setAdmin, signOut,
} from './backend.js';
import { initSignIn } from './signin.js';
import { SWATCH_KEYS, TAG_LABELS, isHex, resolvePalette, serializeTheme, validateThemeObject } from './theme-format.js';
import { createPreview } from './preview.js';
import { renderContrast } from './contrast.js';
import { foldContrast } from './checks.js';
import { renderPalette } from './palette.js';
import { downloadName, themeHref, themeUrl } from './cards.js';

initHeader();

const $ = (id) => document.getElementById(id);
const STATES = ['state-loading', 'state-off', 'state-signed-out', 'state-not-admin', 'state-admin'];
const show = (id) => STATES.forEach((s) => { $(s).hidden = s !== id; });

const ROOT = '../';
const COLUMNS = 'id, slug, name, base, colors, palette, file_size, status, review_note, author_name, created_at, reviewed_at, validation';
// With the description, once the stats_descriptions migration has run, and
// waiting updates once the theme_updates one has.
const COLUMNS_FULL = `${COLUMNS}, description`;
const COLUMNS_UPDATES = `${COLUMNS_FULL}, revision, revision_note`;
const COLUMNS_TAGS = `${COLUMNS_UPDATES}, tags`;
const STATUS_LABEL = { pending: 'Pending review', approved: 'Approved', rejected: 'Not approved' };
const EMPTY = {
  pending: 'Nothing to review. New uploads will appear here.',
  approved: 'No uploaded themes have been approved yet.',
  rejected: 'No uploads have been rejected.',
  updates: 'No updates to review. When a creator sends a new version of a published theme, it appears here.',
  reports: 'No open reports. When someone reports a theme, it appears here.',
};

const manifest = readManifest();
const repoSlugs = new Set(manifest.map((t) => t.slug));
let themes = [];
let reports = []; // open reports, oldest first
let filter = 'pending';
let selectedId = null;
let preview = null;
let downloadUrl = null;
let busy = false;
let canApprove = false;

main();

async function main() {
  if (!backendConfigured) { show('state-off'); return; }
  let session = null;
  let error = null;
  let recovery = false;
  try {
    ({ session, error, recovery } = await currentSession());
  } catch {
    session = null;
  }
  refreshLogin();
  if (!session || recovery) {
    // Signed out, or back from a password reset link: ask for a new password first.
    show('state-signed-out');
    initSignIn({ page: './', error, recovery });
    return;
  }
  if (!(await isAdmin())) { show('state-not-admin'); return; }

  show('state-admin');
  renderAccount(session.user, await loadProfile(session.user.id).catch(() => ({})));
  setupControls();
  setupAdmins(session.user.id);
  selectedId = new URLSearchParams(location.search).get('id');
  await load();
}

function renderAccount(user, profile) {
  const meta = user.user_metadata || {};
  $('me-name').textContent = profile.username ? `@${profile.username}` : (user.email || 'admin');
  const avatar = safeAvatar(profile.avatar_url) || safeAvatar(meta.avatar_url);
  if (avatar) {
    $('me-avatar').src = avatar;
    $('me-avatar').hidden = false;
  }
  $('sign-out').addEventListener('click', async () => {
    await signOut().catch(() => {});
    location.reload();
  });
}

function setupControls() {
  for (const tab of document.querySelectorAll('.queue-tabs [data-filter]')) {
    tab.addEventListener('click', () => {
      filter = tab.dataset.filter;
      renderQueue();
      const first = visible()[0];
      select(first ? first.id : null, { focus: false });
    });
  }
  $('refresh').addEventListener('click', async () => {
    setQueueStatus('Refreshing…');
    await load();
    setQueueStatus(`Refreshed. ${counted('pending')} waiting for review.`);
  });
  $('approve').addEventListener('click', () => act('approve'));
  $('reject').addEventListener('click', () => act('reject'));
  $('delete').addEventListener('click', () => act('delete'));
  $('report-takedown').addEventListener('click', takeDown);
  $('report-resolve').addEventListener('click', () => closeReports('resolved'));
  $('report-dismiss').addEventListener('click', () => closeReports('dismissed'));
  $('report-open').addEventListener('click', () => {
    const info = reportTarget(selectedId);
    if (!info || !info.upload) return;
    filter = info.upload.status;
    renderQueue();
    select(info.upload.id, { focus: true });
  });
}

// --- the admin list ---

function setupAdmins(myId) {
  const list = $('admin-list');
  const status = (text, kind = '') => {
    $('admins-status').textContent = text;
    $('admins-status').dataset.kind = kind;
  };
  const row = (a) => {
    const li = document.createElement('li');
    li.className = 'admin-row';
    const avatar = safeAvatar(a.avatar_url);
    let pic;
    if (avatar) {
      pic = document.createElement('img');
      pic.src = avatar;
      pic.alt = '';
      pic.referrerPolicy = 'no-referrer';
    } else {
      pic = document.createElement('span');
      pic.className = 'admin-initial';
      pic.setAttribute('aria-hidden', 'true');
      pic.textContent = (a.username || '?').slice(0, 1);
    }
    const name = document.createElement('span');
    name.className = 'admin-name';
    name.textContent = a.username ? `@${a.username}` : 'No display name yet';
    li.append(pic, name);
    if (a.id === myId) {
      const you = document.createElement('span');
      you.className = 'admin-you';
      you.textContent = 'You';
      li.append(you);
    } else if (a.username) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'text-btn text-btn-danger';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove @${a.username} from the admins`);
      remove.addEventListener('click', async () => {
        if (!confirm(`Remove @${a.username} from the admins? They will no longer be able to review themes.`)) return;
        remove.disabled = true;
        try {
          await setAdmin(a.username, false);
          status(`@${a.username} is no longer an admin.`, 'ok');
          await render();
        } catch (err) {
          remove.disabled = false;
          status(err.message || 'Could not remove that admin. Try again.', 'error');
        }
      });
      li.append(remove);
    }
    return li;
  };
  const render = async () => {
    try {
      const admins = await listAdmins();
      list.replaceChildren(...admins.map(row));
    } catch {
      list.replaceChildren();
      status('Could not load the admin list. Try Refresh.', 'error');
    }
  };
  list.replaceChildren(...[1, 2].map(() => {
    const li = document.createElement('li');
    li.className = 'sk';
    li.setAttribute('aria-hidden', 'true');
    return li;
  }));
  render();

  $('admin-add').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('admin-name');
    const wanted = input.value.trim().replace(/^@+/, '');
    if (!wanted) { status('Type the display name of the person to add.', 'error'); input.focus(); return; }
    const btn = $('admin-add-btn');
    btn.disabled = true;
    status('Adding…');
    try {
      const added = await setAdmin(wanted, true);
      input.value = '';
      status(`@${added ? added.username : wanted} is now an admin.`, 'ok');
      await render();
    } catch (err) {
      status(err.message || 'Could not add that admin. Try again.', 'error');
      input.focus();
    } finally {
      btn.disabled = false;
    }
  });
  $('refresh').addEventListener('click', render);
}

// --- data ---

async function load() {
  const client = await getClient();
  // Newest 1000, so a long history never pushes new uploads out of the queue.
  const query = (columns) => client.from('themes').select(columns).order('created_at', { ascending: false }).limit(1000);
  let { data, error } = await query(COLUMNS_TAGS);
  if (error) ({ data, error } = await query(COLUMNS_UPDATES));
  if (error) ({ data, error } = await query(COLUMNS_FULL));
  if (error) ({ data, error } = await query(COLUMNS));
  if (error) {
    themes = [];
    renderQueue();
    $('queue-empty').textContent = 'Could not load uploads. Use Refresh to try again.';
    $('queue-empty').hidden = false;
    return;
  }
  themes = (data || []).reverse(); // oldest first in the queue
  await loadReports(client);
  const wanted = themes.find((t) => t.id === selectedId);
  if (wanted && !(filter === 'updates' && wanted.revision)) filter = wanted.status;
  renderQueue();
  const keep = visible().find((t) => t.id === selectedId);
  select(keep ? keep.id : (visible()[0] || {}).id || null, { focus: false });
}

/** Pending oldest first (a queue); reviewed themes most recent first. */
function visible() {
  if (filter === 'reports') return reportGroups();
  if (filter === 'updates') {
    // Oldest first, like the pending queue.
    return themes.filter((t) => t.revision)
      .sort((a, b) => (a.revision.submitted_at > b.revision.submitted_at ? 1 : -1));
  }
  const list = themes.filter((t) => t.status === filter);
  if (filter === 'pending') return list;
  const when = (t) => t.reviewed_at || t.created_at;
  return list.sort((a, b) => (when(a) < when(b) ? 1 : -1));
}

const counted = (status) => {
  if (status === 'reports') return reportGroups().length;
  if (status === 'updates') return themes.filter((t) => t.revision).length;
  return themes.filter((t) => t.status === status).length;
};

/** True when the review panel is looking at a theme's waiting update rather than the theme. */
const reviewingUpdate = (t) => filter === 'updates' && Boolean(t && t.revision);

// --- queue ---

function renderQueue() {
  for (const tab of document.querySelectorAll('.queue-tabs [data-filter]')) {
    tab.setAttribute('aria-pressed', String(tab.dataset.filter === filter));
    tab.querySelector('[data-count]').textContent = counted(tab.dataset.filter);
  }
  const list = visible();
  $('queue-empty').textContent = EMPTY[filter];
  $('queue-empty').hidden = list.length > 0;
  $('queue-list').replaceChildren(...list.map(filter === 'reports' ? reportItem : queueItem));
}

const HELD_FIELD = { name: 'name', description: 'description', author: 'display name' };

/** Why the word check held this upload back for review, or ''. */
function heldFor(t) {
  const v = reviewingUpdate(t) ? t.revision && t.revision.validation : t.status === 'pending' && t.validation;
  const flags = v && Array.isArray(v.flags) ? v.flags : [];
  if (!flags.length) return '';
  return 'Held: ' + flags.map((f) => (HELD_FIELD[f.field]
    ? `${HELD_FIELD[f.field]} has ${f.word === 'a link' ? 'a link' : `“${f.word}”`}`
    : f.word)).join('; ');
}

function queueItem(t) {
  const li = document.createElement('li');
  li.className = 'mine-item queue-item';
  li.dataset.id = t.id;
  if (t.id === selectedId) li.classList.add('is-selected');

  const strip = document.createElement('span');
  strip.className = 'mine-swatch';
  strip.setAttribute('aria-hidden', 'true');
  for (const k of SWATCH_KEYS) {
    const i = document.createElement('i');
    if (t.palette && isHex(t.palette[k])) i.style.background = t.palette[k];
    strip.appendChild(i);
  }

  const text = document.createElement('div');
  text.className = 'mine-text';
  const nm = document.createElement('strong');
  nm.textContent = t.name;
  const meta = document.createElement('span');
  meta.textContent = `@${t.author_name || 'unknown'} · ${formatDate(t.created_at)}`;
  text.append(nm, meta);
  const why = heldFor(t);
  if (why) {
    const held = document.createElement('span');
    held.className = 'queue-held';
    held.textContent = why;
    text.append(held);
  }

  const pill = document.createElement('span');
  pill.className = `status-pill status-${reviewingUpdate(t) ? 'pending' : t.status}`;
  pill.textContent = reviewingUpdate(t) ? 'Update' : STATUS_LABEL[t.status] || t.status;
  if (reviewingUpdate(t)) meta.textContent = `@${t.author_name || 'unknown'} · update sent ${formatDate(t.revision.submitted_at)}`;

  const actions = document.createElement('div');
  actions.className = 'mine-actions';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'text-btn';
  btn.textContent = t.id === selectedId ? 'Reviewing' : 'Review';
  btn.setAttribute('aria-label', `Review ${t.name}`);
  if (t.id === selectedId) btn.setAttribute('aria-current', 'true');
  btn.addEventListener('click', () => select(t.id, { focus: true }));
  actions.appendChild(btn);

  li.append(strip, text, pill, actions);
  return li;
}

function setQueueStatus(text, kind = '') {
  $('queue-status').textContent = text;
  $('queue-status').dataset.kind = kind;
}

// --- review panel ---

function select(id, { focus }) {
  selectedId = id;
  const url = new URL(location.href);
  if (id && filter !== 'reports') url.searchParams.set('id', id); else url.searchParams.delete('id');
  history.replaceState(null, '', url.pathname + url.search + url.hash);

  for (const li of $('queue-list').children) {
    const on = li.dataset.id === id;
    li.classList.toggle('is-selected', on);
    const btn = li.querySelector('.mine-actions button');
    btn.textContent = on ? 'Reviewing' : 'Review';
    if (on) btn.setAttribute('aria-current', 'true'); else btn.removeAttribute('aria-current');
  }

  if (filter === 'reports') {
    $('review').hidden = true;
    const group = reportGroups().find((g) => g.id === id);
    $('report-review').hidden = !group;
    if (!group) return;
    renderReport(group);
    if (focus) {
      $('report-name').focus({ preventScroll: true });
      $('report-review').scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    }
    return;
  }
  $('report-review').hidden = true;
  const t = themes.find((x) => x.id === id);
  $('review').hidden = !t;
  if (!t) return;
  renderReview(t);
  if (focus) {
    $('review-name').focus({ preventScroll: true });
    $('review').scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
  }
}

function renderReview(t) {
  const upd = reviewingUpdate(t);
  const source = upd ? t.revision : t;
  const theme = { base: source.base, colors: source.colors || {} };
  const check = validateThemeObject(theme);
  const clash = !upd && repoSlugs.has(t.slug);

  $('review-name').textContent = upd ? `Update to “${t.name}”` : t.name;
  $('review-meta').textContent = upd
    ? `By @${t.author_name || 'unknown'} · sent ${formatDate(t.revision.submitted_at)} · ${theme.base} base · ${formatSize(t.revision.file_size)} · stays at theme.html?theme=${t.slug}, with its likes and downloads`
    : `By @${t.author_name || 'unknown'} · uploaded ${formatDate(t.created_at)} · ${t.base} base · ${formatSize(t.file_size)} · address theme.html?theme=${t.slug}`;
  const tagList = (upd && source.tags ? source.tags : t.tags) || [];
  if (tagList.length) $('review-meta').textContent += ` · tags: ${tagList.map((x) => TAG_LABELS[x] || x).join(', ')}`;
  const desc = upd ? source.description : t.description;
  $('review-desc').textContent = desc || '';
  $('review-desc').hidden = !desc;
  $('review-compare').hidden = !upd;
  if (upd) {
    fillSwatch($('compare-now'), t.palette);
    fillSwatch($('compare-next'), t.revision.palette);
  }
  const reviewed = $('review-history');
  if (upd) {
    reviewed.textContent = (t.description || '') === (desc || '')
      ? 'The description is unchanged.'
      : `Description now: ${t.description ? `“${t.description}”` : 'none'}.`;
    reviewed.hidden = false;
  } else if (t.status !== 'pending' && t.reviewed_at) {
    reviewed.textContent = `${STATUS_LABEL[t.status]} on ${formatDate(t.reviewed_at)}.`;
    reviewed.hidden = false;
  } else {
    reviewed.hidden = true;
  }

  renderChecks(check, theme, clash ? t.slug : null);

  $('review-note').value = upd ? '' : t.review_note || '';
  $('review-status').textContent = '';
  $('review-status').dataset.kind = '';

  const approve = $('approve');
  const reject = $('reject');
  approve.hidden = !upd && t.status === 'approved';
  reject.hidden = !upd && t.status === 'rejected';
  approve.textContent = upd ? 'Approve update' : 'Approve';
  reject.textContent = upd ? 'Reject update' : t.status === 'approved' ? 'Unpublish' : 'Reject';
  canApprove = check.ok && !clash;
  setButtons(false);
  approve.title = canApprove ? '' : 'This theme has errors, listed above.';

  const view = $('review-view');
  view.hidden = t.status !== 'approved';
  view.textContent = upd ? 'View the published version' : 'View in library';
  view.href = themeUrl(t.slug, ROOT);

  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = URL.createObjectURL(new Blob([serializeTheme(theme)], { type: 'application/json' }));
  const dl = $('review-download');
  dl.href = downloadUrl;
  dl.download = downloadName(t);

  const palette = resolvePalette(theme);
  const low = renderContrast($('review-contrast'), palette);
  $('review-contrast-title').textContent = low ? `Contrast: ${low} below target` : 'Contrast';
  const label = `Interactive preview of ${t.name}`;
  if (!preview) {
    preview = createPreview($('d-wrap'), { palette, base: t.base, label });
  } else {
    preview.setPalette(palette, t.base);
    preview.app.setAttribute('aria-label', label);
  }
  renderPalette($('d-palette'), palette, $('d-copy-status'));
}

function fillSwatch(el, palette) {
  el.replaceChildren(...SWATCH_KEYS.map((k) => {
    const i = document.createElement('i');
    if (palette && isHex(palette[k])) i.style.background = palette[k];
    return i;
  }));
}

/** The current format rules, run again now (they may be stricter than at upload time). */
function renderChecks(check, theme, clashSlug) {
  const clash = Boolean(clashSlug);
  const items = [];
  const add = (kind, text) => {
    const li = document.createElement('li');
    li.className = `check check-${kind}`;
    const mark = document.createElement('span');
    mark.className = 'check-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = kind === 'ok' ? '✓' : kind === 'warn' ? '!' : '✕';
    const sr = document.createElement('span');
    sr.className = 'sr-only';
    sr.textContent = kind === 'ok' ? 'Passed: ' : kind === 'warn' ? 'Warning: ' : 'Error: ';
    const body = document.createElement('span');
    body.textContent = text;
    li.append(mark, sr, body);
    items.push(li);
  };
  const where = (p) => (p.path ? `${p.path}: ` : '');

  for (const e of check.errors) add('error', where(e) + e.message);
  if (clash) add('error', `A theme in the site's repository already uses the address theme.html?theme=${clashSlug}. Ask the uploader to upload it again under another name.`);
  if (check.ok) {
    const set = Object.keys(theme.colors).length;
    add('ok', `Valid theme file: ${theme.base} base, ${set} of 17 colours set${set < 17 ? `; the other ${17 - set} come from the ${theme.base} defaults` : ''}.`);
  }
  for (const w of foldContrast(check.warnings)) add('warn', where(w) + w.message);
  if (check.ok && !check.warnings.length && !clash) add('ok', 'No contrast or readability warnings.');

  $('review-checks').replaceChildren(...items);
  const bad = check.errors.length || clash;
  $('review-checks-title').textContent = bad ? 'This theme cannot be approved' : check.warnings.length ? 'Checks: look at the warnings' : 'Checks';
}

// --- actions ---

const DONE = {
  approve_update: (t) => `Published the update to “${t.name}”.`,
  reject_update: (t) => `Rejected the update to “${t.name}”. The published version stays.`,
  approve: (t) => `Approved “${t.name}”. It is now in the library.`,
  reject: (t) => (t.status === 'approved' ? `Unpublished “${t.name}”.` : `Rejected “${t.name}”.`),
  delete: (t) => `Deleted “${t.name}”.`,
};

async function act(kind) {
  if (busy) return;
  const t = themes.find((x) => x.id === selectedId);
  if (!t) return;
  const action = reviewingUpdate(t) && kind !== 'delete' ? `${kind}_update` : kind;
  if (action === 'delete' && !window.confirm(`Delete “${t.name}” by @${t.author_name || 'unknown'}? This removes the theme and its file, and cannot be undone.`)) return;
  if (action === 'reject' && t.status === 'approved' && !window.confirm(`Unpublish “${t.name}”? It will disappear from the library.`)) return;

  busy = true;
  setButtons(true);
  setReviewStatus(kind === 'approve' ? 'Approving…' : kind === 'reject' ? 'Saving…' : 'Deleting…');

  const body = { id: t.id, action };
  const note = $('review-note').value.trim();
  if (action !== 'delete') body.note = note;
  const res = await callFunction('manage-theme', body, await accessToken());
  busy = false;

  if (res.status === 401) {
    setReviewStatus('Your sign-in has expired. Please sign in again.', 'error');
    setTimeout(() => location.reload(), 1500);
    return;
  }
  if (!res.ok) {
    setButtons(false);
    setReviewStatus(res.data.error || 'That did not work. Try again.', 'error');
    return;
  }

  const message = DONE[action](t) + (res.data.emailed ? ' The uploader was emailed.' : '');
  if (action === 'delete') {
    themes = themes.filter((x) => x.id !== t.id);
  } else if (action === 'approve_update') {
    const { base, colors, palette, file_size: fileSize, description } = t.revision;
    Object.assign(t, { base, colors, palette, file_size: fileSize, description, revision: null, revision_note: null });
  } else if (action === 'reject_update') {
    Object.assign(t, { revision: null, revision_note: note || null });
  } else {
    const row = res.data.theme || {};
    Object.assign(t, {
      status: row.status || (action === 'approve' ? 'approved' : 'rejected'),
      review_note: row.review_note !== undefined ? row.review_note : note || null,
      reviewed_at: row.reviewed_at || new Date().toISOString(),
    });
  }

  // Move on to the next item in the same list, so a reviewer can work through the queue.
  const before = visible().map((x) => x.id);
  const at = before.indexOf(t.id);
  renderQueue();
  const after = visible();
  const next = after.find((x) => x.id === t.id) || after[Math.min(Math.max(at, 0), after.length - 1)] || null;
  select(next ? next.id : null, { focus: false });
  setQueueStatus(message, 'ok');
  if (next) {
    $('review-name').focus({ preventScroll: true });
    if (next.id !== t.id) setReviewStatus(`${message} Showing the next one.`, 'ok');
    else setReviewStatus(message, 'ok');
  } else {
    $('queue-heading').focus();
  }
}

function setButtons(disabled) {
  $('approve').disabled = disabled || !canApprove;
  $('reject').disabled = disabled;
  $('delete').disabled = disabled;
}

function setReviewStatus(text, kind = '') {
  $('review-status').textContent = text;
  $('review-status').dataset.kind = kind;
}

// --- reports ---

/** Open reports. The tab stays hidden until the reports migration has run. */
async function loadReports(client) {
  const { data, error } = await client.from('theme_reports').select('id, slug, reason, details, created_at')
    .eq('status', 'open').order('created_at', { ascending: true }).limit(1000);
  reports = error ? [] : data || [];
  document.querySelector('.queue-tabs [data-filter="reports"]').hidden = Boolean(error);
}

/** Open reports grouped by theme: most reported first, then oldest. */
function reportGroups() {
  const map = new Map();
  for (const r of reports) {
    if (!map.has(r.slug)) map.set(r.slug, { id: r.slug, slug: r.slug, reports: [] });
    map.get(r.slug).reports.push(r);
  }
  return [...map.values()].sort((a, b) => b.reports.length - a.reports.length
    || (a.reports[0].created_at < b.reports[0].created_at ? -1 : 1));
}

/** What a reported slug is: an upload (the published one if any), a built-in theme, or neither. */
function reportTarget(slug) {
  const upload = themes.find((t) => t.slug === slug && t.status === 'approved') || themes.find((t) => t.slug === slug);
  if (upload) return { name: upload.name, author: upload.author_name, palette: upload.palette, upload, href: themeUrl(slug, ROOT) };
  const repo = manifest.find((t) => t.slug === slug);
  if (repo) return { name: repo.name, author: repo.author, palette: repo.palette, repo, href: themeHref(repo, ROOT) };
  return null;
}

const reasonsText = (group) => {
  const counts = new Map();
  for (const r of group.reports) counts.set(r.reason, (counts.get(r.reason) || 0) + 1);
  return [...counts].map(([k, n]) => `${(REPORT_REASONS[k] || k).toLowerCase()}${n > 1 ? ` ×${n}` : ''}`).join(', ');
};

function reportItem(group) {
  const info = reportTarget(group.slug);
  const li = document.createElement('li');
  li.className = 'mine-item queue-item';
  li.dataset.id = group.id;
  if (group.id === selectedId) li.classList.add('is-selected');

  const strip = document.createElement('span');
  strip.className = 'mine-swatch';
  strip.setAttribute('aria-hidden', 'true');
  fillSwatch(strip, info && info.palette);

  const text = document.createElement('div');
  text.className = 'mine-text';
  const nm = document.createElement('strong');
  nm.textContent = info ? info.name : group.slug;
  const meta = document.createElement('span');
  const n = group.reports.length;
  meta.textContent = `${n} ${n === 1 ? 'report' : 'reports'} · ${reasonsText(group)}`;
  text.append(nm, meta);

  const pill = document.createElement('span');
  pill.className = `status-pill status-${info && info.upload && info.upload.status !== 'approved' ? info.upload.status : 'pending'}`;
  pill.textContent = !info ? 'Not found' : info.repo ? 'Built-in' : STATUS_LABEL[info.upload.status] || info.upload.status;

  const actions = document.createElement('div');
  actions.className = 'mine-actions';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'text-btn';
  btn.textContent = group.id === selectedId ? 'Reviewing' : 'Review';
  btn.setAttribute('aria-label', `Review reports on ${nm.textContent}`);
  if (group.id === selectedId) btn.setAttribute('aria-current', 'true');
  btn.addEventListener('click', () => select(group.id, { focus: true }));
  actions.appendChild(btn);

  li.append(strip, text, pill, actions);
  return li;
}

function renderReport(group) {
  const info = reportTarget(group.slug);
  const n = group.reports.length;
  $('report-name').textContent = info ? `Reports on “${info.name}”` : `Reports on ${group.slug}`;
  $('report-meta').textContent = !info
    ? `No theme uses the address ${group.slug} any more. Dismiss or resolve these reports.`
    : `${info.repo ? 'Built-in theme' : STATUS_LABEL[info.upload.status] || info.upload.status} by @${info.author || 'unknown'} · ${n} open ${n === 1 ? 'report' : 'reports'}`;
  fillSwatch($('report-swatch'), info && info.palette);
  $('report-swatch').hidden = !info;

  $('report-list').replaceChildren(...group.reports.map((r) => {
    const li = document.createElement('li');
    li.className = 'report-item';
    const head = document.createElement('p');
    head.className = 'report-item-head';
    const reason = document.createElement('strong');
    reason.textContent = REPORT_REASONS[r.reason] || r.reason;
    const when = document.createElement('span');
    when.textContent = formatDate(r.created_at);
    head.append(reason, when);
    li.appendChild(head);
    if (r.details) {
      const details = document.createElement('p');
      details.className = 'report-item-details';
      details.textContent = r.details;
      li.appendChild(details);
    }
    return li;
  }));

  const live = Boolean(info && info.upload && info.upload.status === 'approved');
  $('report-note-field').hidden = !live;
  $('report-takedown').hidden = !live;
  $('report-note').value = live ? `Taken out of the library after a report: ${(REPORT_REASONS[group.reports[0].reason] || '').toLowerCase()}.` : '';
  $('report-repo-hint').hidden = !(info && info.repo);
  $('report-open').hidden = !(info && info.upload);
  $('report-view').hidden = !info || (info.upload && info.upload.status !== 'approved');
  if (info) $('report-view').href = info.href;
  setReportStatus('');
  setReportButtons(false);
}

function setReportButtons(disabled) {
  for (const id of ['report-takedown', 'report-resolve', 'report-dismiss']) $(id).disabled = disabled;
}

function setReportStatus(text, kind = '') {
  $('report-status').textContent = text;
  $('report-status').dataset.kind = kind;
}

/** Close every open report on the selected theme. Resolves to the number closed, or null on failure. */
async function closeReports(status, { quiet = false } = {}) {
  if (busy) return null;
  const slug = selectedId;
  const group = reportGroups().find((g) => g.id === slug);
  if (!group) return null;
  busy = true;
  setReportButtons(true);
  if (!quiet) setReportStatus('Saving…');
  const client = await getClient();
  const { data, error } = await client.from('theme_reports').update({ status })
    .eq('slug', slug).eq('status', 'open').select('id');
  busy = false;
  if (error) {
    setReportButtons(false);
    setReportStatus('Could not update the reports. Try again.', 'error');
    return null;
  }
  reports = reports.filter((r) => r.slug !== slug);
  const count = (data || []).length || group.reports.length;
  if (!quiet) {
    const info = reportTarget(slug);
    afterReports(`${status === 'dismissed' ? 'Dismissed' : 'Resolved'} ${count} ${count === 1 ? 'report' : 'reports'} on “${info ? info.name : slug}”.`);
  }
  return count;
}

/** Unpublish the reported upload (with the note, which emails the uploader), then resolve its reports. */
async function takeDown() {
  if (busy) return;
  const info = reportTarget(selectedId);
  if (!info || !info.upload || info.upload.status !== 'approved') return;
  const t = info.upload;
  if (!window.confirm(`Take “${t.name}” out of the library? The uploader can change it and send it for review again.`)) return;
  busy = true;
  setReportButtons(true);
  setReportStatus('Taking it down…');
  const note = $('report-note').value.trim();
  const res = await callFunction('manage-theme', { id: t.id, action: 'reject', note }, await accessToken());
  busy = false;
  if (!res.ok) {
    setReportButtons(false);
    setReportStatus(res.data.error || 'That did not work. Try again.', 'error');
    return;
  }
  Object.assign(t, { status: 'rejected', review_note: note || null, reviewed_at: new Date().toISOString() });
  const count = await closeReports('resolved', { quiet: true });
  const closed = count === null ? ' The reports are still open: mark them resolved.' : ` Resolved ${count} ${count === 1 ? 'report' : 'reports'}.`;
  afterReports(`Took “${t.name}” out of the library.${closed}${res.data.emailed ? ' The uploader was emailed.' : ''}`);
}

/** Redraw after reports change and move on to the next theme with reports. */
function afterReports(message) {
  renderQueue();
  const next = visible()[0] || null;
  select(next ? next.id : null, { focus: false });
  setQueueStatus(message, 'ok');
  if (next) {
    setReportStatus(`${message} Showing the next one.`, 'ok');
    $('report-name').focus({ preventScroll: true });
  } else {
    $('queue-heading').focus();
  }
}

// --- formatting ---

function formatDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'unknown date' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatSize(bytes) {
  if (!Number.isFinite(bytes)) return 'unknown size';
  return bytes < 1024 ? `${bytes} bytes` : `${(bytes / 1024).toFixed(1)} KiB`;
}
