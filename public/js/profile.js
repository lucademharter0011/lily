// Prompts: kurze Texte über sich selbst („Das mag ich“, „Mein perfektes
// Wochenende“ …). Geschrieben werden sie auf der Startseite, die andere Person
// liest sie im Anruf unter „Profil“.

import { $, $$, esc, toast } from './ui.js';

const KEY = 'lily.prompts';
// Gleiche Grenzen wie in server/lobby.js
const MAX_PROMPTS = 6;
const MAX_TEXT = 300;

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

export class PromptEditor {
  constructor() {
    this.list = $('#prompt-list');
    this.addButton = $('#btn-add-prompt');
    this.overlay = $('#prompt-overlay');
    this.prompts = loadPrompts();
    this.removed = new Map(); // Titel -> Text, falls man sich beim Entfernen vertippt

    this.list.addEventListener('input', (e) => {
      const card = e.target.closest('[data-index]');
      if (!card) return;
      this.prompts[Number(card.dataset.index)].text = e.target.value;
      $('.prompt-count', card).textContent = `${e.target.value.length}/${MAX_TEXT}`;
      this.save();
    });
    this.list.addEventListener('click', (e) => {
      const button = e.target.closest('[data-remove]');
      if (button) this.remove(Number(button.closest('[data-index]').dataset.index));
    });

    this.addButton.addEventListener('click', () => this.openPicker());
    $('#btn-prompt-cancel').addEventListener('click', () => this.closePicker());
    $('#prompt-picks').addEventListener('click', (e) => {
      const button = e.target.closest('[data-title]');
      if (button) this.add(button.dataset.title);
    });
    $('#prompt-custom').addEventListener('submit', (e) => {
      e.preventDefault();
      const title = e.target.elements.title.value.replace(/\s+/g, ' ').trim();
      if (!title) return;
      if (this.has(title)) return toast(`„${title}“ hast du schon.`);
      this.add(title);
    });

    this.render();
  }

  /** Nur ausgefüllte Prompts – so gehen sie an den Server. */
  value() {
    return this.prompts
      .map((p) => ({ title: p.title, text: p.text.trim() }))
      .filter((p) => p.text);
  }

  has(title) {
    return this.prompts.some((p) => p.title.toLowerCase() === title.toLowerCase());
  }

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.prompts));
  }

  add(title) {
    this.prompts.push({ title, text: this.removed.get(title) || '' });
    this.save();
    this.closePicker();
    this.render();
    $$('textarea', this.list).at(-1).focus();
  }

  remove(index) {
    const [gone] = this.prompts.splice(index, 1);
    if (gone.text.trim()) {
      this.removed.set(gone.title, gone.text);
      toast(`„${gone.title}“ entfernt. Fügst du es wieder hinzu, ist dein Text noch da.`);
    }
    this.save();
    this.render();
  }

  openPicker() {
    $('#prompt-picks').innerHTML = PROMPTS
      .filter((p) => !this.has(p.title))
      .map((p) => `<button type="button" class="chip" data-title="${esc(p.title)}">${esc(p.title)}</button>`)
      .join('');
    $('#prompt-custom').reset();
    this.overlay.hidden = false;
  }

  closePicker() {
    this.overlay.hidden = true;
  }

  render() {
    this.list.innerHTML = this.prompts.map((p, i) => {
      const known = PROMPTS.find((k) => k.title === p.title);
      return `
        <div class="prompt-edit" data-index="${i}">
          <div class="prompt-top">
            <label for="prompt-${i}">${esc(p.title)}</label>
            <span class="prompt-count">${p.text.length}/${MAX_TEXT}</span>
            <button type="button" class="icon-btn" data-remove title="Entfernen" aria-label="„${esc(p.title)}“ entfernen">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
            </button>
          </div>
          <textarea id="prompt-${i}" rows="2" maxlength="${MAX_TEXT}" placeholder="${esc(known ? known.hint : 'Schreib, was du magst …')}">${esc(p.text)}</textarea>
        </div>`;
    }).join('');
    this.addButton.hidden = this.prompts.length >= MAX_PROMPTS;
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
           <p>${esc(p.text)}</p>
         </article>`).join('')}`
    : `<div class="profile-empty">
         <p>${name} hat noch nichts über sich geschrieben.</p>
         <span>Frag einfach nach – unter „Spiele“ findest du bei „Fragen“ viele Ideen.</span>
       </div>`;
  root.scrollTop = 0;
}
