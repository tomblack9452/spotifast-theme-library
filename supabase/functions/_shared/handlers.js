// Request handlers for the upload-theme and manage-theme edge functions.
//
// Plain JavaScript using only web-standard APIs (Request, Response,
// FormData), so it runs in Deno on Supabase and in Node for the tests in
// test/functions.test.js. All database and storage access goes through the
// `store` object (see store.js) so the tests can swap it for a fake.

import {
  MAX_BYTES, resolvePalette, serializeTheme, validateDescription, validateName, validateTags, validateThemeBytes,
  validateThemeObject,
} from './theme-format.js';
import { emailKind, reviewEmail } from './email.js';
import { checkFields } from './text-check.js';

export const MAX_PENDING = 10;
// Uploads a day that can go live without review; more wait for an admin.
export const AUTO_PUBLISH_PER_DAY = 5;
export const PRIVATE_BUCKET = 'theme-uploads';
export const PUBLIC_BUCKET = 'themes';
const MAX_UPLOAD_BODY = 256 * 1024; // the 64 KiB file plus multipart overhead
const MAX_JSON_BODY = 4 * 1024;
const NOTE_MAX = 500;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** CORS headers. `allowedOrigins` empty means any origin. */
export function corsHeaders(req, allowedOrigins = []) {
  const origin = req.headers.get('origin') || '';
  const allow = allowedOrigins.length === 0 ? '*' : (allowedOrigins.includes(origin) ? origin : allowedOrigins[0]);
  return {
    'access-control-allow-origin': allow,
    'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

/**
 * The request body, or null once it passes `max` bytes. Counts what actually
 * arrives, so a missing or wrong Content-Length cannot get round the limit.
 */
async function readLimited(req, max) {
  if (Number(req.headers.get('content-length') || 0) > max) return null;
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}

const json = (status, body, headers) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, 'content-type': 'application/json; charset=utf-8' } });

const bearer = (req) => {
  const m = (req.headers.get('authorization') || '').match(/^Bearer\s+(\S+)$/i);
  return m ? m[1] : null;
};

/** Shared request plumbing: CORS, method, auth, and a catch-all for errors. */
function endpoint(run) {
  return async (req, store, options = {}) => {
    const cors = corsHeaders(req, options.allowedOrigins);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json(405, { ok: false, error: 'Use POST.' }, cors);
    try {
      const token = bearer(req);
      const user = token ? await store.getUser(token) : null;
      if (!user) return json(401, { ok: false, error: 'Sign in first.' }, cors);
      const [status, body] = await run(req, store, { token, user });
      return json(status, body, cors);
    } catch (e) {
      console.error(e);
      return json(500, { ok: false, error: 'Something went wrong on our side. Please try again.' }, cors);
    }
  };
}

/**
 * POST multipart/form-data { name, file, description? } with the user's access token.
 * Validates with the same rules as the build, then stores the theme as
 * pending: a row in public.themes and the file in the private bucket.
 */
