// Mikrofon und Kamera. Im Demo-Modus (?demo oder nach Klick im Fehlerdialog)
// werden synthetische Spuren erzeugt, damit man die App ohne Hardware testen kann.

import { t } from './i18n.js';
import { isNativeApp } from './native.js';

export function mediaErrorText(err) {
  if (!navigator.mediaDevices) {
    return t('Dein Browser erlaubt Mikrofon-Zugriff nur über HTTPS oder auf localhost.');
  }
  switch (err && err.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      if (isNativeApp) {
        return t('lily darf dein Mikrofon nicht benutzen. Tippe auf „Einstellungen öffnen“, dann auf „Berechtigungen“ und erlaube das Mikrofon.');
      }
      return t('Du hast den Mikrofon-Zugriff blockiert. Erlaube ihn in der Adressleiste und versuch es noch mal.');
    case 'NotFoundError':
    case 'OverconstrainedError':
      return t('Wir haben kein Mikrofon gefunden. Schließ eins an und versuch es noch mal.');
    case 'NotReadableError':
      return t('Dein Mikrofon wird gerade von einer anderen App benutzt.');
    default:
      return t('Das Mikrofon konnte nicht gestartet werden.');
  }
}

export async function getMicStream({ demo }) {
  if (demo) return demoVoiceStream();
  if (!navigator.mediaDevices) throw new Error('insecure');
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: false,
  });
}

export async function getCameraTrack({ demo, label }) {
  if (demo) return demoCameraTrack(label);
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
    audio: false,
  });
  return stream.getVideoTracks()[0];
}

export function stopStream(stream) {
  if (!stream) return;
  for (const t of stream.getTracks()) t.stop();
  if (stream.cleanup) stream.cleanup();
}

// Leiser, „sprechender“ Ton: zufällige Silben mit wechselnder Tonhöhe.
function demoVoiceStream() {
  const ctx = new AudioContext();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const dest = ctx.createMediaStreamDestination();
  osc.type = 'triangle';
  osc.frequency.value = 180 + Math.random() * 80;
  gain.gain.value = 0;
  osc.connect(gain).connect(dest);
  osc.start();
  const base = osc.frequency.value;
  const timer = setInterval(() => {
    const t = ctx.currentTime;
    const talking = Math.random() < 0.65;
    gain.gain.setTargetAtTime(talking ? 0.02 + Math.random() * 0.04 : 0, t, 0.03);
    osc.frequency.setTargetAtTime(base * (0.8 + Math.random() * 0.5), t, 0.05);
  }, 170);
  const stream = dest.stream;
  stream.cleanup = () => {
    clearInterval(timer);
    ctx.close();
  };
  return stream;
}

function demoCameraTrack(label = 'Demo') {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 640;
  const g = canvas.getContext('2d');
  const hue = Math.floor(Math.random() * 360);
  // setInterval statt requestAnimationFrame: läuft auch in Hintergrund-Tabs weiter,
  // sonst kämen bei der Gegenseite keine Bilder an.
  const draw = () => {
    const t = performance.now();
    const grad = g.createLinearGradient(0, 0, 480, 640);
    grad.addColorStop(0, `hsl(${(hue + t / 60) % 360} 70% 45%)`);
    grad.addColorStop(1, `hsl(${(hue + 80 + t / 60) % 360} 70% 25%)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 480, 640);
    // „Gesicht“
    const y = 280 + Math.sin(t / 700) * 10;
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.arc(240, y, 90, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#222';
    g.beginPath();
    g.arc(210, y - 15, 9, 0, Math.PI * 2);
    g.arc(270, y - 15, 9, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#222';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(240, y + 15, 32, 0.15 * Math.PI, 0.85 * Math.PI);
    g.stroke();
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(0, 560, 480, 80);
    g.fillStyle = '#fff';
    g.font = '600 28px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(`Demo-Kamera · ${label}`, 240, 610);
  };
  draw();
  const timer = setInterval(draw, 1000 / 24);
  const track = canvas.captureStream(24).getVideoTracks()[0];
  const stop = track.stop.bind(track);
  track.stop = () => {
    clearInterval(timer);
    stop();
  };
  return track;
}
