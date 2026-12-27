'use strict';

// Schach mit allen Regeln: Rochade, En passant, Umwandlung, Schachmatt, Patt und
// Remis (dreifache Stellung, 50 Züge, zu wenig Material).
//
// Brett: 64 Felder, Index = Zeile * 8 + Spalte, Feld 0 ist a8, Feld 63 ist h1.
// Figuren wie üblich als Buchstaben: Großbuchstaben Weiß, Kleinbuchstaben Schwarz.

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';

const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const SLIDES = { b: DIAGONAL, r: STRAIGHT, q: [...STRAIGHT, ...DIAGONAL] };
const PROMOTIONS = ['q', 'r', 'b', 'n'];

// Verlässt oder verliert eine Figur ihr Startfeld, ist diese Rochade weg.
const CASTLE_SQUARES = { 0: 'q', 4: 'kq', 7: 'k', 56: 'Q', 60: 'KQ', 63: 'K' };

const colorOf = (piece) => (piece === piece.toUpperCase() ? 'w' : 'b');
const opposite = (color) => (color === 'w' ? 'b' : 'w');
const inside = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;

function parseFen(fen) {
  const [rows, turn, castling, ep] = fen.split(' ');
  const board = [];
  for (const ch of rows.replaceAll('/', '')) {
    if (/\d/.test(ch)) board.push(...Array(Number(ch)).fill(null));
    else board.push(ch);
  }
  return {
    board,
    turn,
    castling: castling === '-' ? '' : castling,
    ep: !ep || ep === '-' ? -1 : (8 - Number(ep[1])) * 8 + ep.charCodeAt(0) - 97,
    quiet: 0, // Halbzüge ohne Schlagen und ohne Bauernzug
  };
}

function isAttacked(board, sq, by) {
  const row = sq >> 3;
  const col = sq & 7;
  const at = (r, c) => {
    const piece = inside(r, c) ? board[r * 8 + c] : null;
    return piece && colorOf(piece) === by ? piece.toLowerCase() : null;
  };

  const pawnRow = by === 'w' ? row + 1 : row - 1;
  if (at(pawnRow, col - 1) === 'p' || at(pawnRow, col + 1) === 'p') return true;
  if (KNIGHT.some(([dr, dc]) => at(row + dr, col + dc) === 'n')) return true;
  if (SLIDES.q.some(([dr, dc]) => at(row + dr, col + dc) === 'k')) return true;

  for (const [dr, dc] of SLIDES.q) {
    let r = row + dr;
    let c = col + dc;
    while (inside(r, c) && !board[r * 8 + c]) {
      r += dr;
      c += dc;
    }
    const piece = at(r, c);
    if (piece === 'q' || piece === (dr && dc ? 'b' : 'r')) return true;
  }
  return false;
}

const kingSquare = (board, color) => board.indexOf(color === 'w' ? 'K' : 'k');
const inCheck = (pos, color) => isAttacked(pos.board, kingSquare(pos.board, color), opposite(color));

/** Züge nach Gangart, noch ohne Prüfung, ob der eigene König danach im Schach steht. */
function pseudoMoves(pos) {
  const { board, turn } = pos;
  const moves = [];

  for (let from = 0; from < 64; from++) {
    const piece = board[from];
    if (!piece || colorOf(piece) !== turn) continue;
    const row = from >> 3;
    const col = from & 7;
    const kind = piece.toLowerCase();

    if (kind === 'p') {
      const dir = turn === 'w' ? -1 : 1;
      const add = (to, extra) => {
        if (to >> 3 === 0 || to >> 3 === 7) for (const promo of PROMOTIONS) moves.push({ from, to, promo });
        else moves.push({ from, to, ...extra });
      };
      const one = from + dir * 8;
      if (!board[one]) {
        add(one);
        const two = one + dir * 8;
        if (row === (turn === 'w' ? 6 : 1) && !board[two]) moves.push({ from, to: two, double: true });
      }
      for (const dc of [-1, 1]) {
        if (!inside(row + dir, col + dc)) continue;
        const to = one + dc;
        if (board[to] ? colorOf(board[to]) !== turn : to === pos.ep) add(to, board[to] ? {} : { enPassant: true });
      }
      continue;
    }

    const dirs = kind === 'n' ? KNIGHT : SLIDES[kind] || SLIDES.q;
    for (const [dr, dc] of dirs) {
      let r = row + dr;
      let c = col + dc;
      while (inside(r, c)) {
        const to = r * 8 + c;
        if (!board[to]) moves.push({ from, to });
        else {
          if (colorOf(board[to]) !== turn) moves.push({ from, to });
          break;
        }
        if (kind === 'n' || kind === 'k') break; // nur ein Schritt
        r += dr;
        c += dc;
      }
    }

    if (kind === 'k') {
      const enemy = opposite(turn);
      const free = (...squares) => squares.every((sq) => !board[sq]);
      const safe = (...squares) => squares.every((sq) => !isAttacked(board, sq, enemy));
      const right = (side) => pos.castling.includes(turn === 'w' ? side.toUpperCase() : side);
      if (right('k') && free(from + 1, from + 2) && safe(from, from + 1, from + 2)) {
        moves.push({ from, to: from + 2, castle: [from + 3, from + 1] });
      }
      if (right('q') && free(from - 1, from - 2, from - 3) && safe(from, from - 1, from - 2)) {
        moves.push({ from, to: from - 2, castle: [from - 4, from - 1] });
      }
    }
  }
  return moves;
}

