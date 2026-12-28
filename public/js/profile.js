// Prompts: kurze Texte über sich selbst („Das mag ich“, „Mein perfektes
// Wochenende“ …), geschrieben, gesprochen oder beides. Man bearbeitet sie im eigenen
// Profil, die andere Person sieht und hört sie im Anruf unter „Profil“.

import { $, $$, esc, toast } from './ui.js';
import { clips, promptClip } from './clips.js';
import { startRecording, stopRecording, cancelRecording, stopVoice, voiceHtml, paintVoices, secsText } from './voice.js';

const KEY = 'lily.prompts';
// Gleiche Grenzen wie in server/lobby.js
const MAX_PROMPTS = 6;
const MAX_TEXT = 300;
const MAX_AUDIO_SECS = 30;

// title: Überschrift, hint: Beispiel im leeren Feld
const PROMPTS = [
  { title: 'Über mich', hint: 'z. B. Krankenpfleger aus Graz, lache zu laut im Kino' },
  { title: 'Das mag ich', hint: 'z. B. Konzerte, scharfes Essen, lange Spaziergänge' },
  { title: 'Das mag ich gar nicht', hint: 'z. B. Unpünktlichkeit und Rosinen im Kuchen' },
  { title: 'Meine Hobbys', hint: 'z. B. Klettern, Zocken, alte Kameras sammeln' },
  { title: 'Mein perfektes Wochenende', hint: 'z. B. Ausschlafen, Flohmarkt, abends mit Freunden kochen' },
  { title: 'Damit bringst du mich zum Lachen', hint: 'z. B. schlechte Wortwitze, immer' },
  { title: 'Darüber kann ich stundenlang reden', hint: 'z. B. Weltraum, True Crime, mein Hund' },
  { title: 'Frag mich nach …', hint: 'z. B. meiner Reise mit dem Nachtzug' },
  { title: 'Das suche ich', hint: 'z. B. etwas Ernstes, aber ohne Eile' },
  { title: 'Das wünsche ich mir von dir', hint: 'z. B. Humor und Ehrlichkeit' },
  { title: 'Läuft bei mir in Dauerschleife', hint: 'z. B. ein Album, eine Serie, ein Podcast' },
  { title: 'Mein Lieblingsessen', hint: 'z. B. Käsespätzle nach Omas Rezept' },
  { title: 'Da will ich unbedingt mal hin', hint: 'z. B. Island im Winter' },
  { title: 'Zwei Wahrheiten, eine Lüge', hint: 'Drei Dinge über dich – was stimmt nicht?' },
  { title: 'Das wissen nur wenige über mich', hint: 'z. B. ich war mal Jugendmeister im Minigolf' },
];
const DEFAULT_TITLES = ['Über mich', 'Das mag ich'];

function loadPrompts() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(saved)) {
      return saved
        .filter((p) => p && typeof p.title === 'string' && typeof p.text === 'string')
        .slice(0, MAX_PROMPTS);
    }
  } catch {
    /* nichts Brauchbares gespeichert */
  }
  return DEFAULT_TITLES.map((title) => ({ title, text: '' }));
}

const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';

export class PromptEditor {
  /** Ein Prompt: { title, text, audio?: { id, secs } }. Die Aufnahme selbst liegt in clips. */
  constructor({ onChange = () => {} } = {}) {
    this.list = $('#prompt-list');
    this.addButton = $('#btn-add-prompt');
    this.overlay = $('#prompt-overlay');
    this.onChange = onChange;
    this.prompts = loadPrompts();
    this.removed = new Map(); // Titel -> Prompt, falls man sich beim Entfernen vertippt
    this.recording = null; // Prompt, für den gerade aufgenommen wird
    this.replacing = null; // Prompt, der eine andere Überschrift bekommt

    this.list.addEventListener('input', (e) => {
      const card = e.target.closest('[data-index]');
      if (!card) return;
      this.prompts[Number(card.dataset.index)].text = e.target.value;
      $('.prompt-count', card).textContent = `${e.target.value.length}/${MAX_TEXT}`;
      this.save();
    });
    this.list.addEventListener('click', (e) => {
      const button = e.target.closest('[data-do]');
      if (!button) return;
      const index = Number(button.closest('[data-index]').dataset.index);
      const prompt = this.prompts[index];
      switch (button.dataset.do) {
        case 'remove': return void this.remove(index);
        case 'change': return void this.openPicker(prompt);
        case 'record': return void this.record(prompt);
        case 'stop': return void stopRecording();
        case 'cancel': return void cancelRecording();
        case 'unrecord': return void this.unrecord(prompt);
        default:
      }
    });

    this.addButton.addEventListener('click', () => this.openPicker());
    $('#btn-prompt-cancel').addEventListener('click', () => this.closePicker());
    $('#prompt-picks').addEventListener('click', (e) => {
      const button = e.target.closest('[data-title]');
      if (button) this.pick(button.dataset.title);
    });
    $('#prompt-custom').addEventListener('submit', (e) => {
      e.preventDefault();
      const title = e.target.elements.title.value.replace(/\s+/g, ' ').trim();
      if (!title) return;
      if (this.has(title)) return toast(`„${title}“ hast du schon.`);
      this.pick(title);
    });

    this.render();
  }

  /** Nur ausgefüllte Prompts – so gehen sie an den Server. */
  value() {
    return this.prompts
      .map((p) => ({ title: p.title, text: p.text.trim(), ...(p.audio && { audio: p.audio }) }))
      .filter((p) => p.text || p.audio);
  }

  clipKeys() {
    return this.prompts.filter((p) => p.audio).map((p) => promptClip(p.audio.id));
  }

