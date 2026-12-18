#!/usr/bin/env node
// Upload a folder of themes to the site as your own account, through the
// same upload function the Upload page uses: the same checks, the same
// auto-publish, and the themes, likes and downloads count on your profile.
//
//   node scripts/upload-themes.js uploads/reynum
//
// The folder holds the theme files and a themes.json listing them:
//   [{ "file": "pitch.json", "name": "Pitch", "description": "...", "tags": ["oled"] }]
//
// It asks for your access token (it is not saved anywhere). To get it, open
// the site signed in, open the browser console (F12) and run:
//   JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('-auth-token')))).access_token
// Tokens last an hour. Themes that already exist (same name) are skipped.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function askToken() {
  if (process.env.SPOTIFAST_TOKEN) return process.env.SPOTIFAST_TOKEN.trim();
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const token = await rl.question('Access token: ');
  rl.close();
  return token.trim();
}

async function main() {
  const dir = process.argv[2];
  if (!dir) {
    console.error('Usage: node scripts/upload-themes.js <folder with themes.json>');
    process.exit(1);
  }
  const config = JSON.parse(await readFile(path.join(ROOT, 'site.config.json'), 'utf8'));
  const url = process.env.SUPABASE_URL || config.supabaseUrl;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || config.supabasePublishableKey;
  if (!url || !key) throw new Error('No Supabase URL or key in site.config.json.');

  const list = JSON.parse(await readFile(path.join(dir, 'themes.json'), 'utf8'));
  const token = await askToken();
  if (!token) throw new Error('No token given.');

  let failed = 0;
  for (const t of list) {
    const form = new FormData();
    form.set('name', t.name);
    if (t.description) form.set('description', t.description);
    if (t.tags && t.tags.length) form.set('tags', t.tags.join(','));
    const bytes = await readFile(path.join(dir, t.file));
    form.set('file', new Blob([bytes], { type: 'application/json' }), t.file);

    const res = await fetch(`${url}/functions/v1/upload-theme`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${token}` },
      body: form,
    });
    let body = {};
    try { body = await res.json(); } catch { /* not JSON */ }

    if (res.status === 401) {
      console.error('The token was refused (expired or wrong). Get a fresh one and run this again.');
      process.exit(1);
    }
    if (res.status === 409) {
      console.log(`- ${t.name}: already on the site, skipped`);
    } else if (body.ok) {
      const live = body.theme.status === 'approved';
      const why = (body.review || []).map((r) => r.word).join(', ');
      console.log(`${live ? '✓' : '…'} ${t.name}: ${live ? 'live' : `waiting for review${why ? ` (${why})` : ''}`}`);
    } else {
      failed++;
      const details = (body.errors || []).map((e) => `${e.field || e.path}: ${e.message}`).join('; ');
      console.log(`✗ ${t.name}: ${body.error || `HTTP ${res.status}`}${details ? ` (${details})` : ''}`);
    }
  }
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
