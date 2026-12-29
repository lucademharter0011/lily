// Anmelden mit Google oder Telefonnummer. Eine bestätigte Nummer braucht jedes Konto,
// deshalb kommt nach Google noch der Code per SMS. Beides lässt sich im Profil ändern.
//
// Firebase prüft nur, wer du bist. Danach bekommt das Gerät vom lily-Server eine eigene
// Sitzung, und der Eintrag bei Firebase wird gleich wieder gelöscht. Googles Code lädt
// deshalb erst, wenn sich wirklich jemand anmeldet.

import { $, toast } from './ui.js';
import { readPhone } from './phone.js';
import { isNativeApp, nativePlugin } from './native.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1';
// Kein Geheimnis: Diese Angaben sagen nur, zu welchem Firebase-Projekt lily gehört.
const CONFIG = {
  apiKey: 'AIzaSyA37u1xzEOwLKYRPWYYqe75r9NunHRC2Mo',
  authDomain: 'lily-dating.firebaseapp.com',
  projectId: 'lily-dating',
  appId: '1:754357746649:web:468077f8ad98174d40b7c8',
};
const KEY = 'lily.session';
// Die eigene Nummer und E-Mail-Adresse zum Anzeigen im Profil. Der Server kennt sie nicht.
const CONTACT_KEY = 'lily.contact';
const ANSWER_MS = 15000;

const ERRORS = {
  'auth/popup-blocked': 'Dein Browser hat das Google-Fenster blockiert. Erlaube Pop-ups für lily und versuch es noch einmal.',
  'auth/network-request-failed': 'Keine Verbindung zu Google. Bist du online?',
  'auth/invalid-phone-number': 'Diese Nummer gibt es so nicht. Prüf sie bitte noch einmal.',
  'auth/operation-not-allowed': 'In dieses Land können wir gerade keine SMS schicken.',
  'auth/too-many-requests': 'Zu viele Versuche. Warte bitte etwas und versuch es dann noch einmal.',
  'auth/quota-exceeded': 'Heute können wir keine SMS mehr schicken. Versuch es bitte morgen noch einmal.',
  'auth/billing-not-enabled': 'SMS gehen gerade nicht. Versuch es bitte später noch einmal.',
  'auth/invalid-verification-code': 'Der Code stimmt nicht. Schau bitte noch einmal in die SMS.',
  'lily/no-google': 'Auf diesem Handy ist kein Google-Konto angemeldet. Nimm deine Handynummer oder füge in den Android-Einstellungen ein Konto hinzu.',
  'auth/session-expired': 'Der Code ist abgelaufen. Lass dir einen neuen schicken.',
  'lily/taken': 'Damit gibt es schon ein anderes lily-Konto. Melde dich dort an und lösche es, wenn du es nicht mehr brauchst.',
  'auth/code-expired': 'Der Code ist abgelaufen. Lass dir einen neuen schicken.',
};
const CLOSED = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'];

const TEXTS = {
  start: ['Melde dich an', 'Jedes Profil braucht eine echte Handynummer. So kommen Fakes und Gesperrte schwerer rein. Andere sehen weder deine E-Mail-Adresse noch deine Nummer.', 'Anmelden'],
  phone: ['Bestätige deine Nummer', 'Bei lily braucht jedes Profil eine echte Handynummer. So kommen Fakes und Gesperrte schwerer rein. Andere sehen deine Nummer nicht.', 'Nummer bestätigen'],
  'change-phone': ['Nummer ändern', 'Gib deine neue Handynummer ein. Mit der alten kommst du danach nicht mehr in dieses Konto.', 'Nummer ändern'],
  'change-google': ['E-Mail ändern', 'Deine E-Mail-Adresse kommt von deinem Google-Konto. Wähle das Google-Konto aus, mit dem du dich künftig anmelden willst. Ein bisher verbundenes gilt dann nicht mehr.', ''],
};

// In der App erledigt das Android (SignInPlugin.java), weil Google die Anmeldung im
// eingebauten Browser nicht erlaubt. Beide Wege liefern { token, phone, email }.
const native = nativePlugin('SignIn');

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

async function proof({ user }) {
  try {
    return { token: await user.getIdToken(), phone: user.phoneNumber, email: user.email };
  } finally {
    user.delete().catch(() => {}); // wird nicht mehr gebraucht
  }
}

