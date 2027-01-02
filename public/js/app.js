import { t } from './i18n.js';
import { $, $$, esc, toast, showScreen, currentScreen, formatTime } from './ui.js';
import { getMicStream, getCameraTrack, stopStream, mediaErrorText } from './media.js';
import { Call } from './rtc.js';
import { VoiceVisualizer } from './visualizer.js';
import { attachSwipe } from './swipe.js';
import { GamesPanel } from './games.js';
import { PromptEditor, renderPartnerProfile } from './profile.js';
import { setupChats, newId } from './chats.js';
import { setupGifs, gifHtml, isSticker } from './gifs.js';
import { imageHtml, rememberImage, forgetImage, ownStickers } from './images.js';
import { setupPlace, rangeText, distanceText } from './place.js';
import { setupCallReactions } from './reactions.js';
import { clips, promptClip } from './clips.js';
import { setVoiceDemo, setVoiceLoader, cancelRecording, stopVoice } from './voice.js';
import { setupLogin } from './login.js';
import { setupPlan } from './plan.js';
import { deviceId, blockedRefs, hasConsent, setupSafety, showBanned } from './safety.js';
import { isNativeApp, isStoreApp, serverBase, setServerBase, wsUrl, localNetworkAllowed } from './server.js';
import { nativePlugin, callService, prepareAudioRoute, openAppSettings } from './native.js';

const params = new URLSearchParams(location.search);

// Nur falls ein älterer Server beim Verbinden keine mitschickt.
const DEFAULT_ICE = [{ urls: 'stun:stun.l.google.com:19302' }];

const state = {
  demo: params.has('demo'),
  device: null,
  profile: null,
  mic: null,
  camTrack: null,
  call: null,
  partner: null,
  lastCall: null, // { call, name, ref } – auch nach dem Auflegen noch meldbar
  remoteVideoTrack: null,
  liked: false,
  likedBy: false, // die andere Person hat schon geliked
  chatLog: [], // Chat des laufenden Gesprächs, falls er gespeichert wird
  matched: false,
  searching: false,
  muted: false,
  camOn: false,
  callStart: 0,
  timer: null,
};

// ---------- Ladeanimation ----------
// In der App bleibt sie, bis der Server geantwortet hat, aber nie länger als vier Sekunden.
// Im Browser verschwindet sie, sobald lily bereit ist.
const SPLASH_MIN = isNativeApp ? 1600 : 0;
function endSplash() {
  const splash = $('#splash');
  if (!splash || splash.dataset.ending) return;
  splash.dataset.ending = '1';
  setTimeout(() => {
    splash.classList.add('done');
    setTimeout(() => splash.remove(), 450);
  }, Math.max(0, SPLASH_MIN - performance.now()));
}
setTimeout(endSplash, isNativeApp ? 4000 : 0);

// ---------- Elemente ----------
const el = {
  form: $('#profile-form'),
  card: $('#partner-card'),
  canvas: $('#voice-canvas'),
  remoteAudio: $('#remote-audio'),
  remoteVideo: $('#remote-video'),
  localVideo: $('#local-video'),
  partnerName: $('#partner-name'),
  partnerAge: $('#partner-age'),
  partnerStatus: $('#partner-status'),
  likeHint: $('#like-hint'),
  timer: $('#call-timer'),
  online: $('#online-count'),
  btnNope: $('#btn-nope'),
  btnLike: $('#btn-like'),
  btnMute: $('#btn-mute'),
  btnCam: $('#btn-cam'),
  btnEnd: $('#btn-end'),
  chatList: $('#chat-list'),
  chatForm: $('#chat-form'),
  chatInput: $('#chat-input'),
  chatDot: $('#chat-dot'),
};

// ---------- Server-Verbindung ----------
let ws = null;
let reconnectDelay = 500;
let reconnectTimer = null;

let connectAttempt = 0;

async function connect({ askLocalNetwork = false } = {}) {
  clearTimeout(reconnectTimer);
  const attempt = ++connectAttempt;
  setServerState('connecting');
  const allowed = await localNetworkAllowed({ ask: askLocalNetwork });
  if (attempt !== connectAttempt) return; // inzwischen neu gestartet
  if (!allowed) {
    // Ohne Erlaubnis ist jeder Versuch zwecklos – erst wieder auf Knopfdruck.
    setServerState('blocked');
    toast(t('lily darf dein lokales Netzwerk nicht nutzen. Erlaube „Geräte im lokalen Netzwerk“ und tippe unten bei „Server“ auf „Speichern & verbinden“.'), 7000);
    return;
  }
  const socket = new WebSocket(wsUrl());
  ws = socket;
  // Falsche Adresse oder PC aus: Der Browser selbst gäbe erst nach Minuten auf.
  const slow = setTimeout(() => dropConnection(socket), 10000);
  socket.onopen = () => {
    uploaded = new Set();
    clearTimeout(slow);
    reconnectDelay = 500;
    setServerState('ok');
    send({ type: 'identify', device: state.device, blocked: blockedRefs(), chats: chats.ids(), session: login.session() });
    chats.resend();
    if (state.searching) join();
  };
  socket.onmessage = (e) => {
    if (ws !== socket) return;
    clearTimeout(pongTimer); // die Leitung lebt
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    handle(msg);
  };
  socket.onclose = () => {
    clearTimeout(slow);
    connectionLost(socket);
  };
}

