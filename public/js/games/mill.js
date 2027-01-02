import { t } from '../i18n.js';
import { toast } from '../ui.js';
import { scoreHtml, statusHtml, rematchHtml, resignHtml, simpleAction } from './common.js';

// Lage der 24 Punkte auf einem 7 × 7-Raster, Reihenfolge wie in server/games/mill.js
const POINTS = [0, 1, 2].flatMap((r) => {
  const far = 6 - r;
  return [[r, r], [3, r], [far, r], [far, 3], [far, far], [3, far], [r, far], [r, 3]];
});
const at = (coord) => 8 + coord * 14; // in Prozent

const LINES = `<svg class="mill-lines" viewBox="0 0 100 100" aria-hidden="true">
  ${[0, 1, 2].map((r) => `<rect x="${at(r)}" y="${at(r)}" width="${at(6 - r) - at(r)}" height="${at(6 - r) - at(r)}"/>`).join('')}
  <path d="M50 ${at(0)}V${at(2)}M50 ${at(4)}V${at(6)}M${at(0)} 50H${at(2)}M${at(4)} 50H${at(6)}"/>
</svg>`;

const RESULTS = {
  me: { stones: (n) => t`${n} hat nur noch zwei Steine.`, blocked: (n) => t`${n} kann nicht mehr ziehen.`, resign: (n) => t`${n} hat aufgegeben.` },
  them: { stones: () => t('Du hast nur noch zwei Steine.'), blocked: () => t('Du kannst nicht mehr ziehen.'), resign: () => t('Du hast aufgegeben.') },
};

function status(s, name) {
  if (s.result) {
    const { winner, reason } = s.result;
    if (!winner) return statusHtml(t('Unentschieden'), t('Zu lange keine Mühle mehr.'));
    return statusHtml(winner === 'me' ? t('Du hast gewonnen! 🎉') : t`${name} hat gewonnen.`, RESULTS[winner][reason](name));
  }
  if (!s.myTurn) {
    return s.removing
      ? statusHtml(t`Mühle für ${name}!`, t('Du verlierst gleich einen Stein.'))
      : statusHtml(t`${name} ist dran …`, t('Drei Steine in einer Reihe sind eine Mühle.'));
  }
  if (s.removing) return statusHtml(t('Mühle!'), t`Nimm ${name} einen Stein weg.`, true);
  const how = {
    place: t`Setz einen Stein, du hast noch ${s.hand.me}.`,
    move: t('Zieh einen Stein auf ein Nachbarfeld.'),
    fly: t('Nur noch drei Steine: Du darfst überallhin springen.'),
  };
  return statusHtml(t('Du bist dran.'), how[s.phase], true);
}

export default {
  title: t('Mühle'),
  icon: `<span class="gt-icon mill">${LINES}</span>`,
  info: t('Bring drei Steine in eine Reihe und nimm dem anderen einen weg.'),
  over: (s) => Boolean(s.result),

  html({ state: s, ui, name }) {
    const colorOf = (who) => (who === s.light ? 'light' : 'pink');
    const targets = new Set(s.moves[ui.from] || []);

    const points = POINTS.map(([x, y], i) => {
      const owner = s.points[i];
      const free = owner === null && s.myTurn && !s.removing && (s.phase === 'place' || targets.has(i));
      const cls = [
        'pt',
        owner ? `stone ${colorOf(owner)}` : '',
        free ? 'free' : '',
        s.removable.includes(i) ? 'hit' : '',
        s.lastMove.includes(i) ? 'last' : '',
        ui.from === i ? 'sel' : '',
        owner === 'me' && s.moves[i] ? 'movable' : '',
      ].join(' ');
      const label = owner === null ? t('leer') : owner === 'me' ? t('dein Stein') : t`Stein von ${name}`;
      return `<button class="${cls}" style="left:${at(x)}%;top:${at(y)}%" data-pt="${i}" aria-label="${t`Feld ${i + 1}, ${label}`}"></button>`;
    }).join('');

    const count = (who, label) => (
      `<span><i class="mini ${colorOf(who)}"></i>${label}: <b>${s.stones[who]}</b>${s.hand[who] ? t` + ${s.hand[who]} in der Hand` : ''}</span>`
    );
    return `${status(s, name)}
      <div class="board-wrap"><div class="mill">${LINES}${points}</div></div>
      <div class="mill-count">${count('me', t('Du'))}${count('them', name)}</div>
      ${scoreHtml(s.scores, name)}${s.result ? rematchHtml : resignHtml}`;
  },

  click(d, ctx) {
    const { state: s, ui, act, render } = ctx;
    if (simpleAction(d, ctx) || !d.pt || !s.myTurn) return undefined;
    const i = Number(d.pt);

    if (s.removing) {
      if (s.removable.includes(i)) return act({ kind: 'remove', at: i });
      if (s.points[i] === 'them') toast(t('Steine in einer Mühle sind geschützt.'));
      return undefined;
    }
    if (s.phase === 'place') return s.points[i] === null ? act({ kind: 'place', to: i }) : undefined;

    if ((s.moves[ui.from] || []).includes(i)) return act({ kind: 'move', from: ui.from, to: i });
    if (s.points[i] === 'me' && !s.moves[i]) toast(t('Dieser Stein ist eingeklemmt.'));
    ui.from = s.moves[i] && ui.from !== i ? i : undefined;
    return render();
  },
};
