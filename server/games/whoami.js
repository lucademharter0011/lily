'use strict';

// „Wer bin ich?“: Jede Person denkt sich für die andere eine Figur aus (oder lässt
// eine auslosen). Dann fragt man laut „Bin ich …?“, die andere Person tippt auf Ja
// oder Nein. Bei Ja darf man weiterfragen, bei Nein wird gewechselt.
//
// Wichtig: Die eigene Figur darf der Server erst verraten, wenn sie erraten ist.

const MAX_WORD = 40;

const CATEGORIES = {
  people: {
    label: 'Berühmte Personen',
    words: [
      'Albert Einstein', 'Wolfgang Amadeus Mozart', 'Kleopatra', 'Napoleon', 'Marie Curie',
      'Leonardo da Vinci', 'Christoph Kolumbus', 'Kaiserin Sisi', 'Julius Cäsar', 'Ludwig van Beethoven',
      'Johann Wolfgang von Goethe', 'Frida Kahlo', 'Charlie Chaplin', 'Neil Armstrong', 'Marilyn Monroe',
      'Elvis Presley', 'Vincent van Gogh', 'Mahatma Gandhi', 'William Shakespeare', 'Pablo Picasso',
      'Queen Elizabeth II.', 'Sigmund Freud',
    ],
  },
  tales: {
    label: 'Märchen & Sagen',
    words: [
      'Rotkäppchen', 'Der gestiefelte Kater', 'Dornröschen', 'Rapunzel', 'Der Froschkönig', 'Frau Holle',
      'Aschenputtel', 'Rumpelstilzchen', 'Schneewittchen', 'Hänsel', 'Der böse Wolf', 'Robin Hood',
      'König Artus', 'Graf Dracula', 'Sherlock Holmes', 'Der Weihnachtsmann', 'Der Osterhase', 'Zeus',
      'Medusa', 'Baron Münchhausen',
    ],
  },
  animals: {
    label: 'Tiere',
    words: [
      'Pinguin', 'Faultier', 'Elefant', 'Igel', 'Giraffe', 'Delfin', 'Känguru', 'Eichhörnchen', 'Krokodil',
      'Chamäleon', 'Eule', 'Oktopus', 'Biene', 'Flamingo', 'Murmeltier', 'Kuh', 'Haifisch', 'Papagei',
      'Schildkröte', 'Waschbär',
    ],
  },
  jobs: {
    label: 'Berufe',
    words: [
      'Astronautin', 'Bäcker', 'Zahnärztin', 'Feuerwehrmann', 'Clown', 'Pilotin', 'Friseur', 'Lehrerin',
      'Detektiv', 'Tierärztin', 'Bürgermeister', 'Köchin', 'DJ', 'Rauchfangkehrer', 'Bergführerin',
      'Hebamme', 'Richter', 'Bademeister', 'Zauberer', 'Imkerin',
    ],
  },
};

class WhoAmIGame {
  constructor(players, rng = Math.random) {
    this.name = 'whoami';
    this.players = players;
    this.rng = rng;
    this.used = new Set();
    this.starter = players[1];
    this.newRound();
  }

  newRound() {
    this.starter = this.other(this.starter);
    this.turn = this.starter; // wer gerade fragt
    this.words = {}; // Spieler -> Figur, die er selbst erraten muss
    this.questions = { [this.players[0]]: 0, [this.players[1]]: 0 };
    this.done = {}; // Spieler -> 'solved' | 'gaveup'
    this.last = null;
  }

  other(p) {
    return this.players[0] === p ? this.players[1] : this.players[0];
  }

  get phase() {
    if (this.players.some((p) => !this.words[p])) return 'setup';
    return this.players.every((p) => this.done[p]) ? 'finished' : 'play';
  }

  act(p, action) {
    if (!action || typeof action !== 'object') return 'Ungültige Aktion';
    const { phase } = this;
    if (action.kind === 'rematch') {
      if (phase !== 'finished') return 'Die Runde läuft noch';
      this.newRound();
      return null;
    }
    if (phase === 'finished') return 'Die Runde ist vorbei';
    if (action.kind === 'give') return this.give(p, action);
    if (phase === 'setup') return 'Sucht euch zuerst gegenseitig eine Figur aus';
    if (action.kind === 'answer') return this.answer(p, action.answer);
    if (action.kind === 'giveup') return this.giveUp(p);
    return 'Unbekannte Aktion';
  }

  give(p, { category, text }) {
    const opp = this.other(p);
    if (this.words[opp]) return 'Du hast schon eine Figur ausgesucht';
    let word;
    if (category !== undefined) {
      if (!Object.hasOwn(CATEGORIES, category)) return 'Unbekannte Kategorie';
      const { words } = CATEGORIES[category];
      const fresh = words.filter((w) => !this.used.has(w));
      const pool = fresh.length ? fresh : words;
      word = pool[Math.floor(this.rng() * pool.length)];
    } else {
      word = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, MAX_WORD) : '';
      if (word.length < 2) return 'Der Name ist zu kurz';
    }
    this.used.add(word);
    this.words[opp] = word;
    return null;
  }

  /** p beantwortet die Frage der Person, die gerade dran ist. */
  answer(p, answer) {
    const asker = this.turn;
    if (p === asker) return 'Du bist gerade mit Fragen dran';
    if (!['yes', 'no', 'solved'].includes(answer)) return 'Ungültige Antwort';
    this.questions[asker]++;
    this.last = { asker, answer };
    if (answer === 'solved') this.done[asker] = 'solved';
    if (answer !== 'yes') this.passTurn();
    return null;
  }

  giveUp(p) {
    if (this.done[p]) return 'Du bist schon fertig';
    this.done[p] = 'gaveup';
    this.last = null;
    if (this.turn === p) this.passTurn();
    return null;
  }

  // Wer fertig ist, fragt nicht mehr – dann bleibt die andere Person dran.
  passTurn() {
    const next = this.other(this.turn);
    if (!this.done[next]) this.turn = next;
  }

  view(p) {
    const opp = this.other(p);
    const { phase } = this;
    return {
      phase,
      asking: phase === 'play' && this.turn === p,
      me: {
        word: this.done[p] ? this.words[p] : null, // vorher geheim
        ready: Boolean(this.words[p]),
        done: this.done[p] || null,
        questions: this.questions[p],
      },
      them: {
        word: this.words[opp] || null,
        done: this.done[opp] || null,
        questions: this.questions[opp],
      },
      last: this.last && { asker: this.last.asker === p ? 'me' : 'them', answer: this.last.answer },
      categories: Object.entries(CATEGORIES).map(([key, c]) => ({ key, label: c.label })),
    };
  }
}

module.exports = { WhoAmIGame, CATEGORIES };