  has(title) {
    return this.prompts.some((p) => p.title.toLowerCase() === title.toLowerCase());
  }

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.prompts));
    this.onChange();
  }

  pick(title) {
    const prompt = this.replacing;
    if (prompt) prompt.title = title;
    else {
      this.prompts.push({ ...(this.removed.get(title) || { text: '' }), title });
      this.removed.delete(title);
    }
    this.closePicker();
    this.save();
    this.render();
    $$('textarea', this.list).at(prompt ? this.prompts.indexOf(prompt) : -1).focus();
  }

  remove(index) {
    const [gone] = this.prompts.splice(index, 1);
    if (this.recording === gone) cancelRecording();
    if (gone.text.trim() || gone.audio) {
      this.removed.set(gone.title, gone);
      toast(`„${gone.title}“ entfernt. Fügst du es gleich wieder hinzu, ist deine Antwort noch da.`);
    }
    this.save();
    this.render();
  }

  // ---------- Aufnahme ----------

  record(prompt) {
    cancelRecording();
    this.recording = prompt;
    this.render();
    startRecording({
      maxSecs: MAX_AUDIO_SECS,
      onTick: (s) => {
        const time = $('.rec time', this.list);
        if (time && this.recording === prompt) time.textContent = `${secsText(s)} / ${secsText(MAX_AUDIO_SECS)}`;
      },
      onDone: async (clip) => {
        if (clip && this.prompts.includes(prompt)) {
          const id = newId();
          try {
            await clips.put(promptClip(id), clip);
            const old = prompt.audio;
            prompt.audio = { id, secs: clip.secs };
            this.save();
            if (old) clips.del(promptClip(old.id)).catch(() => {});
          } catch {
            toast('Die Aufnahme ließ sich nicht speichern. Ist der Speicher voll?');
          }
        }
        if (this.recording === prompt) this.recording = null;
        this.render();
      },
    });
  }

  unrecord(prompt) {
    stopVoice();
    clips.del(promptClip(prompt.audio.id)).catch(() => {});
    delete prompt.audio;
    this.save();
    this.render();
  }

  // ---------- Anzeige ----------

  openPicker(replacing = null) {
    this.replacing = replacing;
    $('#prompt-picks').innerHTML = PROMPTS
      .filter((p) => !this.has(p.title))
      .map((p) => `<button type="button" class="chip" data-title="${esc(p.title)}">${esc(p.title)}</button>`)
      .join('');
    $('#prompt-picker-title').textContent = replacing ? `„${replacing.title}“ ändern in …` : 'Worüber möchtest du erzählen?';
    $('#prompt-custom .btn').textContent = replacing ? 'Ändern' : 'Hinzufügen';
    $('#prompt-custom').reset();
    this.overlay.hidden = false;
  }

  closePicker() {
    this.overlay.hidden = true;
    this.replacing = null;
  }

  audioRow(p) {
    if (this.recording === p) {
      return `<div class="prompt-audio rec">
        <i aria-hidden="true"></i><time>Mikrofon startet …</time>
        <button type="button" class="btn ghost small" data-do="cancel">Abbrechen</button>
        <button type="button" class="btn primary small" data-do="stop">Fertig</button>
      </div>`;
    }
    if (p.audio) {
      return `<div class="prompt-audio">
        ${voiceHtml(promptClip(p.audio.id), p.audio.secs)}
        <button type="button" class="icon-btn" data-do="record" title="Neu aufnehmen" aria-label="Neu aufnehmen">${MIC}</button>
        <button type="button" class="icon-btn" data-do="unrecord" title="Aufnahme löschen" aria-label="Aufnahme löschen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg></button>
      </div>`;
    }
    return `<div class="prompt-audio"><button type="button" class="btn ghost small" data-do="record">${MIC} Antwort aufnehmen</button></div>`;
  }

  render() {
    this.list.innerHTML = this.prompts.map((p, i) => {
      const known = PROMPTS.find((k) => k.title === p.title);
      return `
        <div class="prompt-edit" data-index="${i}">
          <div class="prompt-top">
            <label for="prompt-${i}">${esc(p.title)}</label>
            <button type="button" class="icon-btn" data-do="change" title="Prompt ändern" aria-label="„${esc(p.title)}“ ändern">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>
            </button>
            <button type="button" class="icon-btn" data-do="remove" title="Entfernen" aria-label="„${esc(p.title)}“ entfernen">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
            </button>
          </div>
          <textarea id="prompt-${i}" rows="2" maxlength="${MAX_TEXT}" placeholder="${esc(known ? known.hint : 'Schreib, was du magst …')}">${esc(p.text)}</textarea>
          <span class="prompt-count">${p.text.length}/${MAX_TEXT}</span>
          ${this.audioRow(p)}
        </div>`;
    }).join('');
    this.addButton.hidden = this.prompts.length >= MAX_PROMPTS;
    paintVoices();
  }
}

/** Profil der anderen Person im Anruf. */
export function renderPartnerProfile(root, partner) {
  const name = esc(partner.name);
  const prompts = partner.prompts || []; // ältere Server schicken keine mit
  root.innerHTML = prompts.length
    ? `<h2 class="profile-title">Über ${name}</h2>
       ${prompts.map((p) => `
         <article class="prompt-view">
           <h3>${esc(p.title)}</h3>
           ${p.audio ? voiceHtml(`partner:${p.audio.id}`, p.audio.secs) : ''}
           ${p.text ? `<p>${esc(p.text)}</p>` : ''}
         </article>`).join('')}`
    : `<div class="profile-empty">
         <p>${name} hat noch nichts über sich erzählt.</p>
         <span>Frag einfach nach – unter „Spiele“ findest du bei „Fragen“ viele Ideen.</span>
       </div>`;
  root.scrollTop = 0;
}
