'use strict';

// Anmelden per E-Mail: lily schickt einen Code mit 6 Ziffern. Adresse und Code liegen nur im
// Arbeitsspeicher, bis der Code benutzt oder abgelaufen ist.

const crypto = require('crypto');
const { hash } = require('./moderation');

const EMAIL = /^[^\s@<>"'(),;:\\]+@[^\s@<>"'(),;:\\]+\.[^\s@<>"'(),;:\\]{2,}$/;
const HOUR = 60 * 60 * 1000;
const LIFE_MS = 10 * 60 * 1000; // steht auch in der E-Mail
const MAX_TRIES = 5; // je Code
const MAX_PER_EMAIL = 4; // je Stunde, damit niemand fremde Postfächer füllt
const MAX_PER_DAY = 200; // Brevo verschickt kostenlos 300 am Tag, der Rest ist für Verträge und Widerrufe

const cleanEmail = (value) => {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 120 && EMAIL.test(email) ? email : null;
};

// Betreff, Anrede, Satz vor dem Code, danach, falls es jemand anderes war
const TEXTS = {
  de: ['Dein Code für lily', 'Hallo,', 'dein Code für lily:', 'Er gilt 10 Minuten. Gib ihn nur in lily ein und sag ihn niemandem.', 'Wolltest du dich nicht anmelden? Dann lösch diese E-Mail einfach.'],
  en: ['Your lily code', 'Hi,', 'your code for lily:', 'It is valid for 10 minutes. Only enter it in lily and never share it with anyone.', 'Didn’t try to sign in? Then just delete this email.'],
  es: ['Tu código de lily', 'Hola:', 'este es tu código para lily:', 'Es válido durante 10 minutos. Introdúcelo solo en lily y no se lo digas a nadie.', '¿No intentabas iniciar sesión? Entonces borra este correo.'],
  ru: ['Твой код для lily', 'Привет!', 'Твой код для lily:', 'Он действует 10 минут. Вводи его только в lily и никому не сообщай.', 'Это был не твой запрос? Тогда просто удали это письмо.'],
};
const letter = (lang, code) => {
  const [subject, hello, before, after, other] = Object.hasOwn(TEXTS, lang) ? TEXTS[lang] : TEXTS.de;
  return { subject, html: `<p>${hello}</p><p>${before}</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p>\n<p>${after}</p><p>${other}</p>` };
};

class MailCodes {
  constructor(mail, { now = Date.now } = {}) {
    this.mail = mail;
    this.now = now;
    this.open = new Map(); // ID -> { email, code, tries, until }
    this.sent = []; // { at, to } der letzten 24 Stunden, to ist nur ein Prüfwert
  }

  tooMany(to) {
    const now = this.now();
    this.sent = this.sent.filter((s) => now - s.at < 24 * HOUR);
    return this.sent.length >= MAX_PER_DAY || this.sent.filter((s) => s.to === to && now - s.at < HOUR).length >= MAX_PER_EMAIL;
  }

  /** Verschickt einen Code. { id } oder { reason }. Nur wer die ID hat, kann den Code einlösen. */
  async send(value, lang) {
    const email = cleanEmail(value);
    if (!email) return { reason: 'email' };
    const to = hash(`lily-mail:${email}`);
    if (this.tooMany(to)) return { reason: 'too-many' };
    const now = this.now();
    this.sent.push({ at: now, to });
    for (const [id, entry] of this.open) if (entry.until <= now) this.open.delete(id);
    const code = String(crypto.randomInt(1_000_000)).padStart(6, '0');
    // Der Code steht nicht im Betreff, sonst zeigt ihn der Sperrbildschirm.
    await this.mail.send({ to: email, ...letter(lang, code) });
    const id = crypto.randomBytes(32).toString('base64url');
    this.open.set(id, { email, code, tries: 0, until: this.now() + LIFE_MS });
    return { id };
  }

  /** { provider, id } wie beim Ausweis von Firebase, oder { reason } */
  check(id, code) {
    const entry = typeof id === 'string' ? this.open.get(id) : null;
    if (!entry || entry.until <= this.now() || entry.tries >= MAX_TRIES) {
      this.open.delete(id);
      return { reason: 'expired' };
    }
    entry.tries++;
    if (code !== entry.code) return { reason: 'code' };
    this.open.delete(id);
    return { provider: 'email', id: entry.email };
  }
}

module.exports = { MailCodes };
