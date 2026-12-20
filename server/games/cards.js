'use strict';

// „Kartenduell“: Ablegespiel für zwei. Lege eine Karte gleicher Farbe oder
// gleichen Werts ab. Aktionskarten: Aussetzen, Richtungswechsel (bei zwei
// Spielenden wie Aussetzen), +2, Farbwahl und +4 mit Farbwahl.

const { shuffle } = require('./shuffle');

const COLORS = ['rose', 'sky', 'mint', 'sun'];
const ACTIONS = ['skip', 'reverse', 'draw2'];
const HAND_SIZE = 7;

function buildDeck() {
  const deck = [];
  let n = 0;
  const add = (color, value) => deck.push({ id: `k${n++}`, color, value });
  for (const color of COLORS) {
    add(color, '0');
    for (let v = 1; v <= 9; v++) {
      add(color, String(v));
      add(color, String(v));
    }
    for (const a of ACTIONS) {
      add(color, a);
      add(color, a);
    }
  }
  for (let i = 0; i < 4; i++) {
    add(null, 'wild');
    add(null, 'wild4');
  }
  return deck;
}

const isWild = (card) => card.value === 'wild' || card.value === 'wild4';

class CardGame {
  constructor(players, rng = Math.random) {
    this.name = 'cards';
    this.players = players;
    this.rng = rng;
    this.scores = { [players[0]]: 0, [players[1]]: 0 };
    this.round = 0;
    this.starter = 0;
    this.deal();
  }

  deal() {
    this.round++;
    this.drawPile = shuffle(buildDeck(), this.rng);
    this.discard = [];
    this.hands = {};
    for (const p of this.players) this.hands[p] = this.drawPile.splice(0, HAND_SIZE);
    // Startkarte ist immer eine Zahlenkarte.
    const idx = this.drawPile.findIndex((c) => /^\d$/.test(c.value));
    this.discard.push(this.drawPile.splice(idx, 1)[0]);
    this.color = this.top.color;
    this.turn = this.players[this.starter];
    this.starter = 1 - this.starter; // abwechselnd anfangen
    this.drawnCardId = null;
    this.winner = null;
    this.lastEvent = { type: 'deal' };
  }

  get top() {
    return this.discard[this.discard.length - 1];
  }

  other(p) {
    return this.players[0] === p ? this.players[1] : this.players[0];
  }

  canPlay(card) {
    return isWild(card) || card.color === this.color || card.value === this.top.value;
  }

  drawCards(p, n) {
    const drawn = [];
    for (let i = 0; i < n; i++) {
      if (this.drawPile.length === 0) this.reshuffle();
      if (this.drawPile.length === 0) break;
      const card = this.drawPile.pop();
      this.hands[p].push(card);
      drawn.push(card);
    }
    return drawn;
  }

  reshuffle() {
    const top = this.discard.pop();
    this.drawPile = shuffle(this.discard, this.rng);
    this.discard = [top];
  }

  act(p, action) {
    if (!action || typeof action !== 'object') return 'Ungültige Aktion';
    if (action.kind === 'rematch') {
      if (!this.winner) return 'Die Runde läuft noch';
      this.deal();
      return null;
    }
    if (this.winner) return 'Die Runde ist vorbei';
    if (this.turn !== p) return 'Du bist nicht dran';
    switch (action.kind) {
      case 'play': return this.play(p, action.cardId, action.color);
      case 'draw': return this.draw(p);
      case 'pass': return this.pass(p);
      default: return 'Unbekannte Aktion';
    }
  }

  play(p, cardId, chosenColor) {
    const hand = this.hands[p];
    const i = hand.findIndex((c) => c.id === cardId);
    if (i === -1) return 'Diese Karte hast du nicht';
    const card = hand[i];
    if (this.drawnCardId && this.drawnCardId !== cardId) {
      return 'Nach dem Ziehen darfst du nur die gezogene Karte spielen';
    }
    if (!this.canPlay(card)) return 'Die Karte passt nicht';
    if (isWild(card) && !COLORS.includes(chosenColor)) return 'Wähle eine Farbe';

    hand.splice(i, 1);
    this.discard.push(card);
    this.color = isWild(card) ? chosenColor : card.color;
    this.drawnCardId = null;

    const opp = this.other(p);
    const event = { type: 'play', by: p, card, color: this.color };
    let next = opp;
    if (card.value === 'skip' || card.value === 'reverse') {
      next = p;
    } else if (card.value === 'draw2') {
      this.drawCards(opp, 2);
      event.forced = 2;
      next = p;
    } else if (card.value === 'wild4') {
      this.drawCards(opp, 4);
      event.forced = 4;
      next = p;
    }

    if (hand.length === 0) {
      this.winner = p;
      this.scores[p]++;
      event.won = true;
    }
    this.turn = next;
    this.lastEvent = event;
    return null;
  }

  draw(p) {
    if (this.drawnCardId) return 'Du hast schon gezogen';
    const [card] = this.drawCards(p, 1);
    this.lastEvent = { type: 'draw', by: p };
    if (card && this.canPlay(card)) {
      // Gezogene Karte darf direkt gespielt werden, sonst passen.
      this.drawnCardId = card.id;
    } else {
      this.turn = this.other(p);
    }
    return null;
  }

  pass(p) {
    if (!this.drawnCardId) return 'Zieh zuerst eine Karte';
    this.drawnCardId = null;
    this.turn = this.other(p);
    this.lastEvent = { type: 'pass', by: p };
    return null;
  }

  view(p) {
    const opp = this.other(p);
    const myTurn = this.turn === p && !this.winner;
    const ev = this.lastEvent;
    return {
      hand: this.hands[p].map((c) => ({
        ...c,
        playable: myTurn && this.canPlay(c) && (!this.drawnCardId || c.id === this.drawnCardId),
      })),
      opponentCount: this.hands[opp].length,
      top: this.top,
      color: this.color,
      myTurn,
      hasDrawn: myTurn && Boolean(this.drawnCardId),
      drawPile: this.drawPile.length,
      winner: this.winner ? (this.winner === p ? 'me' : 'them') : null,
      scores: { me: this.scores[p], them: this.scores[opp] },
      round: this.round,
      event: ev.by ? { ...ev, by: ev.by === p ? 'me' : 'them' } : ev,
    };
  }
}

module.exports = { CardGame, buildDeck, COLORS };
