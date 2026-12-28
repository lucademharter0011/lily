'use strict';

// GIF- und Sticker-Suche bei KLIPY (https://docs.klipy.com). Der Schlüssel bleibt auf dem Server, und
// KLIPY erfährt nicht, wer sucht. Ohne KLIPY_API_KEY gibt es nur die eingebauten Reaktionen.

const { cleanGif } = require('./media');

const CACHE_MS = 10 * 60 * 1000;
const MAX_CACHE = 200;
const PER_PAGE = 24;

// Klein genug fürs Handy, groß genug für den Chat
function pickFile(item, sticker) {
  const sizes = item && (item.file || item.files);
  if (!sizes) return null;
  for (const size of ['sm', 'md', 'xs', 'hd']) {
    for (const format of ['webp', 'gif']) {
      const f = sizes[size] && sizes[size][format];
      const gif = f && cleanGif({ url: f.url, w: f.width, h: f.height, sticker });
      if (gif) return gif;
    }
  }
  return null;
}

class Gifs {
  constructor({ key = process.env.KLIPY_API_KEY, fetch = globalThis.fetch, now = Date.now } = {}) {
    Object.assign(this, { key: (key || '').trim(), fetch, now });
    this.cache = new Map(); // Art und Suchwort -> { at, items }
  }

  get enabled() {
    return Boolean(this.key);
  }

  /** Leeres Suchwort: was gerade beliebt ist. kind: 'gifs' oder 'stickers' */
  async search(q, kind = 'gifs') {
    const word = q.toLowerCase();
    const cacheKey = `${kind}|${word}`;
    const hit = this.cache.get(cacheKey);
    if (hit && this.now() - hit.at < CACHE_MS) return hit.items;
    const params = new URLSearchParams({ page: '1', per_page: String(PER_PAGE), locale: 'de_DE', content_filter: 'high', format_filter: 'webp,gif' });
    if (word) params.set('q', word);
    const url = `https://api.klipy.com/api/v1/${encodeURIComponent(this.key)}/${kind}/${word ? 'search' : 'trending'}?${params}`;
    const res = await this.fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`KLIPY antwortet mit ${res.status}`);
    const body = await res.json();
    const list = body && body.data && (Array.isArray(body.data) ? body.data : body.data.data);
    if (!Array.isArray(list)) throw new Error('KLIPY antwortet in einem unbekannten Format');
    const items = list
      .filter((item) => item && item.type !== 'ad')
      .map((item) => pickFile(item, kind === 'stickers'))
      .filter(Boolean);
    if (this.cache.size >= MAX_CACHE) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(cacheKey, { at: this.now(), items });
    return items;
  }
}

module.exports = { Gifs };
