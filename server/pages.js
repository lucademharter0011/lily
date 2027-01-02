'use strict';

// Rechtsseiten (Datenschutz, Regeln, Kinderschutz, Impressum und fürs Abo AGB und Widerruf) und die Seite, auf der
// der Betreiber Meldungen bearbeitet.
//
// Name, Anschrift und E-Mail stehen nicht im Code, weil das Repo öffentlich ist. Sie
// kommen aus OPERATOR_NAME, OPERATOR_ADDRESS (Zeilen mit | trennen) und CONTACT_EMAIL.

const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const path = require('path');

const PAGES = {
  datenschutz: 'Datenschutz',
  regeln: 'Regeln',
  kinderschutz: 'Kinderschutz',
  impressum: 'Impressum',
};
// Nur, wenn es das Abo gibt
const ABO_PAGES = { agb: 'AGB', widerruf: 'Widerrufsbelehrung' };
// Diese Beschriftungen schreibt das Gesetz vor (§ 356a und § 312k BGB).
const ABO_LINKS = { ...ABO_PAGES, widerrufen: 'Vertrag widerrufen', kuendigen: 'Verträge hier kündigen' };
// Übersetzt sind nur diese vier. Alles zum Abo bleibt deutsch, weil der Vertrag auf Deutsch ist.
const LANGUAGES = { de: 'Deutsch', en: 'English', es: 'Español', ru: 'Русский' };
const TITLES = {
  de: PAGES,
  en: { datenschutz: 'Privacy', regeln: 'Rules', kinderschutz: 'Child safety', impressum: 'Legal notice' },
  es: { datenschutz: 'Privacidad', regeln: 'Normas', kinderschutz: 'Protección de menores', impressum: 'Aviso legal' },
  ru: { datenschutz: 'Конфиденциальность', regeln: 'Правила', kinderschutz: 'Защита детей', impressum: 'Выходные данные' },
};
const MISSING = { de: 'noch nicht eingetragen', en: 'not filled in yet', es: 'aún sin rellenar', ru: 'пока не указано' };
const MIN_PASSWORD = 12;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const lines = (value) => esc(value).replace(/\r?\n|\|/g, '<br>');

function layout(title, body, { nav = true, abo = false, lang = 'de', slug = '' } = {}) {
  const suffix = lang === 'de' ? '' : `?lang=${lang}`;
  const links = [
    ...Object.entries(TITLES[lang]).map(([page, name]) => `<a href="/${page}${suffix}">${name}</a>`),
    ...Object.entries(abo ? ABO_LINKS : {}).map(([page, name]) => `<a href="/${page}">${name}</a>`),
  ].join('');
  const languages = slug ? `<nav class="languages">${Object.entries(LANGUAGES).map(([id, name]) => (
    id === lang ? `<b>${name}</b>` : `<a href="/${slug}?lang=${id}" lang="${id}">${name}</a>`)).join('')}</nav>` : '';
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)} – lily</title>
  <link rel="stylesheet" href="/css/pages.css">
</head>
<body>
  <main>
    <a class="logo" href="/">lily</a>
    ${languages}
    ${body}
  </main>
  ${nav ? `<footer>${links}</footer>` : ''}
