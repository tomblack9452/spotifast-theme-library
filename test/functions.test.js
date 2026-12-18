// Tests for the edge function handlers, with an in-memory stand-in for
// Supabase. Who may review/delete is decided by the fake's asUser() the same
// way RLS decides it in the database (see supabase/tests/rls.test.sql for the
// real policies).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  AUTO_PUBLISH_PER_DAY, MAX_PENDING, PRIVATE_BUCKET, PUBLIC_BUCKET, corsHeaders, handleManage, handleUpload,
} from '../supabase/functions/_shared/handlers.js';

const USERS = {
  'tok-admin': { id: 'aaaaaaaa-0000-0000-0000-000000000001', username: 'boss', admin: true },
  'tok-alice': { id: 'aaaaaaaa-0000-0000-0000-000000000002', username: 'alice' },
  'tok-bob': { id: 'aaaaaaaa-0000-0000-0000-000000000003', username: 'bob' },
  'tok-new': { id: 'aaaaaaaa-0000-0000-0000-000000000004', username: null }, // signed in with Google/email, no name yet
};

function fakeStore({ reserved = [], failUpload = false, mail = true, optedOut = [], failMail = false, autoPublish = false } = {}) {
  const themes = new Map();
  const files = new Map(); // "bucket/path" -> Uint8Array
  let n = 0;
  const userOf = (token) => USERS[token] || null;
  const sent = [];
  return {
    themes, files, sent, autoPublish,
    siteUrl: 'https://themes.test',
    async countRecent(owner) { return [...themes.values()].filter((t) => t.owner_id === owner).length; },
    async reviewContact(id) {
      const u = Object.values(USERS).find((x) => x.id === id);
      return u && { email: `${u.username || 'new'}@mail.test`, username: u.username, wants: !optedOut.includes(id) };
    },
    ...(mail ? {
      async sendMail(m) {
        if (failMail) throw new Error('mail down');
        sent.push(m);
        return true;
      },
    } : {}),
    async getUser(token) { const u = userOf(token); return u && { id: u.id, username: u.username }; },
    async isReservedSlug(slug) { return reserved.includes(slug); },
    async slugTaken(slug) { return [...themes.values()].some((t) => t.slug === slug); },
    async countPending(owner) { return [...themes.values()].filter((t) => t.owner_id === owner && t.status === 'pending').length; },
    async insertTheme(row) {
      const id = `bbbbbbbb-0000-0000-0000-${String(++n).padStart(12, '0')}`;
      themes.set(id, { tags: [], ...row, id, status: 'pending' });
      return { id, slug: row.slug };
    },
    async getTheme(id) { const t = themes.get(id); return t ? structuredClone(t) : null; },
    async updateThemeAsService(id, fields) { Object.assign(themes.get(id), fields); },
    async deleteThemeAsService(id) { themes.delete(id); },
    async setStatusAsService(id, status) { themes.get(id).status = status; },
    async uploadFile(bucket, path, bytes, { upsert }) {
      if (failUpload) throw new Error('storage down');
      const key = `${bucket}/${path}`;
      if (files.has(key) && !upsert) throw new Error('exists');
      files.set(key, bytes);
    },
    async downloadFile(bucket, path) {
      const f = files.get(`${bucket}/${path}`);
      if (!f) throw new Error('missing');
      return f;
    },
    async removeFile(bucket, path) { files.delete(`${bucket}/${path}`); },
    asUser(token) {
      const u = userOf(token);
      return {
        async isAdmin() { return Boolean(u && u.admin); },
        async deleteTheme(id) {
          const t = themes.get(id);
          if (!t || !(u.admin || t.owner_id === u.id)) return null; // RLS: owner or admin
          themes.delete(id);
          return { id, slug: t.slug, status: t.status };
        },
        async setStatus(id, status, note) {
          const t = themes.get(id);
          if (!t || !u.admin) return null; // RLS: admin only
          Object.assign(t, { status, review_note: note });
          return { id, slug: t.slug, name: t.name, status, owner_id: t.owner_id };
        },
      };
    },
  };
}

const GOOD = JSON.stringify({ base: 'dark', colors: { accent: '#FF0000', text: '#111111', window: '#121212' }, extra: undefined });

