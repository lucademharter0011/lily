import { t } from '../i18n.js';
import { esc, toast } from '../ui.js';
import { simpleAction } from './common.js';

const questions = (n) => t`${n} {0|Frage|Fragen}`;

const card = (meta, text, note) => `<div class="q-card">
    <span class="q-meta">${meta}</span>
    <p class="q-text">${text}</p>
    <span class="muted">${note}</span>
  </div>`;

function setupHtml(s, name) {
  if (s.them.word) {
    return `${card(t`${name} ist`, esc(t(s.them.word)), t`Nicht verraten! ${name} muss das erraten.`)}
      <p class="waiting">${t`${name} sucht noch eine Figur für dich aus …`}</p>`;
  }
  return `<div class="q-actions">
      <p><b>${t`Wer soll ${name} sein?`}</b> ${t`${name} sieht deine Wahl nicht.${s.me.ready ? t(' Deine eigene Figur steht schon fest.') : ''}`}</p>
      <form class="q-custom">
        <input name="word" data-keep="word" maxlength="40" placeholder="${t('Person, Tier, Figur …')}" aria-label="${t`Figur für ${name}`}" autocomplete="off">
        <button class="btn primary small">${t('Nehmen')}</button>
      </form>
      <p class="muted">${t('Oder auslosen:')}</p>
      <div class="who-cats">${s.categories.map((c) => `<button class="chip" data-give="${esc(c.key)}">${esc(t(c.label))}</button>`).join('')}</div>
    </div>`;
}

function lastText(s, name) {
  if (!s.last) return '';
  const mine = s.last.asker === 'me';
  if (s.last.answer === 'solved') return mine ? t('Du hast deine Figur erraten! 🎉') : t`${name} hat die Figur erraten.`;
  if (s.last.answer === 'yes') return mine ? `${t`${name} sagt:`} <b>${t('Ja!')}</b>` : '';
  if (mine) return s.asking ? `${t`${name} sagt:`} <b>${t('Nein.')}</b>` : `${t`${name} sagt:`} <b>${t('Nein.')}</b> ${t`Jetzt fragt ${name}.`}`;
  return '';
}

function playHtml(s, name) {
  const theirs = s.them.done
    ? card(`${name} war`, esc(t(s.them.word)), s.them.done === 'solved' ? t`Erraten nach ${questions(s.them.questions)}.` : t('Aufgegeben.'))
    : card(t`${name} ist`, esc(t(s.them.word)), t`Nicht verraten! Bisher ${questions(s.them.questions)}.`);

  const last = lastText(s, name);
  const turn = s.asking
    ? `<div class="who-turn">
         <b>${t('Du fragst.')}</b>
         <p>${t`Stell laut eine Frage, auf die man mit Ja oder Nein antworten kann: „Bin ich …?“ ${name} tippt auf die Antwort.`}</p>
       </div>`
    : `<div class="who-turn">
         <b>${t`${name} fragt dich.`}</b>
         <p>${t`Stimmt das für „${esc(t(s.them.word))}“?`}</p>
         <div class="who-answers">
           <button class="btn" data-answer="yes">${t('Ja')}</button>
           <button class="btn" data-answer="no">${t('Nein')}</button>
           <button class="btn primary" data-answer="solved">${t('Erraten!')}</button>
         </div>
       </div>`;
  const mine = s.me.done
    ? `<p class="muted">${t('Du warst')} <b>${esc(t(s.me.word))}</b>.</p>`
    : `<div class="who-me"><span class="muted">${t('Du bist')} <b>???</b> · ${questions(s.me.questions)}</span>
         <button class="btn ghost small" data-act="giveup" data-confirm="${t('Wirklich auflösen?')}">${t('Auflösen')}</button></div>`;
  return `${theirs}${last ? `<p class="who-last">${last}</p>` : ''}${turn}${mine}`;
}

function finishedHtml(s, name) {
  const note = (x) => (x.done === 'solved' ? t`Erraten nach ${questions(x.questions)}.` : t('Aufgelöst.'));
  return `${card(t('Du warst'), esc(t(s.me.word)), note(s.me))}
    ${card(`${name} war`, esc(t(s.them.word)), note(s.them))}
    <div class="cg-actions"><button class="btn primary small" data-act="rematch">${t('Noch eine Runde')}</button></div>`;
}

export default {
  title: t('Wer bin ich?'),
  icon: '<span class="gt-icon whoami"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4.2"/><path d="M4 20.5c.8-4.3 4-6.5 8-6.5s7.2 2.2 8 6.5"/></svg></span>',
  info: t('Gebt euch heimlich eine Figur und erratet mit Ja-Nein-Fragen, wer ihr seid.'),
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
    if (text.length < 2) toast(t('Schreib zuerst einen Namen hinein.'));
    else act({ kind: 'give', text });
  },
};
