// GIFs und Sticker im Chat. Ein GIF ist { b: 'herz' } (eingebaut) oder { url, w, h } (GIPHY),
// ein Sticker { st: 'kuss' } (Lily) oder { url, w, h, sticker: true } (GIPHY). Eigene Bilder
// stehen in images.js.

import { t, lang } from './i18n.js';
import { $, $$, esc, toast } from './ui.js';
import { stickerHtml, findStickers, stickerName } from './stickers.js';
import { imageHtml, loadImages, ownStickers, ownClip } from './images.js';

// id: [Bild, Bewegung, Suchwörter]
const BUILT_IN = {
  herz: ['❤️', 'beat', t('herz liebe')],
  verliebt: ['😍', 'beat', t('verliebt liebe süß')],
  kuss: ['😘', 'pop', t('kuss küssen')],
  lachen: ['😂', 'shake', t('lachen lustig haha')],
  winken: ['👋', 'wave', t('winken hallo hi tschüss')],
  umarmung: ['🤗', 'pop', t('umarmung drücken')],
  tanzen: ['💃', 'wave', t('tanzen party')],
  party: ['🎉', 'jump', t('party feiern glückwunsch')],
  feuer: ['🔥', 'beat', t('feuer heiß')],
  rose: ['🌹', 'wave', t('rose blume')],
  schmelzen: ['🫠', 'sink', t('schmelzen')],
  zwinkern: ['😉', 'wave', t('zwinkern flirten')],
  staunen: ['😮', 'pop', t('staunen wow überrascht')],
  augenrollen: ['🙄', 'wave', t('augenrollen genervt')],
  weinen: ['😭', 'shake', t('weinen traurig')],
  schuechtern: ['🙈', 'sink', t('schüchtern peinlich')],
  daumen: ['👍', 'jump', t('daumen ja super okay')],
  prost: ['🥂', 'wave', t('prost sekt anstoßen')],
  kaffee: ['☕', 'pop', t('kaffee treffen date')],
  pizza: ['🍕', 'spin', t('pizza essen hunger')],
  schlafen: ['😴', 'sink', t('schlafen müde gute nacht')],
  katze: ['🐱', 'jump', t('katze')],
  hund: ['🐶', 'jump', t('hund')],
  rakete: ['🚀', 'jump', t('rakete los')],
};
const gifName = (id) => (BUILT_IN[id]?.[2] || id).split(' ')[0];

export const isSticker = (gif) => Boolean(gif.st || gif.sticker);

export function gifHtml(gif) {
  if (gif.st) return stickerHtml(gif.st);
  if (gif.b) {
    const known = BUILT_IN[gif.b];
    return known
      ? `<span class="gif anim ${known[1]}" role="img" aria-label="${gifName(gif.b)}"><span>${known[0]}</span></span>`
      : `<span>${t('GIF')}</span>`; // aus einer neueren Fassung
  }
  return `<img class="gif${gif.sticker ? ' sticker' : ''}" src="${esc(gif.url)}" width="${Number(gif.w)}" height="${Number(gif.h)}" alt="${gif.sticker ? t('Sticker') : t('GIF')}" loading="lazy" referrerpolicy="no-referrer">`;
}