// Nicht auf das Schließen warten – bei toter Leitung kommt es oft nie an.
function dropConnection(socket) {
  connectionLost(socket);
  socket.close();
}

function connectionLost(socket) {
  if (ws !== socket) return; // ersetzt durch eine neue Verbindung
  ws = null;
  clearTimeout(pongTimer);
  setServerState('down');
  if (state.call) {
    teardownCall();
    toast(t('Verbindung zum Server verloren. Wir suchen neu, sobald sie wieder da ist.'));
    state.searching = true;
    showScreen('search');
  }
  reconnectTimer = setTimeout(connect, reconnectDelay);
  reconnectDelay = Math.min(reconnectDelay * 2, 8000);
}

// Fällt das WLAN aus oder schläft das Handy, merkt der Browser oft nicht, dass die
// Leitung tot ist – man würde ewig weitersuchen. Deshalb regelmäßig nachfragen.
let pongTimer = null;
let serverPongs = false; // ältere Server kennen „ping“ nicht

function checkConnection() {
  if (!isConnected()) return;
  const socket = ws;
  send({ type: 'ping' });
  if (!serverPongs) return;
  clearTimeout(pongTimer);
  const asked = Date.now();
  const waiting = socket.bufferedAmount;
  const patience = state.call ? 20000 : 8000;
  pongTimer = setTimeout(() => {
    // Viel zu spät dran? Dann hat das Handy geschlafen und die Antwort wartet
    // vielleicht schon – lieber noch einmal fragen.
    // Oder eine Aufnahme wird noch hochgeladen und die Leitung ist nur langsam.
    if (Date.now() - asked > patience + 3000 || socket.bufferedAmount < waiting) checkConnection();
    else dropConnection(socket);
  }, patience);
}
setInterval(checkConnection, 25000);
window.addEventListener('online', () => {
  if (isConnected()) checkConnection();
  else if (!ws && !serverStateEl.classList.contains('blocked')) connect();
});

function reconnect() {
  const old = ws;
  ws = null;
  if (old) old.close();
  reconnectDelay = 500;
  connect({ askLocalNetwork: true });
}

const isConnected = () => ws && ws.readyState === WebSocket.OPEN;

function send(msg) {
  if (!isConnected()) return false;
  ws.send(JSON.stringify(msg));
  return true;
}

// Aufnahmen aus dem Profil, die der Server über diese Verbindung schon hat
let uploaded = new Set();

async function join() {
  const socket = ws;
  const used = state.profile.prompts.filter((p) => p.audio).map((p) => p.audio.id);
  for (const id of used) {
    if (uploaded.has(id)) continue;
    const clip = await clips.get(promptClip(id)).catch(() => null);
    if (ws !== socket || !state.searching) return; // neu verbunden oder abgebrochen
    if (clip) send({ type: 'clip:put', id, ...clip });
  }
  uploaded = new Set(used); // andere vergisst der Server beim Beitreten
  send({ type: 'join', profile: { ...state.profile, ...(state.wide && { range: 0 }) }, device: state.device, blocked: blockedRefs() });
}

// Aufnahmen der anderen Person kommen erst, wenn man sie antippt.
const partnerClips = new Map(); // ID -> { promise, resolve }
function partnerClip(key) {
  const id = key.slice('partner:'.length);
  if (!partnerClips.has(id)) {
    const entry = {};
    entry.promise = new Promise((resolve) => { entry.resolve = resolve; });
    partnerClips.set(id, entry);
    const failed = () => {
      partnerClips.delete(id); // beim nächsten Tipp neu versuchen
      entry.resolve(null);
    };
    const timer = setTimeout(failed, 20000);
    entry.promise.then(() => clearTimeout(timer));
    if (!send({ type: 'clip:get', id })) failed();
  }
  return partnerClips.get(id)?.promise ?? null;
}
setVoiceLoader('partner', partnerClip);

// Server-Einstellung (nur in der App sichtbar)
const serverBox = $('#server-box');
const serverInput = $('#server-url');
const serverStateEl = $('#server-state');

function setServerState(s) {
  if (s === 'ok') $('#search-note').hidden = true;
  if (s === 'down') {
    $('#search-note').hidden = false;
    el.online.textContent = '–';
  }
  if (!isNativeApp) return;
  serverStateEl.className = `server-state ${s}`;
  serverStateEl.textContent = {
    ok: 'verbunden',
    down: t('nicht erreichbar'),
    connecting: t('verbinde …'),
    blocked: t('kein Zugriff aufs lokale Netz'),
  }[s];
  $('#btn-net-settings').hidden = s !== 'blocked';
  if (s === 'blocked') serverBox.open = true;
}

if (isNativeApp) {
  serverBox.hidden = isStoreApp;
  serverInput.value = serverBase();
  $('#btn-net-settings').addEventListener('click', openAppSettings);
  $('#btn-app-settings').addEventListener('click', openAppSettings);
  $('#btn-server-save').addEventListener('click', () => {
    const saved = setServerBase(serverInput.value);
    if (!saved) {
      toast(t('Das ist keine gültige Adresse, z. B. http://192.168.0.10:3000'));
      return;
    }
    serverInput.value = saved;
    reconnect();
  });
}

