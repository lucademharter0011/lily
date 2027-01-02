import { t } from '../i18n.js';
import { toast } from '../ui.js';
import { scoreHtml, statusHtml, rematchHtml, resignHtml, simpleAction } from './common.js';

const NAMES = { p: t('Bauer'), r: t('Turm'), n: t('Springer'), b: t('Läufer'), q: t('Dame'), k: t('König') };

// Eigene Figuren, gezeichnet auf 45 × 45
const BASE = '<path d="M10 40v-2.5c0-1.4 1.1-2.5 2.5-2.5h20c1.4 0 2.5 1.1 2.5 2.5V40z"/>';
const SHAPES = {
  p: `<path d="M18 20.5h9c-.6 2.6.2 4.3 1.7 6.5 1.7 2.5 2.8 4.8 2.8 8H13.5c0-3.2 1.1-5.5 2.8-8 1.5-2.2 2.3-3.9 1.7-6.5z"/><circle cx="22.5" cy="14.5" r="6.5"/>${BASE}`,
  r: `<path d="M11.5 8h5.5v4h3V8h5v4h3V8h5.5v8.5l-3.5 3V31l2 4H13l2-4V19.5l-3.5-3z"/><path class="line" d="M15 20h15M15 30.5h15"/>${BASE}`,
  n: `<path d="M13.5 35c0-6.5 5.5-9 6-14.5-2 1.8-4.2 2.6-6 4-1.9 1.5-4.4.4-4.7-1.9-.2-1.6.7-2.7 1.7-4.2 1.5-2.3 1.8-4.9 4.3-7.1L14.5 6l5 3c8.8-1.4 14.5 5 14.5 15 0 4-.8 7-1.5 11z"/><circle class="dot" cx="18" cy="15" r="1.5"/><path class="line" d="M25 12.5c3.5 2 5 6 5 11"/>${BASE}`,
  b: `<path d="M22.5 9.5c5.5 4 8.5 8.7 8.5 13.5 0 3.2-1.4 5.6-3.3 7.5l1.3 4.5H16l1.3-4.5C15.4 28.6 14 26.2 14 23c0-4.8 3-9.5 8.5-13.5z"/><circle cx="22.5" cy="7.5" r="2.7"/><path class="line" d="M22.5 16.5v8.5M18.5 20.5h8M17.5 30.5h10"/>${BASE}`,
  q: `<path d="M8.5 14.5l5.5 16-1 4.5h19l-1-4.5 5.5-16-7.3 8-1.9-11.5-4.8 10-4.8-10-1.9 11.5z"/><circle cx="8" cy="12.5" r="2.5"/><circle cx="17.5" cy="9" r="2.5"/><circle cx="27.5" cy="9" r="2.5"/><circle cx="37" cy="12.5" r="2.5"/><path class="line" d="M14.5 30.5h16"/>${BASE}`,
  k: `<path d="M20.9 3.5h3.2v3h3v3.2h-3V14h-3.2V9.7h-3V6.5h3z"/><path d="M22.5 13.5c2 0 3.7 1 4.5 2.7 4.8-2.4 10.5.3 10.5 5.6 0 3.8-3.2 6-5.5 8.7l1 4.5H12l1-4.5c-2.3-2.7-5.5-4.9-5.5-8.7 0-5.3 5.7-8 10.5-5.6.8-1.7 2.5-2.7 4.5-2.7z"/><path class="line" d="M22.5 18v8M13.5 30.5h18"/>${BASE}`,
};

const isWhite = (piece) => piece === piece.toUpperCase();
const pieceHtml = (piece) => (
  `<svg class="piece ${isWhite(piece) ? 'white' : 'black'}" viewBox="0 0 45 45" aria-hidden="true">${SHAPES[piece.toLowerCase()]}</svg>`
);
const squareName = (sq) => 'abcdefgh'[sq % 8] + (8 - Math.floor(sq / 8));

const DRAWS = {
  stalemate: t('Patt: kein Zug mehr möglich.'),
  material: t('Zu wenig Figuren für ein Matt.'),
  repetition: t('Dreimal dieselbe Stellung.'),
  fifty: t('50 Züge ohne Schlagen oder Bauernzug.'),
};

