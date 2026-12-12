// Talking to Supabase from the browser.
//
// The supabase-js bundle (222 KB) is only loaded when needed: on the upload and
// admin pages. Other pages read the stored session directly, so the header can
// show "My themes" without the library.

import { SUPABASE_KEY, SUPABASE_URL } from './config.js';

export const backendConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

// supabase-js stores the session under this key by default.
const STORAGE_KEY = backendConfigured ? `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token` : '';

// Query parameters a sign-in can come back with; removed from the address bar.
const RETURN_PARAMS = ['code', 'token_hash', 'type', 'error', 'error_code', 'error_description'];
const OTP_TYPES = ['email', 'magiclink', 'signup'];

let clientPromise = null;

/** The supabase-js client, created once. Finishes a GitHub/Google login on return (?code=). */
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

/** Absolute URL of `page`, resolved against the current page, without query or hash. */
const returnUrl = (page) => new URL(page, location.href).href.replace(/[?#].*$/, '');

/** Start a GitHub or Google login; comes back to `page` (relative to the current page). */
export async function signInWith(provider, page) {
  if (!['github', 'google'].includes(provider)) throw new Error(`Unknown provider ${provider}`);
  const client = await getClient();
  const { error } = await client.auth.signInWithOAuth({ provider, options: { redirectTo: returnUrl(page) } });
  if (error) throw error;
}

/**
 * Email a sign-in link (and code). `captchaToken` comes from the Turnstile
 * widget and is required once CAPTCHA protection is on in Supabase.
 */
export async function sendEmailSignIn(email, page, captchaToken) {
  const client = await getClient();
  const options = { emailRedirectTo: returnUrl(page), shouldCreateUser: true };
  if (captchaToken) options.captchaToken = captchaToken;
  const { error } = await client.auth.signInWithOtp({ email, options });
  if (error) throw error;
}

/** Sign in with the code from the email. */
export async function verifyEmailCode(email, code) {
  const client = await getClient();
  const { error } = await client.auth.verifyOtp({ email, token: code, type: 'email' });
  if (error) throw error;
}

export async function signOut() {
  const client = await getClient();
  await client.auth.signOut();
}

/**
 * The current session, checked with the server, as { session, error }.
 * Also completes a sign-in when the page was opened from one:
 *   ?code=...                     GitHub or Google (supabase-js exchanges it)
 *   ?token_hash=...&type=email    the link in a sign-in email
 *   ?error=...                    a cancelled or failed sign-in
 * and then tidies the address bar. `error` is a message for the user, or null.
 */
export async function currentSession() {
  const params = new URLSearchParams(location.search);
  const client = await getClient();
  let error = null;

  if (params.has('error') || params.has('error_description')) {
    error = 'Sign-in did not complete. Please try again.';
  } else if (params.has('token_hash')) {
    const type = params.get('type');
    const { error: e } = await client.auth.verifyOtp({
      token_hash: params.get('token_hash'),
      type: OTP_TYPES.includes(type) ? type : 'email',
    });
    if (e) error = 'This sign-in link has expired or was already used. Request a new one below.';
  }

  const { data } = await client.auth.getSession();
  if (RETURN_PARAMS.some((p) => params.has(p))) {
    for (const p of RETURN_PARAMS) params.delete(p);
    const query = params.toString();
    history.replaceState(null, '', location.pathname + (query ? `?${query}` : '') + location.hash);
  }
  if (!data.session) return { session: null, error };
  const { data: u, error: userError } = await client.auth.getUser();
  if (userError || !u.user) return { session: null, error };
  return { session: { ...data.session, user: u.user }, error: null };
}

/** The signed-in user's profile: { username, avatar_url, role }. */
export async function loadProfile(userId) {
  const client = await getClient();
  const { data, error } = await client.from('profiles').select('username, avatar_url, role').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data || { username: null, avatar_url: null, role: 'user' };
}

/**
 * Set the signed-in user's display name. The database checks the format and
 * that nobody else has it. Resolves to { ok, error } with a message for the user.
 */
export async function setDisplayName(userId, name) {
  const client = await getClient();
  const { data, error } = await client.from('profiles').update({ username: name }).eq('id', userId).select('username');
  if (!error && data && data.length) return { ok: true, error: null };
  if (error && error.code === '23505') return { ok: false, error: 'That name is taken. Choose another.' };
  if (error && error.code === '23514') return { ok: false, error: 'That name is not allowed. Choose another.' };
  return { ok: false, error: 'Could not save your name. Please try again.' };
}

/** Avatar URL if it comes from a sign-in provider's image host, else ''. */
export function safeAvatar(url) {
  return typeof url === 'string'
    && (url.startsWith('https://avatars.githubusercontent.com/') || url.startsWith('https://lh3.googleusercontent.com/'))
    ? url : '';
}

/** True when the signed-in user is an admin (decided by the database). */
export async function isAdmin() {
  const client = await getClient();
  const { data, error } = await client.rpc('is_admin');
  return !error && data === true;
}

/** A fresh access token (supabase-js refreshes it when needed), or null. */
export async function accessToken() {
  const client = await getClient();
  const { data } = await client.auth.getSession();
  return data.session ? data.session.access_token : null;
}

/**
 * Call one of the edge functions. `body` is FormData or a plain object (sent
 * as JSON). Resolves to { status, ok, data } and never throws on HTTP errors.
 */
export async function callFunction(name, body, token) {
  const headers = { apikey: SUPABASE_KEY, authorization: `Bearer ${token}` };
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