/** Direkt bei GIPHY suchen, das verlangen deren Regeln. Leeres Suchwort: was gerade beliebt ist. */
async function giphy(key, type, q) {
  const params = new URLSearchParams({ api_key: key, limit: '24', rating: 'pg' });
  if (q) {
    params.set('q', q);
    params.set('lang', lang);
  }
  const res = await fetch(`https://api.giphy.com/v1/${type}/${q ? 'search' : 'trending'}?${params}`, {
    signal: AbortSignal.timeout(8000), credentials: 'omit', referrerPolicy: 'no-referrer',
  });
  if (!res.ok) throw new Error(`GIPHY ${res.status}`);
  const { data } = await res.json();
  return data.flatMap((item) => {
    const f = item.images && item.images.fixed_width;
    const url = f && (f.webp || f.url);
    if (!url || !/^https:\/\/[a-z0-9.]+\.giphy\.com\//.test(url)) return [];
    return [{ url, w: Number(f.width) || 200, h: Number(f.height) || 200, ...(type === 'stickers' && { sticker: true }) }];
  });
}

export function setupGifs() {
  const overlay = $('#gif-overlay');
  const input = $('#gif-search');
  const grid = $('#gif-grid');
  const note = $('#gif-note');
  const file = $('#sticker-file');
  let done = null; // wartet auf die Auswahl
  let shown = [];
  let kind = 'stickers'; // 'stickers' (eigene und Lily), 'gifs' oder 'giphy' (Sticker von GIPHY)
  let timer = null;
  let key = ''; // GIPHY-Schlüssel, kommt vom Server
  let mayOwn = false; // eigene Bilder erst nach dem Match
  let round = 0; // nur die Antwort auf die letzte Suche zählt

  const query = () => input.value.replace(/\s+/g, ' ').trim().slice(0, 50).trim();
  const label = (gif) => (gif.own ? t('Eigenen Sticker') : gif.st ? stickerName(gif.st) : gif.b ? gifName(gif.b) : gif.sticker ? t('Sticker') : t('GIF'));

  function tile(gif, i) {
    const html = gif.own ? imageHtml(ownClip(gif.own), gif) : gifHtml(gif);
    const button = `<button type="button" data-gif="${i}" aria-label="${t`${label(gif)} senden`}">${html}</button>`;
    return gif.own ? `<div class="own-tile">${button}<button type="button" class="own-del" data-del="${esc(gif.own)}" title="${t('Löschen')}" aria-label="${t('Eigenen Sticker löschen')}">✕</button></div>` : button;
  }

  function show(items, text = '', before = '') {
    shown = items;
    note.textContent = text;
    note.hidden = !text;
    grid.innerHTML = before + items.map(tile).join('');
    loadImages(grid);
  }

  const EMPTY = t('Dazu gibt es nichts. Probier „Liebe“ oder „lachen“.');

  function showStickers() {
    const words = query().toLowerCase();
    const own = mayOwn && !words ? ownStickers.list().map(({ id, w, h }) => ({ own: id, w, h })) : [];
    const add = mayOwn && !words ? `<button type="button" class="own-add" id="btn-own-add"><b aria-hidden="true">+</b>${t('Eigener Sticker')}</button>` : '';
    const lily = findStickers(words);
    show([...own, ...lily], lily.length ? (mayOwn ? '' : t('Eigene Sticker kannst du nach dem Match schicken.')) : EMPTY, add);
  }

  function showBuiltIn(text = '') {
    const words = query().toLowerCase();
    const items = Object.keys(BUILT_IN).filter((id) => `${id} ${BUILT_IN[id][2]}`.includes(words)).map((b) => ({ b }));
    show(items, text || (items.length ? '' : EMPTY));
  }

  async function search() {
    const mine = ++round;
    grid.scrollTop = 0;
    $('#giphy-mark').hidden = kind === 'stickers' || !key;
    if (kind === 'stickers') return showStickers();
    if (!key) return showBuiltIn();
    show([], t('Lädt …'));
    try {
      const items = await giphy(key, kind === 'giphy' ? 'stickers' : 'gifs', query());
      if (mine === round) show(items, items.length ? '' : EMPTY);
    } catch (err) {
      if (mine !== round) return undefined;
      console.warn('[GIPHY]', err.message);
      $('#giphy-mark').hidden = true;
      const text = /429/.test(err.message) ? t('GIPHY hat gerade zu viele Suchen.') : t('GIPHY antwortet gerade nicht.');
      showBuiltIn(t`${text} Diese hier gehen immer:`);
    }
    return undefined;
  }

  function selectKind(next) {
    kind = next;
    for (const b of $$('[data-kind]', overlay)) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    clearTimeout(timer);
    search();
  }
  for (const b of $$('[data-kind]', overlay)) b.addEventListener('click', () => selectKind(b.dataset.kind));

  function close(choice) {
    if (overlay.hidden) return;
    clearTimeout(timer);
    round++;
    overlay.hidden = true;
    grid.innerHTML = '';
    const resolve = done;
    done = null;
    resolve(choice);
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(search, kind === 'stickers' ? 100 : 600); // GIPHY zählt jede Suche
  });
  $('#gif-form').addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(timer);
    search();
  });

  grid.addEventListener('click', async (e) => {
    if (e.target.closest('#btn-own-add')) return void file.click();
    const del = e.target.closest('[data-del]');
    if (del) {
      // Zwei Tipps, damit nichts aus Versehen verschwindet
      if (!del.classList.contains('armed')) {
        del.classList.add('armed');
        toast(t('Noch einmal tippen löscht den Sticker.'));
        setTimeout(() => del.classList.remove('armed'), 3200);
        return;
      }
      ownStickers.remove(del.dataset.del);
      return void showStickers();
    }
    const b = e.target.closest('[data-gif]');
    if (!b) return;
    const gif = shown[Number(b.dataset.gif)];
    if (!gif.own) return void close({ gif });
    const mine = round;
    const image = await ownStickers.get(gif.own);
    if (mine !== round) return; // inzwischen geschlossen
    if (image) close({ image });
    else toast(t('Der Sticker ist nicht mehr da.'));
  });

  file.addEventListener('change', async () => {
    const [picked] = file.files;
    if (!picked) return;
    const added = await ownStickers.add(picked);
    file.value = '';
    if (added && !overlay.hidden && kind === 'stickers') {
      input.value = '';
      search();
    }
  });

  $('#btn-gif-cancel').addEventListener('click', () => close(null));
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(null); });

  return {
    setKey(next) {
      key = next || '';
      $('[data-kind="giphy"]').hidden = !key;
      if (!key && kind === 'giphy') kind = 'gifs';
    },
    /** Öffnet die Auswahl -> { gif }, { image } (eigener Sticker) oder null */
    pick({ own }) {
      close(null);
      mayOwn = own;
      input.value = '';
      overlay.hidden = false;
      selectKind(kind);
      return new Promise((resolve) => { done = resolve; });
    },
    cancel: () => close(null),
  };
}