export const handleUpload = endpoint(async (req, store, { token, user }) => {
  if (!user.username) {
    return [403, { ok: false, code: 'needs_name', error: 'Choose a display name before uploading. It is shown as the author of your themes.' }];
  }
  const raw = await readLimited(req, MAX_UPLOAD_BODY);
  if (!raw) {
    return [413, { ok: false, error: `Upload is too large. Theme files can be at most ${MAX_BYTES} bytes (64 KiB).` }];
  }
  let form;
  try {
    form = await new Response(raw, { headers: { 'content-type': req.headers.get('content-type') || '' } }).formData();
  } catch {
    return [400, { ok: false, error: 'Send the theme as multipart/form-data with "name" and "file".' }];
  }

  const replace = form.get('replace');
  if (replace != null) return replaceTheme(form, store, user, replace);

  const errors = [];
  const rawName = form.get('name');
  const name = validateName(typeof rawName === 'string' ? rawName : '');
  for (const message of name.errors) errors.push({ field: 'name', path: '', message });

  const description = readDescription(form, errors);
  const tags = readTags(form, errors);
  const result = await readFile(form, errors, { required: true });

  const words = wordCheck({ name: name.name, description: description.description, author: user.username }, errors);
  const warnings = result ? result.warnings : [];
  if (errors.length) return [422, { ok: false, error: 'The theme did not pass validation.', errors, warnings }];

  const taken = [409, {
    ok: false,
    error: `There is already a theme called “${name.name}”. Choose another name.`,
    errors: [{ field: 'name', path: '', message: 'Name already taken.' }],
  }];
  if (await store.isReservedSlug(name.slug) || await store.slugTaken(name.slug)) return taken;

  if (await store.countPending(user.id) >= MAX_PENDING) {
    return [429, { ok: false, error: `You have ${MAX_PENDING} themes waiting for review. Wait for those to be reviewed first.` }];
  }

  // Store the canonical file (validated object, re-serialised): drops
  // duplicate keys and odd formatting so every download is clean.
  const theme = result.theme;
  const bytes = new TextEncoder().encode(serializeTheme(theme));
  let row;
  try {
    row = await store.insertTheme({
      slug: name.slug,
      name: name.name,
      description: description.description || null,
      ...(tags.length ? { tags } : {}),
      base: theme.base,
      colors: theme.colors,
      palette: resolvePalette(theme),
      file_size: bytes.byteLength,
      validation: { warnings, ...(words.flags.length ? { flags: words.flags } : {}) },
      owner_id: user.id,
      author_name: user.username,
    });
  } catch (e) {
    if (e && e.code === '23505') return taken; // unique slug, lost a race
    if (e && e.code === 'P0001') return [429, { ok: false, error: `You have ${MAX_PENDING} themes waiting for review.` }];
    throw e;
  }

  try {
    await store.uploadFile(PRIVATE_BUCKET, `${row.id}.json`, bytes, { upsert: false });
  } catch (e) {
    console.error(e);
    await store.deleteThemeAsService(row.id).catch((err) => console.error(err));
    return [500, { ok: false, error: 'Could not store the file. Nothing was saved; please try again.' }];
  }

  // Nothing flagged: live straight away, unless they've already uploaded a lot today.
  let review = store.autoPublish ? words.flags : [{ field: 'all', level: 'review', word: 'auto-publish is off' }];
  // Admins can add a batch at once (they would only approve it themselves).
  if (!review.length && store.countRecent && await store.countRecent(user.id) > AUTO_PUBLISH_PER_DAY
    && !await store.asUser(token).isAdmin().catch(() => false)) {
    review = [{ field: 'uploads', level: 'review', word: `more than ${AUTO_PUBLISH_PER_DAY} uploads today` }];
    await store.updateThemeAsService(row.id, { validation: { warnings, flags: review } }).catch((e) => console.error(e));
  }
  const status = review.length ? 'pending' : await publish(store, row.id, name.slug, bytes);
  return [201, { ok: true, theme: { id: row.id, slug: name.slug, name: name.name, status }, warnings, review }];
});

/**
 * Put an upload live without review: copy the file to the public bucket, then
 * mark it approved. Resolves to the status it ended up with; on any failure the
 * theme just stays pending for an admin.
 */
async function publish(store, id, slug, bytes) {
  try {
    await store.uploadFile(PUBLIC_BUCKET, `${slug}.json`, bytes, { upsert: true });
    await store.setStatusAsService(id, 'approved');
    return 'approved';
  } catch (e) {
    console.error('Auto-publish failed, left for review', e);
    await store.removeFile(PUBLIC_BUCKET, `${slug}.json`).catch(() => {});
    return 'pending';
  }
}

const FIELD_WORDS = { name: 'The name', description: 'The description', author: 'Your display name' };

/**
 * Check the uploader's words. A blocked word becomes an error on its field;
 * anything milder comes back in flags, and the theme waits for review.
 */
function wordCheck(fields, errors) {
  const { flags } = checkFields(fields);
  for (const f of flags.filter((x) => x.level === 'block')) {
    const fix = f.field === 'author' ? 'Change it on your profile, then try again.' : 'Please reword it.';
    errors.push({ field: f.field, path: '', message: `${FIELD_WORDS[f.field]} contains a word that isn't allowed here. ${fix}` });
  }
  return { flags: flags.filter((x) => x.level !== 'block') };
}

