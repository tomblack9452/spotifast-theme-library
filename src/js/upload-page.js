// Upload page: sign-in (GitHub, Google or email), choosing a display name,
// and theme upload with instant validation and a live preview. The user's
// own uploads (status, review note, delete) are on their profile page.
//
// The checks here are for quick feedback only; the upload-theme function runs
// the same rules again on the server, and the database enforces them too.
// All user-provided text is set with textContent.

import { initHeader, readManifest, refreshLogin } from './site.js';
import {
  accessToken, backendConfigured, callFunction, currentSession, loadProfile, takeReturnTo,
} from './backend.js';
import { initAccount } from './account.js';
import { loadMyUploads } from './my-uploads.js';
import { initSignIn } from './signin.js';
import {
  DESCRIPTION_MAX_LENGTH, MAX_BYTES, MAX_TAGS, TAGS, TAG_LABELS, nameFromSlug, resolvePalette, serializeTheme, slugify, themeFileName,
  validateDescription, validateName, validateThemeBytes, validateThemeObject,
} from './theme-format.js';
import { renderContrast } from './contrast.js';
import { foldContrast } from './checks.js';
import { saveDraft, takeDraft } from './editor-draft.js';
import { createPreview } from './preview.js';
import { checkText } from './text-check.js';
import { themeUrl } from './cards.js';
import { renderPalette } from './palette.js';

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
// Sending a new version of one of your uploads: upload.html?update=<id>.
const updateId = new URLSearchParams(location.search).get('update');
let updating = null; // the upload being updated, once loaded
let draft = null; // a theme handed over from the editor
let tags = new Set();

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
  const account = initAccount({
    session,
    profile,
    onOpen: () => { $('upload-form').hidden = true; $('upload-preview').hidden = true; },
    onClose: () => { $('upload-form').hidden = false; renderPreview(); },
    onSaved: (name, first) => {
      $('upload-form').hidden = false;
      renderPreview();
      setStatus(first ? `Saved. You are @${name}. You can upload themes now.` : `Saved. You are now @${name}.`, 'ok');
      (first ? $('theme-name') : $('rename')).focus();
    },
  });
  setupForm();
  if (!profile.username) account.openNameForm({ required: true });
  draft = takeDraft();
  await loadMine();
  if (updateId || (draft && draft.update)) startUpdate(updateId || draft.update);
  if (draft) useDraft(draft);
}

/** The user's own uploads, so the name check can warn about a name they already used. */
async function loadMine() {
  try {
    mine = await loadMyUploads(session.user.id);
  } catch {
    mine = [];
  }
  updateName();
}

// --- updating an upload ---

function startUpdate(id) {
  const row = mine.find((t) => t.id === id);
  if (!row) {
    $('upload-title').textContent = 'Theme not found';
    $('upload-lead').textContent = 'Couldn’t find that upload. Your uploads are listed on your profile.';
    $('upload-form').hidden = true;
    return;
  }
  updating = row;
  history.replaceState(null, '', `upload.html?update=${encodeURIComponent(row.id)}`);
  document.title = `Update ${row.name} — spotifast themes`;
  $('upload-title').textContent = `Update “${row.name}”`;
  $('upload-lead').textContent = row.status === 'approved'
    ? 'Change the file, the description, or both. Your changes go live straight away.'
    : row.status === 'rejected'
      ? 'Change the file, the description, or both, then send it for review again.'
      : 'Change the file, the description, or both.';
  const name = $('theme-name');
  name.value = row.name;
  name.readOnly = true;
  $('name-hint').hidden = true;
  $('name-locked').hidden = false;
  const current = row.revision || row;
  $('theme-description').value = current.description || '';
  updateDescription();
  setTags(current.tags || row.tags || []);
  $('file-chosen').textContent = 'Keep the current colours';
  $('file-hint').textContent = 'or choose or drop a new .json file to replace them.';
  $('submit').textContent = submitLabel();
  $('cancel-update').hidden = false;
  $('editor-aside').replaceChildren('Change the colours in the ', editorLink('theme editor'), '.');
  // Until a new file is chosen, the preview shows the current colours.
  const check = validateThemeObject({ base: current.base || row.base, colors: current.colors || row.colors || {} });
  fileCheck = check.ok ? { ...check, current: true } : null;
  renderChecks();
  renderPreview();
  updateName();
  updateSubmit();
}

/** A link to the editor that takes the current colours (and the update in progress) along. */
function editorLink(text) {
  const a = document.createElement('a');
  a.href = 'editor.html';
  a.className = 'link-underline';
  a.textContent = text;
  a.addEventListener('click', () => {
    if (fileCheck && fileCheck.ok) {
      saveDraft({ theme: fileCheck.theme, name: $('theme-name').value.trim(), update: updating ? updating.id : null });
    }
  });
  return a;
}

const draftFileName = (name) => themeFileName(name);
// The editor's theme while it's the chosen file: its file name follows the theme name.
let draftTheme = null;

