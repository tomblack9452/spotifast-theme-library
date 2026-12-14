// Talking to Supabase from the browser.
//
// The supabase-js bundle (222 KB) is only loaded when needed: on the upload and
// admin pages. Other pages read the stored session directly, so the header can
// show "My themes" without the library.

import { GOOGLE_CLIENT_ID, SUPABASE_KEY, SUPABASE_URL } from './config.js';

export const backendConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

// supabase-js stores the session under this key by default.
const STORAGE_KEY = backendConfigured ? `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token` : '';

// Query parameters a sign-in can come back with; removed from the address bar.
const RETURN_PARAMS = ['code', 'token_hash', 'type', 'error', 'error_code', 'error_description'];
const OTP_TYPES = ['email', 'signup', 'recovery'];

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

// An email account that logged in with the right password but has not
// confirmed its address yet. Supabase gives it no session, so it can do
// nothing; the site remembers the address to show it as logged in, waiting
// for confirmation.
const PENDING_KEY = 'sf-pending-email';

/** The address of a logged-in account waiting for email confirmation, or null. */
export function pendingEmail() {
  try {
    return localStorage.getItem(PENDING_KEY) || null;
  } catch {
    return null;
  }
}

export function setPendingEmail(email) {
  try {
    if (email) localStorage.setItem(PENDING_KEY, email);
    else localStorage.removeItem(PENDING_KEY);
  } catch { /* private mode: the waiting state lasts until the page closes */ }
}

/** Absolute URL of `page`, resolved against the current page, without query or hash. */
const returnUrl = (page) => new URL(page, location.href).href.replace(/[?#].*$/, '');

/** Start a GitHub or Google login; comes back to `page` (relative to the current page). */
export async function signInWith(provider, page) {
  if (!['github', 'google'].includes(provider)) throw new Error(`Unknown provider ${provider}`);
  if (provider === 'google' && GOOGLE_CLIENT_ID) { await startGoogle(); return; }
  const client = await getClient();
  const { error } = await client.auth.signInWithOAuth({ provider, options: { redirectTo: returnUrl(page) } });
  if (error) throw error;
}

/*
 * Google sign-in without passing through Supabase's address.
 *
 * With Supabase's own Google flow, Google's account chooser says "to continue
 * to <project>.supabase.co", because that is where Google sends the visitor
 * back. Here the site asks Google for an ID token itself, comes back to
 * profile.html, and hands the token to Supabase (signInWithIdToken), so
 * Google names this site instead. Needs the OAuth client ID in the site
 * config and profile.html among the client's authorized redirect URIs.
 *
 * A random nonce ties the token to this attempt: Google gets its SHA-256 and
 * puts that in the token; Supabase gets the original and checks the two match.
 * A random state, kept in this tab, rejects responses this tab did not ask for.
 */
const GOOGLE_KEY = 'sf-google';
const GOOGLE_PAGE = 'profile.html';

const randomHex = (bytes) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The profile page's address from any page of the site (admin/ is one folder down). */
const googleReturnUrl = () => new URL(document.querySelector('[data-login]')?.getAttribute('href') || GOOGLE_PAGE, location.href)
  .href.replace(/[?#].*$/, '');

async function startGoogle() {
  const nonce = randomHex(32);
  const state = randomHex(16);
  sessionStorage.setItem(GOOGLE_KEY, JSON.stringify({ nonce, state, at: Date.now() }));
  // Come back to this page once signed in, if it is not the profile page.
  const back = googleReturnUrl();
  if (location.href.replace(/[?#].*$/, '') !== back) setReturnTo(location.href);
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: back,
    response_type: 'id_token',
    scope: 'openid email profile',
    nonce: await sha256Hex(nonce),
    state,
    prompt: 'select_account',
  });
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
}

/**
 * Finish a Google sign-in when this page is the return from one
 * (#id_token=...&state=... or #error=...). Resolves to an error message for
 * the visitor, or null (signed in, or not a Google return).
 */
async function finishGoogle(client) {
  const hash = new URLSearchParams(location.hash.slice(1));
  if (!hash.has('state') || !(hash.has('id_token') || hash.has('error'))) return null;
  history.replaceState(null, '', location.pathname + location.search);
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(GOOGLE_KEY) || 'null');
    sessionStorage.removeItem(GOOGLE_KEY);
  } catch { /* private mode */ }
  if (hash.has('error')) return 'Sign-in did not complete. Please try again.';
  if (!saved || saved.state !== hash.get('state') || !(Date.now() - saved.at < 15 * 60 * 1000)) {
    return 'That sign-in link was not started here, or took too long. Please try again.';
  }
  const { error } = await client.auth.signInWithIdToken({ provider: 'google', token: hash.get('id_token'), nonce: saved.nonce });
  return error ? 'Google sign-in did not complete. Please try again.' : null;
}

/** Captcha token for a request, when the Turnstile widget gave one. */
const captcha = (token) => (token ? { captchaToken: token } : {});

/**
 * Create an email and password account. Supabase emails a confirmation link
 * back to `page`; the chosen username is claimed when the email is confirmed.
 * Resolves to 'confirm' when the email was sent, 'exists' when the address
 * already has an account (nothing is sent), or 'signed-in' when Supabase does
 * not require confirmation.
 */
export async function signUpWithEmail({ email, password, username, page, captchaToken }) {
  const client = await getClient();
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: returnUrl(page), data: { username }, ...captcha(captchaToken) },
  });
  if (error) throw error;
  if (data.session) return 'signed-in';
  // For an address that already has a confirmed account, Supabase sends no
  // email and answers with a stand-in user that has no identities.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) return 'exists';
  return 'confirm';
}

