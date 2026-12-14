// A theme picker for long lists: a button that opens a searchable list.
// Without a search it shows at most MAX themes: the signed-in person's liked
// themes first, then the most liked and downloaded. Typing searches every
// theme by name and author. Used on the compare page and in the editor.
//
//   const p = createThemePicker(host, { label, placeholder, onPick, fixed })
//   p.setThemes(themes)   p.setValue(theme)
//
// fixed: optional [{ id, label }] shown first under "Blank" (editor defaults);
// onPick receives a theme object, or { fixed: id } for one of those.
// All text is set with textContent.

// The backend modules load on first open, so this file has no import that
// needs the built config (and the pure ordering below can be unit-tested).

const MAX = 30;
let uid = 0;

const themeLabel = (t) => (t.author ? `${t.name} by @${t.author}` : t.name);
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

// Liked slugs and stats are shared by every picker on the page.
let shared = null;
const loadShared = () => {
  shared ??= Promise.all([import('./backend.js'), import('./library.js')]).then(([b, l]) => Promise.all([
    b.backendConfigured ? b.hasSession().then((yes) => (yes ? b.loadMyLikes() : [])).catch(() => []) : [],
    l.loadStats(),
  ])).catch(() => [[], null]);
  return shared;
};

/**
 * What the picker lists: { list: [[heading, themes]], total, shown }. With no
 * query: liked themes (in the order given), then the rest by likes and
 * downloads, MAX in all. With a query: matches on name or author, names that
 * start with it first, MAX at most.
 */
export function pickerGroups(themes, { query = '', liked = [], stats = null, max = MAX } = {}) {
  const score = (t) => {
    const s = stats && stats.get(t.slug);
    return s ? s.likes * 3 + s.downloads : 0;
  };
  if (query) {
    const q = norm(query);
    const hits = themes.filter((t) => norm(t.name).includes(q) || norm(t.author).includes(q));
    hits.sort((a, b) => (norm(b.name).startsWith(q) - norm(a.name).startsWith(q)) || score(b) - score(a));
    return { list: [[`${hits.length} ${hits.length === 1 ? 'match' : 'matches'}`, hits.slice(0, max)]], total: hits.length, shown: Math.min(hits.length, max) };
  }
  const bySlug = new Map(themes.map((t) => [t.slug, t]));
  const mine = [...new Set(liked)].map((s) => bySlug.get(s)).filter(Boolean).slice(0, max);
  const seen = new Set(mine.map((t) => t.slug));
  const rest = themes.map((t, i) => [t, i]).filter(([t]) => !seen.has(t.slug))
    .sort(([a, i], [b, j]) => score(b) - score(a) || i - j).map(([t]) => t)
    .slice(0, max - mine.length);
  const list = [];
  if (mine.length) list.push(['Your liked themes', mine]);
  if (rest.length) list.push([stats ? 'Most popular' : 'Themes', rest]);
  return { list, total: themes.length, shown: mine.length + rest.length };
}