function handle(msg) {
  switch (msg.type) {
    case 'hello':
      endSplash();
      el.online.textContent = msg.online;
      gifs.setKey(msg.giphy);
      login.setRequired(msg.login, msg.ways);
      showMe();
      for (const a of $$('[data-abo]')) a.hidden = !msg.abo;
      checkConnection();
      break;
    case 'session':
      login.onSession(msg);
      break;
    case 'account:delete-failed':
      login.onDeleteFailed();
      break;
    case 'plan':
      plan.update(msg);
      break;
    case 'limit':
      goHome();
      plan.reached(msg);
      break;
    case 'plan:url':
      plan.page(msg.url);
      break;
    case 'plan:failed':
      plan.failed();
      break;
    case 'phone:ok':
    case 'account:changed':
      login.onDone();
      break;
    case 'ways':
      login.onWays(msg);
      showMe();
      break;
    case 'email:sent':
      login.onEmailSent(msg.mail);
      break;
    case 'login:failed':
      login.onFailed(msg.reason);
      break;
    case 'pong':
      serverPongs = true;
      break;
    case 'queued':
      el.online.textContent = msg.online;
      if (state.searching && currentScreen() !== 'chats') showScreen('search');
      showRange();
      break;
    case 'place:results':
      place.onResults(msg);
      break;
    case 'place:near':
      place.onNear(msg);
      break;
    case 'paired':
      onPaired(msg);
      break;
    case 'signal':
      if (state.call) state.call.handleSignal(msg.data);
      break;
    case 'liked':
      onLiked();
      break;
    case 'partner-liked':
      onPartnerLiked();
      break;
    case 'match':
      onMatch();
      break;
    case 'partner-left':
      onPartnerLeft(msg);
      break;
    case 'chat':
      addChat(msg, 'them');
      break;
    case 'clip': {
      const entry = partnerClips.get(msg.id);
      if (!msg.clip) partnerClips.delete(msg.id);
      if (entry) entry.resolve(msg.clip);
      break;
    }
    case 'react':
      if (state.call) reactions.fly(msg.e);
      break;
    case 'chat:active':
    case 'chat:msg':
    case 'chat:delivered':
    case 'chat:gone':
      chats.handle(msg);
      break;
    case 'game:state':
      games.update(msg);
      break;
    case 'game:ended':
      games.ended(msg.by);
      break;
    case 'game:error':
      toast(t(msg.message));
      break;
    case 'reported':
      toast(t`Danke, wir prüfen das. ${msg.name || t('Die Person')} begegnet dir nicht mehr.`, 4500);
      break;
    case 'blocked':
      toast(t`${msg.name} ist blockiert und begegnet dir nicht mehr.`);
      break;
    case 'feedback:ok':
      toast(t('Danke! Deine Nachricht ist angekommen.'));
      break;
    case 'banned':
      teardownCall();
      goHome();
      showBanned(msg.until);
      break;
    case 'error':
      goHome();
      if (['login', 'phone', 'identity'].includes(msg.code)) {
        if (msg.code === 'login') login.forget(); // die Sitzung gilt nicht mehr
        else if (msg.code === 'identity') login.identityMissing();
        else login.phoneMissing();
        login.ensure().then((ok) => { if (ok) startWithMic(); });
      } else toast(t(msg.message));
      break;
    default:
      break;
  }
}

// ---------- Visualisierung, Swipe, Spiele ----------
const visualizer = new VoiceVisualizer(el.canvas, {
  onLocalLevel: (lvl) => el.btnMute.style.setProperty('--lvl', state.muted ? 0 : lvl.toFixed(2)),
});

const swipe = attachSwipe(el.card, {
  canSwipe: (dir) => {
    if (!state.call) return false;
    if (dir === 'right') return state.matched || !state.liked;
    return true;
  },
  onLeft: () => skipPartner(),
  rightLeaves: () => state.matched,
  onRight: () => (state.matched ? keepPartner() : send({ type: 'swipe', dir: 'right' })),
});

const games = new GamesPanel($('#panel-games'), {
  send,
  partnerName: () => (state.partner ? state.partner.name : t('Die andere Person')),
  pickColor,
  onGameStarted: () => selectTab('games'),
});

// ---------- Start ----------
const promptEditor = new PromptEditor({ onChange: () => showMe() });

const saveProfile = () => {
  localStorage.setItem('lily.profile', JSON.stringify(readBasics()));
  showMe();
};
const place = setupPlace({ send, onChange: () => saveProfile() });

function loadProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem('lily.profile'));
    if (!saved) return;
    const f = el.form.elements;
    f.name.value = saved.name || '';
    f.age.value = saved.age || '';
    place.load(saved);
    for (const key of ['gender', 'seeking']) {
      const input = el.form.querySelector(`input[name="${key}"][value="${saved[key]}"]`);
      if (input) input.checked = true;
    }
  } catch {
    /* kein gespeichertes Profil */
  }
}

const readBasics = () => {
  const f = new FormData(el.form);
  return {
    name: String(f.get('name')).trim(),
    age: Number(f.get('age')) || '',
    gender: f.get('gender'),
    seeking: f.get('seeking'),
    ...place.value(),
  };
};

// Leerzeichen allein sind kein Name.
function profileComplete() {
  const { name } = el.form.elements;
  name.setCustomValidity(name.value && !name.value.trim() ? t('Bitte gib deinen Vornamen ein.') : '');
  return el.form.checkValidity();
}