/** The form's description, checked; problems go into `errors`. */
function readDescription(form, errors) {
  const raw = form.get('description');
  const description = raw == null || typeof raw === 'string'
    ? validateDescription(raw || '')
    : { ok: false, description: '', errors: ['Description must be text.'] };
  for (const message of description.errors) errors.push({ field: 'description', path: '', message });
  return description;
}

/** The form's tags (comma-separated), checked; problems go into `errors`. */
function readTags(form, errors) {
  const raw = form.get('tags');
  const t = raw == null || typeof raw === 'string' ? validateTags(raw || '') : { ok: false, tags: [], errors: ['Tags must be text.'] };
  for (const message of t.errors) errors.push({ field: 'tags', path: '', message });
  return t.tags;
}

const sameList = (a, b) => (a || []).join(',') === (b || []).join(',');

/** The form's theme file, validated (null when absent or too big); problems go into `errors`. */
async function readFile(form, errors, { required }) {
  const file = form.get('file');
  if (!file || typeof file === 'string') {
    if (required || (typeof file === 'string' && file)) errors.push({ field: 'file', path: '', message: 'Choose a .json theme file.' });
    return null;
  }
  if (file.size > MAX_BYTES) {
    errors.push({ field: 'file', path: '', message: `File is ${file.size} bytes; the limit is ${MAX_BYTES} bytes (64 KiB).` });
    return null;
  }
  const result = validateThemeBytes(new Uint8Array(await file.arrayBuffer()));
  for (const e of result.errors) errors.push({ field: 'file', ...e });
  return result;
}

const sameColors = (a, b) => {
  const ka = Object.keys(a || {}).sort();
  const kb = Object.keys(b || {}).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && String(a[k]).toLowerCase() === String(b[k]).toLowerCase());
};

/**
 * A new version of one of the caller's own uploads: form { replace: <id>,
 * description, file? }. Without a file the colours stay as they are, so the
 * description alone can change. The name, and so the address, stays.
 *   pending / rejected  replaced in place, back to pending review
 *   approved            kept live; the new version waits in `revision`
 */
async function replaceTheme(form, store, user, id) {
  if (typeof id !== 'string' || !UUID_RE.test(id)) return [400, { ok: false, error: 'Missing or invalid theme id.' }];
  const row = await store.getTheme(id);
  if (!row || row.owner_id !== user.id) return [404, { ok: false, error: 'Theme not found, or it is not yours.' }];

  const errors = [];
  const description = readDescription(form, errors);
  // Tags are only changed when the form sends them (an older page may not).
  const tags = form.get('tags') == null ? (row.revision && row.revision.tags) || row.tags || [] : readTags(form, errors);
  const result = await readFile(form, errors, { required: false });
  const words = wordCheck({ name: row.name, description: description.description, author: user.username }, errors);
  const warnings = result ? result.warnings : [];
  if (errors.length) return [422, { ok: false, error: 'The theme did not pass validation.', errors, warnings }];

  let theme;
  let checked;
  if (result) {
    theme = result.theme;
    checked = result;
  } else {
    // Keep the colours: the current ones, or those of the update already waiting.
    const from = row.status === 'approved' && row.revision ? row.revision : row;
    checked = validateThemeObject({ base: from.base, colors: from.colors || {} });
    if (!checked.ok) return [422, { ok: false, error: 'Choose a new theme file: the current one no longer passes the checks.', errors: checked.errors.map((e) => ({ field: 'file', ...e })), warnings: [] }];
    theme = checked.theme;
  }
  const text = description.description || null;
  const bytes = new TextEncoder().encode(serializeTheme(theme));
  const fields = {
    base: theme.base,
    colors: theme.colors,
    palette: resolvePalette(theme),
    file_size: bytes.byteLength,
    description: text,
    ...('tags' in row ? { tags } : {}), // before the tags migration, there is no column
    validation: { warnings: checked.warnings, ...(words.flags.length ? { flags: words.flags } : {}) },
  };
  const review = store.autoPublish ? words.flags : [{ field: 'all', level: 'review', word: 'auto-publish is off' }];

  if (row.status === 'approved') {
    if (row.base === theme.base && sameColors(row.colors, theme.colors) && (row.description || null) === text
      && sameList(row.tags, tags)) {
      return [400, { ok: false, error: 'Nothing has changed. Choose a new file or edit the description.' }];
    }
    if (!review.length) {
      // Nothing to check: the new version replaces the live one now.
      await store.uploadFile(PUBLIC_BUCKET, `${row.slug}.json`, bytes, { upsert: true });
      await store.uploadFile(PRIVATE_BUCKET, `${row.id}.json`, bytes, { upsert: true });
      await store.updateThemeAsService(row.id, {
        ...fields, revision: null, revision_note: null, revised_at: new Date().toISOString(),
      });
      await store.removeFile(PRIVATE_BUCKET, `${row.id}.next.json`).catch(() => {});
      return [200, { ok: true, theme: { id: row.id, slug: row.slug, name: row.name, status: 'approved', update: 'published' }, warnings: checked.warnings, review }];
    }
    await store.uploadFile(PRIVATE_BUCKET, `${row.id}.next.json`, bytes, { upsert: true });
    await store.updateThemeAsService(row.id, { revision: { ...fields, submitted_at: new Date().toISOString() }, revision_note: null });
    return [200, { ok: true, theme: { id: row.id, slug: row.slug, name: row.name, status: 'approved', update: 'pending' }, warnings: checked.warnings, review }];
  }

  if (row.status === 'rejected' && await store.countPending(user.id) >= MAX_PENDING) {
    return [429, { ok: false, error: `You have ${MAX_PENDING} themes waiting for review. Wait for those to be reviewed first.` }];
  }
  await store.uploadFile(PRIVATE_BUCKET, `${row.id}.json`, bytes, { upsert: true });
  await store.updateThemeAsService(row.id, { ...fields, status: 'pending', review_note: null, revision: null, revision_note: null });
  // A theme an admin turned down goes back to them; otherwise a clean resubmit goes live.
  const status = row.status === 'rejected' || review.length ? 'pending' : await publish(store, row.id, row.slug, bytes);
  return [200, { ok: true, theme: { id: row.id, slug: row.slug, name: row.name, status }, warnings: checked.warnings, review }];
}

