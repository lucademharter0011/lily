// Zustimmung beim ersten Start, Melden und Blockieren, Rückmeldungen, Daten löschen.

import { t, locale, lang } from './i18n.js';
import { $, $$, toast } from './ui.js';
import { nativePlugin } from './native.js';
import { serverBase } from './server.js';

const CONSENT_KEY = 'lily.consent';
const CONSENT_VERSION = 1; // erhöhen, wenn sich Regeln oder Datenschutz wesentlich ändern
const BLOCKED_KEY = 'lily.blocked';
const DEVICE_KEY = 'lily.device';
const MAX_BLOCKED = 500; // wie in server/lobby.js

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

// ---------- Geräte-Kennung ----------

// In der App bleibt sie auch nach einer Neuinstallation gleich, sonst wäre jede
// Sperre mit einem Tipp umgangen. Der Server speichert nur ihren Hash.
export async function deviceId() {
  const plugin = nativePlugin('AppSettings');
  if (plugin) {
    try {
      const { id } = await plugin.deviceId();
      if (id) return id;
    } catch {
      /* ältere App */
    }
  }
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

// ---------- Blockierte Personen ----------

export function blockedRefs() {
  const list = read(BLOCKED_KEY, []);
  return Array.isArray(list) ? list : [];
}

function saveBlocked(list) {
  localStorage.setItem(BLOCKED_KEY, JSON.stringify(list.slice(-MAX_BLOCKED)));
  showBlockedCount();
}

function showBlockedCount() {
  const n = blockedRefs().length;
  $('#btn-unblock').hidden = n === 0;
  $('#btn-unblock').textContent = t`Blockierte freigeben (${n})`;
}

// ---------- Zustimmung ----------

function askConsent() {
  if (read(CONSENT_KEY, {}).version === CONSENT_VERSION) return;
  $('#consent-overlay').hidden = false;
  $('#consent-form').addEventListener('submit', (e) => {
    e.preventDefault();
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ version: CONSENT_VERSION, at: new Date().toISOString() }));
    $('#consent-overlay').hidden = true;
  });
}

export const hasConsent = () => $('#consent-overlay').hidden;

/**
 * send(msg) -> true, wenn die Nachricht rausging
 * onWipe() -> Promise: bevor alle Daten auf dem Gerät gelöscht werden; false bricht ab
 * onAvoid(person): gemeldet oder blockiert – falls ihr noch redet, beenden
 */
export function setupSafety({ send, onAvoid, onWipe }) {
  let person = null; // { call, name, ref }
  const report = $('#report-overlay');
  const feedback = $('#feedback-overlay');
  const wipe = $('#delete-overlay');

  function avoid(msg) {
    report.hidden = true;
    if (!send({ ...msg, call: person.call, name: person.name })) {
      toast(t('Keine Verbindung. Versuch es bitte gleich noch einmal.'));
      return;
    }
    if (person.ref) saveBlocked([...blockedRefs().filter((ref) => ref !== person.ref), person.ref]);
    onAvoid(person);
  }

  $('#report-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    avoid({ type: 'report', reason: f.get('reason'), note: f.get('note') });
  });
  $('#btn-block').addEventListener('click', () => avoid({ type: 'block' }));
  $('#btn-report-cancel').addEventListener('click', () => { report.hidden = true; });

  $('#btn-feedback').addEventListener('click', () => {
    $('#feedback-form').reset();
    feedback.hidden = false;
  });
  $('#feedback-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = new FormData(e.target).get('text').trim();
    if (!text) return;
    if (send({ type: 'feedback', text })) feedback.hidden = true;
    else toast(t('Der Server ist gerade nicht erreichbar. Versuch es bitte gleich noch einmal.'));
  });
  $('#btn-feedback-cancel').addEventListener('click', () => { feedback.hidden = true; });

  $('#btn-unblock').addEventListener('click', () => {
    saveBlocked([]);
    toast(t('Niemand ist mehr blockiert. Das gilt ab der nächsten Suche.'));
  });

  $('#btn-delete').addEventListener('click', () => { wipe.hidden = false; });
  $('#btn-delete-cancel').addEventListener('click', () => { wipe.hidden = true; });
  $('#btn-delete-ok').addEventListener('click', async ({ target }) => {
    target.disabled = true;
    const ok = await onWipe();
    target.disabled = false;
    if (ok === false) return;
    for (const key of Object.keys(localStorage)) if (key.startsWith('lily.') || key === '_grecaptcha') localStorage.removeItem(key);
    setTimeout(() => location.reload(), 150); // die letzten Nachrichten müssen noch raus
  });

  $('#btn-notice-ok').addEventListener('click', () => { $('#notice-overlay').hidden = true; });

  // Die Seiten liegen auf dem Server. In der App öffnet sie der normale Browser.
  for (const a of $$('[data-page]')) a.href = `${serverBase()}/${a.dataset.page}?lang=${lang}`;

  showBlockedCount();
  askConsent();

  return {
    openReport(who) {
      person = who;
      $('#report-form').reset();
      $('#report-title').textContent = t`${who.name} melden oder blockieren`;
      report.hidden = false;
    },
  };
}

export function showBanned(until) {
  $('#notice-title').textContent = t('Du bist gerade gesperrt');
  $('#notice-text').textContent = until
    ? t`Andere haben dich gemeldet. Ab ${new Date(until).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })} kannst du lily wieder benutzen. Hältst du das für einen Fehler, schreib uns. Die Adresse steht im Impressum.`
    : t('Du hast gegen die Regeln von lily verstoßen. Hältst du das für einen Fehler, schreib uns. Die Adresse steht im Impressum.');
  $('#notice-overlay').hidden = false;
}
