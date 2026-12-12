// Talking to Supabase from the browser.
//
// The supabase-js bundle (222 KB) is only loaded when needed: on the upload and
// admin pages, or when someone clicks Login. Other pages read the stored
// session directly, so the header can show "My themes" without the library.

import { SUPABASE_KEY, SUPABASE_URL } from './config.js';

export const backendConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

// supabase-js stores the session under this key by default.
const STORAGE_KEY = backendConfigured ? `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token` : '';

let clientPromise = null;

/** The supabase-js client, created once. Finishes a GitHub login on return. */
export function getClient() {
  if (!backendConfigured) return Promise.reject(new Error('Supabase is not configured.'));
  clientPromise ??= import('./vendor/supabase.js').then(({ createClient }) =>
    createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    }));
  return clientPromise;
}

/** The signed-in user from local storage, without a network call. May be stale. */
export function storedUser() {
  if (!backendConfigured) return null;
  try {
    const session = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return session && session.user ? session.user : null;
  } catch {
    return null;
  }
}

export const usernameOf = (user) => (user && user.user_metadata && user.user_metadata.user_name) || 'you';

/** Start GitHub login; comes back to `page` (relative to the current page). */
export async function signIn(page = 'upload.html') {
  const client = await getClient();
  const redirectTo = new URL(page, location.href).href;
  const { error } = await client.auth.signInWithOAuth({ provider: 'github', options: { redirectTo } });
  if (error) throw error;
}

export async function signOut() {
  const client = await getClient();
  await client.auth.signOut();
}

/**
 * The current session, checked with the server. Also completes a login when
 * the page was opened by the GitHub redirect (?code=...), then tidies the URL.
 */
export async function currentSession() {
  const client = await getClient();
  const { data } = await client.auth.getSession();
  if (new URLSearchParams(location.search).has('code')) {
    history.replaceState(null, '', location.pathname + location.hash);
  }
  if (!data.session) return null;
  const { data: u, error } = await client.auth.getUser();
  if (error || !u.user) return null;
  return { ...data.session, user: u.user };
}

/** True when the signed-in user is an admin (decided by the database). */
export async function isAdmin() {
  const client = await getClient();
  const { data, error } = await client.rpc('is_admin');
  return !error && data === true;
}

/**
 * Call one of the edge functions. `body` is FormData or a plain object (sent
 * as JSON). Resolves to { status, ok, data } and never throws on HTTP errors.
 */
export async function callFunction(name, body, accessToken) {
  const headers = { apikey: SUPABASE_KEY, authorization: `Bearer ${accessToken}` };
  let payload = body;
  if (!(body instanceof FormData)) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, { method: 'POST', headers, body: payload });
    let data = null;
    try { data = await res.json(); } catch { /* empty or non-JSON body */ }
    return { status: res.status, ok: res.ok && !!data && data.ok === true, data: data || { error: `Server returned ${res.status}.` } };
  } catch {
    return { status: 0, ok: false, data: { error: 'Could not reach the server. Check your connection and try again.' } };
  }
}
