// The signed-in user's own uploads, any status: loading them, and the list on
// the profile page with status, reviewer note, View and Delete.
// All text is set with textContent.

import { accessToken, callFunction, getClient } from './backend.js';
import { themeUrl } from './cards.js';
import { SWATCH_KEYS, isHex } from './theme-format.js';

export const STATUS_LABEL = { pending: 'Pending review', approved: 'Published', rejected: 'Not approved' };

const COLUMNS = 'id, slug, name, base, colors, palette, status, review_note, created_at';
// With descriptions, waiting updates and tags, once those migrations have run.
const COLUMNS_UPDATES = `${COLUMNS}, description, revision, revision_note, revised_at`;
const COLUMNS_FULL = `${COLUMNS_UPDATES}, tags`;

/** The user's uploads, newest first. Throws on failure. */
export async function loadMyUploads(userId) {
  const client = await getClient();
  const query = (columns) => client.from('themes').select(columns).eq('owner_id', userId).order('created_at', { ascending: false });
  let { data, error } = await query(COLUMNS_FULL);
  if (error) ({ data, error } = await query(COLUMNS_UPDATES));
  if (error) ({ data, error } = await query(COLUMNS));
  if (error) throw error;
  return data || [];
}

/**
 * List `rows` in `list`. `onDeleted(row)` runs after a delete or a withdrawn update;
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
  if (t.revision) {
    const upd = document.createElement('span');
    upd.className = 'mine-update';
    upd.textContent = 'Update waiting for review. The published version stays up until then.';
    text.appendChild(upd);
  } else if (t.revision_note) {
    const upd = document.createElement('span');
    upd.className = 'mine-note';
    upd.textContent = `Update not approved: ${t.revision_note}`;
    text.appendChild(upd);
  }

  const pill = document.createElement('span');
  pill.className = `status-pill status-${t.revision ? 'pending' : t.status}`;
  pill.textContent = t.revision ? 'Update pending' : STATUS_LABEL[t.status] || t.status;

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
  const edit = document.createElement('a');
  edit.className = 'text-btn';
  edit.href = `upload.html?update=${encodeURIComponent(t.id)}`;
  edit.textContent = 'Edit';
  edit.setAttribute('aria-label', `Edit ${t.name}: change its description, tags or colours`);
  actions.appendChild(edit);
  if (t.revision) {
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'text-btn';
    cancel.textContent = 'Withdraw update';
    cancel.setAttribute('aria-label', `Withdraw the update to ${t.name}`);
    cancel.addEventListener('click', async () => {
      cancel.disabled = true;
      const res = await callFunction('manage-theme', { id: t.id, action: 'cancel_update' }, await accessToken());
      if (res.ok) {
        setStatus(`Withdrew the update to “${t.name}”.`, 'ok');
        onDeleted(t);
      } else {
        cancel.disabled = false;
        setStatus(res.data.error || 'Could not withdraw the update.', 'error');
      }
    });
    actions.appendChild(cancel);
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
