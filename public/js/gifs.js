// GIFs und Sticker im Chat: Suche bei KLIPY über unseren Server und eigene Bilder, die immer
// da sind. Ein GIF ist { b: 'herz' } oder { url, w, h }, ein Sticker { st: 'kuss' } oder
// { url, w, h, sticker: true }.

import { $, $$, esc } from './ui.js';
import { stickerHtml, findStickers, stickerName } from './stickers.js';

// id: [Bild, Bewegung, Suchwörter]
const BUILT_IN = {
  herz: ['❤️', 'beat', 'herz liebe'],
  verliebt: ['😍', 'beat', 'verliebt liebe süß'],
  kuss: ['😘', 'pop', 'kuss küssen'],
  lachen: ['😂', 'shake', 'lachen lustig haha'],
  winken: ['👋', 'wave', 'winken hallo hi tschüss'],
  umarmung: ['🤗', 'pop', 'umarmung drücken'],
  tanzen: ['💃', 'wave', 'tanzen party'],
  party: ['🎉', 'jump', 'party feiern glückwunsch'],
  feuer: ['🔥', 'beat', 'feuer heiß'],
  rose: ['🌹', 'wave', 'rose blume'],
  schmelzen: ['🫠', 'sink', 'schmelzen'],
  zwinkern: ['😉', 'wave', 'zwinkern flirten'],
  staunen: ['😮', 'pop', 'staunen wow überrascht'],
  augenrollen: ['🙄', 'wave', 'augenrollen genervt'],
  weinen: ['😭', 'shake', 'weinen traurig'],
  schuechtern: ['🙈', 'sink', 'schüchtern peinlich'],
  daumen: ['👍', 'jump', 'daumen ja super okay'],
  prost: ['🥂', 'wave', 'prost sekt anstoßen'],
  kaffee: ['☕', 'pop', 'kaffee treffen date'],
  pizza: ['🍕', 'spin', 'pizza essen hunger'],
  schlafen: ['😴', 'sink', 'schlafen müde gute nacht'],
  katze: ['🐱', 'jump', 'katze'],
  hund: ['🐶', 'jump', 'hund'],
  rakete: ['🚀', 'jump', 'rakete los'],
};

export const isSticker = (gif) => Boolean(gif.st || gif.sticker);

export function gifHtml(gif) {
  if (gif.st) return stickerHtml(gif.st);
  if (gif.b) {
    const known = BUILT_IN[gif.b];
    return known
      ? `<span class="gif anim ${known[1]}" role="img" aria-label="${esc(gif.b)}"><span>${known[0]}</span></span>`
      : '<span>GIF</span>'; // aus einer neueren Fassung
  }
  return `<img class="gif${gif.sticker ? ' sticker' : ''}" src="${esc(gif.url)}" width="${Number(gif.w)}" height="${Number(gif.h)}" alt="${gif.sticker ? 'Sticker' : 'GIF'}" loading="lazy" referrerpolicy="no-referrer">`;
}

export function setupGifs({ send }) {
  const overlay = $('#gif-overlay');
  const input = $('#gif-search');
  const grid = $('#gif-grid');
  const note = $('#gif-note');
  let done = null; // wartet auf die Auswahl
  let shown = [];
  let kind = 'stickers';
  let timer = null;

  const query = () => input.value.replace(/\s+/g, ' ').trim().slice(0, 50).trim();

  function show(items, text) {
    shown = items;
    note.textContent = text;
    note.hidden = !text;
    grid.innerHTML = items.map((gif, i) => `<button type="button" data-gif="${i}" aria-label="${gif.st ? stickerName(gif.st) : gif.b ? esc(gif.b) : gif.sticker ? 'Sticker' : 'GIF'} senden">${gifHtml(gif)}</button>`).join('');
    grid.scrollTop = 0;
  }

  function showBuiltIn(text = '') {
    const words = query().toLowerCase();
    const items = kind === 'stickers' ? findStickers(words)
      : Object.keys(BUILT_IN).filter((id) => `${id} ${BUILT_IN[id][2]}`.includes(words)).map((b) => ({ b }));
    show(items, text || (items.length ? '' : 'Dazu gibt es nichts. Probier „Liebe“ oder „lachen“.'));
  }

  function search() {
    showBuiltIn(); // sofort etwas zeigen, die Antwort ersetzt es
    send({ type: 'gif:search', kind, q: query() });
  }

  function selectKind(next) {
    kind = next;
    for (const b of $$('[data-kind]', overlay)) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    clearTimeout(timer);
    search();
  }
  for (const b of $$('[data-kind]', overlay)) b.addEventListener('click', () => selectKind(b.dataset.kind));

  function close(gif) {
    if (overlay.hidden) return;
    clearTimeout(timer);
    overlay.hidden = true;
    grid.innerHTML = '';
    const resolve = done;
    done = null;
    resolve(gif);
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(search, 450);
  });
  $('#gif-form').addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(timer);
    search();
  });
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('[data-gif]');
    if (b) close(shown[Number(b.dataset.gif)]);
  });
  $('#btn-gif-cancel').addEventListener('click', () => close(null));
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(null); });

  return {
    /** Öffnet die Auswahl -> GIF, Sticker oder null */
    pick() {
      close(null);
      input.value = '';
      input.placeholder = 'Suchen';
      overlay.hidden = false;
      selectKind(kind);
      return new Promise((resolve) => { done = resolve; });
    },
    cancel: () => close(null),
    onResults({ kind: k, q, enabled, items }) {
      if (overlay.hidden || k !== kind || q !== query()) return; // veraltet
      if (!enabled) return;
      input.placeholder = 'Search KLIPY'; // so verlangt es KLIPY
      if (!items) showBuiltIn('Die Suche antwortet gerade nicht. Diese hier gehen immer:');
      else if (items.length) show(items, '');
      else showBuiltIn();
    },
  };
}
