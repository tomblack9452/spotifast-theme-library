// Card counts and download tracking, shared by the home page and profiles.

import { setCardStats } from './cards.js';
import { recordDownload, statsFor } from './library.js';
import { showInstallHint } from './download-hint.js';

/**
 * Show counts on every card in `root` from a stats map (slug -> counts).
 * A null map hides them: the backend is down or not set up.
 */
export function showStats(root, map) {
  for (const card of root.querySelectorAll('.theme-card')) setCardStats(card, statsFor(map, card.dataset.slug));
}

/**
 * Count downloads from the cards in `root`. `onCount(slug, total)` runs when
 * the database counted one (at most once a day per theme and visitor).
 */
export function trackDownloads(root, onCount) {
  root.addEventListener('click', (e) => {
    const link = e.target.closest('[data-download]');
    if (!link || !root.contains(link)) return;
    const slug = link.dataset.download;
    showInstallHint(link.getAttribute('download') || `${slug}.json`);
    recordDownload(slug).then((total) => { if (total) onCount(slug, total); });
  });
}