export async function signInWithPassword({ email, password, captchaToken }) {
  const client = await getClient();
  const { error } = await client.auth.signInWithPassword({ email, password, options: captcha(captchaToken) });
  if (error) throw error;
}

/** Email a link to set a new password; it comes back to `page`. */
export async function sendPasswordReset({ email, page, captchaToken }) {
  const client = await getClient();
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: returnUrl(page), ...captcha(captchaToken) });
  if (error) throw error;
}

/** Send the confirmation email again. */
export async function resendConfirmation({ email, page, captchaToken }) {
  const client = await getClient();
  const { error } = await client.auth.resend({ type: 'signup', email, options: { emailRedirectTo: returnUrl(page), ...captcha(captchaToken) } });
  if (error) throw error;
}

/** Set a new password for the signed-in user (after following a reset link). */
export async function updatePassword(password) {
  const client = await getClient();
  const { error } = await client.auth.updateUser({ password });
  if (error) throw error;
}

/** True when a username is valid and nobody has it (asked of the database). */
export async function isUsernameAvailable(name) {
  const client = await getClient();
  const { data, error } = await client.rpc('is_username_available', { name });
  if (error) throw error;
  return data === true;
}

export async function signOut() {
  setPendingEmail(null);
  rememberAdmin(false);
  const client = await getClient();
  await client.auth.signOut();
}

/**
 * The current session, checked with the server, as { session, error, recovery }.
 * Also completes a sign-in when the page was opened from one:
 *   ?code=...                        GitHub or Google (supabase-js exchanges it)
 *   ?token_hash=...&type=email       the link in a "confirm your email" message
 *   ?token_hash=...&type=recovery    the link in a "reset your password" message;
 *                                    `recovery` is true and the page should ask
 *                                    for a new password
 *   ?error=...                       a cancelled or failed sign-in
 * and then tidies the address bar. `error` is a message for the user, or null.
 */
