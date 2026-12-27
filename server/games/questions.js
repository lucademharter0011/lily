'use strict';

// „Fragen“: Abwechselnd sucht eine Person eine Frage aus der Liste aus, zieht eine
// zufällige oder schreibt eine eigene – die andere antwortet (per Stimme). Dann
// wird getauscht.

const CATEGORIES = {
  general: {
    label: 'Allgemein',
    questions: [
      'Was machst du beruflich – und macht es dir Spaß?',
      'Woher kommst du, und wo fühlst du dich zu Hause?',
      'Hast du Geschwister?',
      'Wie würdest du dich in drei Worten beschreiben?',
      'Was machst du am liebsten nach Feierabend?',
      'Was magst du an dir besonders?',
      'Was kannst du gar nicht leiden?',
      'Bist du eher spontan oder planst du gern?',
      'Bist du lieber unter Leuten oder lieber für dich?',
      'Welche Sprachen sprichst du – oder würdest du gern sprechen?',
      'Welche Jahreszeit magst du am liebsten?',
      'Hast du ein Haustier oder hättest du gern eins?',
      'Welche Musik hörst du am liebsten?',
      'Was ist dein Lieblingsfilm?',
      'Kaffee, Tee oder ganz was anderes?',
      'Was suchst du hier eigentlich?',
    ],
  },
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
  leisure: {
    label: 'Freizeit & Reisen',
    questions: [
      'Welcher Urlaub ist dir am meisten in Erinnerung geblieben?',
      'Strand, Berge oder Großstadt?',
      'Machst du Sport – und wenn ja, welchen?',
      'Welches Buch, welchen Podcast oder welches Spiel würdest du mir empfehlen?',
      'Was hast du zuletzt Neues gelernt?',
      'Gehst du lieber aus oder machst du es dir zu Hause gemütlich?',
      'Welches Land steht ganz oben auf deiner Liste?',
      'Spielst du ein Instrument – oder welches würdest du gern können?',
      'Was packst du immer ein, obwohl du es nie brauchst?',
      'Was war dein bester Abend in diesem Jahr?',
      'Mit wem verbringst du deine freie Zeit am liebsten?',
      'Was würdest du mir in deiner Stadt als Erstes zeigen?',
    ],
  },
  whatif: {
    label: 'Was wäre, wenn …',
    questions: [
      'Was würdest du als Erstes tun, wenn du im Lotto gewinnst?',
      'Welche Superkraft hättest du gern?',
      'Mit welcher Person aus der Geschichte würdest du gern essen gehen?',
      'Wenn du in einer anderen Zeit leben könntest: in welcher?',
      'Welche drei Dinge nimmst du mit auf eine einsame Insel?',
      'Wenn dein Leben ein Film wäre: wie hieße er?',
      'Mit wem würdest du gern für einen Tag tauschen?',
      'Wenn du ein Gesetz erfinden dürftest: welches?',
      'Was würdest du tun, wenn du einen Tag lang unsichtbar wärst?',
      'Wenn du nur noch ein Lied hören dürftest: welches?',
      'Welches Tier wärst du und warum?',
      'Wenn du ein Café eröffnen würdest: was gäbe es dort?',
    ],
  },
  future: {
    label: 'Beziehung & Zukunft',
    questions: [
      'Was ist dir in einer Beziehung am wichtigsten?',
      'Wie zeigst du jemandem, dass du ihn magst?',
      'Wie viel Zeit für dich allein brauchst du?',
      'Möchtest du einmal Kinder haben?',
      'Stadt, Land oder ganz woanders: wo möchtest du später leben?',
      'Wie gehst du mit Streit um?',
      'Was ist dein größter Traum?',
      'Was hast du aus deiner letzten Beziehung gelernt?',
      'Wie wichtig sind dir Familie und Freunde?',
      'Was möchtest du nächstes Jahr anders machen?',
      'Zusammenziehen: lieber früh oder lieber spät?',
      'Woran merkst du, dass es mit jemandem passt?',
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
    this.asked = new Set();
  }

  other(p) {
    return this.players[0] === p ? this.players[1] : this.players[0];
  }

  act(p, action) {
    if (!action || typeof action !== 'object') return 'Ungültige Aktion';
    if (this.turn !== p) return 'Die andere Person ist gerade dran';

    if (action.kind === 'draw' || action.kind === 'pick') {
      if (!Object.hasOwn(CATEGORIES, action.category)) return 'Unbekannte Kategorie';
      const cat = CATEGORIES[action.category];
      const text = action.kind === 'draw' ? this.drawFrom(cat) : action.text;
      if (!cat.questions.includes(text)) return 'Unbekannte Frage';
      this.asked.add(text);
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

  // Zufällige Frage, die noch nicht dran war. Sind alle durch, geht es von vorne los.
  drawFrom(cat) {
    let open = cat.questions.filter((q) => !this.asked.has(q));
    if (open.length === 0) {
      for (const q of cat.questions) this.asked.delete(q);
      open = cat.questions;
    }
    return open[Math.floor(this.rng() * open.length)];
  }

  view(p) {
    const myTurn = this.turn === p;
    return {
      current: this.current ? { ...this.current, by: this.current.by === p ? 'me' : 'them' } : null,
      myTurn,
      count: this.count,
      // Die Liste zum Aussuchen braucht nur, wer gerade fragen darf.
      categories: Object.entries(CATEGORIES).map(([key, c]) => ({
        key,
        label: c.label,
        questions: myTurn ? c.questions.map((text) => ({ text, asked: this.asked.has(text) })) : [],
      })),
    };
  }
}

module.exports = { QuestionGame, CATEGORIES };