function renameDraftFile() {
  if (!draftTheme || chosenFile === null) return;
  const fileName = draftFileName($('theme-name').value.trim());
  if (chosenFile.name === fileName) return;
  chosenFile = new File([serializeTheme(draftTheme)], fileName, { type: 'application/json' });
  try {
    const dt = new DataTransfer();
    dt.items.add(chosenFile);
    $('theme-file').files = dt.files;
  } catch { /* older browsers: the file is still sent from `chosenFile` */ }
  $('file-chosen').textContent = fileName;
}

// A theme made in the editor becomes the chosen file.
function useDraft(d) {
  const file = new File([serializeTheme(d.theme)], draftFileName(d.name), { type: 'application/json' });
  try {
    const dt = new DataTransfer();
    dt.items.add(file);
    $('theme-file').files = dt.files;
  } catch { /* older browsers: the file is still sent from `chosenFile` */ }
  chosenFile = file;
  if (!updating && d.name && !$('theme-name').value.trim()) $('theme-name').value = d.name.slice(0, 48);
  handleFile(file).then(() => {
    draftTheme = d.theme;
    renameDraftFile();
    setStatus('Loaded your theme from the editor. Check the details and submit.', 'ok');
  });
}

// --- upload form ---

function setupForm() {
  const name = $('theme-name');
  const file = $('theme-file');
  const zone = $('dropzone');

  name.addEventListener('input', () => { updateName(); renameDraftFile(); updateSubmit(); });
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
  buildTagPicker();
  // Opening the editor takes a file already chosen along.
  $('editor-link').replaceWith(editorLink('Make one in the theme editor'));
  updateName();
}

function nameProblems() {
  const n = validateName($('theme-name').value);
  const errors = [...n.errors];
  if (updating) return { ...n, errors }; // the name stays as it is
  if (n.ok && checkText(n.name)?.level === 'block') errors.push('This name contains a word that isn’t allowed here.');
  if (n.ok && (repoSlugs.has(n.slug) || mine.some((t) => t.slug === n.slug))) {
    errors.push('There is already a theme with this name. Choose another.');
  }
  return { ...n, errors };
}

function updateName() {
  const n = nameProblems();
  const err = $('name-error');
  const showErr = (nameTouched || $('theme-name').value) && n.errors.length > 0;
  err.textContent = showErr ? n.errors[0] : '';
  err.hidden = !showErr;
  $('theme-name').setAttribute('aria-invalid', String(Boolean(showErr)));
}

function updateSubmit() {
  const words = updateWordNote();
  $('submit').disabled = !(nameProblems().errors.length === 0 && fileCheck && fileCheck.ok
    && validateDescription($('theme-description').value).ok && words !== 'block');
}

function submitLabel() {
  if (!updating) return 'Publish theme';
  if (updating.status === 'approved') return 'Publish update';
  return updating.status === 'rejected' ? 'Resubmit for review' : 'Publish theme';
}

/**
 * The same word check the server runs. Rude words mean a reviewer looks first;
 * slurs and the like can't be sent at all. Returns the worst level found.
 */
function updateWordNote() {
  const note = $('word-note');
  const fields = [
    ['name', updating ? '' : $('theme-name').value, 'name'],
    ['description', $('theme-description').value, 'description'],
    ['author', profile && profile.username, 'display name'],
  ];
  let level = null;
  let text = '';
  for (const [, value, label] of fields) {
    const hit = checkText(value);
    if (!hit) continue;
    if (hit.level === 'block') {
      level = 'block';
      if (label === 'name') { text = ''; break; } // shown under the name field
      text = label === 'display name'
        ? 'Your display name contains a word that isn’t allowed here. Change it on your profile to upload themes.'
        : `The ${label} contains a word that isn’t allowed here. Please reword it.`;
      break;
    }
    if (!level) {
      level = 'review';
      text = hit.word === 'a link'
        ? `The ${label} has a link in it, so a reviewer will check your theme before it goes live.`
        : `The ${label} contains “${hit.word}”, so a reviewer will check your theme before it goes live.`;
    }
  }
  note.textContent = text;
  note.hidden = !text;
  note.className = level === 'block' ? 'field-error word-note' : 'field-hint word-note';
  return level;
}

let chosenFile = null;

