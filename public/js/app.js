import { $, $$, esc, toast, showScreen, formatTime } from './ui.js';
import { getMicStream, getCameraTrack, stopStream, mediaErrorText } from './media.js';
import { Call } from './rtc.js';
import { VoiceVisualizer } from './visualizer.js';
import { attachSwipe } from './swipe.js';
import { GamesPanel } from './games.js';
import { PromptEditor, renderPartnerProfile } from './profile.js';
import { isNativeApp, serverBase, setServerBase, wsUrl, localNetworkAllowed } from './server.js';
import { nativePlugin, callService, prepareAudioRoute, openAppSettings } from './native.js';

const params = new URLSearchParams(location.search);

const state = {
  demo: params.has('demo'),
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  profile: null,
  mic: null,
  camTrack: null,
  call: null,
  partner: null,
  remoteVideoTrack: null,
  liked: false,
  matched: false,
  searching: false,
  muted: false,
  camOn: false,
  callStart: 0,
  timer: null,
};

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
    toast('lily darf dein lokales Netzwerk nicht nutzen. Erlaube „Geräte im lokalen Netzwerk“ und tippe unten bei „Server“ auf „Speichern & verbinden“.', 7000);
    return;
  }
  const socket = new WebSocket(wsUrl());
  ws = socket;
  // Falsche Adresse oder PC aus: Der Browser selbst gäbe erst nach Minuten auf.
  const slow = setTimeout(() => dropConnection(socket), 10000);
  socket.onopen = () => {
    clearTimeout(slow);
    reconnectDelay = 500;
    setServerState('ok');
    loadConfig();
    if (state.searching) send({ type: 'join', profile: state.profile });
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
    toast('Verbindung zum Server verloren. Wir suchen neu, sobald sie wieder da ist.');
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
  const patience = state.call ? 20000 : 8000;
  pongTimer = setTimeout(() => {
    // Viel zu spät dran? Dann hat das Handy geschlafen und die Antwort wartet
    // vielleicht schon – lieber noch einmal fragen.
    if (Date.now() - asked > patience + 3000) checkConnection();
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
  if (isConnected()) ws.send(JSON.stringify(msg));
}

// Server-Einstellung (nur in der App sichtbar)
const serverBox = $('#server-box');
const serverInput = $('#server-url');
const serverStateEl = $('#server-state');

function setServerState(s) {
  if (!isNativeApp) return;
  serverStateEl.className = `server-state ${s}`;
  serverStateEl.textContent = {
    ok: 'verbunden',
    down: 'nicht erreichbar',
    connecting: 'verbinde …',
    blocked: 'kein Zugriff aufs lokale Netz',
  }[s];
  $('#btn-net-settings').hidden = s !== 'blocked';
  if (s === 'blocked') serverBox.open = true;
}

if (isNativeApp) {
  serverBox.hidden = false;
  serverInput.value = serverBase();
  $('#btn-net-settings').addEventListener('click', openAppSettings);
  $('#btn-app-settings').addEventListener('click', openAppSettings);
  $('#btn-server-save').addEventListener('click', () => {
    const saved = setServerBase(serverInput.value);
    if (!saved) {
      toast('Das ist keine gültige Adresse, z. B. http://192.168.0.10:3000');
      return;
    }
    serverInput.value = saved;
    reconnect();
  });
}

function handle(msg) {
  switch (msg.type) {
    case 'hello':
      el.online.textContent = msg.online;
      checkConnection();
      break;
    case 'pong':
      serverPongs = true;
      break;
    case 'queued':
      el.online.textContent = msg.online;
      if (state.searching) showScreen('search');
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
    case 'match':
      onMatch();
      break;
    case 'partner-left':
      onPartnerLeft(msg);
      break;
    case 'chat':
      addChat(msg.text, 'them');
      break;
    case 'game:state':
      games.update(msg);
      break;
    case 'game:ended':
      games.ended(msg.by);
      break;
    case 'game:error':
      toast(msg.message);
      break;
    case 'reported':
      toast('Danke für deine Meldung. Wir verbinden dich mit jemand Neuem.');
      break;
    case 'error':
      toast(msg.message);
      state.searching = false;
      showScreen('start');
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
    if (!state.call || state.matched) return false;
    if (dir === 'right') return !state.liked;
    return true;
  },
  onLeft: () => skipPartner(),
  onRight: () => send({ type: 'swipe', dir: 'right' }),
});

const games = new GamesPanel($('#panel-games'), {
  send,
  partnerName: () => (state.partner ? state.partner.name : 'Die andere Person'),
  pickColor,
  onGameStarted: () => selectTab('games'),
});

// ---------- Start ----------
const promptEditor = new PromptEditor();

function loadProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem('lily.profile'));
    if (!saved) return;
    const f = el.form.elements;
    f.name.value = saved.name || '';
    f.age.value = saved.age || '';
    for (const key of ['gender', 'seeking']) {
      const input = el.form.querySelector(`input[name="${key}"][value="${saved[key]}"]`);
      if (input) input.checked = true;
    }
  } catch {
    /* kein gespeichertes Profil */
  }
}