function uploadReq({ token = 'tok-alice', name = 'My Theme', file = GOOD, headers = {}, description = null, replace = null, tags = null } = {}) {
  const form = new FormData();
  if (tags !== null) form.set('tags', tags);
  if (replace !== null) form.set('replace', replace);
  if (name !== null) form.set('name', name);
  if (description !== null) form.set('description', description);
  if (file !== null) form.set('file', new Blob([file], { type: 'application/json' }), 'theme.json');
  const h = new Headers(headers);
  if (token) h.set('authorization', `Bearer ${token}`);
  return new Request('https://fn.test/upload-theme', { method: 'POST', body: form, headers: h });
}

function manageReq(body, token = 'tok-admin') {
  return new Request('https://fn.test/manage-theme', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  });
}

const call = async (handler, req, store, opts) => {
  const res = await handler(req, store, opts);
  return { status: res.status, body: res.status === 204 ? null : await res.json(), headers: res.headers };
};

async function uploaded(store, opts) {
  const r = await call(handleUpload, uploadReq(opts), store);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.theme.id;
}

/* ---------- upload-theme ---------- */

test('upload: preflight, method and auth', async () => {
  const store = fakeStore();
  const pre = await handleUpload(new Request('https://fn.test', { method: 'OPTIONS', headers: { origin: 'https://x.github.io' } }), store);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), '*');
  assert.equal((await call(handleUpload, new Request('https://fn.test'), store)).status, 405);
  assert.equal((await call(handleUpload, uploadReq({ token: null }), store)).status, 401);
  assert.equal((await call(handleUpload, uploadReq({ token: 'forged' }), store)).status, 401);
  assert.equal(store.themes.size, 0);
});

test('upload: valid theme is stored as pending with a canonical file', async () => {
  const store = fakeStore();
  const r = await call(handleUpload, uploadReq({ name: '  Café   Noir ' }), store);
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.theme, { id: r.body.theme.id, slug: 'cafe-noir', name: 'Café Noir', status: 'pending' });
  assert.ok(r.body.warnings.some((w) => /Low contrast/.test(w.message)));
  const row = store.themes.get(r.body.theme.id);
  assert.equal(row.owner_id, USERS['tok-alice'].id);
  assert.equal(row.author_name, 'alice');
  assert.equal(Object.keys(row.palette).length, 17);
  assert.equal(row.palette.accent, '#ff0000');
  const file = new TextDecoder().decode(store.files.get(`${PRIVATE_BUCKET}/${row.id}.json`));
  assert.deepEqual(JSON.parse(file), { base: 'dark', colors: { accent: '#FF0000', text: '#111111', window: '#121212' } });
  assert.equal(row.file_size, new TextEncoder().encode(file).byteLength);
  assert.ok(![...store.files.keys()].some((k) => k.startsWith(`${PUBLIC_BUCKET}/`)), 'nothing public before approval');
});

test('upload: description is optional, tidied and limited', async () => {
  const store = fakeStore();
  const plain = await call(handleUpload, uploadReq({ name: 'No Words' }), store);
  assert.equal(store.themes.get(plain.body.theme.id).description, null);
  const blank = await call(handleUpload, uploadReq({ name: 'Blank Words', description: '   \n ' }), store);
  assert.equal(store.themes.get(blank.body.theme.id).description, null);
  const r = await call(handleUpload, uploadReq({ name: 'Some Words', description: '  Warm and dim.\r\n\r\n\r\nFor late nights.  ' }), store);
  assert.equal(r.status, 201);
  assert.equal(store.themes.get(r.body.theme.id).description, 'Warm and dim.\n\nFor late nights.');
  const long = await call(handleUpload, uploadReq({ name: 'Too Many Words', description: 'x'.repeat(501) }), store);
  assert.equal(long.status, 422);
  assert.ok(long.body.errors.some((e) => e.field === 'description'));
  const hidden = await call(handleUpload, uploadReq({ name: 'Hidden Words', description: 'a\u202eb' }), store);
  assert.equal(hidden.status, 422);
  assert.equal(store.themes.size, 3);
});

test('upload: users without a display name are asked to choose one first', async () => {
  const store = fakeStore();
  const r = await call(handleUpload, uploadReq({ token: 'tok-new' }), store);
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'needs_name');
  assert.equal(store.themes.size, 0);
  assert.equal(store.files.size, 0);
});

