// Eigene Sticker: Bild auswählen, verkleinern, auf dem Gerät merken und anzeigen.
// Ein Bild ist { mime, w, h, data } mit data als Base64 und liegt wie Aufnahmen in clips.

import { t } from './i18n.js';
import { $$, esc, toast } from './ui.js';
import { clips } from './clips.js';

const KEY = 'lily.stickers'; // [{ id, w, h }], neueste zuerst
const MAX_OWN = 40;
const MAX_SIDE = 320;
const MAX_GIF_BYTES = 400 * 1024; // bis dahin bleibt ein GIF beweglich
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const MAX_CHARS = 700_000; // wie in server/media.js

export const ownClip = (id) => `sticker:${id}`;

function load() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

// ---------- Anzeigen ----------

const urls = new Map(); // Schlüssel -> Blob-Adresse

/** Bild sofort anzeigen können, ohne es erst aus dem Speicher zu holen. */
export function rememberImage(key, image) {
  if (urls.has(key)) return;
  const bytes = Uint8Array.from(atob(image.data), (c) => c.charCodeAt(0));
  urls.set(key, URL.createObjectURL(new Blob([bytes], { type: image.mime })));
}

export function forgetImage(key) {
  if (!urls.has(key)) return;
  URL.revokeObjectURL(urls.get(key));
  urls.delete(key);
}

export const imageHtml = (key, { w, h }) => `<img class="gif sticker own" data-image="${esc(key)}" width="${Number(w)}" height="${Number(h)}" alt="Eigener Sticker"${urls.has(key) ? ` src="${urls.get(key)}"` : ''}>`;

/** Nach dem Zeichnen: fehlende Bilder aus dem Speicher nachladen. */
export async function loadImages(root) {
  for (const img of $$('img[data-image]:not([src])', root)) {
    const key = img.dataset.image;
    const image = urls.has(key) ? null : await clips.get(key).catch(() => null);
    if (image) rememberImage(key, image);
    if (urls.has(key)) img.src = urls.get(key);
  }
}

// ---------- Aus einer Datei ----------

const base64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

const toBlob = (canvas, type) => new Promise((resolve) => { canvas.toBlob(resolve, type, 0.85); });

async function fromFile(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error('zu groß');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // Neu zeichnen entfernt auch versteckte Angaben wie den Aufnahmeort.
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    if (file.type === 'image/gif' && file.size <= MAX_GIF_BYTES) return { mime: 'image/gif', w, h, data: await base64(file) };
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
    const blob = await toBlob(canvas, 'image/webp'); // Safari macht daraus PNG
    const data = await base64(blob);
    if (data.length > MAX_CHARS) throw new Error('zu groß');
    if (file.type === 'image/gif') toast(t('Dieses GIF ist zu groß und wird ein Standbild. Bis 400 KB bleibt es beweglich.'), 4500);
    return { mime: blob.type, w, h, data };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- Sammlung ----------

const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

export const ownStickers = {
  list: load,
  clipKeys: () => load().map((s) => ownClip(s.id)),
  get: (id) => clips.get(ownClip(id)).catch(() => null),

  /** true, wenn er gespeichert ist */
  async add(file) {
    if (load().length >= MAX_OWN) {
      toast(t`Mehr als ${MAX_OWN} eigene Sticker gehen nicht. Lösche zuerst einen.`);
      return false;
    }
    let image;
    try {
      image = await fromFile(file);
    } catch {
      toast(t('Dieses Bild lässt sich nicht verwenden. Probier ein JPG, PNG, WebP oder GIF.'), 4500);
      return false;
    }
    const id = newId();
    try {
      await clips.put(ownClip(id), image);
      localStorage.setItem(KEY, JSON.stringify([{ id, w: image.w, h: image.h }, ...load()]));
    } catch {
      toast(t('Der Sticker ließ sich nicht speichern. Ist der Speicher voll?'));
      return false;
    }
    rememberImage(ownClip(id), image);
    return true;
  },

  remove(id) {
    localStorage.setItem(KEY, JSON.stringify(load().filter((s) => s.id !== id)));
    clips.del(ownClip(id)).catch(() => {});
    forgetImage(ownClip(id));
  },
};