</body>
</html>`;
}

function legalText(slug, env, { billing = false, apple = false, mail = false, lang = 'de' } = {}) {
  const missing = `<mark>${MISSING[lang]}</mark>`;
  const email = (env.CONTACT_EMAIL || '').trim();
  const values = {
    NAME: env.OPERATOR_NAME ? esc(env.OPERATOR_NAME) : missing,
    ANSCHRIFT: env.OPERATOR_ADDRESS ? lines(env.OPERATOR_ADDRESS) : missing,
    TELEFON: env.OPERATOR_PHONE ? `<br>Telefon: ${esc(env.OPERATOR_PHONE)}` : '',
    EMAIL: email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : missing,
  };
  return fs.readFileSync(path.join(__dirname, 'pages', lang === 'de' ? '' : lang, `${slug}.html`), 'utf8')
    .replace(/<!--abo-->([\s\S]*?)<!--\/abo-->/g, billing ? '$1' : '') // nur, wenn es das Abo gibt
    .replace(/<!--apple-->([\s\S]*?)<!--\/apple-->/g, apple ? '$1' : '') // nur, wenn man sich so anmelden kann
    .replace(/<!--mail-->([\s\S]*?)<!--\/mail-->/g, mail ? '$1' : '')
    .replace(/<!--brevo-->([\s\S]*?)<!--\/brevo-->/g, billing || mail ? '$1' : '')
    .replace(/\{\{(\w+)\}\}/g, (_, key) => values[key]);
}

function legalPages(env, { billing = false, apple = false, mail = false } = {}) {
  const router = express.Router();
  const options = { billing, apple, mail };
  for (const slug of Object.keys(PAGES)) {
    const pages = Object.fromEntries(Object.keys(LANGUAGES).map((lang) => (
      [lang, layout(TITLES[lang][slug], legalText(slug, env, { ...options, lang }), { abo: billing, lang, slug })])));
    router.get(`/${slug}`, (req, res) => {
      const lang = Object.hasOwn(LANGUAGES, req.query.lang) ? req.query.lang : req.acceptsLanguages(Object.keys(LANGUAGES)) || 'de';
      res.vary('Accept-Language').send(pages[lang]);
    });
  }
  for (const [slug, title] of Object.entries(billing ? ABO_PAGES : {})) {
    const html = layout(title, legalText(slug, env, options), { abo: true });
    router.get(`/${slug}`, (req, res) => res.send(html));
  }
  return router;
}

// ---------- Meldungen bearbeiten ----------

const date = (ms) => new Date(ms).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });

function moderationPage(moderation, password) {
  const router = express.Router();
  if (!password || password.length < MIN_PASSWORD) return router; // ohne Passwort gibt es die Seite nicht
  const digest = (text) => crypto.createHash('sha256').update(text).digest();
  const wanted = digest(password);
  // Steckt in jedem Formular, damit keine fremde Seite in deinem Namen etwas sperrt.
  const token = crypto.randomBytes(24).toString('hex');

  const login = async (req, res, next) => {
    const [, encoded = ''] = (req.get('authorization') || '').split(' ');
    const given = Buffer.from(encoded, 'base64').toString().replace(/^[^:]*:/, '');
    if (crypto.timingSafeEqual(digest(given), wanted)) return next();
    if (encoded) await new Promise((resolve) => { setTimeout(resolve, 1000); }); // Ausprobieren bremsen
    return res.set('WWW-Authenticate', 'Basic realm="lily Meldungen", charset="UTF-8"').status(401).send('Bitte anmelden.');
  };

  const button = (action, fields, label) => `
    <form method="post" action="/moderation/${action}">
      ${Object.entries({ ...fields, token }).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join('')}
      <button>${label}</button>
    </form>`;

  const reportCard = (e) => {
    const { against } = e;
    const banned = moderation.isBanned(against.device);
    return `
      <article class="${e.open ? '' : 'done'}">
        <h3>${esc(e.reason)}</h3>
        <p><b>${esc(against.name)}</b>, ${esc(against.age)} – gemeldet von ${esc(e.fromName)} am ${date(e.at)}</p>
        ${e.note ? `<blockquote>${lines(e.note)}</blockquote>` : ''}
        ${against.prompts.map((p) => `<p class="quiet">${esc(p.title)}: ${lines(p.text)}</p>`).join('')}
        ${banned ? '<p><mark>gesperrt</mark></p>' : ''}
        <div class="actions">
          ${against.device && !banned ? button('ban', { device: against.device, name: against.name, days: 7, id: e.id }, '7 Tage sperren') : ''}
          ${against.device && !banned ? button('ban', { device: against.device, name: against.name, days: 0, id: e.id }, 'Dauerhaft sperren') : ''}
          ${e.open ? button('close', { id: e.id }, 'Erledigt') : ''}
        </div>
      </article>`;
  };
  const feedbackCard = (e) => `
    <article class="${e.open ? '' : 'done'}">
      <h3>Rückmeldung</h3><p class="quiet">${date(e.at)}</p><blockquote>${lines(e.text)}</blockquote>
      <div class="actions">${e.open ? button('close', { id: e.id }, 'Erledigt') : ''}</div>
    </article>`;

  router.use('/moderation', login, express.urlencoded({ extended: false, limit: '10kb' }), (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'POST' && (!req.body || req.body.token !== token)) {
      return res.status(403).send('Seite veraltet. Bitte neu laden und noch einmal drücken.');
    }
    return next();
  });

  router.get('/moderation', (req, res) => {
    const entries = [...moderation.entries].sort((a, b) => b.open - a.open || b.at - a.at);
    const open = entries.filter((e) => e.open).length;
    const bans = [...moderation.bans].filter(([device]) => moderation.isBanned(device));
    res.send(layout('Meldungen', `
      <h1>Meldungen</h1>
      <p>${open ? `${open} offen` : 'Alles erledigt.'}</p>
      ${moderation.file ? '' : '<p><mark>Kein fester Speicher eingerichtet: Beim Neustart des Servers gehen Meldungen und Sperren verloren.</mark></p>'}
      ${entries.map((e) => (e.kind === 'report' ? reportCard(e) : feedbackCard(e))).join('')}
      <h2>Gesperrt</h2>
      ${bans.length ? bans.map(([device, ban]) => `
        <article><p><b>${esc(ban.name)}</b> – ${ban.until ? `bis ${date(ban.until)}` : 'dauerhaft'}${ban.auto ? ' (automatisch nach mehreren Meldungen)' : ''}</p>
        <div class="actions">${button('unban', { device }, 'Entsperren')}</div></article>`).join('') : '<p>Niemand.</p>'}
    `, { nav: false }));
  });

  router.post('/moderation/ban', (req, res) => {
    const { device, name, days, id } = req.body;
    if (/^[0-9a-f]{32}$/.test(device)) {
      moderation.ban(device, { ms: Math.max(0, Number(days) || 0) * 24 * 60 * 60 * 1000, name: String(name).slice(0, 20) });
      moderation.close(id);
    }
    res.redirect(303, '/moderation');
  });
  router.post('/moderation/unban', (req, res) => {
    moderation.unban(req.body.device);
    res.redirect(303, '/moderation');
  });
  router.post('/moderation/close', (req, res) => {
    moderation.close(req.body.id);
    res.redirect(303, '/moderation');
  });
  return router;
}

module.exports = { esc, layout, legalText, legalPages, moderationPage };