// Kurzfassung des eigenen Profils auf der Startseite
function showMe() {
  const complete = profileComplete();
  const me = readBasics();
  $('#me-card').hidden = !complete;
  // Mitten in der Anmeldung abgebrochen: Ins Profil kommt man noch nicht, löschen muss trotzdem gehen.
  $('#btn-delete-start').hidden = !(login.session() && login.missing() && !me.name);
  $('#new-hint').hidden = complete;
  const signIn = login.missing(); // die Anmeldung kommt vor dem Profil
  $('#btn-start span').textContent = complete ? t('Mikrofon an & loslegen') : signIn ? t('Anmelden') : me.name ? t('Profil ergänzen') : t('Profil anlegen');
  $('#new-hint').textContent = signIn ? t('Zuerst meldest du dich an und bestätigst deine Handynummer. Danach legst du dein Profil an.') : me.name ? t('In deinem Profil fehlt noch etwas, zum Beispiel dein Standort.') : t('Leg zuerst kurz dein Profil an. Das dauert keine Minute.');
  if (!complete) return;
  const n = promptEditor.value().length;
  $('#me-card i').textContent = [...me.name][0];
  $('#me-card b').textContent = `${me.name}, ${me.age}`;
  $('#me-card small').textContent = [
    { w: t('Sucht Frauen'), m: t('Sucht Männer'), all: t('Sucht alle') }[me.seeking],
    me.range ? t`${rangeText(me.range)} um ${me.place.name}` : me.place.name,
    n ? t`${n} {0|Prompt|Prompts}` : t('keine Prompts'),
  ].join(' · ');
}

el.form.addEventListener('input', (e) => {
  if (e.target.closest('#prompt-list')) return; // speichert der Editor
  saveProfile();
});
el.form.addEventListener('submit', (e) => {
  e.preventDefault(); // der Browser hat schon geprüft, ob alles ausgefüllt ist
  navigate('search');
});
$('#me-card').addEventListener('click', () => navigate('profile'));
$('#btn-delete-start').addEventListener('click', () => $('#btn-delete').click());

// Ein neues Profil gibt es erst nach der Anmeldung mit bestätigter Handynummer.
async function createProfile() {
  if (!login.known()) {
    toast(t('lily verbindet sich noch mit dem Server. Versuch es bitte gleich noch einmal.'), 4500);
    return;
  }
  const signIn = login.missing();
  if (!await login.ensure()) return;
  showMe();
  openProfile();
  if (signIn) toast(t('Geschafft! Jetzt fehlt nur noch dein Profil.'));
  else if (readBasics().name) el.form.reportValidity();
}

$('#btn-start').addEventListener('click', async () => {
  if (!profileComplete()) return void await createProfile();
  state.profile = { ...readBasics(), prompts: promptEditor.value() };
  if (isNativeApp && !isStoreApp && !isConnected()) {
    serverBox.open = true;
    toast(t('Keine Verbindung zum lily-Server. Prüfe unten die Server-Adresse.'), 4500);
    return;
  }
  if (await login.ensure()) await startWithMic();
});

// ---------- Navigation: Suche, Chats, Profil ----------
function openProfile() {
  if (state.searching) {
    cancelSearch();
    toast(t('Suche angehalten, solange du dein Profil bearbeitest.'));
  }
  showScreen('profile');
}

function navigate(tab) {
  if (state.call) return;
  cancelRecording();
  stopVoice();
  chats.close();
  if (tab === 'chats') return void chats.open(); // die Suche läuft dabei weiter
  if (tab === 'profile') {
    // Ein angefangenes Profil bleibt offen, damit man seine Daten auch ohne Anmeldung löschen kann.
    if (readBasics().name) openProfile();
    else createProfile();
    return;
  }
  showScreen(state.searching ? 'search' : 'start');
}
for (const b of $$('[data-nav]')) b.addEventListener('click', () => navigate(b.dataset.nav));

async function startWithMic() {
  try {
    if (!state.mic) {
      if (!state.demo) await prepareAudioRoute();
      state.mic = await getMicStream({ demo: state.demo });
    }
  } catch (err) {
    const blocked = isNativeApp && err.name === 'NotAllowedError';
    $('#btn-app-settings').hidden = !blocked;
    $('#btn-retry-mic').classList.toggle('primary', !blocked);
    $('#media-text').textContent = mediaErrorText(err);
    $('#media-overlay').hidden = false;
    return;
  }
  state.mic.getAudioTracks()[0].enabled = !state.muted;
  visualizer.setLocal(state.mic);
  startSearch();
}

$('#btn-retry-mic').addEventListener('click', () => {
  $('#media-overlay').hidden = true;
  startWithMic();
});
$('#btn-demo').addEventListener('click', () => {
  $('#media-overlay').hidden = true;
  state.demo = true;
  setVoiceDemo(true);
  startWithMic();
});

// Zeigt den Umkreis. Findet sich darin eine Weile niemand, kann man ihn für diese Suche aufheben.
let wideTimer = null;
function showRange() {
  const { place: from, range } = state.profile;
  const limited = Boolean(range) && !state.wide;
  $('#search-range').hidden = !range;
  $('#search-range').textContent = limited ? t`Im Umkreis von ${rangeText(range)} um ${from.name}` : t('Wir suchen gerade überall.');
  $('#btn-wide').hidden = true;
  clearTimeout(wideTimer);
  if (!limited) return;
  wideTimer = setTimeout(() => {
    $('#search-range').textContent = t`Im Umkreis von ${rangeText(range)} um ${from.name} ist gerade niemand frei.`;
    $('#btn-wide').hidden = false;
  }, 15000);
}
$('#btn-wide').addEventListener('click', () => {
  state.wide = true;
  showRange();
  join();
});

