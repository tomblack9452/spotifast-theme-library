// Profiles.
//   profile.html?user=<name>  a creator's published themes (built-in ones
//                             credited to them in themes/_meta.json, and their
//                             approved uploads) with total likes and downloads
//   profile.html              your own: "Your themes", with your account, all
//                             your uploads and their review status. Signed out,
//                             it offers the sign-in choices; sign-ins come back
//                             here.
// Viewing your own name with ?user= shows your own page too. Names are matched
// ignoring case, as the database keeps them unique that way.
// All text is set with textContent.

import { initHeader, readManifest, refreshLogin } from './site.js';
import { hydrateArt } from './preview.js';
import { createCard, fullCount, setCardStats } from './cards.js';
import { loadApprovedThemes, loadAuthorThemes, loadStats, statsFor } from './library.js';
import { showStats, trackDownloads } from './gallery.js';
import {
  backendConfigured, currentSession, loadMyLikes, loadProfile, loadReviewEmails, setReviewEmails, storedUser, takeReturnTo,
} from './backend.js';
import { initSignIn } from './signin.js';
import { initAccount } from './account.js';
import { loadMyUploads, renderMyUploads } from './my-uploads.js';
import { validateDisplayName } from './theme-format.js';

initHeader();

const $ = (id) => document.getElementById(id);
const grid = $('theme-grid');
const builtIn = readManifest();
const param = new URLSearchParams(location.search).get('user');
let stats = null;
let shown = []; // the themes in the grid
let loadCount = 0; // guards against an older load finishing after a newer one
let ownPage = false;

// The page shows a skeleton until its first view is ready (at most a few seconds).
const doneLoading = () => document.querySelector('main').removeAttribute('data-loading');
setTimeout(doneLoading, 3000);
main().finally(() => { if (!loadCount) doneLoading(); }); // else loadPublished() ends it

async function main() {
  const wanted = param === null ? null : param.replace(/^@+/, '');

  // Your own page: no ?user=, or ?user= with your own name.
  if (backendConfigured && (wanted === null || storedUser())) {
    const own = await ownAccount();
    if (own && (wanted === null || (own.profile.username || '').toLowerCase() === wanted.toLowerCase())) {
      renderOwn(own);
      return;
    }
    if (wanted === null) return; // signed out: ownAccount() showed the sign-in
  }
  if (wanted === null) {
    $('p-name').textContent = 'Profile';
    $('p-meta').textContent = 'Profiles are not set up on this copy of the site.';
    return;
  }

  const check = validateDisplayName(wanted);
  if (!wanted || !check.ok) {
    $('p-name').textContent = 'Creator not found';
    $('p-meta').textContent = wanted ? `There is no creator called “${wanted}”.` : 'No creator was chosen.';
    document.title = 'Creator not found — spotifast themes';
    return;
  }
  renderPublic(check.name);
}

/**
 * The signed-in session and profile, finishing a sign-in this page was opened
 * from. Signed out (and no ?user=), shows the sign-in choices and resolves to null.
 */
async function ownAccount() {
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
    if (param === null) {
      // Signed out, or back from a password reset link (asks for a new password).
      $('p-name').textContent = recovery ? 'Set a new password' : 'Log in';
      $('p-meta').textContent = '';
      $('p-meta').hidden = true;
      document.title = 'Log in — spotifast themes';
      $('p-signed-out').hidden = false;
      initSignIn({ page: 'profile.html', error, recovery });
    }
    return null;
  }
  // Sent here to log in from another page (to like or upload a theme): go back.
  const back = takeReturnTo();
  if (back) { location.replace(back); return null; }
  let profile;
  try {
    profile = await loadProfile(session.user.id);
  } catch {
    profile = { username: null, avatar_url: null, role: 'user' };
  }
  return { session, profile };
}

/* ---------------- your own page ---------------- */

