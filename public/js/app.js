import { $, $$, esc, toast, showScreen, formatTime } from './ui.js';
import { getMicStream, getCameraTrack, stopStream, mediaErrorText } from './media.js';
import { Call } from './rtc.js';
import { VoiceVisualizer } from './visualizer.js';
import { attachSwipe } from './swipe.js';
import { GamesPanel } from './games.js';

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

function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => {
    reconnectDelay = 500;
    if (state.searching) send({ type: 'join', profile: state.profile });
  };
  ws.onmessage = (e) => {
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    handle(msg);
  };
  ws.onclose = () => {
    if (state.call) {
      teardownCall();
      toast('Verbindung zum Server verloren. Wir suchen neu, sobald sie wieder da ist.');
      state.searching = true;
      showScreen('search');
    }
    setTimeout(connect, reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, 8000);
  };
}

function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function handle(msg) {
  switch (msg.type) {
    case 'hello':
      el.online.textContent = msg.online;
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
  state.profile = {
    name: String(f.get('name')).trim(),
    age: Number(f.get('age')),
    gender: f.get('gender'),
    seeking: f.get('seeking'),
  };
  localStorage.setItem('lily.profile', JSON.stringify(state.profile));
  await startWithMic();
});

async function startWithMic() {
  try {
    if (!state.mic) state.mic = await getMicStream({ demo: state.demo });
  } catch (err) {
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
  selectTab('games');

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
  showScreen('call');
}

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
    if (!state.matched) setStatus(state.liked ? 'Du hast ♥ gegeben' : 'Nur Stimme · Kamera aus', state.liked ? 'love' : 'ok');
  } else if (s === 'failed') {
    visualizer.connected = false;
    setStatus('Verbindung fehlgeschlagen');
    toast('Keine direkte Verbindung möglich. Für echte Nutzer braucht der Server einen TURN-Server.', 6000);
  } else if (s === 'disconnected') {
    visualizer.connected = false;
    setStatus('Verbindung wackelt …');
  }
}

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
  setStatus('Match · Kameras an', 'love');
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
async function init() {
  loadProfile();
  try {
    const res = await fetch('/config');
    const cfg = await res.json();
    if (Array.isArray(cfg.iceServers)) state.iceServers = cfg.iceServers;
  } catch {
    /* Standard-STUN bleibt */
  }
  if (state.demo) $('.hint').textContent = 'Demo-Modus: Testton statt Mikrofon, gezeichnete Kamera.';
  connect();
}

init();
