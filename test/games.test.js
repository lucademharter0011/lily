'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CardGame, buildDeck } = require('../server/games/cards');
const { QuestionGame, CATEGORIES } = require('../server/games/questions');
const { ThisOrThatGame } = require('../server/games/thisorthat');

const A = 'a';
const B = 'b';

// Kleiner deterministischer Zufallsgenerator für reproduzierbare Tests.
function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

function setup(game, { handA, handB, top, color }) {
  game.hands[A] = handA;
  game.hands[B] = handB;
  game.discard = [top];
  game.color = color ?? top.color;
  game.turn = A;
  game.drawnCardId = null;
}

test('Deck hat 108 Karten mit eindeutigen IDs', () => {
  const deck = buildDeck();
  assert.equal(deck.length, 108);
  assert.equal(new Set(deck.map((c) => c.id)).size, 108);
});

test('Austeilen: 7 Karten pro Person, Startkarte ist eine Zahl', () => {
  for (let s = 1; s < 20; s++) {
    const g = new CardGame([A, B], seeded(s));
    assert.equal(g.hands[A].length, 7);
    assert.equal(g.hands[B].length, 7);
    assert.match(g.top.value, /^\d$/);
    assert.equal(g.drawPile.length + g.discard.length + 14, 108);
  }
});

test('nur passende Karten dürfen gelegt werden, nur wer dran ist', () => {
  const g = new CardGame([A, B], seeded(1));
  setup(g, {
    handA: [{ id: 'x1', color: 'sky', value: '5' }, { id: 'x2', color: 'mint', value: '3' }, { id: 'x9', color: 'sun', value: '1' }],
    handB: [{ id: 'y1', color: 'rose', value: '2' }],
    top: { id: 't', color: 'rose', value: '5' },
  });
  assert.equal(g.act(B, { kind: 'play', cardId: 'y1' }), 'Du bist nicht dran');
  assert.equal(g.act(A, { kind: 'play', cardId: 'x2' }), 'Die Karte passt nicht');
  assert.equal(g.act(A, { kind: 'play', cardId: 'x1' }), null, 'gleicher Wert passt');
  assert.equal(g.color, 'sky');
  assert.equal(g.turn, B);
});

test('Aussetzen und +2 geben einen Extrazug, +2 lässt ziehen', () => {
  const g = new CardGame([A, B], seeded(2));
  setup(g, {
    handA: [{ id: 's', color: 'rose', value: 'skip' }, { id: 'd', color: 'rose', value: 'draw2' }, { id: 'z', color: 'rose', value: '1' }],
    handB: [{ id: 'y1', color: 'sky', value: '2' }],
    top: { id: 't', color: 'rose', value: '7' },
  });
  g.act(A, { kind: 'play', cardId: 's' });
  assert.equal(g.turn, A);
  g.act(A, { kind: 'play', cardId: 'd' });
  assert.equal(g.turn, A);
  assert.equal(g.hands[B].length, 3);
});

test('Farbwahl braucht eine Farbe, +4 lässt vier ziehen', () => {
  const g = new CardGame([A, B], seeded(3));
  setup(g, {
    handA: [{ id: 'w', color: null, value: 'wild4' }, { id: 'z', color: 'mint', value: '1' }],
    handB: [{ id: 'y1', color: 'sky', value: '2' }],
    top: { id: 't', color: 'rose', value: '7' },
  });
  assert.equal(g.act(A, { kind: 'play', cardId: 'w' }), 'Wähle eine Farbe');
  assert.equal(g.act(A, { kind: 'play', cardId: 'w', color: 'mint' }), null);
  assert.equal(g.color, 'mint');
  assert.equal(g.hands[B].length, 5);
  assert.equal(g.turn, A);
});

test('letzte Karte gewinnt, Revanche teilt neu aus', () => {
  const g = new CardGame([A, B], seeded(4));
  setup(g, {
    handA: [{ id: 'z', color: 'rose', value: '1' }],
    handB: [{ id: 'y1', color: 'sky', value: '2' }],
    top: { id: 't', color: 'rose', value: '7' },
  });
  g.act(A, { kind: 'play', cardId: 'z' });
  assert.equal(g.view(A).winner, 'me');
  assert.equal(g.view(B).winner, 'them');
  assert.deepEqual(g.view(B).scores, { me: 0, them: 1 });
  assert.equal(g.act(B, { kind: 'play', cardId: 'y1' }), 'Die Runde ist vorbei');
  assert.equal(g.act(B, { kind: 'rematch' }), null);
  assert.equal(g.round, 2);
  assert.equal(g.hands[A].length, 7);
});