function renderOwn({ session, profile }) {
  document.title = 'Your themes — spotifast themes';
  $('p-name').textContent = 'Your themes';
  $('p-meta').textContent = 'What you have published, how it is doing, and the uploads waiting for review.';
  $('p-own-actions').hidden = false;
  $('p-account').hidden = false;
  ownPage = true;
  setupTabs();

  const account = initAccount({
    session,
    profile,
    onSaved: (name) => {
      setStatus(`Saved. You are now @${name}.`, 'ok');
      loadPublished(name, { own: true });
    },
  });
  initEmailPref(session.user.id, profile);
  if (!profile.username) {
    account.openNameForm({ required: true });
    showEmpty('Choose a display name to start uploading themes. It is shown as their creator.');
    showTotals();
  } else {
    loadPublished(profile.username, { own: true });
  }

  const refreshUploads = async () => {
    try {
      const rows = await loadMyUploads(session.user.id);
      tabCount('uploads', rows.length);
      $('mine-empty').hidden = rows.length > 0;
      renderMyUploads($('mine-list'), rows, {
        setStatus,
        onDeleted: () => { refreshUploads(); if (profile.username) loadPublished(profile.username, { own: true }); },
      });
    } catch {
      setStatus('Could not load your uploads. Refresh to try again.', 'error');
    }
  };
  refreshUploads();
  loadLiked();
}

/* ---------------- review emails ---------------- */

/**
 * The "Email me about reviews" setting. Hidden until the reports_emails
 * migration has run, and until the user has a display name (they cannot
 * upload before that, and the database only lets named users edit their row).
 */
async function initEmailPref(userId, profile) {
  const box = $('review-emails');
  const on = await loadReviewEmails(userId).catch(() => null);
  if (on === null) return;
  box.checked = on;
  const showIfNamed = () => { $('p-email-pref').hidden = !profile.username; };
  showIfNamed();
  // The name form may be finished later on this page.
  new MutationObserver(showIfNamed).observe($('me-name'), { childList: true, characterData: true, subtree: true });
  box.addEventListener('change', async () => {
    const want = box.checked;
    box.disabled = true;
    try {
      await setReviewEmails(userId, want);
      setStatus(want ? 'Saved. You will get an email when your themes are reviewed.' : 'Saved. You will not get review emails.', 'ok');
    } catch {
      box.checked = !want;
      setStatus('Could not save that setting. Please try again.', 'error');
    } finally {
      box.disabled = false;
    }
  });
}

/* ---------------- tabs: Published, Liked, Uploads ---------------- */

const TABS = { published: 'p-published', liked: 'p-liked', uploads: 'p-uploads' };

function setupTabs() {
  $('p-tabs').hidden = false;
  for (const b of document.querySelectorAll('[data-tab]')) {
    b.addEventListener('click', () => {
      showTab(b.dataset.tab);
      history.replaceState(null, '', `${location.pathname}${location.search}#${b.dataset.tab}`);
    });
  }
  const fromHash = () => {
    const wanted = location.hash.slice(1);
    showTab(wanted in TABS ? wanted : 'published');
  };
  window.addEventListener('hashchange', fromHash);
  fromHash();
}

function showTab(tab) {
  for (const [name, id] of Object.entries(TABS)) $(id).hidden = name !== tab;
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
}

function tabCount(tab, n) {
  const el = document.querySelector(`[data-tab-count="${tab}"]`);
  if (el) el.textContent = fullCount(n);
}

/* ---------------- liked themes ---------------- */

const likedGrid = $('liked-grid');

