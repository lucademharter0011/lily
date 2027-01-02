// Eigene Sticker: eine kleine Lilie mit vielen Gesichtern, komplett aus SVG gezeichnet.
// Neue Sticker entstehen aus den Bausteinen EYES, MOUTHS und EXTRAS.

import { t } from './i18n.js';

const INK = 'stroke="#3a1230" stroke-width="3" fill="none" stroke-linecap="round"';
const HEART = 'M0 6C-9-1-7-9-2-9 0-9 0-7 0-6 0-7 0-9 2-9 7-9 9-1 0 6z';
const heart = (x, y, s, color = '#ff2f6d') => `<path transform="translate(${x} ${y}) scale(${s})" d="${HEART}" fill="${color}"/>`;
const tear = (x, y) => `<path d="M${x} ${y}c-5 7-5 11 0 11s5-4 0-11z" fill="#4aa8ff"/>`;

const EYES = {
  dots: '<circle cx="50" cy="56" r="3.6" fill="#3a1230"/><circle cx="70" cy="56" r="3.6" fill="#3a1230"/>',
  happy: `<path d="M45 58q5-7 10 0M65 58q5-7 10 0" ${INK}/>`,
  closed: `<path d="M45 55q5 6 10 0M65 55q5 6 10 0" ${INK}/>`,
  wink: `<circle cx="50" cy="56" r="3.6" fill="#3a1230"/><path d="M65 57h10" ${INK}/>`,
  hearts: heart(50, 57, 0.8) + heart(70, 57, 0.8),
  big: '<circle cx="50" cy="56" r="6" fill="#3a1230"/><circle cx="70" cy="56" r="6" fill="#3a1230"/><circle cx="52" cy="54" r="2" fill="#fff"/><circle cx="72" cy="54" r="2" fill="#fff"/>',
  angry: `<path d="M44 50l10 5M76 50l-10 5" ${INK}/><circle cx="51" cy="59" r="3" fill="#3a1230"/><circle cx="69" cy="59" r="3" fill="#3a1230"/>`,
  squeeze: `<path d="M45 52l8 4-8 4M75 52l-8 4 8 4" ${INK}/>`,
};
const MOUTHS = {
  smile: `<path d="M52 67q8 8 16 0" ${INK}/>`,
  laugh: '<path d="M49 65h22q-1 14-11 14T49 65z" fill="#7a1540"/><path d="M54 75q6-5 12 0-6 6-12 0z" fill="#ff7d9f"/>',
  kiss: '<path d="M56 66c8-3 9 4 3 4 6 0 5 7-3 4" stroke="#d6185b" stroke-width="3" fill="none" stroke-linecap="round"/>',
  sad: `<path d="M53 72q7-7 14 0" ${INK}/>`,
  wow: '<ellipse cx="60" cy="71" rx="5" ry="7" fill="#7a1540"/>',
  flat: `<path d="M53 70h14" ${INK}/>`,
  smirk: `<path d="M53 69q9 5 15-3" ${INK}/>`,
};
const text = (t) => {
  const w = Math.max(44, t.length * 10 + 20);
  return `<rect x="${60 - w / 2}" y="92" width="${w}" height="26" rx="13" fill="#fff"/><rect x="${62 - w / 2}" y="94" width="${w - 4}" height="22" rx="11" fill="#3a1230"/><text x="60" y="110" text-anchor="middle" font-family="system-ui, sans-serif" font-size="15" font-weight="800" fill="#fff">${t}</text>`;
};
const cheeks = '<circle cx="42" cy="66" r="4.5" fill="#ff9dbb"/><circle cx="78" cy="66" r="4.5" fill="#ff9dbb"/>';
const sleep = '<g fill="#fff" stroke="#3a1230" stroke-width="1.5" paint-order="stroke" font-family="system-ui, sans-serif" font-weight="800"><text x="88" y="34" font-size="20">Z</text><text x="103" y="20" font-size="14">z</text></g>';

