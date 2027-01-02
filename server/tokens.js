'use strict';

// Prüft die Anmeldung bei Firebase: Das Gerät bringt nach Google, Apple oder SMS-Code einen
// Ausweis (ID-Token) mit. Google hat ihn unterschrieben, die Schlüssel dazu sind öffentlich.

const crypto = require('crypto');

const KEYS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const PROVIDERS = { 'google.com': 'google', 'apple.com': 'apple', phone: 'phone' };
const FRESH_S = 10 * 60; // der Ausweis dient nur zum Anmelden, danach gilt die eigene Sitzung
const SLACK_S = 60; // Uhren gehen nie ganz gleich
const REFETCH_MS = 60_000;

const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

class FirebaseTokens {
  constructor(projectId, { fetchKeys = () => fetch(KEYS_URL, { signal: AbortSignal.timeout(8000) }), now = Date.now } = {}) {
    this.projectId = projectId;
    this.fetchKeys = fetchKeys;
    this.now = now;
    this.keys = new Map();
    this.expires = 0;
    this.fetched = -Infinity;
  }

  async key(kid) {
    const now = this.now();
    // Google tauscht die Schlüssel regelmäßig. Erfundene Kennungen dürfen aber nicht
    // jedes Mal eine Abfrage auslösen.
    if (now >= this.expires || (!this.keys.has(kid) && now - this.fetched > REFETCH_MS)) {
      this.loading ??= this.load().finally(() => { this.loading = null; });
      await this.loading;
    }
    return this.keys.get(kid);
  }

  async load() {
    const res = await this.fetchKeys();
    if (!res.ok) throw new Error(`Google-Schlüssel: HTTP ${res.status}`);
    const { keys } = await res.json();
    const [, seconds = 3600] = /max-age=(\d+)/.exec(res.headers.get('cache-control') || '') || [];
    this.keys = new Map(keys.map((jwk) => [jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' })]));
    this.fetched = this.now();
    this.expires = this.fetched + Number(seconds) * 1000;
  }

  /** Wer hat sich angemeldet? { provider, id } – oder null, wenn der Ausweis nicht gilt. */
  async verify(token) {
    if (typeof token !== 'string' || token.length > 8192) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    let header;
    let claims;
    try {
      header = decode(parts[0]);
      claims = decode(parts[1]);
    } catch {
      return null;
    }
    if (!header || !claims || header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
    const key = await this.key(header.kid);
    if (!key) return null;
    const signed = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'));
    if (!signed) return null;

    const now = this.now() / 1000;
    if (claims.aud !== this.projectId || claims.iss !== `https://securetoken.google.com/${this.projectId}`) return null;
    if (!(claims.exp > now - SLACK_S) || !(claims.iat < now + SLACK_S)) return null;
    if (!(claims.auth_time > now - FRESH_S) || !(claims.auth_time < now + SLACK_S)) return null;

    const signIn = claims.firebase?.sign_in_provider;
    if (!Object.hasOwn(PROVIDERS, signIn)) return null;
    const id = claims.firebase.identities?.[signIn]?.[0];
    return typeof id === 'string' && id ? { provider: PROVIDERS[signIn], id } : null;
  }
}

module.exports = { FirebaseTokens };
