// Upload page: sign-in (GitHub, Google or email), choosing a display name,
// theme upload with instant validation and a live preview, and the signed-in
// user's own themes (status, review note, delete).
//
// The checks here are for quick feedback only; the upload-theme function runs
// the same rules again on the server, and the database enforces them too.
// All user-provided text is set with textContent.

import { initHeader, readManifest, refreshLogin } from './site.js';
import {
  accessToken, backendConfigured, callFunction, currentSession, getClient, isAdmin, loadProfile, safeAvatar,
  setDisplayName, signOut, takeReturnTo,
} from './backend.js';
import { initSignIn } from './signin.js';
import {
  DESCRIPTION_MAX_LENGTH, MAX_BYTES, SWATCH_KEYS, isHex, nameFromSlug, resolvePalette, slugify, suggestDisplayName,
  validateDescription, validateDisplayName, validateName, validateThemeBytes,
} from './theme-format.js';
import { createPreview } from './preview.js';
import { renderPalette } from './palette.js';
import { themeUrl } from './cards.js';

initHeader();

const $ = (id) => document.getElementById(id);
const STATES = ['state-loading', 'state-off', 'state-signed-out', 'state-signed-in'];
const show = (id) => STATES.forEach((s) => { $(s).hidden = s !== id; });

const repoSlugs = new Set(readManifest().map((t) => t.slug));
let session = null;
let profile = null;
let mine = [];
let fileCheck = null; // { ok, theme, errors, warnings } for the chosen file
let nameTouched = false;
let preview = null;

main();

async function main() {
  if (!backendConfigured) { show('state-off'); return; }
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
    initSignIn({ page: 'upload.html', error, recovery });
    return;
  }
  // Sent here to log in from another page (for example to like a theme): go back.
  const back = takeReturnTo();
  if (back) { location.replace(back); return; }

  try {
    profile = await loadProfile(session.user.id);
  } catch {
    profile = { username: null, avatar_url: null, role: 'user' };
  }
  show('state-signed-in');
  renderAccount();
  setupNameForm();
  setupForm();
  if (!profile.username) openNameForm({ required: true });
  loadMine();
  isAdmin().then((admin) => { $('admin-link').hidden = !admin; }).catch(() => {});
}

/* ---------------- account ---------------- */

function renderAccount() {
  const meta = session.user.user_metadata || {};
  $('me-name').textContent = profile.username ? `@${profile.username}` : (session.user.email || 'your account');
  const avatar = safeAvatar(profile.avatar_url) || safeAvatar(meta.avatar_url);
  if (avatar) {
    $('me-avatar').src = avatar;
    $('me-avatar').hidden = false;
  }
  $('rename').hidden = !profile.username;
}

/* ---------------- display name ---------------- */

function setupNameForm() {
  $('sign-out').addEventListener('click', async () => {
    await signOut().catch(() => {});
    location.reload();
  });
  $('rename').addEventListener('click', () => openNameForm({ required: false }));
  $('name-cancel').addEventListener('click', closeNameForm);
  $('display-name').addEventListener('input', () => { nameFieldError(''); updateNamePreview(); });
  $('name-form').addEventListener('submit', (e) => { e.preventDefault(); saveName(); });
}

function openNameForm({ required }) {
  const meta = session.user.user_metadata || {};
  $('name-intro').hidden = !required;
  $('name-cancel').hidden = required;
  $('display-name').value = profile.username
    || suggestDisplayName(meta.full_name || meta.name || '')
    || suggestDisplayName(session.user.email || '');
  nameFieldError('');
  updateNamePreview();
  $('name-form').hidden = false;
  $('upload-form').hidden = true;
  $('upload-preview').hidden = true;
  $('rename').hidden = true;
  if (required) $('name-title').focus(); else $('display-name').focus();
}

function closeNameForm() {
  $('name-form').hidden = true;
  $('upload-form').hidden = false;
  renderPreview();
  renderAccount();
  $('rename').focus();
}

function updateNamePreview() {
  const v = validateDisplayName($('display-name').value);
  $('display-name-preview').textContent = `@${v.name || '…'}`;
}

function nameFieldError(text) {
  $('display-name-error').textContent = text;
  $('display-name-error').hidden = !text;
  $('display-name').setAttribute('aria-invalid', String(Boolean(text)));
}

