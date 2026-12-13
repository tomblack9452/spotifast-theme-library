// Emails to uploaders when a reviewer decides on their theme or update.
// Plain JavaScript with no imports, so the tests run it in Node. Sending is
// done by the store (store.js), through Resend when RESEND_API_KEY is set.

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** Actions that send an email, and what the email says. */
const MESSAGES = {
  approve: {
    subject: (n) => `“${n}” is now in the library`,
    lead: (n) => `Good news: your theme “${n}” was approved and is now in the Spotifast Themes library.`,
    link: 'theme',
    linkText: 'See it in the library',
  },
  reject: {
    subject: (n) => `“${n}” was not approved`,
    lead: (n) => `Your theme “${n}” was reviewed and was not approved this time.`,
    link: 'uploads',
    linkText: 'Open your uploads',
    after: 'You can fix it and send it again from your uploads.',
  },
  unpublish: {
    subject: (n) => `“${n}” was taken out of the library`,
    lead: (n) => `Your theme “${n}” was taken out of the Spotifast Themes library by a reviewer.`,
    link: 'uploads',
    linkText: 'Open your uploads',
    after: 'You can change it and send it for review again from your uploads.',
  },
  approve_update: {
    subject: (n) => `Your update to “${n}” is live`,
    lead: (n) => `Your update to “${n}” was approved. The library now shows the new version, with its likes and downloads kept.`,
    link: 'theme',
    linkText: 'See it in the library',
  },
  reject_update: {
    subject: (n) => `Your update to “${n}” was not approved`,
    lead: (n) => `Your update to “${n}” was reviewed and was not approved. The version already in the library stays as it is.`,
    link: 'uploads',
    linkText: 'Open your uploads',
    after: 'You can send another update from your uploads.',
  },
};

/** The email kind for a manage-theme action, or null when none is sent. */
export function emailKind(action, previousStatus) {
  if (action === 'reject' && previousStatus === 'approved') return 'unpublish';
  return MESSAGES[action] ? action : null;
}

/**
 * Subject, plain text and HTML for one review email. `siteUrl` has no
 * trailing slash; with none, the email has no links.
 */
export function reviewEmail({ kind, name, slug, note, username, siteUrl = '' }) {
  const m = MESSAGES[kind];
  if (!m) throw new Error(`Unknown email kind ${kind}`);
  const link = !siteUrl ? '' : m.link === 'theme'
    ? `${siteUrl}/theme.html?theme=${encodeURIComponent(slug)}`
    : `${siteUrl}/profile.html#uploads`;
  const settings = siteUrl ? `${siteUrl}/profile.html` : '';
  const hello = username ? `Hi @${username},` : 'Hi,';
  const cleanNote = note ? String(note).trim() : '';

  const text = [
    hello,
    '',
    m.lead(name),
    ...(cleanNote ? ['', 'Note from the reviewer:', cleanNote] : []),
    ...(m.after ? ['', m.after] : []),
    ...(link ? ['', `${m.linkText}: ${link}`] : []),
    '',
    '—',
    'Spotifast Themes',
    settings
      ? `You get this because you uploaded this theme. To stop these emails, untick "Email me about reviews" on your profile: ${settings}`
      : 'You get this because you uploaded this theme. To stop these emails, untick "Email me about reviews" on your profile.',
  ].join('\n');

  const p = (s) => `<p style="margin:0 0 16px">${s}</p>`;
  const html = [
    '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:22px;color:#111;max-width:520px">',
    p(escapeHtml(hello)),
    p(escapeHtml(m.lead(name))),
    cleanNote
      ? `<p style="margin:0 0 6px;font-weight:600">Note from the reviewer</p><blockquote style="margin:0 0 16px;padding:8px 12px;border-left:3px solid #ccc;color:#333;white-space:pre-wrap">${escapeHtml(cleanNote)}</blockquote>`
      : '',
    m.after ? p(escapeHtml(m.after)) : '',
    link
      ? `<p style="margin:0 0 24px"><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#111;color:#fff;text-decoration:none">${escapeHtml(m.linkText)}</a></p>`
      : '',
    '<p style="margin:0;font-size:12px;line-height:18px;color:#777">Spotifast Themes. You get this because you uploaded this theme. ',
    settings
      ? `To stop these emails, untick “Email me about reviews” on <a href="${escapeHtml(settings)}" style="color:#777">your profile</a>.</p>`
      : 'To stop these emails, untick “Email me about reviews” on your profile.</p>',
    '</div>',
  ].join('');

  return { subject: m.subject(name), text, html };
}