const web = {
  prepare: loadSdk,
  async google(choose) {
    const { fire, auth } = await loadSdk();
    const provider = new fire.GoogleAuthProvider();
    if (choose) provider.setCustomParameters({ prompt: 'select_account' });
    return proof(await fire.signInWithPopup(auth, provider));
  },
  /** Verschickt die SMS und gibt zurück, womit man den Code prüft */
  async sendCode(phone) {
    const { fire, auth } = await loadSdk();
    // Google prüft unsichtbar, ob hier ein Mensch sitzt. Jede Prüfung braucht ein frisches Element.
    const spot = document.createElement('div');
    $('#login-captcha').replaceChildren(spot);
    const verifier = new fire.RecaptchaVerifier(auth, spot, { size: 'invisible' });
    try {
      const sent = await fire.signInWithPhoneNumber(auth, phone, verifier);
      return { confirm: async (code) => proof(await sent.confirm(code)) };
    } finally {
      verifier.clear();
    }
  },
};

const app = {
  prepare: async () => {},
  google: () => native.google(),
  async sendCode(phone) {
    const known = await native.sendCode({ phone });
    // Manchmal erkennt Google die Nummer im Handy, dann braucht es keinen Code.
    return known?.token ? { known } : { confirm: (code) => native.confirmCode({ code }) };
  },
};

