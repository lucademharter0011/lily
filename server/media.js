'use strict';

// Sprachaufnahmen und GIFs prüfen, bevor sie an die andere Person gehen.

const MAX_AUDIO_CHARS = 700_000; // Base64, reicht für eine Minute in jedem Browser
const MAX_AUDIO_SECS = 60;
const MIME = /^audio\/(webm|mp4|ogg)$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** { mime, secs, data } oder null */
function cleanAudio(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const { mime, data } = raw;
  const secs = Math.round(Number(raw.secs));
  if (typeof mime !== 'string' || !MIME.test(mime)) return null;
  if (typeof data !== 'string' || data.length < 40 || data.length > MAX_AUDIO_CHARS || !BASE64.test(data)) return null;
  if (!(secs >= 1 && secs <= MAX_AUDIO_SECS)) return null;
  return { mime, secs, data };
}

// Bilder nur von KLIPY. Sonst könnte jemand eine eigene Adresse schicken und so die
// IP-Adresse der anderen Person herausfinden.
function gifUrl(value) {
  if (typeof value !== 'string' || value.length > 500) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const ok = url.protocol === 'https:' && !url.port && !url.username && !url.password
    && /^([a-z0-9-]+\.)+klipy\.(com|co)$/.test(url.hostname) && /\.(gif|webp)$/i.test(url.pathname);
  return ok ? url.href : null;
}

/** Eingebaut: { b: 'herz' } (GIF), { st: 'kuss' } (Sticker). KLIPY: { url, w, h, sticker? }. Sonst null. */
function cleanGif(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.b === 'string' && /^[a-z]{2,20}$/.test(raw.b)) return { b: raw.b };
  if (typeof raw.st === 'string' && /^[a-z]{2,20}$/.test(raw.st)) return { st: raw.st };
  const url = gifUrl(raw.url);
  const [w, h] = [Number(raw.w), Number(raw.h)];
  if (!url || ![w, h].every((n) => Number.isInteger(n) && n >= 1 && n <= 4000)) return null;
  return { url, w, h, ...(raw.sticker === true && { sticker: true }) };
}

// Gleiche Liste wie in public/js/reactions.js
const REACTIONS = ['❤️', '😂', '😍', '😘', '😮', '🔥', '👏', '😢'];

module.exports = { cleanAudio, cleanGif, REACTIONS };