function applyMove(pos, move) {
  const board = [...pos.board];
  const piece = board[move.from];
  const capturedAt = move.enPassant ? move.to + (pos.turn === 'w' ? 8 : -8) : move.to;
  const captured = board[capturedAt];

  board[capturedAt] = null;
  board[move.from] = null;
  board[move.to] = move.promo ? (pos.turn === 'w' ? move.promo.toUpperCase() : move.promo) : piece;
  if (move.castle) {
    const [rookFrom, rookTo] = move.castle;
    board[rookTo] = board[rookFrom];
    board[rookFrom] = null;
  }

  const lost = (CASTLE_SQUARES[move.from] || '') + (CASTLE_SQUARES[move.to] || '');
  return {
    board,
    turn: opposite(pos.turn),
    castling: [...pos.castling].filter((right) => !lost.includes(right)).join(''),
    ep: move.double ? (move.from + move.to) / 2 : -1,
    quiet: captured || piece.toLowerCase() === 'p' ? 0 : pos.quiet + 1,
    captured,
  };
}

function legalMoves(pos) {
  return pseudoMoves(pos).filter((move) => !inCheck(applyMove(pos, move), pos.turn));
}

/** Reicht das Material noch für ein Matt? */
function deadPosition(board) {
  const rest = board
    .map((piece, sq) => ({ piece: piece && piece.toLowerCase(), shade: ((sq >> 3) + (sq & 7)) % 2 }))
    .filter(({ piece }) => piece && piece !== 'k');
  if (rest.length === 0) return true;
  if (rest.length === 1) return ['b', 'n'].includes(rest[0].piece);
  return rest.every(({ piece, shade }) => piece === 'b' && shade === rest[0].shade);
}

class ChessGame {
  constructor(players) {
    this.name = 'chess';
    this.players = players;
    this.scores = { [players[0]]: 0, [players[1]]: 0 };
    this.white = players[1];
    this.newRound();
  }

  newRound() {
    this.white = this.other(this.white); // Farben wechseln bei jeder Revanche
    this.load(START);
  }

  load(fen) {
    this.pos = parseFen(fen);
    this.lastMove = null;
    this.captured = [];
    this.seen = new Map();
    this.result = null;
    this.afterMove();
  }

  other(p) {
    return this.players[0] === p ? this.players[1] : this.players[0];
  }

  playerOf(color) {
    return color === 'w' ? this.white : this.other(this.white);
  }

  act(p, action) {
    if (!action || typeof action !== 'object') return 'Ungültige Aktion';
    if (action.kind === 'rematch') {
      if (!this.result) return 'Die Partie läuft noch';
      this.newRound();
      return null;
    }
    if (this.result) return 'Die Partie ist vorbei';
    if (action.kind === 'resign') {
      this.finish(this.other(p), 'resign');
      return null;
    }
    if (action.kind !== 'move') return 'Unbekannte Aktion';
    if (this.playerOf(this.pos.turn) !== p) return 'Du bist nicht dran';

    const candidates = this.legal.filter((m) => m.from === action.from && m.to === action.to);
    if (candidates.length === 0) return 'Dieser Zug ist nicht erlaubt';
    const move = candidates.find((m) => !m.promo || m.promo === action.promo);
    if (!move) return 'Wähle eine Figur für die Umwandlung';

    this.pos = applyMove(this.pos, move);
    if (this.pos.captured) this.captured.push(this.pos.captured);
    this.lastMove = [move.from, move.to];
    this.afterMove();
    return null;
  }

  afterMove() {
    const { pos } = this;
    this.legal = legalMoves(pos);
    // En passant zählt für „gleiche Stellung“ nur, wenn es wirklich geht.
    const ep = this.legal.some((m) => m.enPassant) ? pos.ep : '-';
    const key = `${pos.board.map((x) => x || '.').join('')} ${pos.turn} ${pos.castling} ${ep}`;
    const times = (this.seen.get(key) || 0) + 1;
    this.seen.set(key, times);

    if (this.legal.length === 0) {
      if (inCheck(pos, pos.turn)) this.finish(this.playerOf(opposite(pos.turn)), 'mate');
      else this.finish(null, 'stalemate');
    } else if (deadPosition(pos.board)) this.finish(null, 'material');
    else if (times >= 3) this.finish(null, 'repetition');
    else if (pos.quiet >= 100) this.finish(null, 'fifty');
  }

  finish(winner, reason) {
    this.result = { winner, reason };
    if (winner) this.scores[winner]++;
  }

  view(p) {
    const { pos, result } = this;
    const opp = this.other(p);
    const color = this.white === p ? 'w' : 'b';
    const myTurn = !result && pos.turn === color;
    const moves = {};
    if (myTurn) {
      for (const m of this.legal) {
        const list = (moves[m.from] ||= []);
        if (!list.some((x) => x.to === m.to)) list.push({ to: m.to, promo: Boolean(m.promo) });
      }
    }
    return {
      board: pos.board,
      color,
      myTurn,
      moves,
      lastMove: this.lastMove,
      check: inCheck(pos, pos.turn) ? kingSquare(pos.board, pos.turn) : null,
      captured: this.captured,
      result: result && {
        winner: result.winner ? (result.winner === p ? 'me' : 'them') : null,
        reason: result.reason,
      },
      scores: { me: this.scores[p], them: this.scores[opp] },
    };
  }
}

module.exports = { ChessGame, parseFen, legalMoves, applyMove };