test('upload: invalid file or name is rejected with field errors and nothing stored', async () => {
  const store = fakeStore();
  const cases = [
    [{ file: '{"colors":{"background":"#000000"}}' }, 'file', /Unknown colour key/],
    [{ file: '{"colors":{"text":"#fff"}}' }, 'file', /not a valid colour/],
    [{ file: '{"base":"dim"}' }, 'file', /"base" must be/],
    [{ file: '{"name":"x"}' }, 'file', /Unknown key "name"/],
    [{ file: '{"colors":{"overlay":"#00000080"}}' }, 'file', /must be solid/],
    [{ file: 'not json' }, 'file', /Not valid JSON/],
    [{ file: '{}' + ' '.repeat(64 * 1024) }, 'file', /limit is 65536 bytes/],
    [{ file: null }, 'file', /Choose a \.json/],
    [{ name: '' }, 'name', /Name is required/],
    [{ name: 'x'.repeat(49) }, 'name', /at most 48/],
    [{ name: null }, 'name', /Name is required/],
  ];
  for (const [opts, field, re] of cases) {
    const r = await call(handleUpload, uploadReq(opts), store);
    assert.equal(r.status, 422, JSON.stringify(opts).slice(0, 60));
    assert.ok(r.body.errors.some((e) => e.field === field && re.test(e.message)), JSON.stringify(r.body.errors));
  }
  assert.equal(store.themes.size, 0);
  assert.equal(store.files.size, 0);
});

test('upload: oversized request body is refused before parsing', async () => {
  const r = await call(handleUpload, uploadReq({ headers: { 'content-length': String(300 * 1024) } }), fakeStore());
  assert.equal(r.status, 413);
});

test('a body that grows past the limit is refused even without Content-Length', async () => {
  // A streamed (chunked) body carries no Content-Length, so the size has to be
  // counted as it arrives.
  const streamed = (bytes) => new ReadableStream({
    pull(c) { const n = Math.min(bytes, 16 * 1024); if (!n) { c.close(); return; } bytes -= n; c.enqueue(new Uint8Array(n).fill(97)); },
  });
  const req = (url, size, type) => new Request(url, {
    method: 'POST', duplex: 'half', body: streamed(size),
    headers: { authorization: 'Bearer tok-alice', 'content-type': type },
  });
  const up = await call(handleUpload, req('https://x/upload-theme', 600 * 1024, 'multipart/form-data; boundary=x'), fakeStore());
  assert.equal(up.status, 413);
  const manage = await call(handleManage, req('https://x/manage-theme', 64 * 1024, 'application/json'), fakeStore());
  assert.equal(manage.status, 413);
});

test('upload: names already used in the repo or the database are refused', async () => {
  const store = fakeStore({ reserved: ['gore-red'] });
  assert.equal((await call(handleUpload, uploadReq({ name: 'Gore Red' }), store)).status, 409);
  await uploaded(store, { name: 'Fresh' });
  const dup = await call(handleUpload, uploadReq({ name: 'FRESH', token: 'tok-bob' }), store);
  assert.equal(dup.status, 409);
  assert.equal(dup.body.errors[0].field, 'name');
});

test('upload: pending limit per user', async () => {
  const store = fakeStore();
  for (let i = 0; i < MAX_PENDING; i++) await uploaded(store, { name: `Theme ${i}` });
  assert.equal((await call(handleUpload, uploadReq({ name: 'One more' }), store)).status, 429);
  assert.equal((await call(handleUpload, uploadReq({ name: 'Bob is fine', token: 'tok-bob' }), store)).status, 201);
});

test('upload: storage failure leaves no row behind', async () => {
  const store = fakeStore({ failUpload: true });
  const r = await call(handleUpload, uploadReq(), store);
  assert.equal(r.status, 500);
  assert.equal(store.themes.size, 0);
});

/* ---------- word check and auto-publish ---------- */

test('auto-publish: a clean upload goes live at once', async () => {
  const store = fakeStore({ autoPublish: true });
  const r = await call(handleUpload, uploadReq({ name: 'Kill The Lights', description: 'Blood red and gore, a horror theme.' }), store);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.theme.status, 'approved');
  assert.deepEqual(r.body.review, []);
  const row = store.themes.get(r.body.theme.id);
  assert.equal(row.status, 'approved');
  assert.deepEqual(store.files.get(`${PUBLIC_BUCKET}/kill-the-lights.json`), store.files.get(`${PRIVATE_BUCKET}/${row.id}.json`));
});