// id: { e: Augen, m: Mund, x: Zusatz, c: Blütenfarbe, a: Bewegung, name, words }
const STICKERS = {
  hallo: { e: 'happy', m: 'laugh', x: text('Hi!'), a: 'wave', name: 'Hi!', words: t('hallo hey winken') },
  verliebt: { e: 'hearts', m: 'laugh', x: heart(100, 28, 1.3) + heart(18, 34, 1), a: 'beat', name: t('Verliebt'), words: t('liebe herz') },
  kuss: { e: 'wink', m: 'kiss', x: heart(92, 66, 1.3), a: 'pop', name: t('Kuss'), words: t('küssen bussi liebe') },
  lachen: { e: 'squeeze', m: 'laugh', x: tear(36, 56) + tear(84, 56), a: 'shake', name: t('Lachen'), words: t('haha lustig') },
  zwinkern: { e: 'wink', m: 'smirk', x: '', a: 'wave', name: t('Zwinkern'), words: t('flirten') },
  suess: { e: 'big', m: 'smile', x: text(t('Süß!')), a: 'pop', name: t('Süß!'), words: t('süß niedlich') },
  date: { e: 'big', m: 'laugh', x: text('Date?'), c: '#b48cff', a: 'jump', name: 'Date?', words: t('treffen kaffee ausgehen') },
  ja: { e: 'happy', m: 'laugh', x: text(t('Ja!')), c: '#5fd6a8', a: 'jump', name: t('Ja!'), words: t('okay super daumen') },
  nein: { e: 'closed', m: 'flat', x: text('Nope'), c: '#8f86a3', a: 'shake', name: 'Nope', words: t('nein nö') },
  wow: { e: 'big', m: 'wow', x: '', c: '#ffc44d', a: 'pop', name: 'Wow', words: t('staunen überrascht') },
  danke: { e: 'closed', m: 'smile', x: text(t('Danke')), a: 'beat', name: t('Danke'), words: t('dank lieb') },
  vermisse: { e: 'big', m: 'sad', x: text('Miss you'), c: '#7fb8ff', a: 'sink', name: 'Miss you', words: t('vermissen sehnsucht') },
  traurig: { e: 'closed', m: 'sad', x: tear(46, 62) + tear(74, 62), c: '#7fb8ff', a: 'sink', name: t('Traurig'), words: t('weinen') },
  sauer: { e: 'angry', m: 'sad', x: '', c: '#ff5a5a', a: 'shake', name: t('Sauer'), words: t('wütend böse') },
  gutenacht: { e: 'closed', m: 'wow', x: sleep, c: '#8d7bff', a: 'sink', name: t('Gute Nacht'), words: t('schlafen müde') },
  morgen: { e: 'happy', m: 'smile', x: text(t('Morgen!')), c: '#ffc44d', a: 'wave', name: t('Guten Morgen'), words: t('guten morgen aufstehen') },
};

const petals = (attrs) => [0, 60, 120, 180, 240, 300]
  .map((r) => `<ellipse cx="60" cy="33" rx="17" ry="23" transform="rotate(${r} 60 62)" ${attrs}/>`).join('');

function draw({ e, m, x, c = '#ff8dbb' }) {
  return `<svg viewBox="0 0 120 124" aria-hidden="true">
    ${petals('fill="#fff" stroke="#fff" stroke-width="8"')}
    ${petals(`fill="${c}" stroke="#3a1230" stroke-opacity=".18" stroke-width="1.5"`)}
    <circle cx="60" cy="62" r="27" fill="#ffeef4"/>${cheeks}${EYES[e]}${MOUTHS[m]}${x}
  </svg>`;
}

export function stickerHtml(id) {
  const s = Object.hasOwn(STICKERS, id) ? STICKERS[id] : null;
  return s
    ? `<span class="gif sticker anim ${s.a}" role="img" aria-label="${t`Sticker: ${s.name}`}"><span>${draw(s)}</span></span>`
    : `<span>${t('Sticker')}</span>`; // aus einer neueren Fassung
}

export function findStickers(words) {
  return Object.keys(STICKERS)
    .filter((id) => `${id} ${STICKERS[id].name} ${STICKERS[id].words}`.toLowerCase().includes(words))
    .map((id) => ({ st: id }));
}
export const stickerName = (id) => STICKERS[id].name;