async function saveName() {
  const v = validateDisplayName($('display-name').value);
  if (!v.ok) { nameFieldError(v.error); $('display-name').focus(); return; }
  if (v.name === profile.username) { closeNameForm(); return; }
  const btn = $('name-save');
  btn.disabled = true;
  btn.textContent = 'Saving…';
  const res = await setDisplayName(session.user.id, v.name);
  btn.disabled = false;
  btn.textContent = 'Save name';
  if (!res.ok) { nameFieldError(res.error); $('display-name').focus(); return; }

  const first = !profile.username;
  profile.username = v.name;
  $('name-form').hidden = true;
  $('upload-form').hidden = false;
  renderPreview();
  renderAccount();
  setStatus(first ? `Saved. You are @${v.name}. You can upload themes now.` : `Saved. You are now @${v.name}.`, 'ok');
  (first ? $('theme-name') : $('rename')).focus();
}

/* ---------------- upload form ---------------- */

function setupForm() {
  const name = $('theme-name');
  const file = $('theme-file');
  const zone = $('dropzone');

  name.addEventListener('input', () => { updateName(); updateSubmit(); });
  $('theme-description').addEventListener('input', () => { updateDescription(); updateSubmit(); });
  name.addEventListener('blur', () => {
    // Switching to another tab or window also blurs the field: not a sign the
    // visitor is done with it.
    if (!document.hasFocus()) return;
    nameTouched = true;
    updateName();
  });
  file.addEventListener('change', () => handleFile(file.files[0]));

  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('is-over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('is-over');
    const f = e.dataTransfer && e.dataTransfer.files[0];
    if (!f) return;
    file.files = e.dataTransfer.files;
    handleFile(f);
  });

  $('upload-form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  updateName();
}

function nameProblems() {
  const n = validateName($('theme-name').value);
  const errors = [...n.errors];
  if (n.ok && (repoSlugs.has(n.slug) || mine.some((t) => t.slug === n.slug))) {
    errors.push('There is already a theme with this name. Choose another.');
  }
  return { ...n, errors };
}

function updateName() {
  const n = nameProblems();
  $('slug-preview').textContent = n.slug ? themeUrl(n.slug) : 'theme.html?theme=…';
  const err = $('name-error');
  const showErr = (nameTouched || $('theme-name').value) && n.errors.length > 0;
  err.textContent = showErr ? n.errors[0] : '';
  err.hidden = !showErr;
  $('theme-name').setAttribute('aria-invalid', String(Boolean(showErr)));
}

function updateSubmit() {
  $('submit').disabled = !(nameProblems().errors.length === 0 && fileCheck && fileCheck.ok
    && validateDescription($('theme-description').value).ok);
}

async function handleFile(f) {
  setStatus('');
  if (!f) { fileCheck = null; renderChecks(); updateSubmit(); return; }
  $('file-chosen').textContent = f.name;
  if (f.size > MAX_BYTES) {
    fileCheck = { ok: false, errors: [{ path: '', message: `File is ${f.size} bytes; the limit is ${MAX_BYTES} bytes (64 KiB).` }], warnings: [] };
  } else {
    fileCheck = validateThemeBytes(new Uint8Array(await f.arrayBuffer()));
  }

  // Suggest a name from the file name when none is typed yet.
  if (fileCheck.ok && !$('theme-name').value.trim()) {
    const suggested = nameFromSlug(slugify(f.name.replace(/\.json$/i, '')));
    if (suggested) $('theme-name').value = suggested.slice(0, 48);
    updateName();
  }

  renderChecks();
  renderPreview();
  updateSubmit();
}

function renderChecks(serverErrors) {
  const list = $('check-list');
  const items = [];
  const add = (kind, text) => {
    const li = document.createElement('li');
    li.className = `check check-${kind}`;
    const mark = document.createElement('span');
    mark.className = 'check-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = kind === 'ok' ? '✓' : kind === 'warn' ? '!' : '✕';
    const label = document.createElement('span');
    label.className = 'sr-only';
    label.textContent = kind === 'ok' ? 'Passed: ' : kind === 'warn' ? 'Warning: ' : 'Error: ';
    const body = document.createElement('span');
    body.textContent = text;
    li.append(mark, label, body);
    items.push(li);
  };
  const where = (e) => (e.path ? `${e.path}: ` : '');

  const errors = serverErrors || (fileCheck ? fileCheck.errors : []);
  for (const e of errors) add('error', where(e) + e.message);
  if (fileCheck && fileCheck.ok && !serverErrors) {
    const set = Object.keys(fileCheck.theme.colors).length;
    add('ok', `Valid theme file: ${fileCheck.theme.base} base, ${set} of 17 colours set${set < 17 ? `; the other ${17 - set} come from the ${fileCheck.theme.base} defaults` : ''}.`);
  }
  for (const w of (fileCheck && fileCheck.warnings) || []) add('warn', where(w) + w.message);

  list.replaceChildren(...items);
  $('checks').hidden = items.length === 0;
  $('checks-title').textContent = errors.length ? 'This file needs fixing' : 'Checks';
}

