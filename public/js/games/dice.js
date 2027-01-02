import { t } from '../i18n.js';
import { scoreHtml, statusHtml, rematchHtml, simpleAction } from './common.js';

const PIPS = {
  1: [[2, 2]],
  2: [[1, 1], [3, 3]],
  3: [[1, 1], [2, 2], [3, 3]],
  4: [[1, 1], [3, 1], [1, 3], [3, 3]],
  5: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]],
  6: [[1, 1], [3, 1], [1, 2], [3, 2], [1, 3], [3, 3]],
};
const dieSvg = (n) => `<svg viewBox="0 0 40 40" aria-hidden="true">${(PIPS[n] || []).map(([x, y]) => `<circle cx="${x * 10}" cy="${y * 10}" r="3.8"/>`).join('')}</svg>`;

function status(s, name) {
  if (s.result) {
    const points = t`${s.totals.me.total} zu ${s.totals.them.total} Punkte.`;
    if (!s.result.winner) return statusHtml(t('Unentschieden!'), points);
    return statusHtml(s.result.winner === 'me' ? t('Du hast gewonnen! 🎉') : t`${name} hat gewonnen.`, points);
  }
  const last = s.last
    ? t`${s.last.by === 'me' ? t('Du') : name}: ${s.last.points} Punkte bei „${t(s.last.label)}“.`
    : t('Jeder füllt 13 Felder. Wer mehr Punkte hat, gewinnt.');
  if (!s.myTurn) return statusHtml(s.dice ? t`${name} würfelt …` : t`${name} ist dran …`, last);
  if (!s.dice) return statusHtml(t('Du bist dran.'), last, true);
  if (s.rollsLeft === 0) return statusHtml(t('Wähle ein Feld.'), t('Die möglichen Punkte stehen in Rosa.'), true);
  return statusHtml(t('Welche Würfel behältst du?'), t('Tipp sie an – oder wähle gleich ein Feld.'), true);
}

function sheetHtml(s, name) {
  const cell = (f) => (
    f.possible !== null
      ? `<button data-field="${f.key}" class="${f.possible ? '' : 'zero'}" aria-label="${t`${t(f.label)}: ${f.possible} Punkte eintragen`}">${f.possible}</button>`
      : `<b>${f.me ?? ''}</b>`
  );
  const row = (f) => `<div class="ds-row"><span>${t(f.label)}</span>${cell(f)}<em>${f.them ?? ''}</em></div>`;
  const head = `<div class="ds-row head"><span></span><b>${t('Du')}</b><em title="${name}">${name}</em></div>`;
  const { me, them } = s.totals;
  return `<div class="dice-sheet">
      <div>${head}${s.fields.filter((f) => f.upper).map(row).join('')}
        <div class="ds-row sum" title="${t('35 Punkte extra ab 63 Punkten')}"><span>${t('Bonus ab 63')}</span><b>${me.bonus || `${me.top}/63`}</b><em>${them.bonus || `${them.top}/63`}</em></div>
      </div>
      <div>${head}${s.fields.filter((f) => !f.upper).map(row).join('')}</div>
    </div>
    <div class="dice-total">${t('Gesamt: Du')} <b>${me.total}</b> · ${name} <b>${them.total}</b></div>`;
}

export default {
  title: t('Würfelpoker'),
  icon: `<span class="gt-icon dice">${dieSvg(5)}</span>`,
  info: t('Dreimal würfeln, Pasch, Straße oder Fünfling sammeln und eintragen.'),
  over: (s) => Boolean(s.result),

  html({ state: s, ui, name }) {
    const canHold = s.myTurn && s.dice && s.rollsLeft > 0;
    const hold = ui.hold || s.held;
    const dice = (s.dice || [0, 0, 0, 0, 0]).map((n, i) => (
      `<button class="die ${n ? '' : 'blank'} ${n && hold[i] ? 'held' : ''} ${ui.fresh && n && !s.held[i] ? 'rolled' : ''}"
         data-die="${i}" ${canHold ? '' : 'disabled'} aria-pressed="${Boolean(n && hold[i])}" aria-label="${t`Würfel ${i + 1}: ${n || t('noch nicht geworfen')}`}">${dieSvg(n)}</button>`
    )).join('');
    const roll = s.myTurn && s.rollsLeft > 0
      ? `<button class="btn primary small" data-roll ${s.dice && hold.every(Boolean) ? 'disabled' : ''}>${s.dice ? t`Noch mal würfeln (${s.rollsLeft}×)` : t('Würfeln')}</button>`
      : '';
    return `${status(s, name)}
      ${s.result ? '' : `<div class="dice-row">${dice}</div><div class="cg-actions dice-roll">${roll}</div>`}
      ${sheetHtml(s, name)}
      ${scoreHtml(s.scores, name)}${s.result ? rematchHtml : ''}`;
  },

  click(d, ctx) {
    const { state: s, ui, act, render } = ctx;
    if (simpleAction(d, ctx)) return undefined;
    if (d.die) {
      ui.hold = [...(ui.hold || s.held)];
      ui.hold[d.die] = !ui.hold[d.die];
      return render();
    }
    if ('roll' in d) return act({ kind: 'roll', hold: ui.hold || s.held });
    if (d.field) return act({ kind: 'score', field: d.field });
    return undefined;
  },
};
