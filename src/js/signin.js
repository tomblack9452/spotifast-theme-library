// The sign-in block (src/partials/signin.html): two tabs, Log in and Create
// account, each offering GitHub, Google, or an email and password account.
//
// The email form has five modes:
//   signin        the Log in tab: email + password
//   signup        the Create account tab: email + username + password;
//                 Supabase emails a link to confirm the address, and the
//                 username is claimed then
//   forgot        email; Supabase emails a link to set a new password
//   newpassword   shown after following that link: choose a new password
//   pending       logged in to an account whose email is not confirmed yet:
//                 Supabase gives it no session, so it can do nothing until
//                 the link in the email is followed; it can resend the email
// The first three are protected by a Cloudflare Turnstile CAPTCHA when a site
// key is configured; Supabase checks the token once CAPTCHA protection is on.

import { TURNSTILE_SITE_KEY } from './config.js';
import {
  isUsernameAvailable, pendingEmail, resendConfirmation, sendPasswordReset, setPendingEmail, signInWith,
  signInWithPassword, signUpWithEmail, storedUser, updatePassword,
} from './backend.js';
import { colorMode, refreshLogin } from './site.js';
import { validateDisplayName } from './theme-format.js';

const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 72; // Supabase's limit
const PROVIDER_NAMES = { github: 'GitHub', google: 'Google' };

// Real site keys only work on the hostnames registered for the widget, so on
// your own machine the page uses Cloudflare's testing key, which always
// passes. (Supabase rejects its tokens once CAPTCHA protection is on, so test
// email sign-in locally with the CAPTCHA off.)
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const TEST_SITE_KEY = '1x00000000000000000000AA';
const SITE_KEY = TURNSTILE_SITE_KEY && (LOCAL_HOSTS.includes(location.hostname) ? TEST_SITE_KEY : TURNSTILE_SITE_KEY);

const MODES = {
  signin: {
    submit: 'Log in', busy: 'Logging in…', fields: ['email', 'password'], tab: true, captcha: true,
    provider: 'Log in with', or: 'or log in with email', switchText: 'New here?', switchTo: 'signup', switchLabel: 'Create an account',
  },
  signup: {
    submit: 'Create account', busy: 'Creating your account…', fields: ['email', 'username', 'password'], tab: true, captcha: true,
    provider: 'Sign up with', or: 'or sign up with email', switchText: 'Already have an account?', switchTo: 'signin', switchLabel: 'Log in',
  },
  forgot: {
    submit: 'Email me a reset link', busy: 'Sending…', fields: ['email'], captcha: true,
    title: 'Reset your password', intro: 'Enter the email address of your account and we will send you a link to set a new password.',
  },
  newpassword: {
    submit: 'Save password', busy: 'Saving…', fields: ['password'],
    title: 'Set a new password', intro: 'Choose a new password for your account.',
  },
  pending: {
    submit: 'Resend the email', busy: 'Sending…', fields: [], captcha: true, secondary: true,
    title: 'Confirm your email address',
    intro: (email) => `You are logged in as ${email}. Before you can upload or manage themes, confirm your email address: open the link we sent you. Check your spam folder if it has not arrived.`,
  },
};

/**
 * Wire up the sign-in block. `page` is where every method returns to,
 * relative to the current page. `error` is a message from a failed return
 * (an expired link, a cancelled login). With `recovery`, the user followed a
 * password reset link and is asked for a new password first.
 */
