'use strict';

// „Dies oder Das“: Beide wählen heimlich, dann wird aufgedeckt. Am Ende
// steht, wie oft ihr gleich gewählt habt.

const { shuffle } = require('./shuffle');

const PAIRS = [
  ['Meer', 'Berge'],
  ['Kaffee', 'Tee'],
  ['Hund', 'Katze'],
  ['Stadt', 'Land'],
  ['Pizza', 'Sushi'],
  ['Sommer', 'Winter'],
  ['Couch-Abend', 'Party'],
  ['Buch', 'Film'],
  ['Sonnenaufgang', 'Sonnenuntergang'],
  ['Alles planen', 'Spontan sein'],
  ['Süß', 'Salzig'],
  ['Konzert', 'Theater'],
  ['Camping', 'Hotel'],
  ['Anrufen', 'Schreiben'],
  ['Selbst kochen', 'Bestellen'],
  ['Roadtrip', 'Fernreise'],
  ['Brettspiel', 'Videospiel'],
  ['Wandern', 'Wellness'],
  ['Frühstück im Bett', 'Brunch im Café'],
  ['Den ersten Schritt machen', 'Erobert werden'],
  ['Tanzen', 'Zuschauen'],
  ['Sterne gucken', 'Lichter der Stadt'],
  ['Kino', 'Sofa'],
  ['Schokolade', 'Chips'],
  ['Fahrrad', 'Auto'],
  ['Sauna', 'Freibad'],
  ['Kleine Runde', 'Große Gruppe'],
  ['Erste Nachricht schreiben', 'Warten'],
];

class ThisOrThatGame {
  constructor(players, rng = Math.random) {
    this.name = 'thisorthat';
    this.players = players;
    this.order = shuffle(PAIRS.map((_, i) => i), rng);
    this.index = 0;
    this.choices = {};
    this.agree = 0;
    this.answered = 0;
  }

  other(p) {
    return this.players[0] === p ? this.players[1] : this.players[0];
  }

  get revealed() {
    return this.players.every((p) => this.choices[p] !== undefined);
  }

  get finished() {
    return this.index >= this.order.length;
  }

  act(p, action) {
    if (!action || typeof action !== 'object') return 'Ungültige Aktion';
    if (this.finished) return 'Alle Fragen sind durch';

    if (action.kind === 'choose') {
      if (action.choice !== 0 && action.choice !== 1) return 'Ungültige Wahl';
      if (this.choices[p] !== undefined) return 'Du hast schon gewählt';
      this.choices[p] = action.choice;
      if (this.revealed) {
        this.answered++;
        if (this.choices[this.players[0]] === this.choices[this.players[1]]) this.agree++;
      }
      return null;
    }

    if (action.kind === 'next') {
      if (!this.revealed) return 'Wartet, bis ihr beide gewählt habt';
      this.index++;
      this.choices = {};
      return null;
    }

    return 'Unbekannte Aktion';
  }

  view(p) {
    const opp = this.other(p);
    const revealed = this.revealed;
    return {
      pair: this.finished ? null : PAIRS[this.order[this.index]],
      round: Math.min(this.index + 1, this.order.length),
      total: this.order.length,
      myChoice: this.choices[p] ?? null,
      theirChoice: revealed ? this.choices[opp] : null,
      theyChose: this.choices[opp] !== undefined,
      revealed,
      agree: this.agree,
      answered: this.answered,
      finished: this.finished,
    };
  }
}

module.exports = { ThisOrThatGame, PAIRS };