const firebase = isNativeApp ? app : web;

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
  let needPhone = false; // angemeldet, aber noch ohne bestätigte Nummer
  let change = null; // im Profil: 'phone' oder 'google' wird gerade geändert
  let ways = null; // { phone, google }: Kennungen vom Server, null = nicht verbunden
  let fresh = null; // gerade bestätigt: ['phone', Nummer] oder ['google', E-Mail]
  let done = null; // wartet jemand auf die Anmeldung?
  let answer = null; // wartet auf die Antwort unseres Servers
  let deleted = null; // wartet darauf, dass das Konto gelöscht ist
  let sms = null; // Bestätigung der verschickten SMS
  let attempt = 0; // zählt hoch, sobald der Dialog neu auf- oder zugeht

  const session = () => localStorage.getItem(KEY);

  function setSession(value) {
    if (value) localStorage.setItem(KEY, value);
    else {
      localStorage.removeItem(KEY);
      localStorage.removeItem(CONTACT_KEY);
      needPhone = false;
      ways = null;
      showWays();
    }
    onChange();
  }

  function contact() {
    try {
      return JSON.parse(localStorage.getItem(CONTACT_KEY)) || {};
    } catch {
      return {};
    }
  }

  // Auf einem anderen Gerät geändert? Dann passt die Kennung nicht mehr zu dem, was wir uns gemerkt haben.
  function showWays() {
    $('#account-box').hidden = !ways;
    if (!ways) return;
    const saved = contact();
    const text = (kind, known, missing) => (!ways[kind] ? missing : saved[kind]?.tag === ways[kind] ? saved[kind].text : known);
    $('#account-phone').textContent = text('phone', 'Bestätigt', 'Noch nicht bestätigt');
    $('#account-email').textContent = text('google', 'Mit Google verbunden', 'Nicht verbunden');
    $('#btn-change-phone').textContent = ways.phone ? 'Ändern' : 'Bestätigen';
    $('#btn-change-email').textContent = ways.google ? 'Ändern' : 'Verbinden';
    $('#btn-change-email').disabled = !ways.phone; // zuerst die Nummer
  }

  function showError(text) {
    error.textContent = text || '';
    error.hidden = !text;
  }

  function busy(on) {
    for (const b of box.querySelectorAll('button:not(#btn-login-cancel)')) b.disabled = on;
  }

  const mode = () => (change ? `change-${change}` : needPhone ? 'phone' : 'start');

  // start: Google, Nummer oder beides, je nachdem was fehlt. code: SMS ist unterwegs
  function step(name) {
    const [title, text, button] = TEXTS[mode()];
    $('#login-start').hidden = name === 'code';
    codeForm.hidden = name !== 'code';
    $('#login-google').hidden = !['start', 'change-google'].includes(mode());
    $('#login-or').hidden = mode() !== 'start';
    phoneForm.hidden = mode() === 'change-google';
    $('#login-sms-note').hidden = mode() === 'change-google';
    $('#btn-login-google span').textContent = change ? 'Google-Konto auswählen' : 'Mit Google anmelden';
    $('#login-title').textContent = title;
    $('#login-text').textContent = text;
    $('#btn-login-code').textContent = button;
    showError('');
  }

  function finish(ok) {
    attempt++;
    box.hidden = true;
    sms = null;
    change = null;
    const resolve = done;
    done = null;
    if (resolve) resolve(ok);
  }

  // Der Server prüft den Ausweis von Firebase und gibt uns dafür eine Sitzung.
  function exchange(type, token) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Zeit abgelaufen')), ANSWER_MS);
      answer = (value, reason) => {
        clearTimeout(timer);
        answer = null;
        if (value) resolve(value);
        else reject(Object.assign(new Error('abgelehnt'), { code: reason && `lily/${reason}` }));
      };
      if (!send({ type, token })) answer(null);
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

  async function signedIn({ token, phone: number, email }, current) {
    if (!current()) return;
    try {
      fresh = number ? ['phone', number] : ['google', email];
      if (change) {
        await exchange('account:change', token);
      } else if (needPhone) {
        await exchange('login:phone', token);
        needPhone = false;
      } else {
        const { session: value, phone } = await exchange('login', token);
        setSession(value);
        needPhone = !phone;
      }
      if (!current()) return;
      if (needPhone) step('start');
      else finish(true);
    } catch (err) {
      fresh = null;
      throw err;
    }
  }

  google.addEventListener('click', () => run(async (current) => {
    await signedIn(await firebase.google(Boolean(change)), current);
  }));

  phoneForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const phone = readPhone(phoneForm.elements.phone.value);
    if (!phone) {
      showError('Bitte gib deine Nummer mit Ländervorwahl ein, zum Beispiel +43 oder +49.');
      return;
    }
    run(async (current) => {
      const sent = await firebase.sendCode(phone);
      if (!current()) return;
      if (sent.known) return void await signedIn(sent.known, current);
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

  function open() {
    if (done) finish(false);
    attempt++;
    step('start');
    box.hidden = false;
    // Vorher laden: Kommt das Google-Fenster erst spät nach dem Tippen, blockieren es manche Browser.
    run(firebase.prepare);
    return new Promise((resolve) => { done = resolve; });
  }

  async function edit(kind) {
    if (done) finish(false);
    change = needPhone ? null : kind;
    phoneForm.reset();
    if (await open()) toast(kind === 'phone' ? 'Deine Nummer ist gespeichert.' : 'Dein Google-Konto ist gespeichert.');
  }
  $('#btn-change-phone').addEventListener('click', () => edit('phone'));
  $('#btn-change-email').addEventListener('click', () => edit('google'));

  return {
    session,
    setRequired(on) { required = Boolean(on); },

    /** Antwort des Servers: { session, phone }, session null = gilt nicht mehr */
    onSession(msg) {
      if (msg.session && answer) answer(msg);
      else if (!msg.session) {
        setSession(null);
        if (deleted) deleted(true);
      }
    },
    /** Nummer bestätigt oder Anmeldeweg geändert */
    onDone() { if (answer) answer(true); },
    onWays({ phone, google: googleTag }) {
      ways = { phone, google: googleTag };
      needPhone = !phone;
      if (fresh && ways[fresh[0]] && fresh[1]) {
        localStorage.setItem(CONTACT_KEY, JSON.stringify({ ...contact(), [fresh[0]]: { text: fresh[1], tag: ways[fresh[0]] } }));
      }
      fresh = null;
      showWays();
    },
    /** Der Server will erst eine bestätigte Nummer */
    phoneMissing() { needPhone = true; },
    onDeleteFailed() { if (deleted) deleted(false); },

    /** true, sobald der Server das Konto gelöscht hat (oder es keines gibt) */
    deleteAccount() {
      if (!session()) return Promise.resolve(true);
      return new Promise((resolve) => {
        // Läuft ein Abo, kündigt es der Server vorher noch bei Stripe.
        const timer = setTimeout(() => deleted(false), 40000);
        deleted = (ok) => {
          clearTimeout(timer);
          deleted = null;
          resolve(ok);
        };
        if (!send({ type: 'account:delete' })) deleted(false);
      });
    },
    onFailed(reason) { if (answer) answer(null, reason); },

    /** true, sobald man angemeldet ist oder es keine Anmeldung braucht */
    ensure() {
      if (!required || (session() && !needPhone)) return Promise.resolve(true);
      return open();
    },
    cancel: () => finish(false),
    forget: () => setSession(null),
  };
}
