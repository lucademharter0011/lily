'use strict';

// Kniffel: bis zu dreimal würfeln, gute Würfel liegen lassen, dann ein Feld
// auf dem Zettel füllen. Sind beide Zettel voll, gewinnt die höhere Summe.

const MAX_ROLLS = 3;
const BONUS_FROM = 63;
const BONUS = 35;

const sum = (list) => list.reduce((a, b) => a + b, 0);
/** Wie oft kommt jede Augenzahl vor? Größte Anzahl zuerst, z. B. [3, 2]. */
const groups = (dice) => [1, 2, 3, 4, 5, 6]
  .map((n) => dice.filter((d) => d === n).length)
  .filter(Boolean)
  .sort((a, b) => b - a);
const hasRun = (dice, length) => [1, 2, 3].some((start) => (
  start + length <= 7 && Array.from({ length }, (_, i) => start + i).every((n) => dice.includes(n))
));

const upper = (label, n) => ({ label, upper: true, points: (dice) => sum(dice.filter((d) => d === n)) });
const lower = (label, points) => ({ label, upper: false, points });

const FIELDS = {
  n1: upper('Einser', 1),
  n2: upper('Zweier', 2),
  n3: upper('Dreier', 3),
  n4: upper('Vierer', 4),
  n5: upper('Fünfer', 5),
  n6: upper('Sechser', 6),
  three: lower('Dreierpasch', (dice) => (groups(dice)[0] >= 3 ? sum(dice) : 0)),
  four: lower('Viererpasch', (dice) => (groups(dice)[0] >= 4 ? sum(dice) : 0)),
  full: lower('Volles Haus', (dice) => (groups(dice).join() === '3,2' ? 25 : 0)),
  small: lower('Kleine Straße', (dice) => (hasRun(dice, 4) ? 30 : 0)),
  large: lower('Große Straße', (dice) => (hasRun(dice, 5) ? 40 : 0)),
  five: lower('Fünfling', (dice) => (groups(dice)[0] === 5 ? 50 : 0)),
  chance: lower('Chance', sum),
};
const FIELD_KEYS = Object.keys(FIELDS);

function totals(sheet) {
  const top = sum(FIELD_KEYS.filter((k) => FIELDS[k].upper).map((k) => sheet[k] ?? 0));
  const bottom = sum(FIELD_KEYS.filter((k) => !FIELDS[k].upper).map((k) => sheet[k] ?? 0));
  const bonus = top >= BONUS_FROM ? BONUS : 0;
  return { top, bonus, total: top + bonus + bottom };
}

class DiceGame {
  constructor(players, rng = Math.random) {
    this.name = 'dice';
    this.players = players;
    this.rng = rng;
    this.scores = { [players[0]]: 0, [players[1]]: 0 };
    this.starter = players[1];
    this.newRound();
  }

  newRound() {
    this.starter = this.other(this.starter); // bei Revanche fängt die andere Person an
    this.sheets = { [this.players[0]]: {}, [this.players[1]]: {} };
    this.last = null;
    this.result = null;
    this.startTurn(this.starter);
  }

  startTurn(p) {
    this.turn = p;
    this.dice = null;
    this.held = [false, false, false, false, false];
    this.rolls = 0;
  }

  other(p) {
    return this.players[0] === p ? this.players[1] : this.players[0];
  }

  act(p, action) {
    if (!action || typeof action !== 'object') return 'Ungültige Aktion';
    if (action.kind === 'rematch') {
      if (!this.result) return 'Die Runde läuft noch';
      this.newRound();
      return null;
    }
    if (this.result) return 'Die Runde ist vorbei';
    if (this.turn !== p) return 'Du bist nicht dran';
    if (action.kind === 'roll') return this.roll(action.hold);
    if (action.kind === 'score') return this.score(p, action.field);
    return 'Unbekannte Aktion';
  }

  roll(hold) {
    if (this.rolls >= MAX_ROLLS) return 'Du hast schon dreimal gewürfelt, wähle ein Feld';
    if (this.dice) {
      if (!Array.isArray(hold) || hold.length !== 5) return 'Ungültige Aktion';
      this.held = hold.map(Boolean);
      if (this.held.every(Boolean)) return 'Lass mindestens einen Würfel frei';
    }
    const old = this.dice;
    this.dice = this.held.map((keep, i) => (keep ? old[i] : 1 + Math.floor(this.rng() * 6)));
    this.rolls++;
    return null;
  }

  score(p, field) {
    if (!this.dice) return 'Würfle zuerst';
    if (!Object.hasOwn(FIELDS, field)) return 'Unbekanntes Feld';
    if (this.sheets[p][field] !== undefined) return 'Dieses Feld ist schon voll';
    const points = FIELDS[field].points(this.dice);
    this.sheets[p][field] = points;
    this.last = { by: p, label: FIELDS[field].label, points };

    this.startTurn(this.other(p));
    if (this.players.every((x) => Object.keys(this.sheets[x]).length === FIELD_KEYS.length)) this.finish();
    return null;
  }

  finish() {
    const [a, b] = this.players;
    const diff = totals(this.sheets[a]).total - totals(this.sheets[b]).total;
    const winner = diff === 0 ? null : diff > 0 ? a : b;
    this.result = { winner };
    if (winner) this.scores[winner]++;
  }

  view(p) {
    const opp = this.other(p);
    const who = (id) => (id === null ? null : id === p ? 'me' : 'them');
    const myTurn = !this.result && this.turn === p;
    return {
      dice: this.dice,
      held: this.held,
      rollsLeft: MAX_ROLLS - this.rolls,
      myTurn,
      fields: FIELD_KEYS.map((key) => ({
        key,
        label: FIELDS[key].label,
        upper: FIELDS[key].upper,
        me: this.sheets[p][key] ?? null,
        them: this.sheets[opp][key] ?? null,
        // Was die aktuellen Würfel hier bringen würden
        possible: myTurn && this.dice && this.sheets[p][key] === undefined ? FIELDS[key].points(this.dice) : null,
      })),
      totals: { me: totals(this.sheets[p]), them: totals(this.sheets[opp]) },
      last: this.last && { ...this.last, by: who(this.last.by) },
      result: this.result && { winner: who(this.result.winner) },
      scores: { me: this.scores[p], them: this.scores[opp] },
    };
  }
}

module.exports = { DiceGame, FIELDS, totals };
