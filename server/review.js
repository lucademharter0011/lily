'use strict';

// Zugang für die Prüfer von Google Play: Sie legen keine eigenen Konten an und können keine
// SMS empfangen. Zwei feste Zugänge, weil ein Gespräch zwei Personen braucht. Es gibt sie nur,
// solange bei Render Passwörter dafür eingetragen sind (README.md, „Anmeldung“).

const crypto = require('crypto');

const MIN_PASSWORD = 12;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_WRONG = 100; // falsche Versuche von allen zusammen in dieser Zeit

const digest = (text) => crypto.createHash('sha256').update(text).digest();

class ReviewLogins {
  constructor(passwords, { now = Date.now } = {}) {
    this.now = now;
    this.passwords = passwords; // Benutzername -> Prüfwert des Passworts
    this.wrong = [];
  }

  /** { provider, id, phone } für accounts.js oder { reason } */
  check(name, password) {
    const now = this.now();
    this.wrong = this.wrong.filter((at) => at > now - WINDOW_MS);
    if (this.wrong.length >= MAX_WRONG) return { reason: 'wait' };
    const user = typeof name === 'string' ? name.trim().toLowerCase() : '';
    const given = digest(typeof password === 'string' ? password.trim() : '');
    const right = this.passwords.get(user);
    if (!right || !crypto.timingSafeEqual(given, right)) {
      this.wrong.push(now);
      return { reason: 'review' };
    }
    // Keine echte Adresse oder Nummer sieht so aus, das Konto kann also niemand anderem gehören.
    return { provider: 'email', id: `pruefer:${user}`, phone: `pruefer:${user}` };
  }
}

function openReview(env, options) {
  const passwords = new Map();
  for (const n of [1, 2]) {
    const password = (env[`REVIEW_PASSWORD_${n}`] || '').trim();
    if (password.length >= MIN_PASSWORD) passwords.set(`reviewer${n}`, digest(password));
    else if (password) console.warn(`[Prüfer] REVIEW_PASSWORD_${n} braucht mindestens ${MIN_PASSWORD} Zeichen und gilt deshalb nicht.`);
  }
  return passwords.size ? new ReviewLogins(passwords, options) : null;
}

module.exports = { openReview };