test('auto-publish: swearing waits for review, slurs are refused', async () => {
  const store = fakeStore({ autoPublish: true });
  const r = await call(handleUpload, uploadReq({ name: 'Night Shift', description: 'Bloody f.u.c.k.i.n.g dark' }), store);
  assert.equal(r.status, 201);
  assert.equal(r.body.theme.status, 'pending');
  assert.equal(r.body.review[0].field, 'description');
  const row = store.themes.get(r.body.theme.id);
  assert.equal(row.validation.flags[0].level, 'review');
  assert.ok(![...store.files.keys()].some((k) => k.startsWith(`${PUBLIC_BUCKET}/`)), 'nothing public before review');

  const bad = await call(handleUpload, uploadReq({ name: 'R3tard Mode' }), store);
  assert.equal(bad.status, 422);
  assert.equal(bad.body.errors[0].field, 'name');
  assert.match(bad.body.errors[0].message, /isn't allowed/);
  assert.equal(store.themes.size, 1, 'nothing stored for a refused upload');
});

test('auto-publish: lots of uploads in a day go to review', async () => {
  const store = fakeStore({ autoPublish: true });
  const statuses = [];
  for (let i = 0; i < AUTO_PUBLISH_PER_DAY + 1; i++) {
    statuses.push((await call(handleUpload, uploadReq({ name: `Theme ${i}` }), store)).body.theme.status);
  }
  assert.deepEqual(statuses, [...Array(AUTO_PUBLISH_PER_DAY).fill('approved'), 'pending']);
});

test('auto-publish: admins are not held by the daily cap', async () => {
  const store = fakeStore({ autoPublish: true });
  const statuses = [];
  for (let i = 0; i < AUTO_PUBLISH_PER_DAY + 3; i++) {
    statuses.push((await call(handleUpload, uploadReq({ name: `Batch ${i}`, token: 'tok-admin' }), store)).body.theme.status);
  }
  assert.deepEqual(statuses, Array(AUTO_PUBLISH_PER_DAY + 3).fill('approved'));
});

test('auto-publish: clean updates go live, flagged ones wait, rejected themes go back to review', async () => {
  const store = fakeStore({ autoPublish: true });
  const id = (await call(handleUpload, uploadReq({ name: 'Neon' }), store)).body.theme.id;
  const r = await call(handleUpload, uploadReq({ replace: id, file: NEW, description: 'Brighter' }), store);
  assert.equal(r.body.theme.update, 'published');
  assert.equal(store.themes.get(id).palette.accent, '#00ff88');
  assert.equal(store.themes.get(id).revision, null);
  assert.match(new TextDecoder().decode(store.files.get(`${PUBLIC_BUCKET}/neon.json`)), /00ff88/);

  const flagged = await call(handleUpload, uploadReq({ replace: id, file: null, description: 'Naked neon' }), store);
  assert.equal(flagged.body.theme.update, 'pending');
  assert.equal(store.themes.get(id).revision.description, 'Naked neon');
  assert.equal(store.themes.get(id).description, 'Brighter');

  await call(handleManage, manageReq({ id, action: 'reject' }), store);
  const again = await call(handleUpload, uploadReq({ replace: id, file: GOOD, description: 'Clean now' }), store);
  assert.equal(again.body.theme.status, 'pending', 'an admin turned it down, so an admin looks again');
});

test('auto-publish: a bad display name blocks the upload', async () => {
  const store = fakeStore({ autoPublish: true });
  USERS['tok-rude'] = { id: 'cccccccc-0000-0000-0000-000000000009', username: 'kike99' };
  const r = await call(handleUpload, uploadReq({ token: 'tok-rude' }), store);
  delete USERS['tok-rude'];
  assert.equal(r.status, 422);
  assert.equal(r.body.errors[0].field, 'author');
});

test('word check: catches disguises without flagging innocent words', async () => {
  const { checkText } = await import('../src/js/text-check.js');
  for (const ok of ['Scunthorpe', 'Cocktail Hour', 'Assassin', 'Bob', 'Spicy', 'Shiitake', 'Grapes', 'Therapist',
    'Snigger', 'Fire Retardant', 'Classic', 'Kill the Lights', 'Blood Slab', 'Demon Core', 'Pass Go', 'Analysis']) {
    assert.equal(checkText(ok), null, ok);
  }
  for (const [text, level] of [['f.u.c.k', 'review'], ['fvck', 'review'], ['sh1t', 'review'], ['fuuuuck', 'review'],
    ['Motherfucker', 'review'], ['bullshit', 'review'], ['Moby Dick', 'review'], ['see www.spam.com', 'review'],
    ['N1gger', 'block'], ['kill yourself', 'block'], ['Retarded', 'block'], ['Spics', 'block']]) {
    assert.equal(checkText(text)?.level, level, text);
  }
});

test('edge functions use the same word check as the site', async () => {
  const [a, b] = await Promise.all([
    readFile(new URL('../src/js/text-check.js', import.meta.url), 'utf8'),
    readFile(new URL('../supabase/functions/_shared/text-check.js', import.meta.url), 'utf8'),
  ]);
  assert.equal(b, a, 'supabase/functions/_shared/text-check.js is stale: run npm run sync');
});

/* ---------- manage-theme ---------- */

test('manage: only admins can approve; approval publishes the file', async () => {
  const store = fakeStore();
  const id = await uploaded(store, { name: 'Neon' });
  for (const token of ['tok-alice', 'tok-bob']) {
    const r = await call(handleManage, manageReq({ id, action: 'approve' }, token), store);
    assert.equal(r.status, 404);
  }
  assert.equal(store.themes.get(id).status, 'pending');
  assert.ok(!store.files.has(`${PUBLIC_BUCKET}/neon.json`));

  const ok = await call(handleManage, manageReq({ id, action: 'approve', note: 'Lovely' }), store);
  assert.equal(ok.status, 200);
  assert.equal(store.themes.get(id).status, 'approved');
  assert.equal(store.themes.get(id).review_note, 'Lovely');
  assert.deepEqual(store.files.get(`${PUBLIC_BUCKET}/neon.json`), store.files.get(`${PRIVATE_BUCKET}/${id}.json`));
});

test('manage: rejecting takes a published file down', async () => {
  const store = fakeStore();
  const id = await uploaded(store, { name: 'Neon' });
  await call(handleManage, manageReq({ id, action: 'approve' }), store);
  const r = await call(handleManage, manageReq({ id, action: 'reject' }), store);
  assert.equal(r.status, 200);
  assert.equal(store.themes.get(id).status, 'rejected');
  assert.ok(!store.files.has(`${PUBLIC_BUCKET}/neon.json`));
  assert.ok(store.files.has(`${PRIVATE_BUCKET}/${id}.json`));
});

test('manage: a failed publish returns the theme to pending', async () => {
  const store = fakeStore();
  const id = await uploaded(store, { name: 'Neon' });
  store.files.delete(`${PRIVATE_BUCKET}/${id}.json`);
  const r = await call(handleManage, manageReq({ id, action: 'approve' }), store);
  assert.equal(r.status, 500);
  assert.equal(store.themes.get(id).status, 'pending');
});

test('manage: owners delete their own, admins delete any, others cannot', async () => {
  const store = fakeStore();
  const a = await uploaded(store, { name: 'Alice One' });
  const b = await uploaded(store, { name: 'Alice Two' });
  await call(handleManage, manageReq({ id: b, action: 'approve' }), store);

  assert.equal((await call(handleManage, manageReq({ id: a, action: 'delete' }, 'tok-bob'), store)).status, 404);
  assert.ok(store.themes.has(a));

  assert.equal((await call(handleManage, manageReq({ id: a, action: 'delete' }, 'tok-alice'), store)).status, 200);
  assert.ok(!store.themes.has(a));
  assert.ok(!store.files.has(`${PRIVATE_BUCKET}/${a}.json`));

  assert.equal((await call(handleManage, manageReq({ id: b, action: 'delete' }, 'tok-admin'), store)).status, 200);
  assert.ok(!store.files.has(`${PUBLIC_BUCKET}/alice-two.json`));
  assert.equal(store.files.size, 0);
});

test('manage: input checks', async () => {
  const store = fakeStore();
  assert.equal((await call(handleManage, manageReq({ id: 'nope', action: 'approve' }), store)).status, 400);
  assert.equal((await call(handleManage, manageReq({ id: 'bbbbbbbb-0000-0000-0000-000000000001', action: 'publish' }), store)).status, 400);
  assert.equal((await call(handleManage, manageReq({ id: 'bbbbbbbb-0000-0000-0000-000000000001', action: 'approve', note: 'x'.repeat(501) }), store)).status, 400);
  assert.equal((await call(handleManage, manageReq({ id: 'bbbbbbbb-0000-0000-0000-000000000001', action: 'approve' }, null), store)).status, 401);
  const bad = new Request('https://fn.test', { method: 'POST', body: '{', headers: { authorization: 'Bearer tok-admin' } });
  assert.equal((await call(handleManage, bad, store)).status, 400);
});

/* ---------- updates ---------- */

const NEW = JSON.stringify({ base: 'dark', colors: { accent: '#00ff88', text: '#ffffff', window: '#101010' } });

test('update: a pending or rejected upload is replaced in place and goes back to review', async () => {
  const store = fakeStore();
  const id = await uploaded(store, { name: 'Neon', description: 'Old words' });
  await call(handleManage, manageReq({ id, action: 'reject', note: 'Too dark' }), store);
  const r = await call(handleUpload, uploadReq({ replace: id, file: NEW, description: 'New words', name: null }), store);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const row = store.themes.get(id);
  assert.equal(row.status, 'pending');
  assert.equal(row.review_note, null);
  assert.equal(row.slug, 'neon');
  assert.equal(row.description, 'New words');
  assert.equal(row.palette.accent, '#00ff88');
  assert.match(new TextDecoder().decode(store.files.get(`${PRIVATE_BUCKET}/${id}.json`)), /00ff88/);
  assert.equal(store.themes.size, 1);
});

test('update: only the owner can send one, and the file is still checked', async () => {
  const store = fakeStore();
  const id = await uploaded(store, { name: 'Neon' });
  assert.equal((await call(handleUpload, uploadReq({ token: 'tok-bob', replace: id, file: NEW }), store)).status, 404);
  assert.equal((await call(handleUpload, uploadReq({ replace: 'not-a-uuid', file: NEW }), store)).status, 400);
  const bad = await call(handleUpload, uploadReq({ replace: id, file: '{"base":"dim"}' }), store);
  assert.equal(bad.status, 422);
  assert.equal(store.themes.get(id).palette.accent, '#ff0000');
});

test('update: an approved theme stays live until the update is approved, keeping its address', async () => {
  const store = fakeStore();
  const id = await uploaded(store, { name: 'Neon' });
  await call(handleManage, manageReq({ id, action: 'approve' }), store);
  const live = store.files.get(`${PUBLIC_BUCKET}/neon.json`);

  const same = await call(handleUpload, uploadReq({ replace: id, file: GOOD }), store);
  assert.equal(same.status, 400, 'nothing changed');

  const r = await call(handleUpload, uploadReq({ replace: id, file: NEW, description: 'Brighter' }), store);
  assert.equal(r.status, 200);
  assert.equal(r.body.theme.update, 'pending');
  let row = store.themes.get(id);
  assert.equal(row.status, 'approved');
  assert.equal(row.palette.accent, '#ff0000', 'the published version is unchanged');
  assert.equal(row.revision.palette.accent, '#00ff88');
  assert.equal(row.revision.description, 'Brighter');
  assert.deepEqual(store.files.get(`${PUBLIC_BUCKET}/neon.json`), live);
  assert.ok(store.files.has(`${PRIVATE_BUCKET}/${id}.next.json`));

  assert.equal((await call(handleManage, manageReq({ id, action: 'approve_update' }, 'tok-alice'), store)).status, 404, 'owners cannot approve');
  const ok = await call(handleManage, manageReq({ id, action: 'approve_update' }), store);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  row = store.themes.get(id);
  assert.equal(row.revision, null);
  assert.equal(row.slug, 'neon');
  assert.equal(row.palette.accent, '#00ff88');
  assert.equal(row.description, 'Brighter');
  assert.ok(row.revised_at);
  assert.match(new TextDecoder().decode(store.files.get(`${PUBLIC_BUCKET}/neon.json`)), /00ff88/);
  assert.ok(!store.files.has(`${PRIVATE_BUCKET}/${id}.next.json`));
  assert.equal((await call(handleManage, manageReq({ id, action: 'approve_update' }), store)).status, 409);
});

test('update: description only, rejecting and withdrawing an update', async () => {
  const store = fakeStore();
  const id = await uploaded(store, { name: 'Neon' });
  await call(handleManage, manageReq({ id, action: 'approve' }), store);

  const words = await call(handleUpload, uploadReq({ replace: id, file: null, description: 'Just words' }), store);
  assert.equal(words.status, 200, JSON.stringify(words.body));
  assert.equal(store.themes.get(id).revision.description, 'Just words');
  assert.equal(store.themes.get(id).revision.palette.accent, '#ff0000');

  const no = await call(handleManage, manageReq({ id, action: 'reject_update', note: 'Please keep it short' }), store);
  assert.equal(no.status, 200);
  assert.equal(store.themes.get(id).revision, null);
  assert.equal(store.themes.get(id).revision_note, 'Please keep it short');
  assert.equal(store.themes.get(id).status, 'approved');

  await call(handleUpload, uploadReq({ replace: id, file: NEW }), store);
  assert.equal((await call(handleManage, manageReq({ id, action: 'cancel_update' }, 'tok-bob'), store)).status, 404);
  assert.equal((await call(handleManage, manageReq({ id, action: 'cancel_update' }, 'tok-alice'), store)).status, 200);
  assert.equal(store.themes.get(id).revision, null);
  assert.equal(store.themes.get(id).revision_note, null);
  assert.ok(!store.files.has(`${PRIVATE_BUCKET}/${id}.next.json`));

  // Deleting removes a waiting update's file too.
  await call(handleUpload, uploadReq({ replace: id, file: NEW }), store);
  await call(handleManage, manageReq({ id, action: 'delete' }, 'tok-alice'), store);
  assert.equal(store.files.size, 0);
});

test('tags: stored when valid, refused when not, and changed by updates', async () => {
  const store = fakeStore();
  const r = await call(handleUpload, uploadReq({ name: 'Tagged', tags: 'Retro, warm' }), store);
  assert.equal(r.status, 201);
  assert.deepEqual(store.themes.get(r.body.theme.id).tags, ['warm', 'retro']);
  const bad = await call(handleUpload, uploadReq({ name: 'Bad Tags', tags: 'spooky' }), store);
  assert.equal(bad.status, 422);
  assert.equal(bad.body.errors[0].field, 'tags');
  const many = await call(handleUpload, uploadReq({ name: 'Many Tags', tags: 'warm,cool,neon,retro,cozy' }), store);
  assert.equal(many.status, 422);

  const id = r.body.theme.id;
  await call(handleManage, manageReq({ id, action: 'approve' }), store);
  // Tags alone count as a change; leaving them out keeps them.
  const upd = await call(handleUpload, uploadReq({ replace: id, file: null, tags: 'cool' }), store);
  assert.equal(upd.status, 200, JSON.stringify(upd.body));
  assert.deepEqual(store.themes.get(id).revision.tags, ['cool']);
  assert.deepEqual(store.themes.get(id).tags, ['warm', 'retro'], 'published tags unchanged until approved');
  await call(handleManage, manageReq({ id, action: 'approve_update' }), store);
  assert.deepEqual(store.themes.get(id).tags, ['cool']);
  const keep = await call(handleUpload, uploadReq({ replace: id, file: NEW }), store);
  assert.equal(keep.status, 200);
  assert.deepEqual(store.themes.get(id).revision.tags, ['cool']);
});

test('CORS: restricted to configured origins when set', () => {
  const req = (origin) => new Request('https://fn.test', { headers: { origin } });
  const allowed = ['https://tomblack9452.github.io', 'http://127.0.0.1:8080'];
  assert.equal(corsHeaders(req('http://127.0.0.1:8080'), allowed)['access-control-allow-origin'], 'http://127.0.0.1:8080');
  assert.equal(corsHeaders(req('https://evil.example'), allowed)['access-control-allow-origin'], 'https://tomblack9452.github.io');
});

test('edge functions use the same format rules as the site', async () => {
  const [a, b] = await Promise.all([
    readFile(new URL('../src/js/theme-format.js', import.meta.url), 'utf8'),
    readFile(new URL('../supabase/functions/_shared/theme-format.js', import.meta.url), 'utf8'),
  ]);
  assert.equal(b, a, 'supabase/functions/_shared/theme-format.js is stale: run npm run sync');
});

test('emails: the uploader hears about each review decision', async () => {
  const { reviewEmail, emailKind } = await import('../supabase/functions/_shared/email.js');
  const store = fakeStore();
  const id = await uploaded(store, { name: 'Neon' });

  const approved = await call(handleManage, manageReq({ id, action: 'approve' }), store);
  assert.equal(approved.body.emailed, true);
  assert.equal(store.sent.length, 1);
  assert.equal(store.sent[0].to, 'alice@mail.test');
  assert.match(store.sent[0].subject, /Neon.*now in the library/);
  assert.match(store.sent[0].text, /Hi @alice,/);
  assert.match(store.sent[0].text, /https:\/\/themes\.test\/theme\.html\?theme=neon/);

  await call(handleManage, manageReq({ id, action: 'reject', note: 'Taken down: <copied>' }), store);
  assert.match(store.sent[1].subject, /taken out of the library/, 'rejecting a published theme is an unpublish');
  assert.match(store.sent[1].text, /Taken down: <copied>/);
  assert.match(store.sent[1].html, /Taken down: &lt;copied&gt;/, 'notes are escaped in HTML');
  assert.ok(!store.sent[1].html.includes('<copied>'));
  assert.match(store.sent[1].text, /profile\.html#uploads/);

  // Updates: approve and reject email; withdrawing your own does not.
  await call(handleManage, manageReq({ id, action: 'approve' }), store);
  await call(handleUpload, uploadReq({ replace: id, file: null, description: 'New words' }), store);
  await call(handleManage, manageReq({ id, action: 'reject_update', note: 'No' }), store);
  assert.match(store.sent.at(-1).subject, /update to “Neon” was not approved/);
  await call(handleUpload, uploadReq({ replace: id, file: null, description: 'Newer words' }), store);
  await call(handleManage, manageReq({ id, action: 'approve_update' }), store);
  assert.match(store.sent.at(-1).subject, /update to “Neon” is live/);
  const count = store.sent.length;
  await call(handleUpload, uploadReq({ replace: id, file: null, description: 'Even newer' }), store);
  const cancel = await call(handleManage, manageReq({ id, action: 'cancel_update' }, 'tok-alice'), store);
  assert.equal(cancel.body.emailed, false);
  assert.equal(store.sent.length, count);

  // Plain rejection of a pending theme.
  const other = await uploaded(store, { name: 'Other', token: 'tok-bob' });
  await call(handleManage, manageReq({ id: other, action: 'reject' }), store);
  assert.match(store.sent.at(-1).subject, /“Other” was not approved/);
  assert.equal(store.sent.at(-1).to, 'bob@mail.test');

  assert.equal(emailKind('delete'), null);
  assert.equal(emailKind('reject', 'pending'), 'reject');
  assert.equal(emailKind('reject', 'approved'), 'unpublish');
  const noSite = reviewEmail({ kind: 'approve', name: 'X', slug: 'x', note: '', username: null, siteUrl: '' });
  assert.ok(!/http/.test(noSite.text + noSite.html));
  assert.match(noSite.text, /^Hi,/);
});

test('emails: skipped when turned off, not set up, failing, or for your own theme', async () => {
  const alice = USERS['tok-alice'].id;
  const off = fakeStore({ optedOut: [alice] });
  let id = await uploaded(off, { name: 'Neon' });
  const r = await call(handleManage, manageReq({ id, action: 'approve' }), off);
  assert.equal(r.status, 200);
  assert.equal(r.body.emailed, false);
  assert.equal(off.sent.length, 0);

  const noMail = fakeStore({ mail: false });
  id = await uploaded(noMail, { name: 'Neon' });
  assert.equal((await call(handleManage, manageReq({ id, action: 'approve' }), noMail)).body.emailed, false);

  const failing = fakeStore({ failMail: true });
  id = await uploaded(failing, { name: 'Neon' });
  const f = await call(handleManage, manageReq({ id, action: 'approve' }), failing);
  assert.equal(f.status, 200, 'a failed email does not fail the review');
  assert.equal(f.body.emailed, false);
  assert.equal(failing.themes.get(id).status, 'approved');

  const own = fakeStore();
  id = await uploaded(own, { name: 'Mine', token: 'tok-admin' });
  assert.equal((await call(handleManage, manageReq({ id, action: 'approve' }), own)).body.emailed, false);
  assert.equal(own.sent.length, 0);
});
