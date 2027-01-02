// Gratis-Swipes und Abo: Stand anzeigen, bezahlen und verwalten (auf den Seiten von Stripe).

import { t, locale } from './i18n.js';
import { $, toast } from './ui.js';
import { isNativeApp } from './native.js';

const PAGES = ['https://checkout.stripe.com', 'https://billing.stripe.com'];

/** send(msg) -> true, wenn die Nachricht rausging */
export function setupPlan({ send }) {
  const box = $('#plan-overlay');
  const buttons = [$('#btn-plan-buy'), $('#btn-plan')];
  let plan = null; // { plus, until, ends, free, left } – null: alles gratis oder nicht angemeldet
  let bought = new URLSearchParams(location.search).get('abo') === 'ok';
  let timer = null;
  if (bought) history.replaceState(null, '', location.pathname);

  const date = (ms) => new Date(ms).toLocaleDateString(locale, { day: 'numeric', month: 'long' });

  function show() {
    $('#swipes-left').hidden = !plan || plan.plus;
    $('#plan-box').hidden = !plan;
    // Verkaufen darf eine Android-App nur über Google.
    $('#btn-plan').hidden = isNativeApp;
    $('#btn-plan-buy').hidden = isNativeApp;
    $('#plan-offer').hidden = isNativeApp;
    if (!plan) return;
    $('#swipes-left').textContent = plan.left
      ? t`Noch ${plan.left} von ${plan.free} Gratis-Swipes heute`
      : t('Deine Gratis-Swipes sind für heute aufgebraucht');
    $('#plan-title').textContent = plan.plus ? t('Dein Abo läuft') : t('Unbegrenzt swipen');
    $('#plan-text').textContent = !plan.plus
      ? t`Gratis lernst du jeden Tag bis zu ${plan.free} neue Leute kennen, heute noch ${plan.left}.${isNativeApp ? '' : t(' Mit Abo gibt es kein Limit.')}`
      : plan.ends
        ? t`Du hast gekündigt. Bis ${date(plan.until)} swipst du noch ohne Limit.`
        : t`Du swipst ohne Limit. Am ${date(plan.until)} verlängert es sich um einen Monat.`;
    $('#btn-plan').textContent = plan.plus ? t('Abo verwalten oder kündigen') : t('Abo ansehen');
  }

  function busy(on) {
    clearTimeout(timer);
    for (const b of buttons) b.disabled = on;
    if (on) timer = setTimeout(failed, 30000);
  }

  function failed() {
    busy(false);
    toast(t('Die Bezahlseite ist gerade nicht erreichbar. Versuch es bitte gleich noch einmal.'), 5000);
  }

  function open(limit = false) {
    $('#plan-dialog-title').textContent = limit ? t('Für heute aufgebraucht') : t('Unbegrenzt swipen');
    $('#plan-dialog-text').textContent = limit
      ? t`Du hast heute ${plan.free} neue Leute kennengelernt. Ab Mitternacht geht es gratis weiter. Deine Chats kannst du immer nutzen.`
      : t`Gratis lernst du jeden Tag bis zu ${plan.free} neue Leute kennen.`;
    $('#btn-plan-close').textContent = limit ? t('Bis morgen warten') : t('Abbrechen');
    box.hidden = false;
  }

  function request(type) {
    if (!send({ type })) return toast(t('Keine Verbindung. Versuch es bitte gleich noch einmal.'));
    return busy(true);
  }

  $('#btn-plan').addEventListener('click', () => (plan.plus ? request('plan:manage') : open()));
  $('#btn-plan-buy').addEventListener('click', () => request('plan:buy'));
  $('#btn-plan-close').addEventListener('click', () => { box.hidden = true; });
  // Mit „Zurück“ von der Bezahlseite: Der Browser zeigt lily so, wie es war.
  window.addEventListener('pageshow', () => busy(false));

  return {
    update({ type, ...now }) {
      plan = now;
      if (plan.plus) box.hidden = true;
      if (bought && plan.plus) toast(t('Danke! Du swipst jetzt ohne Limit.'), 5000);
      else if (bought) toast(t('Danke! Dein Abo wird gerade freigeschaltet.'), 5000);
      if (plan.plus) bought = false;
      show();
    },
    reached(msg) {
      this.update(msg);
      open(true);
    },
    page(url) {
      busy(false);
      if (PAGES.includes(new URL(url).origin)) location.href = url;
      else failed();
    },
    failed,
    clear() {
      plan = null;
      show();
    },
    close: () => { box.hidden = true; },
  };
}