function startSearch() {
  state.searching = true;
  state.wide = false;
  showRange();
  showScreen('search');
  join();
}

function cancelSearch() {
  send({ type: 'cancel' });
  goHome();
}
$('#btn-cancel').addEventListener('click', cancelSearch);

function goHome() {
  state.searching = false;
  stopStream(state.mic);
  state.mic = null;
  visualizer.setLocal(null);
  showScreen('start');
}

// ---------- Anruf ----------
function onPaired(msg) {
  if (!state.searching) {
    // Im selben Moment abgebrochen: Niemand soll auf uns warten.
    send({ type: 'leave' });
    return;
  }
  teardownCall();
  if (cancelRecording()) toast(t('Es geht los! Deine angefangene Aufnahme wurde verworfen.'));
  chats.close();
  state.searching = false;
  state.partner = msg.partner;
  state.lastCall = { call: msg.call, name: msg.partner.name, age: msg.partner.age, ref: msg.ref };
  $('#btn-report-last').textContent = t`${msg.partner.name} melden oder blockieren`;
  $('#btn-report-last').hidden = false;
  state.liked = false;
  state.matched = false;

  el.partnerName.textContent = msg.partner.name;
  el.partnerAge.textContent = msg.partner.age;
  const { distance } = msg.partner;
  $('#partner-dist').hidden = distance === undefined;
  $('#partner-dist').textContent = distance === undefined ? '' : distanceText(distance);
  setStatus(t('Verbinde …'));
  el.card.className = 'partner-card';
  el.likeHint.hidden = true;
  el.btnCam.hidden = true;
  el.btnEnd.hidden = true;
  resetChat();
  games.reset();
  renderPartnerProfile($('#panel-profile'), msg.partner);
  selectTab(msg.partner.prompts && msg.partner.prompts.length ? 'profile' : 'games');

  state.call = new Call({
    iceServers: msg.iceServers || DEFAULT_ICE,
    relayOnly: msg.relayOnly,
    audioTrack: state.mic.getAudioTracks()[0],
    initiator: msg.initiator,
    sendSignal: (data) => send({ type: 'signal', data }),
    onTrack,
    onStateChange,
  });
  if (msg.initiator) state.call.start();

  state.callStart = Date.now();
  el.timer.textContent = '00:00';
  clearInterval(state.timer);
  state.timer = setInterval(() => {
    el.timer.textContent = formatTime(Date.now() - state.callStart);
  }, 1000);

  visualizer.connected = false;
  visualizer.start();
  keepScreenOn(true);
  callService.start(callNote());
  showScreen('call');
}

const callNote = () => (state.matched
  ? t`Match mit ${state.partner.name} 💞 Gespräch läuft`
  : t`Gespräch mit ${state.partner.name} läuft`);

// Bildschirm während eines Anrufs anlassen – sonst pausiert das Handy die App
// und das Gespräch bricht ab.
let wakeLock = null;
let wantScreenOn = false;
async function keepScreenOn(on) {
  wantScreenOn = on;
  if (!('wakeLock' in navigator)) return;
  try {
    if (on && !wakeLock) {
      const lock = await navigator.wakeLock.request('screen');
      if (!wantScreenOn || wakeLock) {
        // inzwischen aufgelegt oder schon eine Sperre aktiv
        lock.release();
        return;
      }
      wakeLock = lock;
      lock.addEventListener('release', () => {
        if (wakeLock === lock) wakeLock = null;
      });
    } else if (!on && wakeLock) {
      const lock = wakeLock;
      wakeLock = null;
      await lock.release();
    }
  } catch {
    /* z. B. Akkusparmodus – dann eben ohne */
  }
}
// Android gibt die Sperre frei, wenn die App kurz im Hintergrund war.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  checkConnection();
  if (state.call) {
    keepScreenOn(true);
    callService.start(callNote()); // falls der Anruf im Hintergrund begonnen hat
  }
  // Zurück aus den Einstellungen? Dann prüfen, ob der Zugriff jetzt erlaubt ist.
  if (isNativeApp && serverStateEl.classList.contains('blocked')) connect();
});

function onTrack(track) {
  if (track.kind === 'audio') {
    const stream = new MediaStream([track]);
    el.remoteAudio.srcObject = stream;
    el.remoteAudio.play().catch(() => toast(t('Tippe irgendwo, um den Ton zu aktivieren.')));
    visualizer.setRemote(stream);
  } else if (track.kind === 'video') {
    state.remoteVideoTrack = track;
    track.onunmute = () => {
      if (state.matched) el.card.classList.add('has-video');
    };
    track.onmute = () => el.card.classList.remove('has-video');
    if (state.matched) showRemoteVideo();
  }
}

function onStateChange(s) {
  if (s === 'connected') {
    visualizer.connected = true;
    showLikeStatus();
  } else if (s === 'failed') {
    visualizer.connected = false;
    setStatus(t('Verbindung fehlgeschlagen'));
    toast(state.call && state.call.wasConnected
      ? t('Die Verbindung ist abgebrochen und kam nicht zurück.')
      : t('Es kam keine Verbindung zustande. Versuch es mit der nächsten Person.'), 6000);
  } else if (s === 'disconnected') {
    visualizer.connected = false;
    setStatus(t('Verbindung wackelt …'));
  }
}

const MATCH_STATUS = t('Match · Kameras an');