export function createThemePicker(host, { label, placeholder = 'Choose a theme', onPick, fixed = [], keepLabel = false } = {}) {
  const id = `tpick-${(uid += 1)}`;
  let themes = [];
  let value = null;
  let liked = [];
  let stats = null;
  let options = []; // [{ el, pick }] currently listed
  let active = -1;

  host.classList.add('tpick');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'input tpick-btn';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  if (label) button.setAttribute('aria-label', label);
  const text = document.createElement('span');
  text.className = 'tpick-text';
  text.textContent = placeholder;
  button.appendChild(text);

  const pop = document.createElement('div');
  pop.className = 'tpick-pop';
  pop.hidden = true;
  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'input tpick-search';
  search.placeholder = 'Search all themes';
  search.autocomplete = 'off';
  search.spellcheck = false;
  search.setAttribute('role', 'combobox');
  search.setAttribute('aria-expanded', 'true');
  search.setAttribute('aria-controls', `${id}-list`);
  search.setAttribute('aria-autocomplete', 'list');
  search.setAttribute('aria-label', label ? `Search: ${label}` : 'Search themes');
  const list = document.createElement('ul');
  list.className = 'tpick-list';
  list.id = `${id}-list`;
  list.setAttribute('role', 'listbox');
  if (label) list.setAttribute('aria-label', label);
  const note = document.createElement('p');
  note.className = 'tpick-note';
  note.setAttribute('aria-live', 'polite');
  pop.append(search, list, note);
  host.replaceChildren(button, pop);

  function render() {
    const query = search.value.trim();
    const { list: grouped, total, shown } = pickerGroups(themes, { query, liked, stats });
    options = [];
    const items = [];
    const head = (title) => {
      const li = document.createElement('li');
      li.className = 'tpick-group';
      li.setAttribute('role', 'presentation');
      li.textContent = title;
      items.push(li);
    };
    const option = (labelText, pick, selected) => {
      const li = document.createElement('li');
      li.className = 'tpick-opt';
      li.id = `${id}-o${options.length}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(Boolean(selected)));
      li.textContent = labelText;
      const n = options.length;
      li.addEventListener('pointerdown', (e) => e.preventDefault());
      li.addEventListener('click', () => commit(n));
      li.addEventListener('pointermove', () => setActive(n, false));
      options.push({ el: li, pick });
      items.push(li);
    };
    if (fixed.length && !query) {
      head('Blank');
      fixed.forEach((f) => option(f.label, { fixed: f.id }, false));
    }
    grouped.forEach(([title, list]) => {
      head(title);
      list.forEach((t) => option(themeLabel(t), t, value && value.slug === t.slug));
    });
    list.replaceChildren(...items);
    note.textContent = query
      ? (total > shown ? `Showing ${shown} of ${total}. Keep typing to narrow it down.` : (total ? '' : 'No themes match.'))
      : (total > shown ? `Showing ${shown} of ${total} themes. Type to search them all.` : '');
    note.hidden = !note.textContent;
    const sel = options.findIndex((o) => o.pick === value);
    setActive(sel >= 0 ? sel : (options.length ? 0 : -1), true);
  }

  function setActive(n, scroll) {
    if (options[active]) options[active].el.classList.remove('is-active');
    active = n;
    const o = options[n];
    if (!o) { search.removeAttribute('aria-activedescendant'); return; }
    o.el.classList.add('is-active');
    search.setAttribute('aria-activedescendant', o.el.id);
    if (scroll) o.el.scrollIntoView({ block: 'nearest' });
  }

  function commit(n) {
    const o = options[n];
    if (!o) return;
    close(true);
    if (o.pick.fixed) onPick?.(o.pick);
    else {
      if (!keepLabel) setValue(o.pick);
      onPick?.(o.pick);
    }
  }

  function open() {
    if (!pop.hidden) return;
    pop.hidden = false;
    host.classList.add('is-open');
    button.setAttribute('aria-expanded', 'true');
    search.value = '';
    render();
    search.focus({ preventScroll: true });
    // Liked themes and stats arrive once; re-render if the list is still open.
    loadShared().then(([l, s]) => {
      const changed = l !== liked || s !== stats;
      liked = l;
      stats = s;
      if (changed && !pop.hidden && !search.value) render();
    });
  }

  function close(focus) {
    if (pop.hidden) return;
    pop.hidden = true;
    host.classList.remove('is-open');
    button.setAttribute('aria-expanded', 'false');
    if (focus) button.focus({ preventScroll: true });
  }

  button.addEventListener('click', () => (pop.hidden ? open() : close(true)));
  button.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); }
  });
  search.addEventListener('input', render);
  search.addEventListener('keydown', (e) => {
    const last = options.length - 1;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(active + 1, last), true); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(active - 1, 0), true); }
    else if (e.key === 'PageDown') { e.preventDefault(); setActive(Math.min(active + 8, last), true); }
    else if (e.key === 'PageUp') { e.preventDefault(); setActive(Math.max(active - 8, 0), true); }
    else if (e.key === 'Enter') { e.preventDefault(); commit(active); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'Tab') close(false);
  });
  document.addEventListener('pointerdown', (e) => { if (!host.contains(e.target)) close(false); });
  host.addEventListener('focusout', (e) => { if (e.relatedTarget && !host.contains(e.relatedTarget)) close(false); });

  function setValue(theme) {
    value = theme;
    text.textContent = theme ? themeLabel(theme) : placeholder;
    // The name starts with the label and includes the visible text.
    if (label) button.setAttribute('aria-label', theme ? `${label}: ${themeLabel(theme)}` : label);
  }

  return {
    setThemes(list) {
      themes = list;
      if (value) value = themes.find((t) => t.slug === value.slug) || value;
      if (!pop.hidden) render();
    },
    setValue,
    get value() { return value; },
    button,
  };
}