/**
 * POST JSON { id, action: "approve" | "reject" | "delete", note? } with the
 * user's access token. The database change runs as the user, so row-level
 * security decides who may do it (admins review; owners and admins delete).
 * Only after that succeeds does the service role move or remove files.
 */
export const handleManage = endpoint(async (req, store, { token, user }) => {
  const raw = await readLimited(req, MAX_JSON_BODY);
  if (!raw) return [413, { ok: false, error: 'Request too large.' }];
  let body;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return [400, { ok: false, error: 'Send JSON: { "id": "...", "action": "approve" | "reject" | "delete" }.' }];
  }
  const { id, action } = body || {};
  const note = body && body.note != null ? String(body.note).trim() : null;
  if (typeof id !== 'string' || !UUID_RE.test(id)) return [400, { ok: false, error: 'Missing or invalid theme id.' }];
  if (!ACTIONS.includes(action)) return [400, { ok: false, error: `action must be one of ${ACTIONS.join(', ')}.` }];
  if (note && note.length > NOTE_MAX) return [400, { ok: false, error: `Review note can be at most ${NOTE_MAX} characters.` }];

  const asUser = store.asUser(token);

  if (UPDATE_ACTIONS.includes(action)) return manageUpdate(store, asUser, user, id, action, note);

  if (action === 'delete') {
    const row = await asUser.deleteTheme(id);
    if (!row) return [404, { ok: false, error: 'Theme not found, or you are not allowed to delete it.' }];
    await store.removeFile(PRIVATE_BUCKET, `${row.id}.json`).catch((e) => console.error(e));
    await store.removeFile(PRIVATE_BUCKET, `${row.id}.next.json`).catch(() => {});
    if (row.status === 'approved') await store.removeFile(PUBLIC_BUCKET, `${row.slug}.json`).catch((e) => console.error(e));
    return [200, { ok: true, deleted: row.id }];
  }

  const status = action === 'approve' ? 'approved' : 'rejected';
  // For the review email; a failed read only means no email.
  let before = null;
  try {
    before = await store.getTheme(id);
  } catch (e) {
    console.error(e);
  }
  const row = await asUser.setStatus(id, status, note || null);
  if (!row) return [404, { ok: false, error: 'Theme not found, or you are not allowed to review it.' }];

  if (status === 'approved') {
    try {
      const bytes = await store.downloadFile(PRIVATE_BUCKET, `${row.id}.json`);
      await store.uploadFile(PUBLIC_BUCKET, `${row.slug}.json`, bytes, { upsert: true });
    } catch (e) {
      console.error(e);
      await store.setStatusAsService(row.id, 'pending').catch((err) => console.error(err));
      return [500, { ok: false, error: 'Could not publish the file, so the theme is still pending. Try again.' }];
    }
  } else {
    await store.removeFile(PUBLIC_BUCKET, `${row.slug}.json`).catch(() => {});
  }
  const emailed = await notifyOwner(store, user, before, emailKind(action, before && before.status), note);
  return [200, { ok: true, theme: row, emailed }];
});