function renderPreview() {
  const section = $('upload-preview');
  if (!fileCheck || !fileCheck.ok) { section.hidden = true; return; }
  const palette = resolvePalette(fileCheck.theme);
  section.hidden = false;
  if (!preview) preview = createPreview($('d-wrap'), { palette, base: fileCheck.theme.base, label: 'Preview of your theme' });
  else preview.setPalette(palette, fileCheck.theme.base);
  renderPalette($('d-palette'), palette, $('d-copy-status'));
}

function setStatus(text, kind = '') {
  const el = $('form-status');
  el.textContent = text;
  el.dataset.kind = kind;
}

async function submit() {
  nameTouched = true;
  updateName();
  updateSubmit();
  if ($('submit').disabled) return;

  const btn = $('submit');
  btn.disabled = true;
  btn.textContent = 'Uploading…';
  setStatus('Uploading and checking your theme…');

  const token = await accessToken();
  if (!token) { location.reload(); return; }
  const form = new FormData();
  form.set('name', $('theme-name').value);
  const description = validateDescription($('theme-description').value);
  if (description.description) form.set('description', description.description);
  form.set('file', $('theme-file').files[0]);
  const res = await callFunction('upload-theme', form, token);

  btn.textContent = 'Submit for review';
  if (res.ok) {
    const t = res.data.theme;
    setStatus(`Submitted. “${t.name}” is waiting for review.`, 'ok');
    $('upload-form').reset();
    updateDescription();
    $('file-chosen').textContent = 'Choose a .json file';
    fileCheck = null;
    nameTouched = false;
    renderChecks();
    $('upload-preview').hidden = true;
    updateName();
    await loadMine();
    updateSubmit();
    return;
  }

  if (res.status === 401) { setStatus('Your sign-in has expired. Please sign in again.', 'error'); setTimeout(() => location.reload(), 1500); return; }
  if (res.status === 403 && res.data && res.data.code === 'needs_name') {
    profile.username = null;
    renderAccount();
    openNameForm({ required: true });
    setStatus('');
    updateSubmit();
    return;
  }
  const errs = (res.data && res.data.errors) || [];
  const nameErr = errs.find((e) => e.field === 'name');
  if (nameErr) {
    $('name-error').textContent = res.status === 409 ? res.data.error : nameErr.message;
    $('name-error').hidden = false;
  }
  const descErr = errs.find((e) => e.field === 'description');
  if (descErr) {
    $('description-error').textContent = descErr.message;
    $('description-error').hidden = false;
  }
  const fileErrs = errs.filter((e) => e.field === 'file');
  if (fileErrs.length) renderChecks(fileErrs);
  setStatus(res.data.error || 'Upload failed.', 'error');
  updateSubmit();
}

/* ---------------- your themes ---------------- */

const STATUS_LABEL = { pending: 'Pending review', approved: 'Approved', rejected: 'Not approved' };

async function loadMine() {
  const client = await getClient();
  const { data, error } = await client.from('themes')
    .select('id, slug, name, palette, status, review_note, created_at')
    .eq('owner_id', session.user.id)
    .order('created_at', { ascending: false });
  const list = $('mine-list');
  if (error) {
    const li = document.createElement('li');
    li.className = 'panel-note';
    li.textContent = 'Could not load your themes. Refresh to try again.';
    list.replaceChildren(li);
    return;
  }
  mine = data || [];
  $('mine-empty').hidden = mine.length > 0;
  list.replaceChildren(...mine.map(mineItem));
  updateName();
}

function mineItem(t) {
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
  del.addEventListener('click', () => removeTheme(t, del));
  actions.appendChild(del);

  li.append(strip, text, pill, actions);
  return li;
}

async function removeTheme(t, btn) {
  if (!window.confirm(`Delete “${t.name}”? This cannot be undone.`)) return;
  btn.disabled = true;
  btn.textContent = 'Deleting…';
  const res = await callFunction('manage-theme', { id: t.id, action: 'delete' }, await accessToken());
  if (res.ok) {
    setStatus(`Deleted “${t.name}”.`, 'ok');
    await loadMine();
  } else {
    btn.disabled = false;
    btn.textContent = 'Delete';
    setStatus(res.data.error || 'Could not delete the theme.', 'error');
  }
}

/* ---------------- description ---------------- */

/** Character count and errors for the description; true when it can be sent. */
function updateDescription() {
  const el = $('theme-description');
  if (!el) return true;
  const d = validateDescription(el.value);
  $('description-count').textContent = `${[...d.description].length} / ${DESCRIPTION_MAX_LENGTH}`;
  $('description-error').textContent = d.errors[0] || '';
  $('description-error').hidden = d.ok;
  el.setAttribute('aria-invalid', String(!d.ok));
  return d.ok;
}
