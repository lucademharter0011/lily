// Telefonnummer im gespeicherten Chat: Dialog zum Schicken und Karte mit den Knöpfen.

import { t } from './i18n.js';
import { $, esc, toast } from './ui.js';

const KEY = 'lily.phone'; // die eigene Nummer, damit man sie nur einmal eintippt

/** '0043 660 / 123' -> '+43660123'. null, wenn es keine Nummer mit Ländervorwahl ist. */
export function readPhone(raw) {
  const phone = String(raw).replace(/\(0\)/g, '').replace(/[\s()/.–-]/g, '').replace(/^00/, '+');
  return /^\+[1-9]\d{6,14}$/.test(phone) ? phone : null; // wie in server/media.js
}

export function phoneHtml({ phone, me }) {
  const number = esc(phone);
  const actions = `<span><a href="tel:${number}">${t('Anrufen')}</a><a href="https://wa.me/${number.slice(1)}" target="_blank" rel="noopener noreferrer">${t('WhatsApp')}</a><button type="button" data-copy="${number}">${t('Kopieren')}</button></span>`;
  return `<div class="phone"><b>${number}</b>${me ? '' : actions}</div>`;
}

/** Liefert ask(name) -> Promise<Nummer oder null> */
export function setupPhone() {
  const box = $('#phone-overlay');
  const form = $('#phone-form');
  const error = $('#phone-error');
  const input = form.elements.phone;
  let done = () => {};

  function finish(phone) {
    box.hidden = true;
    done(phone);
  }
  $('#btn-phone-cancel').addEventListener('click', () => finish(null));
  input.addEventListener('input', () => { error.hidden = true; });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const phone = readPhone(input.value);
    if (!phone) {
      error.textContent = /^\s*0[^0]/.test(input.value)
        ? t('Bitte mit Ländervorwahl: statt der ersten 0 zum Beispiel +43 (Österreich) oder +49 (Deutschland).')
        : t('Das sieht nicht nach einer Telefonnummer mit Ländervorwahl aus.');
      error.hidden = false;
      input.focus();
      return;
    }
    try {
      localStorage.setItem(KEY, phone);
    } catch { /* dann tippt man sie beim nächsten Mal wieder */ }
    finish(phone);
  });
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]');
    if (!b) return;
    try {
      await navigator.clipboard.writeText(b.dataset.copy);
      toast(t('Nummer kopiert.'));
    } catch {
      toast(t('Kopieren ging nicht. Halte die Nummer gedrückt, um sie zu markieren.'));
    }
  });

  return (name) => new Promise((resolve) => {
    done = resolve;
    $('#phone-text').textContent = t`${name} kann dich dann auch außerhalb von lily anrufen oder dir schreiben. Schick sie nur, wenn du ${name} vertraust. Zurückholen kannst du sie nicht.`;
    input.value = localStorage.getItem(KEY) || '';
    error.hidden = true;
    box.hidden = false;
    input.focus();
  });
}
