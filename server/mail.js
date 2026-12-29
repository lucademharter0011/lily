'use strict';

// Verschickt E-Mails über Brevo (Frankreich): Vertragsbestätigung nach dem Kauf und
// Eingangsbestätigung bei Widerruf und Kündigung. Beides schreibt das Gesetz vor.

const API = 'https://api.brevo.com/v3/smtp/email';

/** null, wenn Schlüssel oder Absender fehlen. Der Absender muss bei Brevo bestätigt sein. */
function openMail(env, { fetch: call = fetch } = {}) {
  const key = (env.BREVO_API_KEY || '').trim();
  const from = (env.CONTACT_EMAIL || '').trim();
  if (!key || !from) return null;
  const contact = { name: 'lily', email: from };
  return {
    operator: from,
    async send({ to, subject, html, replyTo }) {
      const res = await call(API, {
        method: 'POST',
        headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: contact, to: [{ email: to }], replyTo: replyTo ? { email: replyTo } : contact, subject, htmlContent: html }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`E-Mail: HTTP ${res.status}`);
    },
  };
}

module.exports = { openMail };