function setStatus(text, kind = '') {
  el.partnerStatus.textContent = text;
  el.partnerStatus.className = `partner-status ${kind}`;
}

function showLikeStatus() {
  if (state.matched) setStatus(MATCH_STATUS, 'love');
  else if (state.likedBy) setStatus(t`${state.partner.name} wartet auf dein ♥`, 'love');
  else if (state.liked) setStatus(t('Du hast ♥ gegeben'), 'love');
  else setStatus(t('Nur Stimme · Kamera aus'), 'ok');
}

function onPartnerLiked() {
  if (!state.call || state.matched) return;
  state.likedBy = true;
  $('#liked-you-text').textContent = t`${state.partner.name} mag dich und wartet auf dein ♥`;
  $('#liked-you').hidden = false;
  el.card.classList.add('liked-by');
  el.btnLike.classList.add('wanted');
  showLikeStatus();
}

function clearPartnerLike() {
  state.likedBy = false;
  $('#liked-you').hidden = true;
  el.card.classList.remove('liked-by');
  el.btnLike.classList.remove('wanted');
}

function onLiked() {
  state.liked = true;
  el.btnLike.classList.add('active');
  setStatus(t('Du hast ♥ gegeben'), 'love');
  el.likeHint.textContent = t`Du magst ${state.partner.name}. Swipt ${state.partner.name} auch nach rechts, gehen eure Kameras an.`;
  el.likeHint.hidden = false;
}

// Nach dem Match bedeutet „rechts“: Chat behalten
function setLikeMeaning(keeps) {
  el.btnLike.classList.remove('active');
  el.btnLike.title = keeps ? t('Chat behalten und weiter (→)') : t('Gefällt mir (→)');
  el.btnLike.setAttribute('aria-label', keeps ? t('Chat behalten und weiter') : t('Nach rechts swipen'));
  $('#stamp-right').textContent = keeps ? t('BEHALTEN') : t('LIKE');
}

async function onMatch() {
  state.matched = true;
  clearPartnerLike();
  setLikeMeaning(true);
  el.likeHint.textContent = t('→ Chat behalten und weiter · ← nächste Person');
  el.likeHint.hidden = false;
  el.btnCam.hidden = false;
  el.btnEnd.hidden = false;
  setStatus(MATCH_STATUS, 'love');
  callService.update(callNote());
  addChat(t`Ihr habt ein Match mit ${state.partner.name}! 💞`, 'sys');

  $('#match-text').textContent = t`Du und ${state.partner.name} habt beide nach rechts geswipt. Eure Kameras gehen jetzt an.`;
  const overlay = $('#match-overlay');
  overlay.hidden = false;
  setTimeout(() => { overlay.hidden = true; }, 2800);

  showRemoteVideo();
  await setCamera(true);
}

function showRemoteVideo() {
  if (!state.remoteVideoTrack) return;
  el.remoteVideo.srcObject = new MediaStream([state.remoteVideoTrack]);
  el.remoteVideo.play().catch(() => {});
  if (!state.remoteVideoTrack.muted) el.card.classList.add('has-video');
}
el.remoteVideo.addEventListener('resize', () => {
  if (state.matched && el.remoteVideo.videoWidth) el.card.classList.add('has-video');
});

async function setCamera(on) {
  if (!state.call) return;
  if (on) {
    try {
      state.camTrack = await getCameraTrack({ demo: state.demo, label: state.profile.name });
    } catch {
      toast(t('Deine Kamera konnte nicht gestartet werden. Ihr hört euch aber weiter.'));
      return;
    }
    if (!state.call) {
      state.camTrack.stop();
      state.camTrack = null;
      return;
    }
    await state.call.setVideoTrack(state.camTrack);
    el.localVideo.srcObject = new MediaStream([state.camTrack]);
    el.card.classList.add('cam-on');
    state.camOn = true;
  } else {
    if (state.call) await state.call.setVideoTrack(null);
    if (state.camTrack) state.camTrack.stop();
    state.camTrack = null;
    el.localVideo.srcObject = null;
    el.card.classList.remove('cam-on');
    state.camOn = false;
  }
  el.btnCam.classList.toggle('off', !state.camOn);
  el.btnCam.title = state.camOn ? t('Kamera aus') : t('Kamera an');
}

function skipPartner() {
  if (!state.call) return;
  send({ type: 'swipe', dir: 'left' });
  teardownCall();
  state.searching = true; // der Server reiht uns automatisch neu ein
  showScreen('search');
}

// Noch einmal nach rechts: Chat speichern, dann kommt die nächste Person.
function keepPartner() {
  if (!state.call) return;
  if (!send({ type: 'keep', call: state.lastCall.call })) {
    toast(t('Keine Verbindung. Versuch es bitte gleich noch einmal.'));
    return;
  }
  chats.add(state.lastCall, state.chatLog);
  toast(t`Chat gespeichert. Behält ${state.partner.name} ihn auch, könnt ihr weiterschreiben.`, 4500);
  teardownCall();
  state.searching = true; // der Server reiht uns automatisch neu ein
  showScreen('search');
}

function closeKeep(keep) {
  $('#keep-overlay').hidden = true;
  const { call } = state.lastCall;
  if (keep) {
    chats.add(state.lastCall, state.chatLog);
    send({ type: 'chat:join', chat: call });
    toast(t`Chat mit ${state.lastCall.name} gespeichert.`);
  } else {
    send({ type: 'chat:leave', chat: call });
  }
  startSearch();
}
$('#btn-keep').addEventListener('click', () => closeKeep(true));
$('#btn-keep-no').addEventListener('click', () => closeKeep(false));

