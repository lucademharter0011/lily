'use strict';

// „Fragen“: Abwechselnd zieht eine Person eine Fragekarte oder schreibt eine
// eigene Frage – die andere antwortet (per Stimme). Dann wird getauscht.

const { shuffle } = require('./shuffle');

const CATEGORIES = {
  easy: {
    label: 'Kennenlernen',
    questions: [
      'Was war das Beste an deiner letzten Woche?',
      'Wo würdest du morgen hinreisen, wenn Geld keine Rolle spielt?',
      'Welches Essen könntest du jeden Tag essen?',
      'Bist du eher Frühaufsteher oder Nachteule?',
      'Wie sieht dein perfekter Sonntag aus?',
      'Welchen Song hörst du gerade in Dauerschleife?',
      'Welche Serie würdest du sofort noch mal von vorne schauen?',
      'Was ist dein unnötigstes Talent?',
      'Hund, Katze oder gar kein Haustier – und warum?',
      'Was bringt dich zuverlässig zum Lachen?',
      'Was ist das Spontanste, das du je gemacht hast?',
      'Was würdest du mit einem freien Tag mitten in der Woche anfangen?',
      'Welches Hobby wolltest du schon immer mal ausprobieren?',
      'Was ist dein Lieblingsort in deiner Stadt?',
      'Kochst du gern – und was ist dein bestes Gericht?',
      'Was war als Kind dein Traumberuf?',
      'Welches Konzert würdest du nie vergessen?',
      'Worüber kannst du stundenlang reden?',
    ],
  },
  deep: {
    label: 'Tiefgründig',
    questions: [
      'Wofür bist du gerade am meisten dankbar?',
      'Was hast du in den letzten Jahren über dich selbst gelernt?',
      'Welche Entscheidung hat dein Leben am meisten verändert?',
      'Wovor hattest du früher Angst, was dich heute nicht mehr stört?',
      'Was bedeutet für dich ein gutes Leben?',
      'Bei wem fühlst du dich am meisten wie du selbst?',
      'Welchen Rat würdest du deinem 16-jährigen Ich geben?',
      'Worauf bist du stolz, worüber du selten sprichst?',
      'Was möchtest du in den nächsten fünf Jahren unbedingt erleben?',
      'Woran merkst du, dass du jemandem vertrauen kannst?',
      'Bei welchem Wert machst du keine Kompromisse?',
      'Wann hast du dich zuletzt richtig lebendig gefühlt?',
      'Was hat dich zuletzt wirklich berührt?',
      'Wie sieht für dich eine gute Beziehung im Alltag aus?',
      'Was schätzen die meisten Menschen an dir falsch ein?',
    ],
  },
  flirty: {
    label: 'Flirty',
    questions: [
      'Was fällt dir an einem Menschen als Erstes auf?',
      'Wie sieht für dich das perfekte erste Date aus?',
      'Was findest du an einer Stimme anziehend?',
      'Was war dein schönstes Date bisher?',
      'Was ist deine größte Red Flag beim Dating?',
      'Und deine größte Green Flag?',
      'Wie flirtest du, wenn du jemanden wirklich magst?',
      'Kerzenschein-Dinner oder Picknick unterm Sternenhimmel?',
      'Glaubst du an Liebe auf den ersten Blick – oder aufs erste Hören?',
      'Was müsste ich sagen, damit du nach rechts swipst?',
      'Was ist das Romantischste, das jemand je für dich getan hat?',
      'Welche kleine Geste findest du unwiderstehlich?',
      'Wie würden deine Freunde dich in drei Worten beschreiben?',
      'Wie stellst du dir mich gerade vor?',
      'Was wäre ein guter Ort für unser erstes Treffen?',
    ],
  },
};

class QuestionGame {
  constructor(players, rng = Math.random) {
    this.name = 'questions';
    this.players = players;
    this.rng = rng;
    this.turn = players[0];
    this.current = null;
    this.count = 0;
    this.decks = {};
    for (const [key, cat] of Object.entries(CATEGORIES)) {
      this.decks[key] = shuffle([...cat.questions], rng);
    }
  }

  other(p) {
    return this.players[0] === p ? this.players[1] : this.players[0];
  }

  act(p, action) {
    if (!action || typeof action !== 'object') return 'Ungültige Aktion';
    if (this.turn !== p) return 'Die andere Person ist gerade dran';

    if (action.kind === 'draw') {
      const cat = CATEGORIES[action.category];
      if (!cat) return 'Unbekannte Kategorie';
      if (this.decks[action.category].length === 0) {
        this.decks[action.category] = shuffle([...cat.questions], this.rng);
      }
      const text = this.decks[action.category].pop();
      this.current = { text, category: cat.label, by: p, custom: false };
    } else if (action.kind === 'custom') {
      const text = typeof action.text === 'string' ? action.text.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
      if (text.length < 3) return 'Deine Frage ist zu kurz';
      this.current = { text, category: 'Eigene Frage', by: p, custom: true };
    } else {
      return 'Unbekannte Aktion';
    }

    this.count++;
    this.turn = this.other(p);
    return null;
  }

  view(p) {
    return {
      current: this.current ? { ...this.current, by: this.current.by === p ? 'me' : 'them' } : null,
      myTurn: this.turn === p,
      count: this.count,
      categories: Object.entries(CATEGORIES).map(([key, c]) => ({ key, label: c.label })),
    };
  }
}

module.exports = { QuestionGame, CATEGORIES };