async function handleFile(f) {
  setStatus('');
  draftTheme = null; // a different file: useDraft() sets it again for the editor's
  chosenFile = f || null;
  if (!f && updating) { startUpdate(updating.id); return; }
  if (!f) { fileCheck = null; renderChecks(); updateSubmit(); return; }
  $('file-chosen').textContent = f.name;
  if (f.size > MAX_BYTES) {
    fileCheck = { ok: false, errors: [{ path: '', message: `File is ${f.size} bytes; the limit is ${MAX_BYTES} bytes (64 KiB).` }], warnings: [] };
  } else {
    fileCheck = validateThemeBytes(new Uint8Array(await f.arrayBuffer()));
  }

  // Suggest a name from the file name when none is typed yet.
  if (fileCheck.ok && !$('theme-name').value.trim()) {
    // "Blood and Ink.json" keeps its name; "blood-and-ink.json" becomes "Blood And Ink".
    const base = f.name.replace(/\.json$/i, '').trim();
    const suggested = /[A-Z ]/.test(base) && validateName(base).ok ? validateName(base).name : nameFromSlug(slugify(base));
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
    const what = fileCheck.current ? 'Current colours' : 'Valid theme file';
    add('ok', `${what}: ${fileCheck.theme.base} base, ${set} of 17 colours set${set < 17 ? `; the other ${17 - set} come from the ${fileCheck.theme.base} defaults` : ''}.`);
  }
  for (const w of foldContrast((fileCheck && fileCheck.warnings) || [])) add('warn', where(w) + w.message);

  list.replaceChildren(...items);
  const showContrast = Boolean(fileCheck && fileCheck.ok && !serverErrors);
  $('contrast').hidden = !showContrast;
  if (showContrast) {
    const low = renderContrast($('contrast-list'), resolvePalette(fileCheck.theme));
    $('contrast-title').textContent = low ? `Contrast: ${low} below target` : 'Contrast';
    // Low contrast is allowed, but the editor can suggest colours that pass.
    $('contrast-help').hidden = !low;
    if (low) $('contrast-help').replaceChildren('Low contrast does not stop the upload, but it can make the theme hard to read. The ', editorLink('theme editor'), ' suggests the nearest colours that pass.');
  }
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
  if (updating) {
    form.set('replace', updating.id);
    form.set('description', description.description); // empty removes it
  } else if (description.description) {
    form.set('description', description.description);
  }
  form.set('tags', [...tags].join(','));
  const file = chosenFile || $('theme-file').files[0];
  if (file && !(updating && fileCheck && fileCheck.current)) form.set('file', file);
  const res = await callFunction('upload-theme', form, token);

  btn.textContent = submitLabel();
  if (res.ok && updating) {
    const t = res.data.theme;
    const live = t.update === 'published' || (t.status === 'approved' && !t.update && updating.status !== 'approved');
    setStatus(live
      ? `Done. The new version of “${updating.name}” is live. See it on `
      : updating.status === 'approved'
        ? `Update sent. “${updating.name}” stays as it is in the library until a reviewer approves the update. Follow it on `
        : `Sent. “${updating.name}” is waiting for review. Follow it on `, 'ok');
    const link = document.createElement('a');
    link.href = 'profile.html#uploads';
    link.textContent = 'your profile';
    $('form-status').append(link, '.');
    await loadMine();
    btn.disabled = true;
    return;
  }
  if (res.ok) {
    const t = res.data.theme;
    const link = document.createElement('a');
    if (t.status === 'approved') {
      setStatus(`Published. “${t.name}” is live in the library. `, 'ok');
      link.href = themeUrl(t.slug);
      link.textContent = 'See your theme';
    } else {
      setStatus(`Submitted. “${t.name}” is waiting for a reviewer. Follow it on `, 'ok');
      link.href = 'profile.html';
      link.textContent = 'your profile';
    }
    $('form-status').append(link, t.status === 'approved' ? '' : '.');
    $('upload-form').reset();
    setTags([]);
    updateDescription();
    $('file-chosen').textContent = 'Choose a .json file';
    fileCheck = null;
    chosenFile = null;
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
    location.reload(); // the account has no display name: the page asks for one
    return;
  }
  const errs = (res.data && res.data.errors) || [];
  const nameErr = errs.find((e) => e.field === 'name');
  if (nameErr) {
    $('name-error').textContent = res.status === 409 ? res.data.error : nameErr.message;
    $('name-error').hidden = false;
  }
  const tagErr = errs.find((e) => e.field === 'tags');
  if (tagErr) {
    $('tags-error').textContent = tagErr.message;
    $('tags-error').hidden = false;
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

// --- tags ---

function buildTagPicker() {
  $('tag-picker').replaceChildren(...TAGS.map((tag) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tag-chip';
    b.dataset.pick = tag;
    b.textContent = TAG_LABELS[tag];
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => {
      if (tags.has(tag)) tags.delete(tag);
      else if (tags.size < MAX_TAGS) tags.add(tag);
      paintTags();
    });
    return b;
  }));
}

function setTags(list) {
  tags = new Set(list.filter((t) => TAGS.includes(t)).slice(0, MAX_TAGS));
  paintTags();
}

function paintTags() {
  const full = tags.size >= MAX_TAGS;
  for (const b of document.querySelectorAll('[data-pick]')) {
    const on = tags.has(b.dataset.pick);
    b.setAttribute('aria-pressed', String(on));
    b.disabled = full && !on;
  }
  $('tags-error').hidden = true;
}

// --- description ---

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
