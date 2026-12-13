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
import { loadAuthorThemes, loadStats, statsFor } from './library.js';
import { showStats, trackDownloads } from './gallery.js';
import { backendConfigured, currentSession, loadProfile, storedUser, takeReturnTo } from './backend.js';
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

main();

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
  $('p-uploads').hidden = false;

  const account = initAccount({
    session,
    profile,
    onSaved: (name) => {
      setStatus(`Saved. You are now @${name}.`, 'ok');
      loadPublished(name, { own: true });
    },
  });
  if (!profile.username) {
    account.openNameForm({ required: true });
    $('p-published').hidden = false;
    showEmpty('Choose a display name to start uploading themes. It is shown as their creator.');
    showTotals();
  } else {
    loadPublished(profile.username, { own: true });
  }

  const refreshUploads = async () => {
    try {
      const rows = await loadMyUploads(session.user.id);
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
}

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

  $('p-published').hidden = false;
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
}

function showEmpty(text) {
  $('p-empty').textContent = text;
  $('p-empty').hidden = false;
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
