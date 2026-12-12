// The sign-in choices (src/partials/signin.html): GitHub, Google, or a link
// and code sent by email. The email option is protected by a Cloudflare
// Turnstile CAPTCHA when a site key is configured; Supabase checks the token.

import { TURNSTILE_SITE_KEY } from './config.js';
import { sendEmailSignIn, signInWith, verifyEmailCode } from './backend.js';

const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROVIDER_NAMES = { github: 'GitHub', google: 'Google' };

// Real site keys only work on the hostnames registered for the widget, so on
// your own machine the page uses Cloudflare's testing key, which always
// passes. (Supabase rejects its tokens once CAPTCHA protection is on, so test
// email sign-in locally with the CAPTCHA off.)
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const TEST_SITE_KEY = '1x00000000000000000000AA';
const SITE_KEY = TURNSTILE_SITE_KEY && (LOCAL_HOSTS.includes(location.hostname) ? TEST_SITE_KEY : TURNSTILE_SITE_KEY);

/**
 * Wire up the sign-in block. `page` is where every method returns to,
 * relative to the current page. `error` is a message from a failed return
 * (an expired link, a cancelled login), shown above the choices.
 */
export function initSignIn({ page, error = null }) {
  const $ = (id) => document.getElementById(id);
  const showError = (text) => {
    $('signin-error').textContent = text || '';
    $('signin-error').hidden = !text;
  };
  const fieldError = (id, text) => {
    $(`${id}-error`).textContent = text || '';
    $(`${id}-error`).hidden = !text;
    $(id).setAttribute('aria-invalid', String(Boolean(text)));
  };
  showError(error);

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
        showError(`Could not start ${PROVIDER_NAMES[provider]} sign-in. Please try again.`);
      }
    });
  }

  /* ---- email: CAPTCHA ---- */
  let captcha = null; // { token, reset() } once the widget is up
  if (SITE_KEY) {
    captcha = { token: null, error: null, reset() {} };
    loadTurnstile().then((turnstile) => {
      const box = $('signin-captcha');
      box.hidden = false;
      const id = turnstile.render(box, {
        sitekey: SITE_KEY,
        action: 'email-sign-in',
        theme: 'dark',
        size: 'flexible',
        callback: (token) => { captcha.token = token; captcha.error = null; },
        'expired-callback': () => { captcha.token = null; },
        'error-callback': (code) => { captcha.token = null; captcha.error = String(code || 'unknown'); },
      });
      captcha.reset = () => { captcha.token = null; captcha.error = null; turnstile.reset(id); };
    }).catch(() => {
      captcha.failed = true;
    });
  }

  /* ---- email: send link ---- */
  let sentTo = '';
  const emailForm = $('signin-email-form');
  const codeForm = $('signin-code-form');
  const emailBtn = $('signin-email-submit');
  $('signin-email').addEventListener('input', () => fieldError('signin-email', ''));

  emailForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showError('');
    const email = $('signin-email').value.trim();
    if (!EMAIL_RE.test(email)) { fieldError('signin-email', 'Enter a valid email address.'); $('signin-email').focus(); return; }
    if (captcha && captcha.failed) { showError('The spam check could not load. Check your connection or ad blocker, then reload the page.'); return; }
    if (captcha && !captcha.token && captcha.error) {
      showError(`The spam check could not run (Cloudflare error ${captcha.error}). Reload the page and try again, or use GitHub or Google.`);
      return;
    }
    if (captcha && !captcha.token) { showError('Complete the check above the button first.'); return; }

    emailBtn.disabled = true;
    emailBtn.textContent = 'Sending…';
    try {
      await sendEmailSignIn(email, page, captcha && captcha.token);
      sentTo = email;
      emailForm.hidden = true;
      $('signin-providers').hidden = true;
      $('signin-or').hidden = true;
      codeForm.hidden = false;
      $('signin-sent').textContent = `We sent a sign-in link to ${email}. Open it on this device, or enter the code from the email here.`;
      $('signin-code').focus();
    } catch (err) {
      showError(sendErrorMessage(err));
    } finally {
      emailBtn.disabled = false;
      emailBtn.textContent = 'Email me a sign-in link';
      if (captcha) captcha.reset(); // tokens work once
    }
  });

  /* ---- email: enter code ---- */
  $('signin-code').addEventListener('input', () => fieldError('signin-code', ''));
  codeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = $('signin-code').value.replace(/\s+/g, '');
    if (!/^\d{6,10}$/.test(code)) { fieldError('signin-code', 'Enter the code from the email: digits only.'); $('signin-code').focus(); return; }
    const btn = $('signin-code-submit');
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    try {
      await verifyEmailCode(sentTo, code);
      location.reload();
    } catch {
      btn.disabled = false;
      btn.textContent = 'Sign in';
      fieldError('signin-code', 'That code is wrong or has expired. Check the email, or request a new one.');
      $('signin-code').focus();
    }
  });

  $('signin-restart').addEventListener('click', () => {
    codeForm.hidden = true;
    $('signin-code').value = '';
    fieldError('signin-code', '');
    emailForm.hidden = false;
    $('signin-providers').hidden = false;
    $('signin-or').hidden = false;
    $('signin-email').focus();
  });
}

function sendErrorMessage(err) {
  const msg = String((err && err.message) || '');
  if (err && err.status === 429) return 'Too many sign-in emails. Wait a minute, then try again.';
  if (/captcha/i.test(msg) && LOCAL_HOSTS.includes(location.hostname)) {
    return 'Supabase rejected the local test check: its CAPTCHA protection is on. Turn it off in Supabase (Authentication, Attack Protection) to test email sign-in locally.';
  }
  if (/captcha/i.test(msg)) return 'The spam check failed or expired. Complete it again, then retry.';
  if (/only request this after|rate limit/i.test(msg)) return 'Please wait a minute before requesting another email.';
  if (/signups not allowed|disabled/i.test(msg)) return 'Email sign-in is not available right now. Use GitHub or Google instead.';
  return 'Could not send the email. Check the address and try again.';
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
