// The signed-in user's own uploads, any status: loading them, and the list on
// the profile page with status, reviewer note, View and Delete.
// All text is set with textContent.

import { accessToken, callFunction, getClient } from './backend.js';
import { themeUrl } from './cards.js';
import { SWATCH_KEYS, isHex } from './theme-format.js';

export const STATUS_LABEL = { pending: 'Pending review', approved: 'Published', rejected: 'Not approved' };

/** The user's uploads, newest first. Throws on failure. */
export async function loadMyUploads(userId) {
  const client = await getClient();
  const { data, error } = await client.from('themes')
    .select('id, slug, name, palette, status, review_note, created_at')
    .eq('owner_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

/**
 * List `rows` in `list`. `onDeleted(row)` runs after a delete succeeds;
 * `setStatus(text, kind)` reports results.
 */
export function renderMyUploads(list, rows, { onDeleted, setStatus }) {
  list.replaceChildren(...rows.map((t) => item(t, { onDeleted, setStatus })));
}

function item(t, { onDeleted, setStatus }) {
  const li = document.createElement('li');
  li.className = 'mine-item';

  const strip = document.createElement('span');
  strip.className = 'mine-swatch';
  strip.setAttribute('aria-hidden', 'true');
  const palette = t.palette || {};
  for (const k of SWATCH_KEYS) {
    const i = document.createElement('i');
    if (isHex(palette[k])) i.style.background = palette[k];
    strip.appendChild(i);
  }

  const text = document.createElement('div');
  text.className = 'mine-text';
  const nm = document.createElement('strong');
  nm.textContent = t.name;
  const meta = document.createElement('span');
  meta.textContent = `Uploaded ${new Date(t.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  text.append(nm, meta);
  if (t.review_note) {
    const note = document.createElement('span');
    note.className = 'mine-note';
    note.textContent = `Reviewer: ${t.review_note}`;
    text.appendChild(note);
  }

  const pill = document.createElement('span');
  pill.className = `status-pill status-${t.status}`;
  pill.textContent = STATUS_LABEL[t.status] || t.status;

  const actions = document.createElement('div');
  actions.className = 'mine-actions';
  if (t.status === 'approved') {
    const view = document.createElement('a');
    view.className = 'text-btn';
    view.href = themeUrl(t.slug);
    view.textContent = 'View';
    view.setAttribute('aria-label', `View ${t.name}`);
    actions.appendChild(view);
  }
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'text-btn text-btn-danger';
  del.textContent = 'Delete';
  del.setAttribute('aria-label', `Delete ${t.name}`);
  del.addEventListener('click', async () => {
    if (!window.confirm(`Delete “${t.name}”? This removes it, its likes and its downloads, and cannot be undone.`)) return;
    del.disabled = true;
    del.textContent = 'Deleting…';
    const res = await callFunction('manage-theme', { id: t.id, action: 'delete' }, await accessToken());
    if (res.ok) {
      setStatus(`Deleted “${t.name}”.`, 'ok');
      onDeleted(t);
    } else {
      del.disabled = false;
      del.textContent = 'Delete';
      setStatus(res.data.error || 'Could not delete the theme.', 'error');
    }
  });
  actions.appendChild(del);

  li.append(strip, text, pill, actions);
  return li;
}