const EMAIL_TIMEOUT_MS = 5000;

/**
 * Email the theme's owner about a review decision, unless they turned review
 * emails off, have no address, or reviewed their own theme. Never fails the
 * request: resolves to true when the email was accepted for sending.
 */
async function notifyOwner(store, reviewer, theme, kind, note) {
  if (!kind || !theme || !theme.owner_id || theme.owner_id === reviewer.id || !store.sendMail) return false;
  try {
    const contact = await store.reviewContact(theme.owner_id);
    if (!contact || !contact.email || contact.wants === false) return false;
    const mail = reviewEmail({
      kind, name: theme.name, slug: theme.slug, note, username: contact.username, siteUrl: store.siteUrl || '',
    });
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(false), EMAIL_TIMEOUT_MS); });
    const sent = await Promise.race([store.sendMail({ to: contact.email, ...mail }), timeout]);
    clearTimeout(timer);
    return sent === true;
  } catch (e) {
    console.error('Review email failed', e);
    return false;
  }
}

const UPDATE_ACTIONS = ['approve_update', 'reject_update', 'cancel_update'];
const ACTIONS = ['approve', 'reject', 'delete', ...UPDATE_ACTIONS];

/**
 * An update waiting on an approved theme. Admins approve or reject it; the
 * owner (or an admin) can withdraw it. Approving publishes the new file under
 * the same address, so likes and downloads carry over.
 */
async function manageUpdate(store, asUser, user, id, action, note) {
  const row = await store.getTheme(id);
  const admin = await asUser.isAdmin();
  const allowed = action === 'cancel_update' ? row && (admin || row.owner_id === user.id) : admin;
  if (!row || !allowed) return [404, { ok: false, error: 'Theme not found, or you are not allowed to change it.' }];
  if (!row.revision) return [409, { ok: false, error: 'This theme has no update waiting.' }];

  const next = `${row.id}.next.json`;
  if (action === 'approve_update') {
    const bytes = await store.downloadFile(PRIVATE_BUCKET, next);
    if (row.status === 'approved') await store.uploadFile(PUBLIC_BUCKET, `${row.slug}.json`, bytes, { upsert: true });
    await store.uploadFile(PRIVATE_BUCKET, `${row.id}.json`, bytes, { upsert: true });
    const { base, colors, palette, file_size: fileSize, description, validation, tags } = row.revision;
    const revisedAt = new Date().toISOString();
    await store.updateThemeAsService(row.id, {
      base, colors, palette, file_size: fileSize, description: description || null, validation: validation || { warnings: [] },
      ...(Array.isArray(tags) ? { tags } : {}),
      revision: null, revision_note: null, revised_at: revisedAt,
    });
    await store.removeFile(PRIVATE_BUCKET, next).catch(() => {});
    const emailed = await notifyOwner(store, user, row, emailKind(action), note);
    return [200, { ok: true, emailed, theme: { id: row.id, slug: row.slug, name: row.name, status: row.status, palette, base, revised_at: revisedAt } }];
  }

  await store.updateThemeAsService(row.id, { revision: null, revision_note: action === 'reject_update' ? note || null : null });
  await store.removeFile(PRIVATE_BUCKET, next).catch(() => {});
  // Withdrawing your own update sends nothing.
  const emailed = action === 'reject_update' ? await notifyOwner(store, user, row, emailKind(action), note) : false;
  return [200, { ok: true, emailed, theme: { id: row.id, slug: row.slug, name: row.name, status: row.status } }];
}
