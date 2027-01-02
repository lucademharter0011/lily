'use strict';

// Sammelt alle deutschen Texte, die lily übersetzen muss: aus der Seite, aus t(…) im Programm
// und aus den Spielen und Fehlermeldungen des Servers.

const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replaceAll('\r\n', '\n');
const unescape = (s) => s.replace(/\\(.)/g, '$1');

/** t('…') und t`…${…}…` */
function fromScript(src) {
  const out = [...src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'\)/g)].map((m) => unescape(m[1]));
  for (const m of src.matchAll(/[^\w.]t`/g)) {
    let at = m.index + m[0].length;
    let text = '';
    let n = 0;
    while (src[at] !== '`') {
      if (src[at] === '$' && src[at + 1] === '{') {
        at = skip(src, at + 2);
        text += `{${n++}}`;
      } else text += src[at++];
    }
    out.push(text);
  }
  return out;
}

/** Stelle hinter der schließenden Klammer von ${…}, auch mit Vorlagen darin */
function skip(src, at) {
  for (let depth = 0; ; at++) {
    if (src[at] === '{') depth++;
    else if (src[at] === '}' && depth-- === 0) return at + 1;
    else if (src[at] === "'") at = src.indexOf("'", at + 1);
    else if (src[at] === '`') {
      for (at++; src[at] !== '`'; at++) if (src[at] === '$' && src[at + 1] === '{') at = skip(src, at + 2) - 1;
    }
  }
}

const decode = (s) => s.replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&nbsp;', '\u00a0');

function fromPage(html) {
  const out = [html.match(/<title>(.*?)<\/title>/)[1]];
  let body = html.slice(html.indexOf('<body>')).replace(/<!--[\s\S]*?-->/g, '').replace(/<(svg|script)[\s\S]*?<\/\1>/g, '');
  for (const m of body.matchAll(/ (?:placeholder|title|aria-label)="([^"]*)"/g)) out.push(decode(m[1]));
  body = body.replace(/<(\w+)([^>]* data-t[ >][\s\S]*?)<\/\1>/g, (all) => {
    let n = 0;
    out.push(decode(all.replace(/^<[^>]*>|<\/\w+>$/g, '').replace(/<br>/g, () => `<${n}></${n++}>`).replace(/<a [^>]*>(.*?)<\/a>/g, (_, x) => `<${n}>${x}</${n++}>`)));
    return '';
  });
  for (const m of body.matchAll(/>([^<]+)(?=<)/g)) out.push(decode(m[1]));
  return out.map((s) => s.replace(/\s+/g, ' ').trim());
}

/** Die Dateien der Seite sind Module, ohne dass package.json das sagt. */
const browserModule = (file) => import(`data:text/javascript;base64,${Buffer.from(read(file)).toString('base64')}`);

async function germanTexts() {
  const found = new Set(fromPage(read('public/index.html')));
  for (const dir of ['public/js', 'public/js/games']) {
    for (const file of fs.readdirSync(path.join(root, dir))) {
      if (file.endsWith('.js') && file !== 'i18n.js') for (const s of fromScript(read(`${dir}/${file}`))) found.add(s.trim());
    }
  }
  const { PROMPTS } = await browserModule('public/js/prompts.js');
  for (const p of PROMPTS) found.add(p.title).add(p.hint);

  const game = (name) => require(`../../server/games/${name}`); // eslint-disable-line global-require
  for (const c of Object.values(game('questions').CATEGORIES)) for (const s of [c.label, ...c.questions]) found.add(s);
  for (const c of Object.values(game('whoami').CATEGORIES)) for (const s of [c.label, ...c.words]) found.add(s);
  for (const s of game('thisorthat').PAIRS.flat()) found.add(s);
  for (const f of Object.values(game('dice').FIELDS)) found.add(f.label);
  found.add('Eigene Frage');
  for (const file of fs.readdirSync(path.join(root, 'server/games'))) {
    for (const m of read(`server/games/${file}`).matchAll(/return '([A-ZÄÖÜ][^']* [^']*)'/g)) found.add(m[1]);
  }
  for (const m of read('server/lobby.js').matchAll(/message: '([^']*)'/g)) found.add(m[1]);
  return [...found].filter((s) => /\p{L}{2}/u.test(s.replace(/\{\d\}/g, '')) && !SAME.has(s));
}

// Bleibt in jeder Sprache gleich
const SAME = new Set(['lily', '© OpenMapTiles', '© OpenStreetMap', 'Powered By GIPHY', 'GIF', 'WhatsApp', 'DJ', 'http://192.168.0.10:3000', 'Hi!']);

module.exports = { germanTexts, browserModule };
