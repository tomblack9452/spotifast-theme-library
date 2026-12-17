// Analytics (/admin/analytics.html), for admins: visitors per day, what they use,
// where they come from, downloads, theme page views and searches.

import { initHeader, readManifest, refreshLogin } from './site.js';
import { backendConfigured, currentSession, getClient, isAdmin } from './backend.js';
import { loadApprovedThemes, loadStats } from './library.js';
import { themeHref } from './cards.js';

initHeader();

const $ = (id) => document.getElementById(id);
const STATES = ['state-loading', 'state-off', 'state-signed-out', 'state-not-admin', 'state-error', 'state-admin'];
const show = (id) => STATES.forEach((s) => { $(s).hidden = s !== id; });

const DAYS = 30;
const number = new Intl.NumberFormat('en-GB');
const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDate = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const plural = (n, word) => `${number.format(n)} ${word}${n === 1 ? '' : 's'}`;

main();

async function main() {
  if (!backendConfigured) { show('state-off'); return; }
  let session = null;
  try {
    ({ session } = await currentSession());
  } catch { /* treated as signed out */ }
  refreshLogin();
  if (!session) { show('state-signed-out'); return; }
  const admin = await isAdmin();
  refreshLogin(); // shows the header's Admin link now that it's known
  if (!admin) { show('state-not-admin'); return; }

  const client = await getClient();
  const { data, error } = await client.rpc('site_analytics');
  if (error) {
    $('error-text').textContent = /site_analytics/.test(error.message)
      ? 'Analytics isn’t set up yet: run the latest database migration (npx supabase db push).'
      : 'Couldn’t load the numbers. Try again in a moment.';
    show('state-error');
    return;
  }
  show('state-admin');
  render(data || []);

  const downloads = loadDownloads(client).catch(() => null);
  loadInsights(client, downloads).catch(() => {});

  const breakdown = await client.rpc('site_analytics_breakdown', { days: DAYS });
  $('breakdown').hidden = false;
  if (breakdown.error) {
    $('breakdown-empty').textContent = /site_analytics_breakdown/.test(breakdown.error.message)
      ? 'Browsers and devices aren’t set up yet: run the latest database migration (npx supabase db push).'
      : `Couldn’t load browsers and devices (${breakdown.error.message}).`;
  } else if (!breakdown.data || !breakdown.data.length) {
    $('breakdown-empty').textContent = 'Nothing yet. A visitor’s browser and device are recorded on their first visit of the day, so they’ll show up from the next new visitor.';
  } else {
    renderBreakdown(breakdown.data);
  }
}

function renderBreakdown(rows) {
  for (const kind of ['browser', 'device', 'os']) {
    const list = rows.filter((r) => r.kind === kind).map((r) => ({ name: r.value, n: Number(r.visitors) }));
    // Biggest first, with "Other" always last.
    list.sort((a, b) => (a.name === 'Other') - (b.name === 'Other') || b.n - a.n);
    const total = list.reduce((t, r) => t + r.n, 0) || 1;
    const top = Math.max(...list.map((r) => r.n), 1);
    $(`bd-${kind}`).replaceChildren(...list.map((r) => barRow({
      label: r.name, value: r.n, note: `${Math.round((r.n / total) * 100)}%`, fraction: r.n / top,
    })));
  }
  $('breakdown-empty').hidden = true;
  document.querySelector('.breakdown').hidden = false;
}

/**
 * One row of a bar list: a label (a link when href is given), the number, an
 * optional small note after it, and a bar `fraction` of the full width.
 */
function barRow({ label, href, value, note, fraction }) {
  const li = document.createElement('li');
  li.className = 'breakdown-row';
  const name = document.createElement(href ? 'a' : 'span');
  name.textContent = label;
  if (href) name.href = href;
  const num = document.createElement('span');
  num.className = 'bd-value';
  num.textContent = number.format(value);
  if (note) {
    const small = document.createElement('small');
    small.textContent = note;
    num.append(small);
  }
  const track = document.createElement('span');
  track.className = 'bd-track';
  track.setAttribute('aria-hidden', 'true');
  const fill = document.createElement('span');
  fill.className = 'bd-fill';
  fill.style.width = `${Math.max(0, Math.min(1, fraction)) * 100}%`;
  track.append(fill);
  li.append(name, num, track);
  return li;
}

const emptyRow = (text) => {
  const li = document.createElement('li');
  li.className = 'panel-note';
  li.textContent = text;
  return li;
};