export function initSignIn({ page, error = null, recovery = false }) {
  const $ = (id) => document.getElementById(id);
  const form = $('signin-form');
  const submit = $('signin-submit');
  let mode = 'signin';

  const message = (text) => {
    $('signin-error').textContent = text || '';
    $('signin-error').hidden = !text;
  };
  const fieldError = (name, text) => {
    $(`signin-${name}-error`).textContent = text || '';
    $(`signin-${name}-error`).hidden = !text;
    $(`signin-${name}`).setAttribute('aria-invalid', String(Boolean(text)));
  };
  const note = (text) => {
    $('signin-note').textContent = text || '';
    $('signin-note').hidden = !text;
  };
  const clearErrors = () => {
    message('');
    note('');
    for (const f of ['email', 'username', 'password']) fieldError(f, '');
  };

  /* ---- modes ---- */
  function setMode(next, { focus = true } = {}) {
    mode = next;
    const m = MODES[mode];
    clearErrors();
    for (const f of ['email', 'username', 'password']) $(`signin-${f}-field`).hidden = !m.fields.includes(f);
    showChoices(m.tab);
    if (m.tab) {
      for (const t of tabs) {
        const on = t.dataset.mode === mode;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
      }
      $('signin-panel').setAttribute('aria-labelledby', `signin-tab-${mode}`);
      for (const label of document.querySelectorAll('[data-provider] [data-label]')) label.textContent = `${m.provider} ${label.dataset.label}`;
      $('signin-or-text').textContent = m.or;
      $('signin-switch-text').textContent = m.switchText;
      $('signin-switch-btn').textContent = m.switchLabel;
    }
    $('signin-heading').hidden = !m.title;
    $('signin-title').textContent = m.title || '';
    $('signin-intro').textContent = typeof m.intro === 'function' ? m.intro(pendingEmail()) : m.intro || '';
    $('signin-pending-actions').hidden = mode !== 'pending';
    submit.classList.toggle('btn-white', !m.secondary);
    submit.classList.toggle('btn-outline', Boolean(m.secondary));
    // "Log in to upload themes…" does not apply once logged in, or while
    // choosing a new password.
    for (const el of document.querySelectorAll('.signin-lead')) el.hidden = mode === 'pending' || mode === 'newpassword';
    $('signin-forgot').hidden = mode !== 'signin';
    $('signin-back').hidden = mode !== 'forgot';
    $('signin-password-label').textContent = mode === 'newpassword' ? 'New password' : 'Password';
    $('signin-password-hint').hidden = !['signup', 'newpassword'].includes(mode);
    $('signin-password').autocomplete = ['signup', 'newpassword'].includes(mode) ? 'new-password' : 'current-password';
    $('signin-email').autocomplete = mode === 'signup' ? 'email' : 'username';
    $('signin-captcha').hidden = !(m.captcha && captcha);
    submit.textContent = m.submit;
    form.hidden = false;
    $('signin-sent').hidden = true;
    if (!focus) return;
    if (m.title) $('signin-title').focus();
    else $(`signin-${m.fields[0]}`).focus();
  }

  /** The tabs, provider buttons and "or" line belong to Log in and Create account only. */
  function showChoices(show) {
    for (const id of ['signin-tabs', 'signin-providers', 'signin-or', 'signin-switch']) $(id).hidden = !show;
    if (show) $('signin-panel').setAttribute('role', 'tabpanel');
    else $('signin-panel').removeAttribute('role');
  }

  function showSent(text) {
    form.hidden = true;
    showChoices(false);
    $('signin-sent-text').textContent = text;
    $('signin-sent').hidden = false;
    $('signin-sent-title').focus();
  }

  /* ---- tabs: click, or arrow keys / Home / End when one has focus ---- */
  const tabs = [...document.querySelectorAll('#signin-tabs [role="tab"]')];
  const openTab = (next, { focusTab = false } = {}) => {
    if (next !== mode) setMode(next, { focus: false });
    if (focusTab) $(`signin-tab-${next}`).focus();
    if (location.hash === '#create-account' && next !== 'signup') history.replaceState(null, '', location.pathname + location.search);
  };
  for (const t of tabs) {
    t.addEventListener('click', () => openTab(t.dataset.mode));
    t.addEventListener('keydown', (e) => {
      const i = tabs.indexOf(t);
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      openTab(tabs[(to + tabs.length) % tabs.length].dataset.mode, { focusTab: true });
    });
  }
  $('signin-switch-btn').addEventListener('click', () => {
    const next = MODES[mode].switchTo;
    setMode(next, { focus: false });
    $(`signin-tab-${next}`).focus();
  });
  /* ---- waiting for email confirmation ---- */
  function enterPending(email) {
    setPendingEmail(email);
    refreshLogin();
    $('signin-password').value = '';
    setMode('pending');
  }
  $('signin-logout').addEventListener('click', () => {
    setPendingEmail(null);
    refreshLogin();
    $('signin-email').value = '';
    setMode('signin');
  });
  // Once confirmed in this browser, the link signs in (in another tab, too).
  // Otherwise, for example after confirming on a phone, log in again here.
  $('signin-confirmed').addEventListener('click', () => {
    if (storedUser()) { location.reload(); return; }
    $('signin-email').value = pendingEmail() || '';
    setMode('signin', { focus: false });
    note('Enter your password to continue.');
    $('signin-password').focus();
  });
  let reloading = false;
  const signedInElsewhere = () => {
    if (reloading || mode !== 'pending' || !storedUser()) return;
    reloading = true; // signing in writes storage more than once
    location.reload();
  };
  window.addEventListener('storage', signedInElsewhere);
  window.addEventListener('focus', signedInElsewhere);
  document.addEventListener('visibilitychange', signedInElsewhere);

  $('signin-forgot').addEventListener('click', () => setMode('forgot'));
  $('signin-back').addEventListener('click', () => setMode('signin'));
  $('signin-sent-back').addEventListener('click', () => setMode('signin'));
  for (const f of ['email', 'username', 'password']) $(`signin-${f}`).addEventListener('input', () => fieldError(f, ''));

  $('signin-password-toggle').addEventListener('click', () => {
    const input = $('signin-password');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    $('signin-password-toggle').textContent = show ? 'Hide' : 'Show';
    $('signin-password-toggle').setAttribute('aria-pressed', String(show));
    $('signin-password-toggle').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });

  /* ---- GitHub and Google ---- */
  for (const btn of document.querySelectorAll('[data-provider]')) {
    btn.addEventListener('click', async () => {
      const provider = btn.dataset.provider;
      const label = btn.querySelector('span');
      const original = label.textContent;
      btn.disabled = true;
      label.textContent = `Opening ${PROVIDER_NAMES[provider]}…`;
      try {
        await signInWith(provider, page);
      } catch {
        btn.disabled = false;
        label.textContent = original;
        message(`Could not start ${PROVIDER_NAMES[provider]} sign-in. Please try again.`);
      }
    });
  }

  /* ---- CAPTCHA ---- */
  let captcha = null; // { token, error, reset() } when a site key is set
  if (SITE_KEY) {
    captcha = { token: null, error: null, reset() {} };
    loadTurnstile().then((turnstile) => {
      const id = turnstile.render($('signin-captcha'), {
        sitekey: SITE_KEY,
        action: 'email-sign-in',
        theme: colorMode(),
        size: 'flexible',
        callback: (token) => { captcha.token = token; captcha.error = null; },
        'expired-callback': () => { captcha.token = null; },
        'error-callback': (code) => { captcha.token = null; captcha.error = String(code || 'unknown'); },
      });
      captcha.reset = () => { captcha.token = null; captcha.error = null; turnstile.reset(id); };
    }).catch(() => { captcha.error = 'load'; });
  }

  /** The CAPTCHA token, or null after showing why there is none. */
  function captchaToken() {
    if (!captcha) return undefined;
    if (captcha.token) return captcha.token;
    if (captcha.error === 'load') message('The spam check could not load. Check your connection or ad blocker, then reload the page.');
    else if (captcha.error) message(`The spam check could not run (Cloudflare error ${captcha.error}). Reload the page and try again, or use GitHub or Google.`);
    else message('Complete the check above the button first.');
    return null;
  }

  /* ---- validation ---- */
  function checkFields() {
    const m = MODES[mode];
    const values = {
      email: $('signin-email').value.trim(),
      username: $('signin-username').value.trim(),
      password: $('signin-password').value,
    };
    let first = null;
    const fail = (f, text) => { fieldError(f, text); first ??= f; };
    if (m.fields.includes('email') && !EMAIL_RE.test(values.email)) fail('email', 'Enter a valid email address.');
    if (m.fields.includes('username')) {
      const v = validateDisplayName(values.username);
      if (!v.ok) fail('username', v.error);
      values.username = v.name;
    }
    if (m.fields.includes('password')) {
      if (!values.password) fail('password', 'Enter your password.');
      else if (mode !== 'signin' && values.password.length < PASSWORD_MIN) fail('password', `Use at least ${PASSWORD_MIN} characters.`);
      else if (values.password.length > PASSWORD_MAX) fail('password', `Use at most ${PASSWORD_MAX} characters.`);
    }
    if (first) { $(`signin-${first}`).focus(); return null; }
    return values;
  }

  /* ---- submit ---- */
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors();
    const values = checkFields();
    if (!values) return;
    const m = MODES[mode];
    const token = m.captcha ? captchaToken() : undefined;
    if (token === null) return;

    submit.disabled = true;
    submit.textContent = m.busy;
    let done = false;
    try {
      if (mode === 'signin') {
        await signInWithPassword({ email: values.email, password: values.password, captchaToken: token });
        done = true;
        location.reload();
      } else if (mode === 'signup') {
        if (!(await isUsernameAvailable(values.username).catch(() => true))) {
          fieldError('username', 'That username is taken. Choose another.');
          $('signin-username').focus();
          return;
        }
        const result = await signUpWithEmail({ email: values.email, password: values.password, username: values.username, page, captchaToken: token });
        if (result === 'signed-in') { done = true; location.reload(); return; }
        if (result === 'exists') {
          $('signin-password').value = '';
          setMode('signin', { focus: false });
          message('There is already an account with this email address. Log in instead. If it has no password yet (for example, you used GitHub or Google), choose “Forgot password?” to set one.');
          $('signin-password').focus();
          return;
        }
        enterPending(values.email);
      } else if (mode === 'forgot') {
        await sendPasswordReset({ email: values.email, page, captchaToken: token });
        showSent(`If there is an account for ${values.email}, we sent it a link to set a new password.`);
      } else if (mode === 'pending') {
        const email = pendingEmail();
        await resendConfirmation({ email, page, captchaToken: token });
        note(`We sent a new link to ${email}. It can take a few minutes to arrive.`);
      } else if (mode === 'newpassword') {
        await updatePassword(values.password);
        done = true;
        location.reload();
      }
    } catch (err) {
      handleError(err);
    } finally {
      if (!done) {
        submit.disabled = false;
        submit.textContent = MODES[mode].submit; // the mode may have changed (to pending)
      }
      if (m.captcha && captcha) captcha.reset(); // tokens work once
    }
  });

  function handleError(err) {
    const code = String((err && err.code) || '');
    const msg = String((err && err.message) || '');
    if (code === 'invalid_credentials' || /invalid login credentials/i.test(msg)) {
      fieldError('password', 'Wrong email or password. No password yet? Use “Forgot password?” to set one.');
      $('signin-password').focus();
    } else if (code === 'email_not_confirmed' || /email not confirmed/i.test(msg)) {
      // Supabase checks the password first, so this means it was right.
      enterPending($('signin-email').value.trim());
    } else if (code === 'user_already_exists' || /already registered/i.test(msg)) {
      message('There is already an account with this email. Log in instead, or reset your password.');
    } else if (code === 'weak_password' || /password/i.test(msg) && /(characters|weak|should)/i.test(msg)) {
      fieldError('password', msg || 'Choose a stronger password.');
      $('signin-password').focus();
    } else if (code === 'same_password') {
      fieldError('password', 'Choose a different password from your current one.');
    } else if (/captcha/i.test(msg)) {
      message(LOCAL_HOSTS.includes(location.hostname)
        ? 'Supabase rejected the local test check: its CAPTCHA protection is on. Turn it off in Supabase (Authentication, Attack Protection) to test email sign-in locally.'
        : 'The spam check failed or expired. Complete it again, then retry.');
    } else if ((err && err.status === 429) || /rate limit|only request this after/i.test(msg)) {
      message('Too many attempts. Wait a minute, then try again.');
    } else if (code === 'signup_disabled' || /signups not allowed/i.test(msg)) {
      message('Creating accounts with email is turned off right now. Use GitHub or Google instead.');
    } else {
      message('Something went wrong. Please try again.');
    }
  }

  /* ---- start ---- */
  if (recovery) {
    setMode('newpassword', { focus: true });
  } else if (pendingEmail()) {
    setMode('pending', { focus: false });
  } else {
    setMode(location.hash === '#create-account' ? 'signup' : 'signin', { focus: false });
  }
  message(error);
}

let turnstilePromise = null;
function loadTurnstile() {
  turnstilePromise ??= new Promise((resolve, reject) => {
    if (window.turnstile) { resolve(window.turnstile); return; }
    const s = document.createElement('script');
    s.src = TURNSTILE_SRC;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile missing')));
    s.onerror = () => reject(new Error('Turnstile failed to load'));
    document.head.appendChild(s);
  });
  return turnstilePromise;
}