el.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(el.form);
  const basics = {
    name: String(f.get('name')).trim(),
    age: Number(f.get('age')),
    gender: f.get('gender'),
    seeking: f.get('seeking'),
  };
  localStorage.setItem('lily.profile', JSON.stringify(basics));
  state.profile = { ...basics, prompts: promptEditor.value() }; // Prompts speichert der Editor selbst
  if (isNativeApp && !isConnected()) {
    serverBox.open = true;
    toast('Keine Verbindung zum lily-Server. Prüfe unten die Server-Adresse.', 4500);
    return;
  }
  await startWithMic();
});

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
  startWithMic();
});

function startSearch() {
  state.searching = true;
  showScreen('search');
  send({ type: 'join', profile: state.profile });
}

$('#btn-cancel').addEventListener('click', () => {
  send({ type: 'cancel' });
  goHome();
});

function goHome() {
  state.searching = false;
  stopStream(state.mic);
  state.mic = null;
  visualizer.setLocal(null);
  showScreen('start');
}

// ---------- Anruf ----------
function onPaired(msg) {
  teardownCall();
  state.searching = false;
  state.partner = msg.partner;
  state.liked = false;
  state.matched = false;

  el.partnerName.textContent = msg.partner.name;
  el.partnerAge.textContent = msg.partner.age;
  setStatus('Verbinde …');
  el.card.className = 'partner-card';
  el.likeHint.hidden = true;
  el.btnLike.classList.remove('active');
  el.btnLike.hidden = false;
  el.btnNope.hidden = false;
  el.btnCam.hidden = true;
  el.btnEnd.hidden = true;
  resetChat();
  games.reset();
  renderPartnerProfile($('#panel-profile'), msg.partner);
  selectTab(msg.partner.prompts && msg.partner.prompts.length ? 'profile' : 'games');

  state.call = new Call({
    iceServers: state.iceServers,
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
  ? `Match mit ${state.partner.name} 💞 Gespräch läuft`
  : `Gespräch mit ${state.partner.name} läuft`);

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
    el.remoteAudio.play().catch(() => toast('Tippe irgendwo, um den Ton zu aktivieren.'));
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
    if (state.matched) setStatus(MATCH_STATUS, 'love');
    else setStatus(state.liked ? 'Du hast ♥ gegeben' : 'Nur Stimme · Kamera aus', state.liked ? 'love' : 'ok');
  } else if (s === 'failed') {
    visualizer.connected = false;
    setStatus('Verbindung fehlgeschlagen');
    toast(state.call && state.call.wasConnected
      ? 'Die Verbindung ist abgebrochen und kam nicht zurück.'
      : 'Keine direkte Verbindung möglich. Für echte Nutzer braucht der Server einen TURN-Server.', 6000);
  } else if (s === 'disconnected') {
    visualizer.connected = false;
    setStatus('Verbindung wackelt …');
  }
}

const MATCH_STATUS = 'Match · Kameras an';

function setStatus(text, kind = '') {
  el.partnerStatus.textContent = text;
  el.partnerStatus.className = `partner-status ${kind}`;
}

function onLiked() {
  state.liked = true;
  el.btnLike.classList.add('active');
  setStatus('Du hast ♥ gegeben', 'love');
  el.likeHint.textContent = `Du magst ${state.partner.name}. Swipt ${state.partner.name} auch nach rechts, gehen eure Kameras an.`;
  el.likeHint.hidden = false;
}

async function onMatch() {
  state.matched = true;
  el.likeHint.hidden = true;
  el.card.classList.add('no-swipe');
  el.btnLike.hidden = true;
  el.btnNope.hidden = true;
  el.btnCam.hidden = false;
  el.btnEnd.hidden = false;
  setStatus(MATCH_STATUS, 'love');
  callService.update(callNote());
  addChat(`Ihr habt ein Match mit ${state.partner.name}! 💞`, 'sys');

  $('#match-text').textContent = `Du und ${state.partner.name} habt beide nach rechts geswipt. Eure Kameras gehen jetzt an.`;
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
      toast('Deine Kamera konnte nicht gestartet werden. Ihr hört euch aber weiter.');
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
  el.btnCam.title = state.camOn ? 'Kamera aus' : 'Kamera an';
}