export async function currentSession() {
  const params = new URLSearchParams(location.search);
  // Nobody signed in and nothing to finish: answer without loading supabase-js
  // (about 370 KB), so a signed-out page shows its sign-in form at once.
  const finishing = RETURN_PARAMS.some((p) => params.has(p)) || /(^|[#&])(access_token|state)=/.test(location.hash);
  if (!storedUser() && !finishing) return { session: null, error: null, recovery: false };
  const client = await getClient();
  let error = null;
  let recovery = false;

  if (params.has('error') || params.has('error_description')) {
    error = 'Sign-in did not complete. Please try again.';
  } else if (location.hash.includes('state=')) {
    error = await finishGoogle(client);
  } else if (params.has('token_hash')) {
    const type = OTP_TYPES.includes(params.get('type')) ? params.get('type') : 'email';
    const { error: e } = await client.auth.verifyOtp({ token_hash: params.get('token_hash'), type });
    if (e) {
      error = type === 'recovery'
        ? 'This password reset link has expired or was already used. Request a new one below.'
        : 'This confirmation link has expired or was already used. Log in to get a new one.';
    } else {
      recovery = type === 'recovery';
    }
  }

  const { data } = await client.auth.getSession();
  if (RETURN_PARAMS.some((p) => params.has(p))) {
    for (const p of RETURN_PARAMS) params.delete(p);
    const query = params.toString();
    history.replaceState(null, '', location.pathname + (query ? `?${query}` : '') + location.hash);
  }
  if (!data.session) return { session: null, error, recovery: false };
  const { data: u, error: userError } = await client.auth.getUser();
  if (userError || !u.user) return { session: null, error, recovery: false };
  setPendingEmail(null);
  return { session: { ...data.session, user: u.user }, error: null, recovery };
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

/** Whether the user gets review emails, or null when the setting is not available. */
export async function loadReviewEmails(userId) {
  const client = await getClient();
  const { data, error } = await client.from('profiles').select('review_emails').eq('id', userId).maybeSingle();
  return error || !data || typeof data.review_emails !== 'boolean' ? null : data.review_emails;
}

/** Turn review emails on or off for the signed-in user. Throws on failure. */
export async function setReviewEmails(userId, on) {
  const client = await getClient();
  const { data, error } = await client.from('profiles').update({ review_emails: on }).eq('id', userId).select('review_emails');
  if (error || !data || !data.length) throw error || new Error('Not saved');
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
  if (error) return false;
  rememberAdmin(data === true);
  return data === true;
}

const ADMIN_KEY = 'sf-admin';

/** Remember on this device whether the signed-in user is an admin (for the header link). */
export function rememberAdmin(admin) {
  try {
    const user = storedUser();
    if (admin && user) localStorage.setItem(ADMIN_KEY, user.id);
    else localStorage.removeItem(ADMIN_KEY);
  } catch { /* storage blocked: the link just stays hidden */ }
}

/** True when this device last saw the signed-in user as an admin. No network call; may be stale. */
export function storedAdmin() {
  const user = storedUser();
  try {
    return Boolean(user) && localStorage.getItem(ADMIN_KEY) === user.id;
  } catch {
    return false;
  }
}

/** Every admin, as [{ id, username, avatar_url }]. Admins only. */
export async function listAdmins() {
  const client = await getClient();
  const { data, error } = await client.rpc('list_admins');
  if (error) throw new Error(error.message);
  return data || [];
}

/** Add a user to the admin list by display name, or take one off it. Returns their row. */
export async function setAdmin(username, makeAdmin) {
  const client = await getClient();
  const { data, error } = await client.rpc('set_admin', { target_username: username, make_admin: makeAdmin });
  if (error) throw new Error(error.message);
  return (data || [])[0] || null;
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

/* ---------- likes ---------- */

/** True when supabase-js has a live session (refreshing it if needed). */
export async function hasSession() {
  if (!storedUser()) return false;
  try {
    return Boolean(await accessToken());
  } catch {
    return false;
  }
}

/** Whether the signed-in user likes `slug`. Throws if likes cannot be read. */
export async function isLiked(slug) {
  const client = await getClient();
  const { data, error } = await client.from('theme_likes').select('slug').eq('slug', slug).limit(1);
  if (error) throw error;
  return data.length > 0;
}

/**
 * Like or unlike `slug` as the signed-in user. Liking twice or unliking
 * something not liked is harmless. Throws on failure.
 */
export async function setLiked(slug, liked) {
  const client = await getClient();
  if (liked) {
    const { error } = await client.from('theme_likes').insert({ slug });
    if (error && error.code !== '23505') throw error; // 23505: already liked
  } else {
    const { error } = await client.from('theme_likes').delete().eq('slug', slug);
    if (error) throw error;
  }
}

/** Slugs the signed-in user likes, most recent first. Throws on failure. */
export async function loadMyLikes() {
  const client = await getClient();
  const { data, error } = await client.from('theme_likes').select('slug, created_at')
    .order('created_at', { ascending: false }).limit(1000);
  if (error) throw error;
  return (data || []).map((r) => r.slug);
}

/* ---------- reports ---------- */

/** Why a theme can be reported, with labels for people. Same list as the database check. */
export const REPORT_REASONS = {
  offensive: 'Offensive or inappropriate',
  copied: 'Copied from someone else',
  broken: 'Broken or hard to use',
  spam: 'Spam or misleading',
  other: 'Something else',
};

/** True when the signed-in user has an open report on `slug`. False when it cannot be read. */
export async function hasOpenReport(slug) {
  const client = await getClient();
  const { data, error } = await client.from('theme_reports').select('id').eq('slug', slug).eq('status', 'open').limit(1);
  return !error && data.length > 0;
}

/**
 * Report a theme as the signed-in user. Resolves to { ok, already, error }:
 * already is true when they have an open report on it.
 */
export async function reportTheme(slug, reason, details) {
  const client = await getClient();
  const { error } = await client.from('theme_reports').insert({ slug, reason, details: details || null });
  if (!error) return { ok: true, already: false, error: null };
  if (error.code === '23505') return { ok: true, already: true, error: null };
  if (error.code === 'P0001') return { ok: false, already: false, error: error.message };
  return { ok: false, already: false, error: 'Could not send your report. Please try again.' };
}

/* ---------- coming back after logging in ---------- */

const RETURN_KEY = 'sf-return';

/** Remember a page on this site to come back to once logged in (this tab only). */
export function setReturnTo(href) {
  try {
    const url = new URL(href, location.href);
    if (url.origin === location.origin) {
      sessionStorage.setItem(RETURN_KEY, JSON.stringify({ path: url.pathname + url.search + url.hash, at: Date.now() }));
    }
  } catch { /* private mode */ }
}

/** The page remembered in the last 30 minutes (same site only), cleared once read, or null. */
export function takeReturnTo() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null');
    sessionStorage.removeItem(RETURN_KEY);
    if (!saved || typeof saved.path !== 'string' || !(Date.now() - saved.at < 30 * 60 * 1000)) return null;
    return saved.path.startsWith('/') && !saved.path.startsWith('//') ? saved.path : null;
  } catch {
    return null;
  }
}
