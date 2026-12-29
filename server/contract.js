'use strict';

// Widerrufen und Kündigen ohne Anmeldung (§ 356a und § 312k BGB) und die Bestätigung nach
// dem Kauf. Die Erklärungen gehen per E-Mail an den Betreiber, der sie bei Stripe ausführt:
// Ohne Anmeldung wissen wir nicht sicher, wer da schreibt, deshalb passiert nichts von selbst.

const express = require('express');
const { esc, layout, legalText } = require('./pages');

const HOUR = 60 * 60 * 1000;
const MAX_PER_EMAIL = 3; // je Stunde, damit niemand fremde Postfächer füllt
const MAX_PER_HOUR = 60;
const PRODUCT = 'Abo „lily unbegrenzt“, 4,99 € im Monat';
const EMAIL = /^[^\s@<>"'(),;:\\]+@[^\s@<>"'(),;:\\]+\.[^\s@<>"'(),;:\\]{2,}$/;

// Links fliegen raus, sonst ließe sich über das Formular Werbung an Fremde schicken.
const clean = (value, max) => (typeof value === 'string' ? value : '')
  .replace(/[\p{Cc}\s]+/gu, ' ').replace(/(https?:\/\/|www\.)\S*/gi, '').trim().slice(0, max);
const time = (ms) => `${new Date(ms).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'long', timeStyle: 'medium' })} Uhr`;
const day = (iso) => iso.split('-').reverse().join('.');
const rows = (list) => `<table>${list.map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td>${esc(v)}</td></tr>`).join('')}</table>`;

const FORMS = {
  widerrufen: {
    title: 'Vertrag widerrufen',
    button: 'Widerruf bestätigen',
    intro: 'Hier widerrufst du dein Abo. Das geht bis 14 Tage nach dem Abschluss, ohne Grund. Du bekommst dein Geld vollständig zurück. Alles dazu steht in der <a href="/widerruf">Widerrufsbelehrung</a>.',
    fields: () => '',
    read: () => ({ list: [['Erklärung', 'Hiermit widerrufe ich den Vertrag.']] }),
    done: 'Dein Widerruf ist eingegangen',
    next: () => 'Ist er rechtzeitig gekommen, beenden wir das Abo und zahlen dir das Geld spätestens in 14 Tagen auf dem Weg zurück, auf dem du bezahlt hast.',
  },
  kuendigen: {
    title: 'Verträge hier kündigen',
    button: 'Jetzt kündigen',
    intro: 'Hier kündigst du dein Abo. Bist du angemeldet, geht es noch schneller in lily unter „Profil“ mit „Abo verwalten oder kündigen“.',
    fields: (v) => `
      <fieldset><legend>Art der Kündigung</legend>
        <label class="choice"><input type="radio" name="kind" value="normal" ${v.kind === 'wichtig' ? '' : 'checked'}> Ordentliche Kündigung</label>
        <label class="choice"><input type="radio" name="kind" value="wichtig" ${v.kind === 'wichtig' ? 'checked' : ''}> Außerordentliche Kündigung aus wichtigem Grund</label>
      </fieldset>
      <label>Grund (nur bei außerordentlicher Kündigung nötig)<textarea name="reason" rows="3" maxlength="500">${esc(v.reason)}</textarea></label>
      <label>Kündigen zum (leer lassen für den nächstmöglichen Zeitpunkt)<input type="date" name="date" value="${esc(v.date)}"></label>`,
    read(body) {
      const special = body.kind === 'wichtig';
      const reason = clean(body.reason, 500);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : '';
      if (special && !reason) return { error: 'Bitte schreib kurz, was der wichtige Grund ist.' };
      return {
        special,
        date,
        list: [
          ['Erklärung', 'Hiermit kündige ich den Vertrag.'],
          ['Art der Kündigung', special ? 'außerordentlich, aus wichtigem Grund' : 'ordentlich'],
          ...(reason ? [['Grund', reason]] : []),
          ['Kündigen zum', date ? day(date) : 'nächstmöglichen Zeitpunkt'],
        ],
      };
    },
    done: 'Deine Kündigung ist eingegangen',
    next: ({ special, date }) => (special
      ? 'Der Vertrag endet mit dem Zugang dieser Kündigung, wenn ein wichtiger Grund vorliegt, sonst mit dem Monat, den du schon bezahlt hast.'
      : `Der Vertrag endet mit dem Monat, den du ${date ? `am ${day(date)}` : 'jetzt'} schon bezahlt hast. Danach wird nichts mehr abgebucht.`),
  },
};

function contractForms(env, { mail, now = Date.now } = {}) {
  const router = express.Router();
  const contact = esc(mail.operator);
  let recent = []; // { at, email }

  const page = (slug, v = {}, error = '') => {
    const f = FORMS[slug];
    return layout(f.title, `
      <h1>${f.title}</h1>
      <p>${f.intro}</p>
      ${error ? `<p role="alert"><mark>${esc(error)}</mark></p>` : ''}
      <form class="contract" method="post" action="/${slug}">
        <label>Dein Vor- und Nachname<input name="name" required maxlength="80" autocomplete="name" value="${esc(v.name)}"></label>
        <label>E-Mail-Adresse, die du beim Bezahlen angegeben hast<input type="email" name="email" required maxlength="120" autocomplete="email" value="${esc(v.email)}"></label>
        <p class="quiet">Daran finden wir deinen Vertrag, und dorthin geht die Bestätigung.</p>
        <p>Vertrag: <b>${PRODUCT}</b></p>
        ${f.fields(v)}
        <button class="main">${f.button}</button>
      </form>
      <p class="quiet">Klappt es hier nicht, schreib einfach an <a href="mailto:${contact}">${contact}</a>. Wie wir mit den Angaben umgehen, steht im <a href="/datenschutz">Datenschutz</a>.</p>`, { abo: true });
  };

  function tooMany(email) {
    const at = now();
    recent = recent.filter((r) => at - r.at < HOUR);
    if (recent.length >= MAX_PER_HOUR || recent.filter((r) => r.email === email).length >= MAX_PER_EMAIL) return true;
    recent.push({ at, email });
    return false;
  }

  for (const [slug, f] of Object.entries(FORMS)) {
    router.get(`/${slug}`, (req, res) => res.send(page(slug)));
    router.post(`/${slug}`, express.urlencoded({ extended: false, limit: '10kb' }), async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const body = req.body || {};
      const name = clean(body.name, 80);
      const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
      const again = (error, status = 400) => res.status(status).send(page(slug, { ...body, name, email }, error));
      if (!name) return again('Bitte gib deinen Namen an.');
      if (!EMAIL.test(email)) return again('Bitte prüf deine E-Mail-Adresse.');
      const details = f.read(body);
      if (details.error) return again(details.error);
      if (tooMany(email)) return again(`Gerade kamen zu viele Anfragen. Schreib uns bitte direkt an ${mail.operator}.`, 429);

      const received = time(now());
      const table = rows([...details.list, ['Vertrag', PRODUCT], ['Name', name], ['E-Mail', email], ['Eingegangen am', received], ['Abgegeben über', `die Schaltfläche „${f.button}“`]]);
      try {
        await mail.send({ to: mail.operator, replyTo: email, subject: `lily: ${f.title}`, html: `<p>Bitte bei Stripe ausführen. Such dort nach der E-Mail-Adresse.</p>${table}` });
      } catch (err) {
        console.error('[Vertrag]', err.message);
        return again(`Das konnten wir gerade nicht annehmen. Schreib uns bitte direkt an ${mail.operator}.`, 502);
      }
      const answer = `<p>${f.next(details)}</p>${table}`;
      let sent = true;
      try {
        await mail.send({ to: email, subject: `lily: ${f.done}`, html: `<p>Hallo ${esc(name)},</p><p>${f.done}.</p>${answer}<p>Warst du das nicht? Dann antworte einfach auf diese E-Mail.</p>` });
      } catch (err) {
        console.error('[Vertrag] Bestätigung:', err.message);
        sent = false;
      }
      return res.send(layout(f.title, `<h1>${f.done}</h1>${answer}
        <p>${sent ? `Eine Bestätigung ist unterwegs an ${esc(email)}.` : `<mark>Die Bestätigung an ${esc(email)} konnten wir nicht verschicken.</mark> Speichere oder drucke bitte diese Seite.`}</p>`, { abo: true }));
    });
  }
  return router;
}

/** Nach dem Kauf: Vertragsdaten, AGB und Widerrufsbelehrung zum Aufheben */
function confirmPurchase(env, { mail, url }) {
  const text = (slug) => legalText(slug, env, { billing: true }).replace(/href="\//g, `href="${url}/`);
  return ({ email, created }) => mail.send({
    to: email,
    subject: 'Dein Abo bei lily',
    html: `<p>Hallo,</p><p>danke für deine Bestellung! Du swipst jetzt ohne Limit. Bitte heb diese E-Mail auf.</p>
      ${rows([['Vertrag', PRODUCT], ['Abgeschlossen am', time(created)], ['Laufzeit', 'ein Monat, verlängert sich jeweils um einen Monat'], ['Kündigen', 'jederzeit zum Ende des bezahlten Monats, in lily unter „Profil“ oder über den Link unten']])}
      <p><a href="${url}/kuendigen">Verträge hier kündigen</a> · <a href="${url}/widerrufen">Vertrag widerrufen</a></p>
      <hr>${text('widerruf')}<hr>${text('agb')}`,
  });
}

module.exports = { contractForms, confirmPurchase };