test('Ziehen: passende Karte darf gespielt werden, sonst wechselt der Zug', () => {
  const g = new CardGame([A, B], seeded(5));
  setup(g, {
    handA: [{ id: 'z', color: 'mint', value: '1' }],
    handB: [{ id: 'y1', color: 'sky', value: '2' }],
    top: { id: 't', color: 'rose', value: '7' },
  });
  g.drawPile.push({ id: 'p', color: 'rose', value: '3' });
  g.act(A, { kind: 'draw' });
  assert.equal(g.turn, A);
  assert.equal(g.view(A).hasDrawn, true);
  assert.equal(g.act(A, { kind: 'play', cardId: 'z' }), 'Nach dem Ziehen darfst du nur die gezogene Karte spielen');
  assert.equal(g.act(A, { kind: 'pass' }), null);
  assert.equal(g.turn, B);

  g.drawPile.push({ id: 'q', color: 'mint', value: '9' });
  g.act(B, { kind: 'draw' });
  assert.equal(g.turn, A, 'unpassende Karte: automatisch weiter');
});

test('Ansicht verrät die gegnerische Hand nicht', () => {
  const g = new CardGame([A, B], seeded(6));
  const v = g.view(A);
  assert.equal(v.hand.length, 7);
  assert.equal(v.opponentCount, 7);
  const json = JSON.stringify(v);
  for (const card of g.hands[B]) assert.equal(json.includes(`"${card.id}"`), false);
});

test('Fragen: abwechselnd fragen, eigene Fragen möglich', () => {
  const g = new QuestionGame([A, B], seeded(7));
  assert.equal(g.act(B, { kind: 'draw', category: 'easy' }), 'Die andere Person ist gerade dran');
  assert.equal(g.act(A, { kind: 'draw', category: 'easy' }), null);
  assert.equal(g.view(B).current.by, 'them');
  assert.equal(g.view(B).myTurn, true);
  assert.equal(g.act(B, { kind: 'custom', text: 'Hi' }), 'Deine Frage ist zu kurz');
  assert.equal(g.act(B, { kind: 'custom', text: 'Was ist dein Lieblingsessen?' }), null);
  assert.equal(g.view(A).current.text, 'Was ist dein Lieblingsessen?');
});

test('Fragen: gezielt aussuchen, Gefragtes ist markiert und wird nicht erneut gezogen', () => {
  const g = new QuestionGame([A, B], seeded(9));
  const list = CATEGORIES.general.questions;
  const general = (p) => g.view(p).categories.find((c) => c.key === 'general').questions;

  assert.equal(general(A).length, list.length);
  assert.equal(general(B).length, 0, 'Liste nur für die Person, die fragen darf');
  assert.equal(g.act(A, { kind: 'pick', category: 'general', text: 'Gibt es nicht?' }), 'Unbekannte Frage');
  assert.equal(g.act(A, { kind: 'pick', category: 'constructor', text: 'x' }), 'Unbekannte Kategorie');
  assert.equal(g.act(A, { kind: 'pick', category: 'general', text: list[3] }), null);
  assert.equal(g.view(B).current.text, list[3]);
  assert.deepEqual(general(B).filter((q) => q.asked).map((q) => q.text), [list[3]]);

  const seen = new Set([list[3]]);
  for (let i = 1; i < list.length; i++) {
    assert.equal(g.act(g.turn, { kind: 'draw', category: 'general' }), null);
    seen.add(g.current.text);
  }
  assert.equal(seen.size, list.length, 'jede Frage genau einmal');
  assert.equal(g.act(g.turn, { kind: 'draw', category: 'general' }), null, 'danach von vorne');
});

test('Fragen: keine Frage kommt doppelt vor', () => {
  const all = Object.values(CATEGORIES).flatMap((c) => c.questions);
  assert.equal(new Set(all).size, all.length);
});

test('Dies oder Das: Wahl bleibt geheim bis beide gewählt haben', () => {
  const g = new ThisOrThatGame([A, B], seeded(8));
  g.act(A, { kind: 'choose', choice: 0 });
  assert.equal(g.view(B).theirChoice, null);
  assert.equal(g.view(B).theyChose, true);
  assert.equal(g.act(A, { kind: 'next' }), 'Wartet, bis ihr beide gewählt habt');
  g.act(B, { kind: 'choose', choice: 0 });
  assert.equal(g.view(B).theirChoice, 0);
  assert.equal(g.view(A).agree, 1);
  g.act(B, { kind: 'next' });
  assert.equal(g.view(A).round, 2);
  assert.equal(g.view(A).myChoice, null);
});