async function loadLiked() {
  const empty = (text) => {
    $('liked-empty').replaceChildren(text);
    $('liked-empty').hidden = false;
  };
  let slugs;
  try {
    slugs = await loadMyLikes();
  } catch {
    empty('Could not load the themes you like. Refresh to try again.');
    return;
  }
  const [uploads, map] = await Promise.all([loadApprovedThemes(builtIn.map((t) => t.slug)), loadStats()]);
  const bySlug = new Map([...builtIn, ...uploads].map((t) => [t.slug, t]));
  const liked = slugs.map((s) => bySlug.get(s)).filter(Boolean); // removed themes drop out
  tabCount('liked', liked.length);
  likedGrid.replaceChildren(...liked.map((theme) => {
    const card = createCard(theme);
    hydrateArt(card);
    card.classList.add('is-visible', 'is-settled');
    return card;
  }));
  showStats(likedGrid, map);
  if (liked.length) {
    $('liked-empty').hidden = true;
  } else {
    const link = document.createElement('a');
    link.href = './#themes';
    link.textContent = 'Browse the library';
    empty('Themes you like appear here. ');
    $('liked-empty').append(link, ' and press Like on any theme page.');
  }
}

trackDownloads(likedGrid, (slug, total) => {
  if (!stats) return;
  stats.set(slug, { ...statsFor(stats, slug), downloads: total });
  const card = likedGrid.querySelector(`.theme-card[data-slug="${slug}"]`);
  if (card) setCardStats(card, stats.get(slug));
});

function setStatus(text, kind = '') {
  const el = $('form-status');
  el.textContent = text;
  el.dataset.kind = kind;
}

/* ---------------- someone's page ---------------- */

function renderPublic(name) {
  $('p-name').textContent = `@${name}`;
  document.title = `@${name} — spotifast themes`;
  loadPublished(name, { own: false });
}

/* ---------------- published themes and totals ---------------- */

async function loadPublished(name, { own }) {
  const run = ++loadCount;
  const lower = name.toLowerCase();
  const credited = builtIn.filter((t) => t.author && t.author.toLowerCase() === lower);
  const [uploads, map] = await Promise.all([loadAuthorThemes(name, builtIn.map((t) => t.slug)), loadStats()]);
  if (run !== loadCount) return; // a newer load replaced this one
  stats = map;
  shown = [...uploads, ...credited];

  if (!own) {
    // Show the name as the creator writes it.
    const display = (shown.find((t) => t.author) || {}).author || name;
    $('p-name').textContent = `@${display}`;
    document.title = `@${display} — spotifast themes`;
    $('p-meta').textContent = shown.length ? `Themes made by @${display}.` : 'No published themes yet.';
  }

  if (!ownPage) $('p-published').hidden = false;
  if (own) tabCount('published', shown.length);
  $('p-published-heading').textContent = own ? 'Published' : 'Themes';
  grid.replaceChildren(...shown.map((theme) => {
    const card = createCard(theme);
    hydrateArt(card);
    card.classList.add('is-visible', 'is-settled');
    return card;
  }));
  showStats(grid, stats);
  if (shown.length) $('p-empty').hidden = true;
  else showEmpty(own ? 'Nothing published yet. Themes appear here once they are approved.' : 'No published themes yet.');
  showTotals();
  doneLoading();
}

function showEmpty(text) {
  $('p-empty').textContent = text;
  $('p-empty').hidden = false;
  if (!ownPage) $('p-published').hidden = false;
}

/** Totals for the themes shown. Likes and downloads read "–" when counts are unavailable. */
function showTotals() {
  let likes = 0;
  let downloads = 0;
  for (const t of shown) {
    const s = statsFor(stats, t.slug);
    if (s) { likes += s.likes; downloads += s.downloads; }
  }
  $('p-themes').textContent = fullCount(shown.length);
  $('p-likes').textContent = stats ? fullCount(likes) : '–';
  $('p-downloads').textContent = stats ? fullCount(downloads) : '–';
  $('p-totals').hidden = false;
}

trackDownloads(grid, (slug, total) => {
  if (!stats) return;
  stats.set(slug, { ...statsFor(stats, slug), downloads: total });
  const card = grid.querySelector(`.theme-card[data-slug="${slug}"]`);
  if (card) setCardStats(card, stats.get(slug));
  showTotals();
});
