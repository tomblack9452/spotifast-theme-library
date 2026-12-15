// Analytics (/admin/analytics.html): visitors and page views per day, for admins.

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

  loadDownloads(client).catch(() => {});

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
    $(`bd-${kind}`).replaceChildren(...list.map((r) => {
      const li = document.createElement('li');
      li.className = 'breakdown-row';
      const name = document.createElement('span');
      name.textContent = r.name;
      const value = document.createElement('span');
      value.className = 'bd-value';
      value.textContent = number.format(r.n);
      const share = document.createElement('small');
      share.textContent = `${Math.round((r.n / total) * 100)}%`;
      value.append(share);
      const track = document.createElement('span');
      track.className = 'bd-track';
      track.setAttribute('aria-hidden', 'true');
      const fill = document.createElement('span');
      fill.className = 'bd-fill';
      fill.style.width = `${(r.n / top) * 100}%`;
      track.append(fill);
      li.append(name, value, track);
      return li;
    }));
  }
  $('breakdown-empty').hidden = true;
  document.querySelector('.breakdown').hidden = false;
}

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
  const buttons = [...document.querySelectorAll('.seg [data-range]')];
  const showTop = (range) => {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.range === range)));
    drawTop(lists[range], themes);
  };
  buttons.forEach((b) => b.addEventListener('click', () => showTop(b.dataset.range)));
  showTop('all');
}

/** The ten most downloaded themes, with a bar each. */
function drawTop(list, themes) {
  const top = list.filter((r) => r.n > 0).sort((a, b) => b.n - a.n).slice(0, 10);
  const max = Math.max(...top.map((r) => r.n), 1);
  const ol = $('dl-top');
  if (!top.length) {
    const li = document.createElement('li');
    li.className = 'panel-note';
    li.textContent = 'No downloads yet.';
    ol.replaceChildren(li);
    return;
  }
  ol.replaceChildren(...top.map((r) => {
    const t = themes.get(r.slug);
    const li = document.createElement('li');
    li.className = 'breakdown-row';
    const name = document.createElement(t ? 'a' : 'span');
    name.textContent = t ? t.name : r.slug;
    if (t) name.href = `../${themeHref(t)}`;
    const value = document.createElement('span');
    value.className = 'bd-value';
    value.textContent = number.format(r.n);
    const track = document.createElement('span');
    track.className = 'bd-track';
    track.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span');
    fill.className = 'bd-fill';
    fill.style.width = `${(r.n / max) * 100}%`;
    track.append(fill);
    li.append(name, value, track);
    return li;
  }));
}
