'use strict';

// Über welche Server finden sich zwei Browser?
//
// STUN reicht im selben WLAN und bei vielen Heimroutern. Im Mobilfunk oder hinter
// strengen Routern braucht es TURN: einen Server, der Ton und Bild weiterreicht
// (verschlüsselt, er kann nicht mithören). Von Cloudflare holt sich lily dafür
// jede Stunde neue Zugangsdaten. Der geheime Schlüssel verlässt den Server nie.

const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

const HOUR = 60 * 60 * 1000;
const LIFETIME = 6 * HOUR; // so lange gelten Zugangsdaten
const MIN_LEFT = 2 * HOUR; // so lange müssen sie beim Verbinden noch halten, damit kein Gespräch abreißt
const RETRY = 60 * 1000;

class IceServers {
  constructor({ env = process.env, fetch = globalThis.fetch, now = Date.now } = {}) {
    this.fetch = fetch;
    this.now = now;
    this.keyId = (env.TURN_KEY_ID || '').trim();
    this.keyToken = (env.TURN_KEY_API_TOKEN || '').trim();
    this.wantRelayOnly = env.RELAY_ONLY === '1';
    this.fixed = STUN;
    this.turn = null; // { servers, expires }
    this.timer = null;
    if (env.ICE_SERVERS) {
      try {
        const list = JSON.parse(env.ICE_SERVERS);
        if (!Array.isArray(list)) throw new Error('keine Liste');
        this.fixed = list;
      } catch {
        console.warn('ICE_SERVERS ist keine gültige JSON-Liste, nutze Standard-STUN.');
      }
    }
  }

  get usesCloudflare() {
    return Boolean(this.keyId && this.keyToken);
  }

  /** Einstellungen für ein neues Gespräch. */
  config() {
    const fresh = this.turn && this.turn.expires - this.now() > MIN_LEFT;
    const iceServers = fresh ? this.turn.servers : this.fixed;
    // Nur über TURN verbinden, damit Fremde die IP-Adresse der anderen Person nicht
    // sehen. Ohne TURN ginge dann gar nichts, also nur, wenn es eins gibt.
    return { iceServers, relayOnly: this.wantRelayOnly && hasTurn(iceServers) };
  }

  async refresh() {
    const res = await this.fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(this.keyId)}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.keyToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: LIFETIME / 1000 }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!res.ok) throw new Error(`Cloudflare antwortet mit ${res.status}`);
    const { iceServers } = await res.json();
    if (!Array.isArray(iceServers) || !hasTurn(iceServers)) throw new Error('Antwort ohne TURN-Server');
    this.turn = { servers: iceServers, expires: this.now() + LIFETIME };
  }

  /** Holt Zugangsdaten und hält sie frisch, bis stop() kommt. */
  async start() {
    if (!this.usesCloudflare) return;
    let wait = HOUR;
    try {
      await this.refresh();
    } catch (err) {
      console.warn(`TURN-Zugangsdaten nicht bekommen (${err.message}), neuer Versuch in einer Minute.`);
      wait = RETRY;
    }
    if (this.stopped) return;
    this.timer = setTimeout(() => this.start(), wait);
    this.timer.unref();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }
}

function hasTurn(list) {
  return list.some((s) => s && [].concat(s.urls || []).some((url) => /^turns?:/.test(url)));
}

module.exports = { IceServers };
