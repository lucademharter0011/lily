'use strict';

// Sprachaufnahmen, eigene Sticker und GIFs prüfen, bevor sie an die andere Person gehen.

const MAX_CHARS = 700_000; // Base64, reicht für eine Minute Ton in jedem Browser
const MAX_AUDIO_SECS = 60;
const MIME = /^audio\/(webm|mp4|ogg)$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** { mime, secs, data } oder null */
function cleanAudio(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const { mime, data } = raw;
  const secs = Math.round(Number(raw.secs));
  if (typeof mime !== 'string' || !MIME.test(mime)) return null;
  if (typeof data !== 'string' || data.length < 40 || data.length > MAX_CHARS || !BASE64.test(data)) return null;
  if (!(secs >= 1 && secs <= MAX_AUDIO_SECS)) return null;
  return { mime, secs, data };
}

// Anfang der Datei als Base64. SVG fehlt absichtlich, darin kann Code stecken.
const IMAGE_START = { 'image/webp': 'UklGR', 'image/png': 'iVBORw0KGgo', 'image/gif': 'R0lGOD' };
const MAX_IMAGE_SIDE = 320; // wie in public/js/images.js

/** Eigener Sticker: { mime, w, h, data } oder null */
function cleanImage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const { mime, w, h, data } = raw;
  if (typeof mime !== 'string' || !Object.hasOwn(IMAGE_START, mime)) return null;
  if (typeof data !== 'string' || data.length < 40 || data.length > MAX_CHARS) return null;
  if (!data.startsWith(IMAGE_START[mime]) || !BASE64.test(data)) return null;
  if (![w, h].every((n) => Number.isInteger(n) && n >= 1 && n <= MAX_IMAGE_SIDE)) return null;
  return { mime, w, h, data };
}

// GIFs nur von GIPHY. Sonst könnte jemand eine eigene Adresse schicken und so die
// IP-Adresse der anderen Person herausfinden.
function gifUrl(value) {
  if (typeof value !== 'string' || value.length > 1000 || /\s/.test(value)) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const ok = url.protocol === 'https:' && !url.port && !url.username && !url.password
    && /^(media\d*|i)\.giphy\.com$/.test(url.hostname) && /\.(gif|webp)$/i.test(url.pathname);
  return ok ? value : null; // unverändert, so verlangt es GIPHY
}

/** Eingebaut: { b: 'herz' } (GIF), { st: 'kuss' } (Sticker). GIPHY: { url, w, h, sticker? }. Sonst null. */
function cleanGif(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.b === 'string' && /^[a-z]{2,20}$/.test(raw.b)) return { b: raw.b };
  if (typeof raw.st === 'string' && /^[a-z]{2,20}$/.test(raw.st)) return { st: raw.st };
  const url = gifUrl(raw.url);
  const [w, h] = [Number(raw.w), Number(raw.h)];
  if (!url || ![w, h].every((n) => Number.isInteger(n) && n >= 1 && n <= 4000)) return null;
  return { url, w, h, ...(raw.sticker === true && { sticker: true }) };
}

/** Telefonnummer mit Ländervorwahl, wie sie public/js/phone.js schickt. Sonst null. */
const cleanPhone = (raw) => (typeof raw === 'string' && /^\+[1-9]\d{6,14}$/.test(raw) ? raw : null);

// Gleiche Liste wie in public/js/reactions.js
const REACTIONS = ['❤️', '😂', '😍', '😘', '😮', '🔥', '👏', '😢'];

module.exports = { cleanAudio, cleanImage, cleanGif, cleanPhone, REACTIONS };