function render(rows) {
  // The database's days are UTC dates; fill in the days nobody visited.
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const today = new Date();
  const days = [];
  for (let i = DAYS - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    const key = d.toISOString().slice(0, 10);
    const r = byDay.get(key);
    days.push({ date: d, visitors: r ? r.visitors : 0, views: r ? r.views : 0 });
  }

  const sum = (list, k) => list.reduce((n, d) => n + d[k], 0);
  const tile = (id, list) => {
    $(`v-${id}`).textContent = number.format(sum(list, 'visitors'));
    $(`pv-${id}`).textContent = plural(sum(list, 'views'), 'page view');
  };
  tile('today', days.slice(-1));
  tile('week', days.slice(-7));
  tile('month', days);
  tile('all', rows);

  drawChart(days);

  $('visit-rows').replaceChildren(...[...days].reverse().map((d) => {
    const tr = document.createElement('tr');
    for (const text of [longDate.format(d.date), number.format(d.visitors), number.format(d.views)]) {
      const td = document.createElement('td');
      td.textContent = text;
      tr.append(td);
    }
    return tr;
  }));
}

/** A round top for the y axis, with two gridlines under it. */
function niceMax(n) {
  if (n <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(n));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= n) return m * step;
  return 10 * step;
}

function drawChart(days) {
  const max = niceMax(Math.max(...days.map((d) => d.visitors)));
  $('visit-grid').replaceChildren(...[max, max / 2, 0].map((v) => {
    const line = document.createElement('div');
    line.className = 'visit-gridline';
    line.dataset.value = number.format(v);
    return line;
  }));

  const bars = days.map((d) => {
    const bar = document.createElement('div');
    bar.className = 'visit-bar';
    const fill = document.createElement('span');
    fill.style.height = `${(d.visitors / max) * 100}%`;
    if (d.visitors === 0) fill.className = 'is-zero';
    bar.append(fill);
    return bar;
  });
  $('visit-bars').replaceChildren(...bars);

  // Dates under every seventh bar, counted back from today.
  $('visit-axis').replaceChildren(...days.map((d, i) => {
    const label = document.createElement('span');
    if ((days.length - 1 - i) % 7 === 0) label.textContent = shortDate.format(d.date);
    return label;
  }));

  const chart = $('visit-chart');
  const tip = $('visit-tip');
  let current = -1;
  const point = (i) => {
    current = i;
    bars.forEach((b, j) => b.classList.toggle('is-active', j === i));
    if (i < 0) { tip.hidden = true; return; }
    const d = days[i];
    const strong = document.createElement('strong');
    strong.textContent = plural(d.visitors, 'visitor');
    const sub = document.createElement('span');
    sub.textContent = `${longDate.format(d.date)} · ${plural(d.views, 'page view')}`;
    tip.replaceChildren(strong, sub);
    tip.hidden = false;
    const box = chart.getBoundingClientRect();
    const r = bars[i].getBoundingClientRect();
    const x = r.left + r.width / 2 - box.left;
    tip.style.left = `${Math.min(Math.max(x, tip.offsetWidth / 2), box.width - tip.offsetWidth / 2)}px`;
    $('visit-live').textContent = `${longDate.format(d.date)}: ${plural(d.visitors, 'visitor')}, ${plural(d.views, 'page view')}`;
  };

  // The whole column under the pointer counts, not just the painted bar.
  chart.addEventListener('pointermove', (e) => {
    const box = $('visit-bars').getBoundingClientRect();
    const i = Math.floor(((e.clientX - box.left) / box.width) * days.length);
    point(Math.min(Math.max(i, 0), days.length - 1));
  });
  chart.addEventListener('pointerleave', () => point(-1));
  chart.addEventListener('focus', () => point(current < 0 ? days.length - 1 : current));
  chart.addEventListener('blur', () => point(-1));
  chart.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      point(e.key === 'Home' ? 0 : days.length - 1);
    } else if (step) {
      e.preventDefault();
      point(Math.min(Math.max(current + step, 0), days.length - 1));
    }
  });
}

/* ---- downloads ---- */

async function loadDownloads(client) {
  const builtIn = readManifest();
  const [daily, stats, uploads] = await Promise.all([
    client.rpc('site_download_analytics'),
    loadStats(),
    loadApprovedThemes(builtIn.map((t) => t.slug)).catch(() => []),
  ]);
  const themes = new Map([...builtIn, ...uploads].map((t) => [t.slug, t]));
  $('downloads').hidden = false;

  // All time, per theme: the public counts.
  const allTime = stats ? [...stats].map(([slug, s]) => ({ slug, n: s.downloads })) : [];
  $('d-all').textContent = stats ? number.format(allTime.reduce((t, r) => t + r.n, 0)) : '–';

  // Per day for the last 30 days (only kept that long).
  let month = [];
  if (daily.error) {
    $('downloads-empty').textContent = /site_download_analytics/.test(daily.error.message)
      ? 'Downloads by day aren’t set up yet: run the latest database migration (npx supabase db push).'
      : `Couldn’t load downloads by day (${daily.error.message}).`;
    $('downloads-empty').hidden = false;
  } else {
    const rows = daily.data || [];
    const today = new Date();
    const since = (days) => {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (days - 1)));
      return d.toISOString().slice(0, 10);
    };
    const total = (days) => rows.filter((r) => r.day >= since(days)).reduce((t, r) => t + r.downloads, 0);
    $('d-today').textContent = number.format(total(1));
    $('d-week').textContent = number.format(total(7));
    $('d-month').textContent = number.format(total(30));
    const perTheme = new Map();
    for (const r of rows) perTheme.set(r.slug, (perTheme.get(r.slug) || 0) + r.downloads);
    month = [...perTheme].map(([slug, n]) => ({ slug, n }));
  }

  const lists = { all: allTime, month };
  const monthBySlug = new Map(month.map((r) => [r.slug, r.n]));
  const buttons = [...document.querySelectorAll('.seg [data-range]')];
  const showTop = (range) => {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.range === range)));
    drawTop(lists[range], themes);
  };
  buttons.forEach((b) => b.addEventListener('click', () => showTop(b.dataset.range)));
  showTop('all');
  return { themes, month: daily.error ? null : monthBySlug };
}

