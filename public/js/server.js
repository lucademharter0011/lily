// Wo läuft der lily-Server?
// Im Browser: dieselbe Adresse, von der die Seite kommt.
// In der Android-App (Capacitor): eine einstellbare Adresse, weil die Seite
// dort aus der App selbst geladen wird.

import { isNativeApp, nativePlugin } from './native.js';

export { isNativeApp };

const KEY = 'lily.server';

// Beim Bauen der App trägt scripts/android.mjs die Adresse in app-config.js ein.
// In der Fassung für den Play Store steht sie fest, dort gibt es nichts einzustellen.
export const isStoreApp = isNativeApp && window.LILY_STORE === true;

// Ohne Eintrag: Aus dem Android-Emulator erreicht man den eigenen PC unter 10.0.2.2.
export const DEFAULT_APP_SERVER = window.LILY_SERVER || 'http://10.0.2.2:3000';

export function serverBase() {
  if (!isNativeApp) return location.origin;
  if (isStoreApp) return DEFAULT_APP_SERVER;
  return localStorage.getItem(KEY) || DEFAULT_APP_SERVER;
}

// Gibt die bereinigte Adresse zurück oder null, wenn sie ungültig ist.
export function setServerBase(input) {
  let value = String(input || '').trim();
  if (!value) {
    localStorage.removeItem(KEY);
    return DEFAULT_APP_SERVER;
  }
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  // Die eingebaute Adresse nicht merken: Sonst bliebe sie nach einem Update hängen.
  if (url.origin === DEFAULT_APP_SERVER) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, url.origin);
  return url.origin;
}

// Liegt die Adresse im eigenen Netz (PC, WLAN, Emulator)?
export function isLocalAddress(origin) {
  let host;
  try {
    host = new URL(origin).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (host === 'localhost' || host.endsWith('.local')) return true;
  if (/^(10|127)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  return /^\[(fc|fd|fe80)/.test(host); // private IPv6
}

// Ab Android 17 braucht die App für Adressen im eigenen Netz die Erlaubnis
// „Geräte im lokalen Netzwerk“. Die Abfrage kommt einmal von selbst; danach
// nur, wenn man im Server-Bereich auf „Speichern & verbinden“ tippt.
let askedLocalNetwork = false;

export async function localNetworkAllowed({ ask = false } = {}) {
  if (!isNativeApp || !isLocalAddress(serverBase())) return true;
  const localNetwork = nativePlugin('LocalNetwork');
  if (!localNetwork) return true;
  try {
    if (ask || !askedLocalNetwork) {
      askedLocalNetwork = true;
      return (await localNetwork.request()).granted;
    }
    return (await localNetwork.check()).granted;
  } catch {
    return true; // ältere App-Version ohne Plugin: einfach versuchen
  }
}

export function wsUrl() {
  const url = new URL(serverBase());
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/ws';
  return url.href;
}