function skipPartner() {
  if (!state.call) return;
  send({ type: 'swipe', dir: 'left' });
  teardownCall();
  state.searching = true; // der Server reiht uns automatisch neu ein
  showScreen('search');
}

function onPartnerLeft(msg) {
  const name = state.partner ? state.partner.name : 'Die Person';
  const wasMatch = msg.wasMatch || state.matched;
  teardownCall();
  if (wasMatch) {
    showEnded('Anruf beendet', `${name} hat aufgelegt. Schön, dass ihr euch kennengelernt habt!`);
  } else {
    toast(msg.reason === 'skipped' ? `${name} ist weitergezogen. Wir suchen jemand Neues.` : `${name} ist nicht mehr da. Wir suchen jemand Neues.`);
    startSearch();
  }
}

function showEnded(title, text) {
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
  el.remoteAudio.srcObject = null;
  el.remoteVideo.srcObject = null;
  el.localVideo.srcObject = null;
  el.card.className = 'partner-card';
  el.card.style.transform = '';
  visualizer.setRemote(null);
  visualizer.stop();
  clearInterval(state.timer);
  games.reset();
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
  el.btnMute.title = state.muted ? 'Stummschaltung aufheben' : 'Stummschalten';
});

el.btnCam.addEventListener('click', () => setCamera(!state.camOn));

el.btnEnd.addEventListener('click', () => {
  send({ type: 'leave' });
  const name = state.partner ? state.partner.name : '';
  teardownCall();
  showEnded('Anruf beendet', `Du hast das Gespräch mit ${name} beendet.`);
});

$('#btn-again').addEventListener('click', () => {
  $('#ended-overlay').hidden = true;
  startSearch();
});
$('#btn-home').addEventListener('click', () => {
  $('#ended-overlay').hidden = true;
  goHome();
});

// Melden
$('#btn-report').addEventListener('click', () => {
  if (!state.call) return;
  $('#report-form').reset();
  $('#report-overlay').hidden = false;
});
$('#btn-report-cancel').addEventListener('click', () => { $('#report-overlay').hidden = true; });
$('#report-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const reason = new FormData(e.target).get('reason');
  $('#report-overlay').hidden = true;
  if (!state.call) return;
  send({ type: 'report', reason });
  teardownCall();
  state.searching = true;
  showScreen('search');
});

// Tastatur: ← weiter, → like
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea') || !state.call || state.matched) return;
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
  if (open('#report-overlay')) return void ($('#report-overlay').hidden = true);
  if (open('#prompt-overlay')) return void promptEditor.closePicker();
  if (open('#color-overlay')) return void $('#color-overlay').click(); // Farbwahl abbrechen
  if (open('#media-overlay')) return void ($('#media-overlay').hidden = true);
  if (open('#ended-overlay')) return void $('#btn-home').click();
  if (state.call) {
    toast(state.matched ? 'Zum Auflegen tippe auf den roten Hörer.' : 'Zum Weiterziehen tippe auf ✕.');
    return;
  }
  if (state.searching) return void $('#btn-cancel').click();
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
  el.chatList.innerHTML = '<li class="chat-empty">Kein Mikro zur Hand? Hier könnt ihr auch schreiben.</li>';
  el.chatDot.hidden = true;
}

function addChat(text, who) {
  const empty = el.chatList.querySelector('.chat-empty');
  if (empty) empty.remove();
  const li = document.createElement('li');
  li.className = who;
  li.innerHTML = esc(text);
  el.chatList.append(li);
  el.chatList.scrollTop = el.chatList.scrollHeight;
  if (who === 'them' && !$('#panel-chat').classList.contains('active')) el.chatDot.hidden = false;
}

el.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = el.chatInput.value.trim();
  if (!text || !state.call) return;
  send({ type: 'chat', text });
  addChat(text, 'me');
  el.chatInput.value = '';
});

// Autoplay-Sperre lösen, falls der Browser den Ton blockiert hat
document.addEventListener('pointerdown', () => {
  if (el.remoteAudio.srcObject && el.remoteAudio.paused) el.remoteAudio.play().catch(() => {});
  visualizer.ensureContext();
}, { passive: true });

// ---------- Los ----------
async function loadConfig() {
  try {
    const res = await fetch(`${serverBase()}/config`);
    const cfg = await res.json();
    if (Array.isArray(cfg.iceServers)) state.iceServers = cfg.iceServers;
  } catch {
    /* Standard-STUN bleibt */
  }
}

function init() {
  loadProfile();
  if (state.demo) $('#start-hint').textContent = 'Demo-Modus: Testton statt Mikrofon, gezeichnete Kamera.';
  connect();
}

init();
