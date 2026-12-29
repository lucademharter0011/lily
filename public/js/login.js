// Anmelden mit Google oder Telefonnummer.
//
// Firebase prüft nur, wer du bist. Danach bekommt das Gerät vom lily-Server eine eigene
// Sitzung, und der Eintrag bei Firebase wird gleich wieder gelöscht. Googles Code lädt
// deshalb erst, wenn sich wirklich jemand anmeldet.

import { $, toast } from './ui.js';
import { readPhone } from './phone.js';
import { isNativeApp } from './native.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1';
// Kein Geheimnis: Diese Angaben sagen nur, zu welchem Firebase-Projekt lily gehört.
const CONFIG = {
  apiKey: 'AIzaSyA37u1xzEOwLKYRPWYYqe75r9NunHRC2Mo',
  authDomain: 'lily-dating.firebaseapp.com',
  projectId: 'lily-dating',
  appId: '1:754357746649:web:468077f8ad98174d40b7c8',
};
const KEY = 'lily.session';
const ANSWER_MS = 15000;

const ERRORS = {
  'auth/popup-blocked': 'Dein Browser hat das Google-Fenster blockiert. Erlaube Pop-ups für lily und versuch es noch einmal.',
  'auth/network-request-failed': 'Keine Verbindung zu Google. Bist du online?',
  'auth/invalid-phone-number': 'Diese Nummer gibt es so nicht. Prüf sie bitte noch einmal.',
  'auth/operation-not-allowed': 'In dieses Land können wir gerade keine SMS schicken. Nimm bitte Google.',
  'auth/too-many-requests': 'Zu viele Versuche. Warte bitte etwas oder nimm Google.',
  'auth/quota-exceeded': 'Heute können wir keine SMS mehr schicken. Nimm bitte Google.',
  'auth/billing-not-enabled': 'SMS gehen gerade noch nicht. Nimm bitte Google.',
  'auth/invalid-verification-code': 'Der Code stimmt nicht. Schau bitte noch einmal in die SMS.',
  'auth/code-expired': 'Der Code ist abgelaufen. Lass dir einen neuen schicken.',
};
const CLOSED = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'];