function status(s, name) {
  if (s.result) {
    const { winner, reason } = s.result;
    if (!winner) return statusHtml(t('Unentschieden'), DRAWS[reason]);
    const how = reason === 'mate' ? t('Schachmatt!') : winner === 'me' ? t`${name} hat aufgegeben.` : t('Du hast aufgegeben.');
    return statusHtml(winner === 'me' ? t('Du hast gewonnen! 🎉') : t`${name} hat gewonnen.`, how);
  }
  const check = s.check !== null;
  const colors = t`Du spielst ${s.color === 'w' ? t('Weiß') : t('Schwarz')}.`;
  if (s.myTurn) return statusHtml(t('Du bist dran.'), check ? t('Schach! Bring deinen König in Sicherheit.') : colors, true);
  return statusHtml(t`${name} ist dran …`, check ? t('Du gibst Schach!') : colors);
}

export default {
  title: t('Schach'),
  icon: `<span class="gt-icon chess-icon">${pieceHtml('N')}</span>`,
  info: t('Der Klassiker mit allen Regeln. Mögliche Züge werden angezeigt.'),
  over: (s) => Boolean(s.result),

  html({ state: s, ui, name }) {
    const squares = [...Array(64).keys()];
    if (s.color === 'b') squares.reverse(); // eigene Figuren immer unten
    const targets = new Set((s.moves[ui.from] || []).map((m) => m.to));

    const board = squares.map((sq, i) => {
      const piece = s.board[sq];
      const cls = [
        'sq',
        (Math.floor(sq / 8) + sq) % 2 ? 'dark' : 'light',
        s.lastMove && s.lastMove.includes(sq) ? 'last' : '',
        s.check === sq ? 'check' : '',
        ui.from === sq ? 'sel' : '',
        targets.has(sq) ? (piece ? 'take' : 'target') : '',
      ].join(' ');
      const label = piece ? `, ${NAMES[piece.toLowerCase()]} ${isWhite(piece) ? t('Weiß') : t('Schwarz')}` : '';
      const coords = (i % 8 === 0 ? `<i class="rank">${squareName(sq)[1]}</i>` : '') + (i >= 56 ? `<i class="file">${squareName(sq)[0]}</i>` : '');
      return `<button class="${cls}" data-sq="${sq}" aria-label="${squareName(sq)}${label}">${coords}${piece ? pieceHtml(piece) : ''}</button>`;
    }).join('');

    const promotion = ui.promo
      ? `<div class="promo"><b>${t('Umwandeln in')}</b><div>${['q', 'r', 'b', 'n'].map((p) => (
        `<button data-promo="${p}" aria-label="${NAMES[p]}">${pieceHtml(s.color === 'w' ? p.toUpperCase() : p)}</button>`
      )).join('')}</div></div>`
      : '';
    const captured = s.captured.length
      ? `<div class="captured">${[true, false].map((white) => `<span>${s.captured.filter((p) => isWhite(p) === white).map(pieceHtml).join('')}</span>`).join('')}</div>`
      : '';

    return `${status(s, name)}
      <div class="board-wrap"><div class="chess ${s.myTurn ? 'my-turn' : ''}">${board}</div>${promotion}</div>
      ${captured}${scoreHtml(s.scores, name)}${s.result ? rematchHtml : resignHtml}`;
  },

  click(d, ctx) {
    const { state: s, ui, act, render } = ctx;
    if (d.promo) return act({ kind: 'move', ...ui.promo, promo: d.promo });
    if (simpleAction(d, ctx) || !d.sq || !s.myTurn) return undefined;

    const sq = Number(d.sq);
    const move = (s.moves[ui.from] || []).find((m) => m.to === sq);
    if (move && !ui.promo) {
      if (!move.promo) return act({ kind: 'move', from: ui.from, to: sq });
      ui.promo = { from: ui.from, to: sq };
      return render();
    }
    const piece = s.board[sq];
    const mine = piece && isWhite(piece) === (s.color === 'w');
    if (mine && !s.moves[sq]) {
      toast(s.check !== null ? t('Dein König steht im Schach, das hilft ihm nicht.') : t('Diese Figur kann gerade nicht ziehen.'));
    }
    ui.promo = null;
    ui.from = mine && s.moves[sq] && ui.from !== sq ? sq : undefined;
    return render();
  },
};
