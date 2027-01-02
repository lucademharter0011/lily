// Sprachaufnahmen: aufnehmen und abspielen, für Prompts und Chats.

import { t } from './i18n.js';
import { $, $$, esc, toast } from './ui.js';
import { getMicStream, stopStream, mediaErrorText } from './media.js';
import { clips } from './clips.js';

const MAX_CHARS = 700_000; // wie in server/media.js
const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

let demo = false;
export const setVoiceDemo = (on) => { demo = on; };

export const secsText = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------- Aufnehmen ----------

let current = null; // es läuft immer höchstens eine Aufnahme

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Startet eine Aufnahme. onTick(Sekunden) läuft mit, onDone(clip) kommt einmal am Ende:
 * mit { mime, secs, data } oder null, wenn abgebrochen wurde oder nichts zu hören war.
 */
export async function startRecording({ maxSecs, onTick, onDone }) {
  cancelRecording();
  stopVoice();
  const mine = { stream: null, recorder: null, timer: null, keep: false, onDone };
  current = mine;
  const finish = (clip) => {
    clearInterval(mine.timer);
    stopStream(mine.stream);
    if (current === mine) current = null;
    onDone(clip);
  };
  try {
    if (typeof MediaRecorder === 'undefined') throw new Error('Kein MediaRecorder');
    const stream = await getMicStream({ demo });
    mine.stream = stream;
    if (current !== mine) return finish(null); // schon abgebrochen
    const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: 32000 });
    mine.recorder = recorder;
    const chunks = [];
    const started = Date.now();
    let secs = 0;
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = async () => {
      secs = Math.min(maxSecs, (Date.now() - started) / 1000);
      if (!mine.keep) return finish(null);
      if (secs < 1) {
        toast(t('Das war zu kurz. Sprich mindestens eine Sekunde.'));
        return finish(null);
      }
      const mime = (recorder.mimeType || mimeType || '').split(';')[0];
      const data = await toBase64(new Blob(chunks)).catch(() => '');
      if (!data || data.length > MAX_CHARS) {
        toast(data ? t('Die Aufnahme ist zu groß. Nimm dich bitte kürzer auf.') : t('Die Aufnahme hat nicht geklappt. Versuch es noch einmal.'));
        return finish(null);
      }
      return finish({ mime, secs: Math.max(1, Math.round(secs)), data });
    };
    recorder.start();
    onTick(0);
    mine.timer = setInterval(() => {
      const now = (Date.now() - started) / 1000;
      onTick(Math.min(now, maxSecs));
      if (now >= maxSecs) stopRecording();
    }, 200);
  } catch (err) {
    toast(typeof MediaRecorder === 'undefined' ? t('Dein Browser kann leider nicht aufnehmen.') : mediaErrorText(err), 5000);
    finish(null);
  }
  return undefined;
}

function end(keep) {
  const rec = current;
  if (!rec) return false;
  rec.keep = keep;
  current = null;
  if (rec.recorder && rec.recorder.state !== 'inactive') rec.recorder.stop();
  return true; // wartet noch auf das Mikrofon? Dann räumt startRecording selbst auf.
}
export const stopRecording = () => end(true);
export const cancelRecording = () => end(false);

// ---------- Abspielen ----------

const audio = new Audio();
let playing = null; // Schlüssel der geladenen Aufnahme
let url = null;
let loading = null;

const loaders = { chat: (key) => clips.get(key), prompt: (key) => clips.get(key) };
/** Woher Aufnahmen mit „art:…“ kommen. load(key) -> Promise<clip> */
export const setVoiceLoader = (kind, load) => { loaders[kind] = load; };

const ICONS = '<svg class="i-play" viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M8 5v14l11-7z"/></svg><svg class="i-pause" viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';

export const voiceHtml = (key, secs) => `
  <button type="button" class="voice" data-voice="${esc(key)}" data-secs="${Number(secs) || 0}" aria-label="${t`Aufnahme abspielen, ${Number(secs) || 0} Sekunden`}">
    ${ICONS}<i><b></b></i><time>${secsText(secs)}</time>
  </button>`;

/** Zeigt den Stand an allen Knöpfen. Nach jedem Neuzeichnen einer Liste aufrufen. */
export function paintVoices() {
  for (const b of $$('[data-voice]')) {
    const mine = b.dataset.voice === playing;
    const secs = Number(b.dataset.secs);
    const at = mine ? audio.currentTime : 0;
    b.classList.toggle('playing', mine && !audio.paused);
    b.classList.toggle('loading', b.dataset.voice === loading);
    $('b', b).style.width = `${secs ? Math.min(100, (at / secs) * 100) : 0}%`;
    $('time', b).textContent = secsText(at || secs);
  }
}

function unload() {
  audio.pause();
  audio.removeAttribute('src');
  if (url) URL.revokeObjectURL(url);
  url = null;
  playing = null;
}

export function stopVoice() {
  loading = null;
  unload();
  paintVoices();
}

async function toggle(key) {
  if (playing === key) {
    if (!audio.paused) audio.pause();
    else audio.play().catch(() => toast(t('Die Aufnahme lässt sich hier nicht abspielen.')));
    return;
  }
  unload();
  loading = key;
  paintVoices();
  const clip = await Promise.resolve(loaders[key.split(':')[0]]?.(key)).catch(() => null);
  if (loading !== key) return; // inzwischen etwas anderes angetippt
  loading = null;
  if (!clip) {
    paintVoices();
    toast(t('Die Aufnahme ist nicht mehr da.'));
    return;
  }
  const bytes = Uint8Array.from(atob(clip.data), (c) => c.charCodeAt(0));
  url = URL.createObjectURL(new Blob([bytes], { type: clip.mime }));
  playing = key;
  audio.src = url;
  audio.play().catch((err) => {
    // Manche Browser wollen nach dem Laden einen zweiten Tipp.
    toast(err.name === 'NotAllowedError' ? t('Tippe noch einmal zum Abspielen.') : t('Die Aufnahme lässt sich hier nicht abspielen.'));
    paintVoices();
  });
}

for (const type of ['play', 'pause', 'timeupdate']) audio.addEventListener(type, paintVoices);
audio.addEventListener('ended', stopVoice);
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-voice]');
  if (b) toggle(b.dataset.voice);
});