let sdk = null;
function loadSdk() {
  sdk ??= Promise.all([import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`)]).then(([app, fire]) => {
    // Nur im Arbeitsspeicher: Angemeldet bleibt man über die Sitzung von lily.
    const auth = fire.initializeAuth(app.initializeApp(CONFIG), {
      persistence: fire.inMemoryPersistence,
      popupRedirectResolver: fire.browserPopupRedirectResolver,
    });
    auth.languageCode = 'de';
    return { fire, auth };
  });
  sdk.catch(() => { sdk = null; });
  return sdk;
}

/**
 * send(msg) -> true, wenn die Nachricht rausging
 * onChange(): an- oder abgemeldet
 */
export function setupLogin({ send, onChange }) {
  const box = $('#login-overlay');
  const error = $('#login-error');
  const google = $('#btn-login-google');
  const phoneForm = $('#login-phone');
  const codeForm = $('#login-code');
  let required = false;
  let done = null; // wartet jemand auf die Anmeldung?
  let answer = null; // wartet auf die Antwort unseres Servers
  let sms = null; // Bestätigung der verschickten SMS
  let attempt = 0; // zählt hoch, sobald der Dialog neu auf- oder zugeht

  const session = () => localStorage.getItem(KEY);

  function setSession(value) {
    if (value) localStorage.setItem(KEY, value);
    else localStorage.removeItem(KEY);
    onChange();
  }

  function showError(text) {
    error.textContent = text || '';
    error.hidden = !text;
  }

  function busy(on) {
    for (const b of box.querySelectorAll('button:not(#btn-login-cancel)')) b.disabled = on;
  }

  function step(name) {
    $('#login-start').hidden = name !== 'start';
    codeForm.hidden = name !== 'code';
    showError('');
  }

  function finish(ok) {
    attempt++;
    box.hidden = true;
    sms = null;
    const resolve = done;
    done = null;
    if (resolve) resolve(ok);
  }

  // Der Server prüft den Ausweis von Firebase und gibt uns dafür eine Sitzung.
  function exchange(token) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Zeit abgelaufen')), ANSWER_MS);
      answer = (value) => {
        clearTimeout(timer);
        answer = null;
        if (value) resolve(value);
        else reject(new Error('abgelehnt'));
      };
      if (!send({ type: 'login', token })) answer(null);
    });
  }

  // Führt einen Schritt aus; Knöpfe sind solange gesperrt, Fehler stehen danach im Dialog.
  async function run(work) {
    const mine = attempt;
    showError('');
    busy(true);
    try {
      await work(() => mine === attempt);
    } catch (err) {
      if (mine !== attempt || CLOSED.includes(err.code)) return;
      console.warn('[Anmeldung]', err.code || err.message);
      showError(ERRORS[err.code] || 'Das hat nicht geklappt. Versuch es bitte gleich noch einmal.');
    } finally {
      if (mine === attempt) busy(false);
    }
  }

  async function signedIn({ user }, current) {
    try {
      const token = await user.getIdToken();
      if (!current()) return;
      setSession(await exchange(token));
      if (current()) finish(true);
    } finally {
      user.delete().catch(() => {}); // wird nicht mehr gebraucht
    }
  }

  google.addEventListener('click', () => run(async (current) => {
    const { fire, auth } = await loadSdk();
    await signedIn(await fire.signInWithPopup(auth, new fire.GoogleAuthProvider()), current);
  }));

  phoneForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const phone = readPhone(phoneForm.elements.phone.value);
    if (!phone) {
      showError('Bitte gib deine Nummer mit Ländervorwahl ein, zum Beispiel +43 oder +49.');
      return;
    }
    run(async (current) => {
      const { fire, auth } = await loadSdk();
      // Google prüft unsichtbar, ob hier ein Mensch sitzt. Jede Prüfung braucht ein frisches Element.
      const spot = document.createElement('div');
      $('#login-captcha').replaceChildren(spot);
      const verifier = new fire.RecaptchaVerifier(auth, spot, { size: 'invisible' });
      let sent;
      try {
        sent = await fire.signInWithPhoneNumber(auth, phone, verifier);
      } finally {
        verifier.clear();
      }
      if (!current()) return;
      sms = sent;
      step('code');
      $('#login-code-text').textContent = `Wir haben dir eine SMS an ${phone} geschickt.`;
      codeForm.reset();
      codeForm.elements.code.focus();
    });
  });

  codeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = codeForm.elements.code.value.replace(/\D/g, '');
    if (code.length !== 6) return showError('Der Code hat 6 Ziffern.');
    run(async (current) => signedIn(await sms.confirm(code), current));
  });

  $('#btn-login-back').addEventListener('click', () => step('start'));
  $('#btn-login-cancel').addEventListener('click', () => finish(false));

  $('#btn-logout').addEventListener('click', () => {
    if (!send({ type: 'logout', session: session() })) return toast('Keine Verbindung. Versuch es bitte gleich noch einmal.');
    setSession(null);
    toast('Du bist abgemeldet. Dein Profil und deine Chats bleiben auf diesem Gerät.');
  });

  return {
    session,
    setRequired(on) { required = Boolean(on); },

    /** Antwort des Servers: neue Sitzung, null = gilt nicht mehr */
    onSession(value) {
      if (value && answer) answer(value);
      else if (!value) setSession(null);
    },
    onFailed() { if (answer) answer(null); },

    /** true, sobald man angemeldet ist oder es keine Anmeldung braucht */
    ensure() {
      if (!required || session()) return Promise.resolve(true);
      if (isNativeApp) {
        // Google lässt sich in einer App nicht im eingebauten Browser anmelden.
        toast('Die Anmeldung kommt in der App mit dem nächsten Update. Bis dahin geht lily im Browser.', 6000);
        return Promise.resolve(false);
      }
      if (done) finish(false);
      attempt++;
      step('start');
      box.hidden = false;
      // Vorher laden: Kommt das Google-Fenster erst spät nach dem Tippen, blockieren es manche Browser.
      run(loadSdk);
      return new Promise((resolve) => { done = resolve; });
    },
    cancel: () => finish(false),
    forget: () => setSession(null),
  };
}
