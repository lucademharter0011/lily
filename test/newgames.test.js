'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ChessGame, parseFen, legalMoves, applyMove } = require('../server/games/chess');
const { MillGame, NEIGHBORS, MILLS } = require('../server/games/mill');
const { DiceGame, FIELDS, totals } = require('../server/games/dice');
const { WhoAmIGame, CATEGORIES } = require('../server/games/whoami');

const A = 'a';
const B = 'b';

function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

// ---------- Schach ----------

const sq = (name) => (8 - Number(name[1])) * 8 + name.charCodeAt(0) - 97;

function playAll(g, moves) {
  for (const m of moves.split(' ')) {
    const p = g.playerOf(g.pos.turn);
    assert.equal(g.act(p, { kind: 'move', from: sq(m.slice(0, 2)), to: sq(m.slice(2, 4)), promo: m[4] }), null, m);
  }
}

test('Schach: Anzahl der Züge stimmt mit bekannten Werten überein', () => {
  const count = (pos, depth) => {
    const moves = legalMoves(pos);
    return depth === 1 ? moves.length : moves.reduce((n, m) => n + count(applyMove(pos, m), depth - 1), 0);
  };
  assert.equal(count(parseFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -'), 3), 8902);
  assert.equal(count(parseFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -'), 3), 97862);
  assert.equal(count(parseFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -'), 4), 43238);
  assert.equal(count(parseFen('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq -'), 3), 9467);
});

test('Schach: Schachmatt, Punkte und Farbwechsel bei der Revanche', () => {
  const g = new ChessGame([A, B]);
  assert.equal(g.view(A).color, 'w', 'wer startet, hat Weiß');
  assert.equal(g.act(B, { kind: 'move', from: sq('e7'), to: sq('e5') }), 'Du bist nicht dran');
  assert.equal(g.act(A, { kind: 'move', from: sq('e2'), to: sq('e5') }), 'Dieser Zug ist nicht erlaubt');
  assert.deepEqual(g.view(B).moves, {}, 'Züge sieht nur, wer dran ist');
  playAll(g, 'f2f3 e7e5 g2g4 d8h4');
  assert.deepEqual(g.view(B).result, { winner: 'me', reason: 'mate' });
  assert.deepEqual(g.view(A).scores, { me: 0, them: 1 });
  assert.equal(g.view(A).check, sq('e1'));
  assert.equal(g.act(A, { kind: 'rematch' }), null);
  assert.equal(g.view(A).color, 'b');
  assert.equal(g.act(A, { kind: 'resign' }), null);
  assert.deepEqual(g.view(A).result, { winner: 'them', reason: 'resign' });
});

test('Schach: Rochade, En passant und Umwandlung', () => {
  const g = new ChessGame([A, B]);
  playAll(g, 'e2e4 a7a6 g1f3 a6a5 f1c4 a5a4 e1g1');
  assert.equal(g.pos.board[sq('g1')], 'K');
  assert.equal(g.pos.board[sq('f1')], 'R');

  g.load('4k3/8/8/8/3p4/8/4P3/4K3 w - -');
  playAll(g, 'e2e4 d4e3');
  assert.equal(g.pos.board[sq('e4')], null, 'Bauer im Vorbeigehen geschlagen');
  assert.deepEqual(g.captured, ['P']);

  g.load('4k3/P7/8/8/8/8/8/4K3 w - -');
  assert.equal(g.act(A, { kind: 'move', from: sq('a7'), to: sq('a8') }), 'Wähle eine Figur für die Umwandlung');
  assert.deepEqual(g.view(A).moves[sq('a7')], [{ to: sq('a8'), promo: true }]);
  playAll(g, 'a7a8n');
  assert.equal(g.pos.board[sq('a8')], 'N');
  assert.equal(g.result.reason, 'material', 'König und Springer reichen nicht');
});

test('Schach: Patt und dreifache Stellung sind remis', () => {
  const g = new ChessGame([A, B]);
  g.load('7k/8/5KQ1/8/8/8/8/8 w - -');
  playAll(g, 'g6f7');
  assert.deepEqual(g.view(A).result, { winner: null, reason: 'stalemate' });

  g.load('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -');
  playAll(g, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1');
  assert.equal(g.result, null);
  playAll(g, 'f6g8');
  assert.equal(g.result.reason, 'repetition');
});

// ---------- Mühle ----------

test('Mühle: Brett hat 16 Mühlen und 32 Verbindungen', () => {
  assert.equal(new Set(MILLS.map((m) => [...m].sort((x, y) => x - y).join())).size, 16);
  assert.equal(NEIGHBORS.flat().length, 64);
  for (const [i, list] of NEIGHBORS.entries()) for (const n of list) assert.ok(NEIGHBORS[n].includes(i));
  for (const [x, y, z] of MILLS) assert.ok(NEIGHBORS[y].includes(x) && NEIGHBORS[y].includes(z));
});

test('Mühle: Reihe schließen, Stein wegnehmen, Mühlen sind geschützt', () => {
  const g = new MillGame([A, B]);
  const place = (p, to) => assert.equal(g.act(p, { kind: 'place', to }), null);
  place(A, 0); place(B, 16); place(A, 1); place(B, 17); place(A, 2);
  assert.equal(g.view(A).removing, true);
  assert.equal(g.act(A, { kind: 'place', to: 5 }), 'Nimm zuerst einen Stein weg');
  assert.equal(g.act(B, { kind: 'place', to: 5 }), 'Du bist nicht dran');
  assert.equal(g.act(A, { kind: 'remove', at: 0 }), 'Diesen Stein darfst du nicht nehmen');
  assert.equal(g.act(A, { kind: 'remove', at: 16 }), null);
  assert.equal(g.act(B, { kind: 'place', to: 0 }), 'Hier kannst du nicht setzen');
  place(B, 16); place(A, 5); place(B, 18);
  assert.deepEqual(g.view(B).removable, [5], 'nur der Stein außerhalb der Mühle');
});

test('Mühle: ziehen nur zum Nachbarn, mit drei Steinen springen, unter drei verloren', () => {
  const g = new MillGame([A, B]);
  g.hand = { [A]: 0, [B]: 0 };
  for (const i of [0, 1, 4, 10]) g.points[i] = A;
  for (const i of [16, 18, 20]) g.points[i] = B;
  assert.equal(g.act(A, { kind: 'move', from: 10, to: 23 }), 'Dieser Zug ist nicht erlaubt');
  assert.equal(g.act(A, { kind: 'move', from: 10, to: 9 }), null);
  assert.equal(g.view(B).phase, 'fly');
  assert.equal(g.act(B, { kind: 'move', from: 16, to: 6 }), null);
  assert.equal(g.act(A, { kind: 'move', from: 4, to: 3 }), null);
  assert.equal(g.act(B, { kind: 'move', from: 6, to: 16 }), null);
  assert.equal(g.act(A, { kind: 'move', from: 3, to: 2 }), null);
  assert.equal(g.act(A, { kind: 'remove', at: 16 }), null);
  assert.deepEqual(g.view(A).result, { winner: 'me', reason: 'stones' });
});

test('Mühle: wer nicht mehr ziehen kann, verliert', () => {
  const g = new MillGame([A, B]);
  g.hand = { [A]: 0, [B]: 0 };
  for (const i of [0, 2, 4, 6]) g.points[i] = B;
  for (const i of [1, 3, 5, 15]) g.points[i] = A;
  assert.equal(g.act(A, { kind: 'move', from: 15, to: 7 }), null);
  assert.deepEqual(g.view(B).result, { winner: 'them', reason: 'blocked' });
});

test('Mühle: zufällige Partien enden immer und bleiben gültig', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rng = seeded(seed);
    const pick = (list) => list[Math.floor(rng() * list.length)];
    const g = new MillGame([A, B]);
    let steps = 0;
    while (!g.result) {
      const p = g.turn;
      const v = g.view(p);
      let action;
      if (v.removing) action = { kind: 'remove', at: pick(v.removable) };
      else if (v.phase === 'place') action = { kind: 'place', to: pick(v.points.flatMap((x, i) => (x === null ? [i] : []))) };
      else {
        const from = Number(pick(Object.keys(v.moves)));
        action = { kind: 'move', from, to: pick(v.moves[from]) };
      }
      assert.equal(g.act(p, action), null);
      for (const x of [A, B]) assert.ok(g.hand[x] + g.stonesOf(x).length <= 9);
      assert.ok(++steps < 5000);
    }
  }
});

// ---------- Kniffel ----------

test('Kniffel: Punkte je Feld', () => {
  const pts = (field, ...dice) => FIELDS[field].points(dice);
  assert.equal(pts('n3', 3, 3, 1, 3, 6), 9);
  assert.equal(pts('three', 2, 2, 2, 5, 6), 17);
  assert.equal(pts('three', 2, 2, 4, 5, 6), 0);
  assert.equal(pts('four', 4, 4, 4, 4, 1), 17);
  assert.equal(pts('full', 2, 3, 2, 3, 3), 25);
  assert.equal(pts('full', 2, 2, 3, 3, 4), 0);
  assert.equal(pts('small', 3, 4, 5, 6, 3), 30);
  assert.equal(pts('small', 1, 2, 3, 5, 6), 0);
  assert.equal(pts('large', 5, 4, 3, 2, 1), 40);
  assert.equal(pts('large', 1, 3, 4, 5, 6), 0);
  assert.equal(pts('five', 6, 6, 6, 6, 6), 50);
  assert.equal(pts('chance', 1, 2, 3, 4, 6), 16);
  assert.deepEqual(totals({ n6: 24, n5: 20, n4: 16, n3: 3, five: 50 }), { top: 63, bonus: 35, total: 148 });
  assert.equal(totals({ n6: 24, n5: 20, n4: 16, n3: 2 }).bonus, 0);
});

test('Kniffel: dreimal würfeln, Würfel behalten, Feld nur einmal füllen', () => {
  const g = new DiceGame([A, B], seeded(3));
  assert.equal(g.act(A, { kind: 'score', field: 'chance' }), 'Würfle zuerst');
  assert.equal(g.act(B, { kind: 'roll' }), 'Du bist nicht dran');
  assert.equal(g.act(A, { kind: 'roll' }), null);
  const first = [...g.dice];
  assert.equal(g.act(A, { kind: 'roll', hold: [true, true, true, true, true] }), 'Lass mindestens einen Würfel frei');
  assert.equal(g.act(A, { kind: 'roll', hold: [true, false, true, false, false] }), null);
  assert.deepEqual([g.dice[0], g.dice[2]], [first[0], first[2]]);
  assert.equal(g.act(A, { kind: 'roll', hold: [false, false, false, false, false] }), null);
  assert.match(g.act(A, { kind: 'roll', hold: [false, false, false, false, false] }), /dreimal/);
  assert.equal(g.view(B).fields.some((f) => f.possible !== null), false);
  assert.equal(g.act(A, { kind: 'score', field: 'toString' }), 'Unbekanntes Feld');
  assert.equal(g.act(A, { kind: 'score', field: 'chance' }), null);
  assert.equal(g.view(B).last.by, 'them');
  g.act(B, { kind: 'roll' });
  g.act(B, { kind: 'score', field: 'chance' });
  g.act(A, { kind: 'roll' });
  assert.equal(g.act(A, { kind: 'score', field: 'chance' }), 'Dieses Feld ist schon voll');
});

test('Kniffel: nach 26 Feldern steht das Ergebnis fest', () => {
  const g = new DiceGame([A, B], seeded(5));
  for (let i = 0; i < 13; i++) {
    for (const p of [A, B]) {
      assert.equal(g.act(p, { kind: 'roll' }), null);
      assert.ok(g.dice.every((d) => d >= 1 && d <= 6));
      assert.equal(g.act(p, { kind: 'score', field: Object.keys(FIELDS)[i] }), null);
    }
  }
  const v = g.view(A);
  const diff = v.totals.me.total - v.totals.them.total;
  assert.equal(v.result.winner, diff > 0 ? 'me' : diff < 0 ? 'them' : null);
  assert.equal(g.act(A, { kind: 'roll' }), 'Die Runde ist vorbei');
  assert.equal(g.act(A, { kind: 'rematch' }), null);
  assert.equal(g.turn, B, 'bei der Revanche beginnt die andere Person');
});

// ---------- Wer bin ich? ----------

test('Wer bin ich: die eigene Figur bleibt geheim, bis sie erraten ist', () => {
  const g = new WhoAmIGame([A, B], seeded(1));
  assert.equal(g.act(A, { kind: 'answer', answer: 'yes' }), 'Sucht euch zuerst gegenseitig eine Figur aus');
  assert.equal(g.act(A, { kind: 'give', text: ' x ' }), 'Der Name ist zu kurz');
  assert.equal(g.act(A, { kind: 'give', text: '  Super   Oma ' }), null);
  assert.equal(g.act(A, { kind: 'give', category: 'animals' }), 'Du hast schon eine Figur ausgesucht');
  assert.equal(g.act(B, { kind: 'give', category: 'animals' }), null);
  assert.ok(CATEGORIES.animals.words.includes(g.words[A]));

  assert.equal(g.view(A).them.word, 'Super Oma');
  for (const p of [A, B]) assert.equal(JSON.stringify(g.view(p)).includes(g.words[p]), false);

  assert.equal(g.view(A).asking, true);
  assert.equal(g.act(A, { kind: 'answer', answer: 'yes' }), 'Du bist gerade mit Fragen dran');
  assert.equal(g.act(B, { kind: 'answer', answer: 'yes' }), null);
  assert.equal(g.view(A).asking, true, 'bei Ja weiterfragen');
  g.act(B, { kind: 'answer', answer: 'no' });
  assert.equal(g.view(B).asking, true, 'bei Nein wird gewechselt');

  g.act(A, { kind: 'answer', answer: 'solved' });
  assert.equal(g.view(B).me.word, 'Super Oma');
  assert.equal(JSON.stringify(g.view(A)).includes(g.words[A]), false);
  g.act(B, { kind: 'answer', answer: 'no' });
  assert.equal(g.view(A).asking, true, 'wer fertig ist, fragt nicht mehr');

  assert.equal(g.act(A, { kind: 'giveup' }), null);
  const v = g.view(A);
  assert.equal(v.phase, 'finished');
  assert.deepEqual(v.me, { word: g.words[A], ready: true, done: 'gaveup', questions: 3 });
  assert.equal(g.act(B, { kind: 'rematch' }), null);
  assert.equal(g.view(A).phase, 'setup');
  assert.equal(g.view(B).them.word, null);
});
