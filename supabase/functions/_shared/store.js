// Database and storage access for the edge functions, using supabase-js.
// Two kinds of client:
//   service  uses the service-role key; bypasses RLS. Only for work that
//            has already been authorised (inserting a validated upload,
//            moving files after an RLS-checked change).
//   asUser   uses the caller's access token, so every query is subject to
//            row-level security exactly as if the browser had made it.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { PUBLIC_BUCKET } from './handlers.js';

const env = (name) => {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
};

/**
 * First key found among: a custom secret, the legacy variable, or the JSON
 * map of new-style keys ({"default": "sb_..."}) that Supabase provides.
 */
function apiKey(custom, legacy, jsonMap) {
  const direct = Deno.env.get(custom) || Deno.env.get(legacy);
  if (direct) return direct;
  try {
    const map = JSON.parse(Deno.env.get(jsonMap) || '{}');
    const v = map.default || Object.values(map)[0];
    if (v) return v;
  } catch { /* not set */ }
  throw new Error(`Missing API key: set ${custom}, or make sure ${legacy} or ${jsonMap} is available`);
}

const RESERVED_TTL_MS = 10 * 60 * 1000;

export function createStore() {
  const url = env('SUPABASE_URL');
  const anonKey = apiKey('PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS');
  const serviceKey = apiKey('SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  const siteUrl = (Deno.env.get('SITE_URL') || '').replace(/\/+$/, '');
  const noSession = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
  const service = createClient(url, serviceKey, { auth: noSession });

  const check = ({ data, error }) => {
    if (error) throw error;
    return data;
  };

  let reserved = { at: 0, slugs: new Set() };

  const resendKey = Deno.env.get('RESEND_API_KEY') || '';
  const emailFrom = Deno.env.get('EMAIL_FROM') || '';

  return {
    siteUrl,
    // Uploads with nothing flagged go live without review. AUTO_PUBLISH=off sends everything to the queue.
    autoPublish: (Deno.env.get('AUTO_PUBLISH') || '').toLowerCase() !== 'off',

    /**
     * Where to send review emails for a user: { email, username, wants }, or
     * null. wants is false when they turned review emails off.
     */
    async reviewContact(userId) {
      const { data, error } = await service.auth.admin.getUserById(userId);
      if (error || !data || !data.user) return null;
      let res = await service.from('profiles').select('username, review_emails').eq('id', userId).maybeSingle();
      // Before the reports_emails migration there is no review_emails column.
      if (res.error) res = await service.from('profiles').select('username').eq('id', userId).maybeSingle();
      const profile = check(res) || {};
      return { email: data.user.email || null, username: profile.username || null, wants: profile.review_emails !== false };
    },

    /** Send an email through Resend. Resolves to false when email is not set up or the send failed. */
    async sendMail({ to, subject, text, html }) {
      if (!resendKey || !emailFrom) return false;
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${resendKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: emailFrom, to: [to], subject, text, html }),
      });
      if (!res.ok) console.error('Resend refused the email', res.status, await res.text().catch(() => ''));
      return res.ok;
    },

    /**
     * The caller, with their display name from public.profiles (null until
     * they choose one). Never from user metadata: users can edit that.
     */
    async getUser(token) {
      const { data, error } = await service.auth.getUser(token);
      if (error || !data || !data.user) return null;
      const profile = check(await service.from('profiles').select('username').eq('id', data.user.id).maybeSingle());
      return { id: data.user.id, username: profile ? profile.username : null };
    },

    /** Slugs of the themes in the repo (from the deployed site's manifest). */
    async isReservedSlug(slug) {
      if (!siteUrl) return false;
      if (Date.now() - reserved.at > RESERVED_TTL_MS) {
        try {
          const res = await fetch(`${siteUrl}/data/themes.json`);
          if (res.ok) {
            const manifest = await res.json();
            reserved = { at: Date.now(), slugs: new Set((manifest.themes || []).map((t) => t.slug)) };
          }
        } catch (e) {
          console.error('Could not load site manifest', e);
        }
      }
      return reserved.slugs.has(slug);
    },

    async slugTaken(slug) {
      const { count, error } = await service.from('themes').select('id', { count: 'exact', head: true }).eq('slug', slug);
      if (error) throw error;
      return count > 0;
    },

    /** Themes the user has uploaded in the last 24 hours, published or not. */
    async countRecent(userId) {
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const { count, error } = await service.from('themes').select('id', { count: 'exact', head: true })
        .eq('owner_id', userId).gte('created_at', since);
      if (error) throw error;
      return count || 0;
    },

    async countPending(userId) {
      const { count, error } = await service.from('themes').select('id', { count: 'exact', head: true })
        .eq('owner_id', userId).eq('status', 'pending');
      if (error) throw error;
      return count || 0;
    },

    async insertTheme(row) {
      return check(await service.from('themes').insert(row).select('id, slug').single());
    },

    /** One theme with everything the update flow needs, or null. */
    async getTheme(id) {
      const query = (columns) => service.from('themes').select(columns).eq('id', id).maybeSingle();
      const columns = 'id, slug, name, status, owner_id, base, colors, description, revision';
      const res = await query(`${columns}, tags`);
      // Before the tags migration there is no tags column.
      return check(res.error ? await query(columns) : res);
    },

    async updateThemeAsService(id, fields) {
      check(await service.from('themes').update(fields).eq('id', id));
    },

    async deleteThemeAsService(id) {
      check(await service.from('themes').delete().eq('id', id));
    },

    async setStatusAsService(id, status) {
      check(await service.from('themes').update({ status }).eq('id', id));
    },

    async uploadFile(bucket, path, bytes, { upsert = false } = {}) {
      check(await service.storage.from(bucket).upload(path, new Blob([bytes], { type: 'application/json' }), {
        contentType: 'application/json',
        upsert,
        cacheControl: bucket === PUBLIC_BUCKET ? '300' : '0',
      }));
    },

    async downloadFile(bucket, path) {
      const blob = check(await service.storage.from(bucket).download(path));
      return new Uint8Array(await blob.arrayBuffer());
    },

    async removeFile(bucket, path) {
      check(await service.storage.from(bucket).remove([path]));
    },

    asUser(token) {
      const client = createClient(url, anonKey, {
        auth: noSession,
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
      return {
        async deleteTheme(id) {
          const rows = check(await client.from('themes').delete().eq('id', id).select('id, slug, status'));
          return rows[0] || null;
        },
        /** True when the caller is an admin (decided by the database). */
        async isAdmin() {
          const { data, error } = await client.rpc('is_admin');
          if (error) throw error;
          return data === true;
        },
        async setStatus(id, status, note) {
          const rows = check(await client.from('themes').update({ status, review_note: note }).eq('id', id)
            .select('id, slug, name, status, review_note, reviewed_at'));
          return rows[0] || null;
        },
      };
    },
  };
}

/** Allowed browser origins from ALLOWED_ORIGINS (comma-separated). */
export const allowedOrigins = () =>
  (Deno.env.get('ALLOWED_ORIGINS') || '').split(',').map((s) => s.trim()).filter(Boolean);
