'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { germanTexts, browserModule } = require('./helpers/texts');
const { legalPages } = require('../server/pages');

const FORMS = { en: 2, es: 2, ru: 3 };
const slots = (s) => [...s.matchAll(/\{\d(?=[}|])|<\d>/g)].map((m) => m[0]).sort().join(' ');

for (const lang of Object.keys(FORMS)) {
  test(`Sprache ${lang}: jeder Text ist übersetzt, mit denselben Platzhaltern`, async () => {
    const words = (await browserModule(`public/js/lang/${lang}.js`)).default;
    const texts = await germanTexts();
    assert.ok(texts.length > 900, `nur ${texts.length} Texte gefunden`);
    assert.deepEqual(texts.filter((s) => !words[s]), [], 'fehlt');
    assert.deepEqual(Object.keys(words).filter((s) => !texts.includes(s)), [], 'wird nicht mehr gebraucht');
    for (const [german, own] of Object.entries(words)) {
      assert.equal(slots(own), slots(german), german);
      for (const m of own.matchAll(/\{\d\|([^}]*)\}/g)) assert.equal(m[1].split('|').length, FORMS[lang], own);
    }
  });

  test(`Sprache ${lang}: Rechtsseiten haben dieselben Teile wie die deutschen`, () => {
    for (const page of ['datenschutz', 'regeln', 'kinderschutz', 'impressum']) {
      const read = (dir) => fs.readFileSync(path.join(__dirname, '..', 'server', 'pages', dir, `${page}.html`), 'utf8');
      // Die deutsche Kinderschutz-Seite enthält zusätzlich eine englische Kurzfassung.
      const german = read('').split('<h1 id="english"')[0];
      const parts = (html) => [...html.matchAll(/\{\{\w+\}\}|<!--\/?\w+-->|<(?:h2|tr|li)\b|id="\w+"/g)].map((m) => m[0]);
      assert.deepEqual(parts(read(lang)), parts(german), page);
    }
  });
}

test('Rechtsseiten: Sprache aus dem Link, sonst aus dem Browser, sonst Deutsch', () => {
  const routes = new Map(legalPages({}).stack.filter((l) => l.route).map((l) => [l.route.path, l.route.stack.at(-1).handle]));
  const get = (lang, accepts) => {
    let html = '';
    const res = { vary: () => res, send: (x) => { html = x; } };
    routes.get('/datenschutz')({ query: { lang }, acceptsLanguages: () => accepts }, res);
    return html;
  };
  assert.match(get('ru', 'en'), /<html lang="ru">[\s\S]*Конфиденциальность/);
  assert.match(get(undefined, 'es'), /<html lang="es">/);
  assert.match(get('toString', false), /<html lang="de">/);
  assert.match(get('en'), /href="\/datenschutz\?lang=es"/);
});