function onPartnerLeft(msg) {
  if (!state.call) {
    // Beide haben im selben Moment gewischt: Der Server hat uns noch nicht eingereiht.
    if (state.searching) join();
    return;
  }
  const name = state.partner ? state.partner.name : t('Die Person');
  const wasMatch = msg.wasMatch || state.matched;
  teardownCall();
  if (msg.reason === 'kept') {
    $('#keep-title').textContent = t`${name} möchte in Kontakt bleiben`;
    $('#keep-text').textContent = t`${name} hat euren Chat behalten. Behältst du ihn auch, könnt ihr euch weiter schreiben.`;
    $('#keep-overlay').hidden = false;
  } else if (wasMatch && msg.reason !== 'skipped') {
    showEnded(t('Anruf beendet'), t`${name} hat aufgelegt. Schön, dass ihr euch kennengelernt habt!`);
  } else {
    toast(msg.reason === 'skipped' ? t`${name} ist weitergezogen. Wir suchen jemand Neues.` : t`${name} ist nicht mehr da. Wir suchen jemand Neues.`);
    startSearch();
  }
}

function showEnded(title, text) {
  $('#btn-report-ended').hidden = false;
  $('#ended-title').textContent = title;
  $('#ended-text').textContent = text;
  $('#ended-overlay').hidden = false;
}

function teardownCall() {
  if (state.call) state.call.close();
  state.call = null;
  if (state.camTrack) state.camTrack.stop();
  state.camTrack = null;
  state.camOn = false;
  state.remoteVideoTrack = null;
  state.matched = false;
  state.liked = false;
  clearPartnerLike();
  setLikeMeaning(false);
  $('#match-overlay').hidden = true;
  el.remoteAudio.srcObject = null;
  el.remoteVideo.srcObject = null;
  el.localVideo.srcObject = null;
  el.card.className = 'partner-card';
  el.card.style.transform = '';
  visualizer.setRemote(null);
  visualizer.stop();
  clearInterval(state.timer);
  games.reset();
  gifs.cancel();
  reactions.reset();
  stopVoice();
  partnerClips.clear();
  keepScreenOn(false);
  callService.stop();
}

// ---------- Bedienelemente ----------
el.btnNope.addEventListener('click', () => swipe.fling('left'));
el.btnLike.addEventListener('click', () => swipe.fling('right'));

el.btnMute.addEventListener('click', () => {
  state.muted = !state.muted;
  if (state.mic) state.mic.getAudioTracks()[0].enabled = !state.muted;
  el.btnMute.classList.toggle('off', state.muted);
  el.btnMute.title = state.muted ? t('Stummschaltung aufheben') : t('Stummschalten');
});

el.btnCam.addEventListener('click', () => setCamera(!state.camOn));

el.btnEnd.addEventListener('click', () => {
  send({ type: 'leave' });
  const name = state.partner ? state.partner.name : '';
  teardownCall();
  showEnded(t('Anruf beendet'), t`Du hast das Gespräch mit ${name} beendet.`);
});

$('#btn-again').addEventListener('click', () => {
  $('#ended-overlay').hidden = true;
  startSearch();
});
$('#btn-home').addEventListener('click', () => {
  $('#ended-overlay').hidden = true;
  goHome();
});

// Melden und Blockieren: im Gespräch, nach dem Auflegen und während der nächsten Suche
const safety = setupSafety({
  send,
  async onWipe() {
    if (!await login.deleteAccount()) {
      toast(t('Dein Konto konnten wir gerade nicht löschen. Prüf deine Verbindung und versuch es noch einmal.'), 5000);
      return false;
    }
    chats.leaveAll();
    await clips.clear().catch(() => {});
    return true;
  },
  onAvoid(person) {
    chats.remove(person.call);
    if (state.lastCall !== person) return; // aus einem gespeicherten Chat
    if (!$('#keep-overlay').hidden) return void closeKeep(false);
    $('#btn-report-last').hidden = true;
    $('#btn-report-ended').hidden = true;
    if (!state.call) return; // ihr redet schon nicht mehr
    teardownCall();
    state.searching = true; // der Server reiht uns automatisch neu ein
    showScreen('search');
  },
});
const login = setupLogin({ send, onChange: () => showAccount() });
const plan = setupPlan({ send });
const showAccount = () => {
  $('#btn-logout').hidden = !login.session();
  if (!login.session()) plan.clear();
  showMe();
  if (currentScreen() === 'profile' && login.missing() && !readBasics().name) showScreen('start');
};
showAccount();
const gifs = setupGifs();
const reactions = setupCallReactions({ onReact: (e) => Boolean(state.call) && send({ type: 'react', e }) });
const chats = setupChats({ send, pickGif: () => gifs.pick({ own: true }), onReport: (person) => safety.openReport(person) });

for (const id of ['#btn-report', '#btn-report-last', '#btn-report-ended', '#btn-report-keep']) {
  $(id).addEventListener('click', () => { if (state.lastCall) safety.openReport(state.lastCall); });
}

// Tastatur: ← weiter, → like (nach dem Match: Chat behalten)
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea') || !state.call || $('.overlay:not([hidden])')) return;
  if (!$('#screen-call').classList.contains('active')) return;
  if (e.key === 'ArrowLeft') swipe.fling('left');
  if (e.key === 'ArrowRight') swipe.fling('right');
});

