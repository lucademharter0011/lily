// Anmelden in zwei Schritten: zuerst Google, Apple oder E-Mail, danach die eigene Nummer per
// SMS bestätigen. Beides braucht jedes Konto, und beides lässt sich im Profil ändern.
// Den Code per E-Mail verschickt und prüft der lily-Server selbst, alles andere Firebase.
//
// Firebase prüft nur, wer du bist. Danach bekommt das Gerät vom lily-Server eine eigene
// Sitzung, und der Eintrag bei Firebase wird gleich wieder gelöscht. Googles Code lädt
// deshalb erst, wenn sich wirklich jemand anmeldet.

import { t, locale, lang } from './i18n.js';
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
  'auth/popup-blocked': t('Dein Browser hat das Google-Fenster blockiert. Erlaube Pop-ups für lily und versuch es noch einmal.'),
  'auth/network-request-failed': t('Keine Verbindung zu Google. Bist du online?'),
  'auth/invalid-phone-number': t('Diese Nummer gibt es so nicht. Prüf sie bitte noch einmal.'),
  'auth/operation-not-allowed': t('In dieses Land können wir gerade keine SMS schicken.'),
  'auth/too-many-requests': t('Zu viele Versuche. Warte bitte etwas und versuch es dann noch einmal.'),
  'auth/quota-exceeded': t('Heute können wir keine SMS mehr schicken. Versuch es bitte morgen noch einmal.'),
  'auth/billing-not-enabled': t('SMS gehen gerade nicht. Versuch es bitte später noch einmal.'),
  'auth/invalid-verification-code': t('Der Code stimmt nicht. Schau bitte noch einmal in die SMS.'),
  'lily/no-google': t('Auf diesem Handy ist kein Google-Konto angemeldet. Füge in den Android-Einstellungen eines hinzu und versuch es noch einmal.'),
  'auth/session-expired': t('Der Code ist abgelaufen. Lass dir einen neuen schicken.'),
  'lily/email': t('Diese E-Mail-Adresse stimmt nicht. Prüf sie bitte noch einmal.'),
  'lily/code': t('Der Code stimmt nicht. Schau bitte noch einmal in die E-Mail.'),
  'lily/expired': t('Der Code gilt nicht mehr. Lass dir einen neuen schicken.'),
  'lily/too-many': t('Gerade können wir keinen Code mehr schicken. Warte bitte etwas oder melde dich anders an.'),
  'lily/review': t('Benutzername oder Passwort stimmt nicht.'),
  'lily/wait': t('Zu viele Versuche. Warte bitte etwas und versuch es dann noch einmal.'),
  'lily/taken': t('Damit gibt es schon ein anderes lily-Konto. Melde dich dort an und lösche es, wenn du es nicht mehr brauchst.'),
  'auth/code-expired': t('Der Code ist abgelaufen. Lass dir einen neuen schicken.'),
};
const CLOSED = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled', 'auth/web-context-canceled', 'auth/web-context-cancelled'];

const IDENTITIES = { google: 'Google', apple: 'Apple', email: t('E-Mail') };