/** The ten most downloaded themes, with a bar each. */
function drawTop(list, themes) {
  const top = list.filter((r) => r.n > 0).sort((a, b) => b.n - a.n).slice(0, 10);
  const max = Math.max(...top.map((r) => r.n), 1);
  if (!top.length) {
    $('dl-top').replaceChildren(emptyRow('No downloads yet.'));
    return;
  }
  $('dl-top').replaceChildren(...top.map((r) => barRow({ ...themeLabel(r.slug, themes), value: r.n, fraction: r.n / max })));
}

/** A theme's name and a link to its page, or just the slug for a theme that's gone. */
function themeLabel(slug, themes) {
  const t = themes && themes.get(slug);
  return t ? { label: t.name, href: `../${themeHref(t)}` } : { label: slug };
}

/* ---- where visitors come from, theme views, searches ---- */

async function loadInsights(client, downloads) {
  const res = await client.rpc('site_insights', { days: DAYS });
  for (const id of ['sources', 'views', 'searches']) $(id).hidden = false;
  if (res.error) {
    const text = /site_insights/.test(res.error.message)
      ? 'Not set up yet: run the latest database migration (npx supabase db push).'
      : `Couldn’t load this (${res.error.message}).`;
    for (const id of ['sources-empty', 'views-empty', 'searches-empty']) {
      $(id).textContent = text;
      $(id).hidden = false;
    }
    return;
  }
  const data = res.data || {};
  renderSources(data.sources || []);
  renderSearches(data.searches || []);
  renderViews(data.views || [], await downloads);
}

function renderSources(rows) {
  const list = rows.map((r) => ({ name: r.source, n: Number(r.visitors) }));
  // Biggest first, with "Other site" last.
  list.sort((a, b) => (a.name === 'Other site') - (b.name === 'Other site') || b.n - a.n);
  if (!list.length) {
    $('sources-empty').textContent = 'Nothing yet. Where a visitor came from is recorded on their first visit of the day.';
    $('sources-empty').hidden = false;
    return;
  }
  const total = list.reduce((t, r) => t + r.n, 0) || 1;
  const top = Math.max(...list.map((r) => r.n), 1);
  $('src-list').replaceChildren(...list.map((r) => barRow({
    label: r.name, value: r.n, note: `${Math.round((r.n / total) * 100)}%`, fraction: r.n / top,
  })));
}

function renderSearches(rows) {
  const list = rows.map((r) => ({ term: r.term, n: Number(r.searches), misses: Number(r.misses) }));
  if (!list.length) {
    $('searches-empty').textContent = 'No searches yet.';
    $('searches-empty').hidden = false;
    return;
  }
  document.querySelector('.search-lists').hidden = false;
  const top = list.slice(0, 10);
  const topMax = Math.max(...top.map((r) => r.n), 1);
  $('search-top').replaceChildren(...top.map((r) => barRow({
    label: r.term, value: r.n, note: r.misses ? `${number.format(r.misses)} found nothing` : '', fraction: r.n / topMax,
  })));
  const missed = list.filter((r) => r.misses > 0).sort((a, b) => b.misses - a.misses || a.term.localeCompare(b.term)).slice(0, 10);
  const missMax = Math.max(...missed.map((r) => r.misses), 1);
  $('search-miss').replaceChildren(...(missed.length
    ? missed.map((r) => barRow({ label: r.term, value: r.misses, fraction: r.misses / missMax }))
    : [emptyRow('Every search found something.')]));
}

function renderViews(rows, downloads) {
  const list = rows.map((r) => ({ slug: r.slug, n: Number(r.views) })).slice(0, 10);
  if (!list.length) {
    $('views-empty').textContent = 'No theme page views yet.';
    $('views-empty').hidden = false;
    return;
  }
  const max = Math.max(...list.map((r) => r.n), 1);
  const month = downloads && downloads.month;
  $('views-top').replaceChildren(...list.map((r) => barRow({
    ...themeLabel(r.slug, downloads && downloads.themes),
    value: r.n,
    note: month ? plural(month.get(r.slug) || 0, 'download') : '',
    fraction: r.n / max,
  })));
}