// Android: Zurück-Taste. Ohne das schließt „Zurück“ die App – und beendet
// damit mitten im Gespräch den Anruf.
const appPlugin = nativePlugin('App');
if (appPlugin) appPlugin.addListener('backButton', onBackButton);

function onBackButton() {
  const open = (id) => !$(id).hidden;
  for (const id of ['#report-overlay', '#feedback-overlay', '#delete-overlay', '#chat-delete-overlay', '#notice-overlay']) {
    if (open(id)) return void ($(id).hidden = true);
  }
  if (!hasConsent()) return void appPlugin.exitApp();
  if (open('#prompt-overlay')) return void promptEditor.closePicker();
  if (open('#plan-overlay')) return void plan.close();
  if (open('#login-overlay')) return void login.cancel();
  if (open('#phone-overlay')) return void $('#btn-phone-cancel').click();
  if (open('#gif-overlay')) return void gifs.cancel();
  if (open('#color-overlay')) return void $('#color-overlay').click(); // Farbwahl abbrechen
  if (open('#media-overlay')) return void ($('#media-overlay').hidden = true);
  if (open('#keep-overlay')) return void closeKeep(false);
  if (open('#ended-overlay')) return void $('#btn-home').click();
  if (state.call) {
    toast(state.matched ? t('Zum Auflegen tippe auf den roten Hörer.') : t('Zum Weiterziehen tippe auf ✕.'));
    return;
  }
  if (currentScreen() === 'chats' && chats.back()) return;
  if (['chats', 'profile'].includes(currentScreen())) return void navigate('search');
  if (state.searching) return void cancelSearch();
  appPlugin.exitApp();
}

// Farbwahl fürs Kartenduell
function pickColor() {
  const overlay = $('#color-overlay');
  overlay.hidden = false;
  return new Promise((resolve) => {
    const onClick = (e) => {
      const b = e.target.closest('[data-color]');
      if (!b && e.target !== overlay) return;
      overlay.hidden = true;
      overlay.removeEventListener('click', onClick);
      resolve(b ? b.dataset.color || null : null);
    };
    overlay.addEventListener('click', onClick);
  });
}

// ---------- Tabs & Chat ----------
function selectTab(name) {
  for (const t of $$('.tab')) t.classList.toggle('active', t.dataset.tab === name);
  for (const p of $$('.panel')) p.classList.toggle('active', p.id === `panel-${name}`);
  if (name === 'chat') {
    el.chatDot.hidden = true;
    el.chatList.scrollTop = el.chatList.scrollHeight;
  }
}
for (const t of $$('.tab')) t.addEventListener('click', () => selectTab(t.dataset.tab));

function resetChat() {
  for (const m of state.chatLog) if (m.image) forgetImage(`call:${m.id}`);
  state.chatLog = [];
  el.chatList.innerHTML = `<li class="chat-empty">${t('Kein Mikro zur Hand? Hier könnt ihr auch schreiben.')}</li>`;
  el.chatDot.hidden = true;
}

// content: Text oder { id, text, gif, image }
function addChat(content, who) {
  const { id = newId(), text, gif, image } = typeof content === 'string' ? { text: content } : content;
  const empty = el.chatList.querySelector('.chat-empty');
  if (empty) empty.remove();
  if (who !== 'sys') state.chatLog.push({ id, me: who === 'me', text, ...(gif && { gif }), ...(image && { image }), at: Date.now() });
  const li = document.createElement('li');
  if (image) rememberImage(`call:${id}`, image);
  li.className = gif || image ? `${who} has-gif${image || isSticker(gif) ? ' has-sticker' : ''}` : who;
  li.innerHTML = image ? imageHtml(`call:${id}`, image) : gif ? gifHtml(gif) : esc(text);
  el.chatList.append(li);
  el.chatList.scrollTop = el.chatList.scrollHeight;
  if (who === 'them' && !$('#panel-chat').classList.contains('active')) el.chatDot.hidden = false;
}

el.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = el.chatInput.value.trim();
  if (!text || !state.call) return;
  const id = newId();
  send({ type: 'chat', text, id });
  addChat({ id, text }, 'me');
  el.chatInput.value = '';
});
$('#btn-call-gif').addEventListener('click', async () => {
  const { call } = state;
  const choice = await gifs.pick({ own: state.matched });
  if (!choice || !call || state.call !== call) return;
  const id = newId();
  send({ type: 'chat', ...choice, id });
  addChat({ id, text: '', ...choice }, 'me');
});

// Autoplay-Sperre lösen, falls der Browser den Ton blockiert hat
document.addEventListener('pointerdown', () => {
  if (el.remoteAudio.srcObject && el.remoteAudio.paused) el.remoteAudio.play().catch(() => {});
  visualizer.ensureContext();
}, { passive: true });

// ---------- Los ----------
async function init() {
  loadProfile();
  showMe();
  setVoiceDemo(state.demo);
  clips.prune([...promptEditor.clipKeys(), ...chats.clipKeys(), ...ownStickers.clipKeys()]).catch(() => {});
  $('#btn-demo').hidden = isStoreApp;
  if (state.demo) $('#start-hint').textContent = t('Demo-Modus: Testton statt Mikrofon, gezeichnete Kamera.');
  state.device = await deviceId(); // vor dem Verbinden, sonst greift eine Blockierung nicht
  connect();
}

init();
