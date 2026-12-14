// The signed-in account bar and the display-name form (partials/account.html),
// shared by the profile and upload pages. All text is set with textContent.

import { isAdmin, safeAvatar, setDisplayName, signOut } from './backend.js';
import { suggestDisplayName, validateDisplayName } from './theme-format.js';

const $ = (id) => document.getElementById(id);

/**
 * Wire up the account bar and name form for `session` and `profile` (which
 * this updates when the name changes). Hooks:
 *   onOpen()          the name form opened (hide whatever it replaces)
 *   onClose()         it closed without a change
 *   onSaved(name, first)  a name was saved; `first` when it was the first one
 * Returns { openNameForm({ required }) }.
 */
export function initAccount({ session, profile, onOpen = () => {}, onClose = () => {}, onSaved = () => {} }) {
  const user = session.user;

  function render() {
    const meta = user.user_metadata || {};
    $('me-name').textContent = profile.username ? `@${profile.username}` : (user.email || 'your account');
    const avatar = safeAvatar(profile.avatar_url) || safeAvatar(meta.avatar_url);
    if (avatar) {
      $('me-avatar').src = avatar;
      $('me-avatar').hidden = false;
    }
    $('rename').hidden = !profile.username;
  }

  function preview() {
    const v = validateDisplayName($('display-name').value);
    $('display-name-preview').textContent = `@${v.name || '…'}`;
  }

  function fieldError(text) {
    $('display-name-error').textContent = text;
    $('display-name-error').hidden = !text;
    $('display-name').setAttribute('aria-invalid', String(Boolean(text)));
  }

  function openNameForm({ required }) {
    const meta = user.user_metadata || {};
    $('name-intro').hidden = !required;
    $('name-cancel').hidden = required;
    $('display-name').value = profile.username
      || suggestDisplayName(meta.full_name || meta.name || '')
      || suggestDisplayName(user.email || '');
    fieldError('');
    preview();
    $('name-form').hidden = false;
    $('rename').hidden = true;
    onOpen();
    if (required) $('name-title').focus(); else $('display-name').focus();
  }

  function closeNameForm() {
    $('name-form').hidden = true;
    render();
    onClose();
    $('rename').focus();
  }

  async function save() {
    const v = validateDisplayName($('display-name').value);
    if (!v.ok) { fieldError(v.error); $('display-name').focus(); return; }
    if (v.name === profile.username) { closeNameForm(); return; }
    const btn = $('name-save');
    btn.disabled = true;
    btn.textContent = 'Saving…';
    const res = await setDisplayName(user.id, v.name);
    btn.disabled = false;
    btn.textContent = 'Save name';
    if (!res.ok) { fieldError(res.error); $('display-name').focus(); return; }
    const first = !profile.username;
    profile.username = v.name;
    $('name-form').hidden = true;
    render();
    onSaved(v.name, first);
  }

  $('sign-out').addEventListener('click', async () => {
    await signOut().catch(() => {});
    location.reload();
  });
  $('rename').addEventListener('click', () => openNameForm({ required: false }));
  $('name-cancel').addEventListener('click', closeNameForm);
  $('display-name').addEventListener('input', () => { fieldError(''); preview(); });
  $('name-form').addEventListener('submit', (e) => { e.preventDefault(); save(); });

  render();
  isAdmin().then((admin) => {
    $('admin-link').hidden = !admin;
    $('analytics-link').hidden = !admin;
  }).catch(() => {});
  return { openNameForm };
}
