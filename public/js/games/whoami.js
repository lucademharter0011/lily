import { esc, toast } from '../ui.js';
import { simpleAction } from './common.js';

const questions = (n) => `${n} ${n === 1 ? 'Frage' : 'Fragen'}`;

const card = (meta, text, note) => `<div class="q-card">
    <span class="q-meta">${meta}</span>
    <p class="q-text">${text}</p>
    <span class="muted">${note}</span>
  </div>`;

function setupHtml(s, name) {
  if (s.them.word) {
    return `${card(`${name} ist`, esc(s.them.word), `Nicht verraten! ${name} muss das erraten.`)}
      <p class="waiting">${name} sucht noch eine Figur für dich aus …</p>`;
  }
  return `<div class="q-actions">
      <p><b>Wer soll ${name} sein?</b> ${name} sieht deine Wahl nicht.${s.me.ready ? ' Deine eigene Figur steht schon fest.' : ''}</p>
      <form class="q-custom">
        <input name="word" data-keep="word" maxlength="40" placeholder="Person, Tier, Figur …" aria-label="Figur für ${name}" autocomplete="off">
        <button class="btn primary small">Nehmen</button>
      </form>
      <p class="muted">Oder auslosen:</p>
      <div class="who-cats">${s.categories.map((c) => `<button class="chip" data-give="${esc(c.key)}">${esc(c.label)}</button>`).join('')}</div>
    </div>`;
}

function lastText(s, name) {
  if (!s.last) return '';
  const mine = s.last.asker === 'me';
  if (s.last.answer === 'solved') return mine ? 'Du hast deine Figur erraten! 🎉' : `${name} hat die Figur erraten.`;
  if (s.last.answer === 'yes') return mine ? `${name} sagt: <b>Ja!</b>` : '';
  if (mine) return s.asking ? `${name} sagt: <b>Nein.</b>` : `${name} sagt: <b>Nein.</b> Jetzt fragt ${name}.`;
  return '';
}

function playHtml(s, name) {
  const theirs = s.them.done
    ? card(`${name} war`, esc(s.them.word), s.them.done === 'solved' ? `Erraten nach ${questions(s.them.questions)}.` : 'Aufgegeben.')
    : card(`${name} ist`, esc(s.them.word), `Nicht verraten! Bisher ${questions(s.them.questions)}.`);

  const last = lastText(s, name);
  const turn = s.asking
    ? `<div class="who-turn">
         <b>Du fragst.</b>
         <p>Stell laut eine Frage, auf die man mit Ja oder Nein antworten kann: „Bin ich …?“ ${name} tippt auf die Antwort.</p>
       </div>`
    : `<div class="who-turn">
         <b>${name} fragt dich.</b>
         <p>Stimmt das für „${esc(s.them.word)}“?</p>
         <div class="who-answers">
           <button class="btn" data-answer="yes">Ja</button>
           <button class="btn" data-answer="no">Nein</button>
           <button class="btn primary" data-answer="solved">Erraten!</button>
         </div>
       </div>`;
  const mine = s.me.done
    ? `<p class="muted">Du warst <b>${esc(s.me.word)}</b>.</p>`
    : `<div class="who-me"><span class="muted">Du bist <b>???</b> · ${questions(s.me.questions)}</span>
         <button class="btn ghost small" data-act="giveup" data-confirm="Wirklich auflösen?">Auflösen</button></div>`;
  return `${theirs}${last ? `<p class="who-last">${last}</p>` : ''}${turn}${mine}`;
}

function finishedHtml(s, name) {
  const note = (x) => (x.done === 'solved' ? `Erraten nach ${questions(x.questions)}.` : 'Aufgelöst.');
  return `${card('Du warst', esc(s.me.word), note(s.me))}
    ${card(`${name} war`, esc(s.them.word), note(s.them))}
    <div class="cg-actions"><button class="btn primary small" data-act="rematch">Noch eine Runde</button></div>`;
}

export default {
  title: 'Wer bin ich?',
  icon: '<span class="gt-icon whoami"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4.2"/><path d="M4 20.5c.8-4.3 4-6.5 8-6.5s7.2 2.2 8 6.5"/></svg></span>',
  info: 'Gebt euch heimlich eine Figur und erratet mit Ja-Nein-Fragen, wer ihr seid.',
  over: (s) => s.phase === 'finished',

  html({ state: s, name }) {
    return { setup: setupHtml, play: playHtml, finished: finishedHtml }[s.phase](s, name);
  },

  click(d, ctx) {
    if (simpleAction(d, ctx)) return;
    if (d.give) ctx.act({ kind: 'give', category: d.give });
    if (d.answer) ctx.act({ kind: 'answer', answer: d.answer });
  },

  submit(form, { act }) {
    const text = form.elements.word.value.trim();
    if (text.length < 2) toast('Schreib zuerst einen Namen hinein.');
    else act({ kind: 'give', text });
  },
};
