'use strict';

// Mühle: 9 Steine setzen, dann ziehen, mit nur noch 3 Steinen springen. Drei in
// einer Reihe sind eine Mühle – dafür nimmt man dem Gegenüber einen Stein weg.
//
// Punkte 0–23: drei Ringe (außen 0–7, mitte 8–15, innen 16–23), jeweils im
// Uhrzeigersinn ab links oben. Ungerade Punkte sind Seitenmitten und dort sind
// die Ringe miteinander verbunden.

const STONES = 9;
const MAX_QUIET = 100; // so viele Einzelzüge ohne Mühle, dann unentschieden

const NEIGHBORS = Array.from({ length: 24 }, (_, i) => {
  const ring = i - (i % 8);
  const list = [ring + ((i + 1) % 8), ring + ((i + 7) % 8)];
  if (i % 2 === 1) {
    if (i >= 8) list.push(i - 8);
    if (i < 16) list.push(i + 8);
  }
  return list;
});

const MILLS = [];
for (const ring of [0, 8, 16]) {
  for (const corner of [0, 2, 4, 6]) MILLS.push([ring + corner, ring + corner + 1, ring + ((corner + 2) % 8)]);
}
for (const side of [1, 3, 5, 7]) MILLS.push([side, side + 8, side + 16]);

class MillGame {
  constructor(players) {
    this.name = 'mill';
    this.players = players;
    this.scores = { [players[0]]: 0, [players[1]]: 0 };
    this.light = players[1];
    this.newRound();
  }

  newRound() {
    this.light = this.other(this.light); // Hell beginnt, bei Revanche wird gewechselt
    this.points = Array(24).fill(null);
    this.hand = { [this.players[0]]: STONES, [this.players[1]]: STONES };
    this.turn = this.light;
    this.removing = false;
    this.lastMove = [];
    this.quiet = 0;
    this.result = null;
  }

  other(p) {
    return this.players[0] === p ? this.players[1] : this.players[0];
  }

  stonesOf(p) {
    return this.points.flatMap((owner, i) => (owner === p ? [i] : []));
  }

  inMill(at) {
    const owner = this.points[at];
    return owner !== null && MILLS.some((mill) => mill.includes(at) && mill.every((i) => this.points[i] === owner));
  }

  /** Steine, die man wegnehmen darf: keine aus einer Mühle, außer es gibt nur solche. */
  removable(owner) {
    const stones = this.stonesOf(owner);
    const open = stones.filter((i) => !this.inMill(i));
    return open.length ? open : stones;
  }

  targets(p, from) {
    const flying = this.stonesOf(p).length === 3;
    const reach = flying ? this.points.keys() : NEIGHBORS[from];
    return [...reach].filter((i) => this.points[i] === null);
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
    if (this.turn !== p) return 'Du bist nicht dran';

    if (this.removing) {
      if (action.kind !== 'remove') return 'Nimm zuerst einen Stein weg';
      if (!this.removable(this.other(p)).includes(action.at)) return 'Diesen Stein darfst du nicht nehmen';
      this.points[action.at] = null;
      this.lastMove = [action.at];
      this.quiet = 0;
      this.removing = false;
      this.endTurn(p);
      return null;
    }

    if (this.hand[p] > 0) {
      if (action.kind !== 'place') return 'Setz zuerst alle deine Steine';
      if (this.points[action.to] !== null) return 'Hier kannst du nicht setzen';
      this.hand[p]--;
      this.lastMove = [action.to];
    } else {
      if (action.kind !== 'move') return 'Du hast alle Steine gesetzt, zieh einen';
      if (this.points[action.from] !== p) return 'Das ist nicht dein Stein';
      if (!this.targets(p, action.from).includes(action.to)) return 'Dieser Zug ist nicht erlaubt';
      this.points[action.from] = null;
      this.lastMove = [action.from, action.to];
      this.quiet++;
    }
    this.points[action.to] = p;

    if (this.inMill(action.to)) this.removing = true;
    else this.endTurn(p);
    return null;
  }

  endTurn(p) {
    const next = this.other(p);
    this.turn = next;
    if (this.hand[next] > 0) return;
    const stones = this.stonesOf(next);
    if (stones.length < 3) this.finish(p, 'stones');
    else if (stones.every((i) => this.targets(next, i).length === 0)) this.finish(p, 'blocked');
    else if (this.quiet >= MAX_QUIET) this.finish(null, 'quiet');
  }

  finish(winner, reason) {
    this.result = { winner, reason };
    this.removing = false;
    if (winner) this.scores[winner]++;
  }

  view(p) {
    const opp = this.other(p);
    const who = (id) => (id === null ? null : id === p ? 'me' : 'them');
    const myTurn = !this.result && this.turn === p;
    const phase = this.hand[p] > 0 ? 'place' : this.stonesOf(p).length === 3 ? 'fly' : 'move';

    const moves = {};
    if (myTurn && !this.removing && phase !== 'place') {
      for (const from of this.stonesOf(p)) {
        const to = this.targets(p, from);
        if (to.length) moves[from] = to;
      }
    }
    return {
      points: this.points.map(who),
      light: who(this.light),
      myTurn,
      phase,
      removing: this.removing,
      removable: myTurn && this.removing ? this.removable(opp) : [],
      moves,
      hand: { me: this.hand[p], them: this.hand[opp] },
      stones: { me: this.stonesOf(p).length, them: this.stonesOf(opp).length },
      lastMove: this.lastMove,
      result: this.result && { winner: who(this.result.winner), reason: this.result.reason },
      scores: { me: this.scores[p], them: this.scores[opp] },
    };
  }
}

module.exports = { MillGame, NEIGHBORS, MILLS };
