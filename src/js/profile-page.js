// Creator profile: profile.html?user=<name>. The creator's themes (built-in
// ones credited to them in themes/_meta.json, and their approved uploads),
// with total likes and downloads. Names are matched ignoring case, as the
// database keeps them unique that way. All text is set with textContent.

import { initHeader, readManifest } from './site.js';
import { hydrateArt } from './preview.js';
import { createCard, fullCount, setCardStats } from './cards.js';
import { loadAuthorThemes, loadStats, statsFor } from './library.js';
import { showStats, trackDownloads } from './gallery.js';
import { validateDisplayName } from './theme-format.js';

initHeader();

const $ = (id) => document.getElementById(id);
const grid = $('theme-grid');
const raw = (new URLSearchParams(location.search).get('user') || '').replace(/^@+/, '');
const check = validateDisplayName(raw);

if (!raw || !check.ok) {
  notFound();
} else {
  load(check.name);
}

function notFound() {
  $('p-name').textContent = 'Creator not found';
  $('p-meta').textContent = raw ? `There is no creator called “${raw}”.` : 'No creator was chosen.';
  document.title = 'Creator not found — spotifast themes';
}

async function load(name) {
  const lower = name.toLowerCase();
  const builtIn = readManifest();
  const own = builtIn.filter((t) => t.author && t.author.toLowerCase() === lower);
  const [uploads, stats] = await Promise.all([
    loadAuthorThemes(name, builtIn.map((t) => t.slug)),
    loadStats(),
  ]);
  const themes = [...uploads, ...own];

  // Show the name as the creator writes it.
  const shown = (themes.find((t) => t.author) || {}).author || name;
  $('p-name').textContent = `@${shown}`;
  document.title = `@${shown} — spotifast themes`;

  if (!themes.length) {
    $('p-meta').textContent = 'No published themes yet.';
    return;
  }
  $('p-meta').textContent = `Themes made by @${shown}.`;

  for (const theme of themes) {
    const card = createCard(theme);
    hydrateArt(card);
    card.classList.add('is-visible', 'is-settled');
    grid.append(card);
  }
  showStats(grid, stats);

  const totals = () => {
    let likes = 0;
    let downloads = 0;
    for (const t of themes) {
      const s = statsFor(stats, t.slug);
      if (s) { likes += s.likes; downloads += s.downloads; }
    }
    $('p-themes').textContent = fullCount(themes.length);
    $('p-likes').textContent = fullCount(likes);
    $('p-downloads').textContent = fullCount(downloads);
    $('p-totals').hidden = false;
    // Without stats only the number of themes is meaningful.
    $('p-likes').parentElement.hidden = !stats;
    $('p-downloads').parentElement.hidden = !stats;
  };
  totals();

  trackDownloads(grid, (slug, total) => {
    if (!stats) return;
    stats.set(slug, { ...statsFor(stats, slug), downloads: total });
    const card = grid.querySelector(`.theme-card[data-slug="${slug}"]`);
    if (card) setCardStats(card, stats.get(slug));
    totals();
  });
}