const TEXTS = {
  start: [t('Melde dich an'), t('Bist du neu, bestätigst du danach noch deine Handynummer und legst dein Profil an. Andere sehen weder deine E-Mail-Adresse noch deine Nummer.'), ''],
  identity: [t('Wie willst du dich anmelden?'), t('Deine Nummer allein reicht nicht mehr. Wähle aus, womit du dich künftig anmeldest. Dein Profil und deine Chats bleiben. Andere sehen deine E-Mail-Adresse nicht.'), ''],
  phone: [t('Bestätige deine Nummer'), t('Jetzt fehlt nur noch deine Nummer. Bei lily braucht jedes Profil eine echte Handynummer. So kommen Fakes und Gesperrte schwerer rein. Andere sehen deine Nummer nicht.'), t('Nummer bestätigen')],
  'change-phone': [t('Nummer ändern'), t('Gib deine neue Handynummer ein. Mit der alten kommst du danach nicht mehr in dieses Konto.'), t('Nummer ändern')],
  'change-identity': [t('Anmeldung ändern'), t('Wähle aus, womit du dich künftig anmelden willst. Deine bisherige Anmeldung gilt dann nicht mehr.'), ''],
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
    auth.languageCode = lang;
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
  async apple() {
    const { fire, auth } = await loadSdk();
    const provider = new fire.OAuthProvider('apple.com');
    provider.addScope('email'); // nur zum Anzeigen im eigenen Profil
    provider.setCustomParameters({ locale: 'de' });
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
  apple: () => native.apple(),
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
  const buttons = { google: $('#btn-login-google'), apple: $('#btn-login-apple'), email: $('#btn-login-email') };
  const emailForm = $('#login-email');
  const reviewForm = $('#login-review'); // für die Prüfer von Google Play
  const phoneForm = $('#login-phone');
  const codeForm = $('#login-code');
  let required = null; // null = der Server hat es noch nicht gesagt
  let needPhone = false; // angemeldet, aber noch ohne bestätigte Nummer
  let offered = { google: true }; // was auf diesem Server eingerichtet ist
  let needIdentity = false; // Konto von früher, nur mit Nummer
  let change = null; // im Profil: 'phone' oder 'identity' wird gerade geändert
  let ways = null; // { phone, google, apple, email }: Kennungen vom Server, null = nicht verbunden
  let fresh = null; // gerade bestätigt: ['phone', Nummer] oder zum Beispiel ['google', E-Mail]
  let done = null; // wartet jemand auf die Anmeldung?
  let answer = null; // wartet auf die Antwort unseres Servers
  let deleted = null; // wartet darauf, dass das Konto gelöscht ist
  let sent = null; // prüft den Code, der per SMS oder E-Mail unterwegs ist
  let attempt = 0; // zählt hoch, sobald der Dialog neu auf- oder zugeht

  const session = () => localStorage.getItem(KEY);
  const missing = () => Boolean(required) && (!session() || needPhone || needIdentity);

  function setSession(value) {
    if (value) localStorage.setItem(KEY, value);
    else {
      localStorage.removeItem(KEY);
      localStorage.removeItem(CONTACT_KEY);
      needPhone = false;
      needIdentity = false;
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
    $('#account-phone').textContent = text('phone', t('Bestätigt'), t('Noch nicht bestätigt'));
    const used = Object.keys(IDENTITIES).filter((kind) => ways[kind]);
    $('#account-email').textContent = used.map((kind) => {
      const email = text(kind, '', '');
      return email ? `${email}${kind === 'email' ? '' : ` (${IDENTITIES[kind]})`}` : IDENTITIES[kind];
    }).join(', ') || t('Nicht verbunden');
    $('#btn-change-phone').textContent = ways.phone ? t('Ändern') : t('Bestätigen');
    $('#btn-change-email').textContent = used.length ? t('Ändern') : t('Verbinden');
    $('#btn-change-email').disabled = !ways.phone; // zuerst die Nummer
  }

  function showError(text) {
    error.textContent = text || '';
    error.hidden = !text;
  }

  function busy(on) {
    for (const b of box.querySelectorAll('button:not(#btn-login-cancel)')) b.disabled = on;
  }

  const mode = () => (change ? `change-${change}` : needPhone ? 'phone' : needIdentity ? 'identity' : 'start');

  // start: Anmeldung auswählen oder Nummer, je nachdem was fehlt. email: Adresse eingeben. review: Prüfer.
  // code: SMS oder E-Mail ist unterwegs
  function step(name) {
    const [title, text, button] = TEXTS[mode()];
    $('#login-start').hidden = name !== 'start';
    emailForm.hidden = name !== 'email';
    reviewForm.hidden = name !== 'review';
    codeForm.hidden = name !== 'code';
    const byPhone = ['phone', 'change-phone'].includes(mode());
    for (const [kind, b] of Object.entries(buttons)) b.hidden = byPhone || !offered[kind];
    $('#btn-login-review').hidden = mode() !== 'start' || !offered.review;
    phoneForm.hidden = !byPhone;
    $('#login-sms-note').hidden = !byPhone;
    $('#login-title').textContent = title;
    $('#login-text').textContent = text;
    $('#btn-login-code').textContent = button || t('Weiter');
    showError('');
  }

  function finish(ok) {
    attempt++;
    box.hidden = true;
    sent = null;
    change = null;
    const resolve = done;
    done = null;
    if (resolve) resolve(ok);
  }

  // Fragt den Server und wartet auf seine Antwort, zum Beispiel: Ausweis hin, Sitzung zurück.
  function request(msg) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Zeit abgelaufen')), ANSWER_MS);
      answer = (value, reason) => {
        clearTimeout(timer);
        answer = null;
        if (value) resolve(value);
        else reject(Object.assign(new Error('abgelehnt'), { code: reason && `lily/${reason}` }));
      };
      if (!send(msg)) answer(null);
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
      showError(ERRORS[err.code] || t('Das hat nicht geklappt. Versuch es bitte gleich noch einmal.'));
    } finally {
      if (mine === attempt) busy(false);
    }
  }

  // proof ist der Ausweis von Firebase (token) oder der Code aus der E-Mail (mail, code).
  async function signedIn(kind, { phone: number, email, ...proof }, current) {
    if (!current()) return;
    try {
      fresh = [kind, number || email];
      if (change) {
        await request({ type: 'account:change', ...proof });
      } else if (needPhone) {
        await request({ type: 'login:phone', ...proof });
        needPhone = false;
      } else if (needIdentity) {
        await request({ type: 'account:change', ...proof });
        needIdentity = false;
      } else {
        const { session: value, phone } = await request({ type: 'login', ...proof });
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

  buttons.google.addEventListener('click', () => run(async (current) => {
    await signedIn('google', await firebase.google(mode() !== 'start'), current);
  }));
  buttons.apple.addEventListener('click', () => run(async (current) => {
    await signedIn('apple', await firebase.apple(), current);
  }));
  buttons.email.addEventListener('click', () => {
    step('email');
    emailForm.elements.email.focus();
  });

  // confirm(code) -> Nachweis für signedIn
  function askCode(kind, where, confirm) {
    sent = { kind, confirm };
    step('code');
    const mail = kind === 'email';
    $('#login-code-label').textContent = mail ? t('Code aus der E-Mail') : t('Code aus der SMS');
    $('#login-code-text').textContent = mail ? t`Wir haben dir eine E-Mail an ${where} geschickt. Schau auch im Spam-Ordner nach.` : t`Wir haben dir eine SMS an ${where} geschickt.`;
    $('#btn-login-back').textContent = mail ? t('Andere Adresse oder neuer Code') : t('Andere Nummer oder neuer Code');
    codeForm.reset();
    codeForm.elements.code.focus();
  }

  emailForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const field = emailForm.elements.email;
    const email = field.value.trim();
    if (!email || !field.checkValidity()) return showError(ERRORS['lily/email']);
    run(async (current) => {
      const mail = await request({ type: 'email:send', email, lang });
      if (current()) askCode('email', email, async (code) => ({ mail, code, email }));
    });
  });

  $('#btn-login-review').addEventListener('click', () => {
    reviewForm.reset();
    step('review');
    reviewForm.elements.namedItem('name').focus();
  });
  $('#btn-review-other').addEventListener('click', () => step('start'));
  reviewForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const review = reviewForm.elements.namedItem('name').value.trim();
    const password = reviewForm.elements.password.value;
    run((current) => signedIn('email', { review, password, email: review }, current));
  });

  phoneForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const phone = readPhone(phoneForm.elements.phone.value);
    if (!phone) {
      showError(t('Bitte gib deine Nummer mit Ländervorwahl ein, zum Beispiel +43 oder +49.'));
      return;
    }
    run(async (current) => {
      const sms = await firebase.sendCode(phone);
      if (!current()) return;
      if (sms.known) return void await signedIn('phone', sms.known, current);
      askCode('phone', phone, sms.confirm);
    });
  });

  codeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = codeForm.elements.code.value.replace(/\D/g, '');
    if (code.length !== 6) return showError(t('Der Code hat 6 Ziffern.'));
    run(async (current) => signedIn(sent.kind, await sent.confirm(code), current));
  });

  $('#btn-login-back').addEventListener('click', () => step(sent?.kind === 'email' ? 'email' : 'start'));
  $('#btn-login-other').addEventListener('click', () => step('start'));
  $('#btn-login-cancel').addEventListener('click', () => finish(false));

  $('#btn-logout').addEventListener('click', () => {
    if (!send({ type: 'logout', session: session() })) return toast(t('Keine Verbindung. Versuch es bitte gleich noch einmal.'));
    setSession(null);
    toast(t('Du bist abgemeldet. Dein Profil und deine Chats bleiben auf diesem Gerät.'));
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
    emailForm.reset();
    if (await open()) toast(kind === 'phone' ? t('Deine Nummer ist gespeichert.') : t('Deine neue Anmeldung ist gespeichert.'));
  }
  $('#btn-change-phone').addEventListener('click', () => edit('phone'));
  $('#btn-change-email').addEventListener('click', () => edit('identity'));

  return {
    session,
    /** kinds: { google, apple, email }, ältere Server kennen nur Google */
    setRequired(on, kinds) {
      required = Boolean(on);
      offered = kinds || { google: true };
    },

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
    onWays({ type, ...tags }) {
      ways = tags;
      needPhone = !ways.phone;
      needIdentity = !Object.keys(IDENTITIES).some((kind) => ways[kind]);
      if (fresh && ways[fresh[0]] && fresh[1]) {
        localStorage.setItem(CONTACT_KEY, JSON.stringify({ ...contact(), [fresh[0]]: { text: fresh[1], tag: ways[fresh[0]] } }));
      }
      fresh = null;
      showWays();
    },
    /** Der Server will erst eine bestätigte Nummer */
    phoneMissing() { needPhone = true; },
    identityMissing() { needIdentity = true; },
    onEmailSent(mail) { if (answer) answer(mail); },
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

    /** Steht schon fest, ob dieser Server eine Anmeldung verlangt? */
    known: () => required !== null || Boolean(session()),
    /** Fehlt noch die Anmeldung oder die bestätigte Nummer? */
    missing,

    /** true, sobald man angemeldet ist oder es keine Anmeldung braucht */
    ensure() {
      if (!missing()) return Promise.resolve(true);
      return open();
    },
    cancel: () => finish(false),
    forget: () => setSession(null),
  };
}
