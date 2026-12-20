import { esc, toast } from './ui.js';

const TITLES = {
  cards: 'Kartenduell',
  questions: 'Fragen',
  thisorthat: 'Dies oder Das',
};

const SYMBOL = { skip: '⊘', reverse: '⇄', draw2: '+2', wild: '✦', wild4: '+4' };
const VALUE_NAME = { skip: 'Aussetzen', reverse: 'Richtungswechsel', draw2: '+2', wild: 'Farbwahl', wild4: '+4 Farbwahl' };
const COLOR_NAME = { rose: 'Rosé', sky: 'Himmel', mint: 'Minze', sun: 'Sonne' };

function cardLabel(c) {
  const v = VALUE_NAME[c.value] ?? c.value;
  return c.color ? `${COLOR_NAME[c.color]} ${v}` : v;
}

function cardHtml(c, { playable = false, inert = false } = {}) {
  const sym = SYMBOL[c.value] ?? c.value;
  const cls = c.color ? `c-${c.color}` : 'c-wild';
  const attrs = inert ? 'tabindex="-1" disabled' : playable ? '' : 'disabled';
  return `<button class="gcard ${cls} ${playable ? 'playable' : ''}" data-card="${esc(c.id)}" data-wild="${c.color ? '' : '1'}" ${attrs} aria-label="${esc(cardLabel(c))}">
    <span class="corner">${sym}</span><span class="center">${sym}</span><span class="corner br">${sym}</span>
  </button>`;
}

export class GamesPanel {
  constructor(root, { send, partnerName, pickColor, onGameStarted }) {
    this.root = root;
    this.send = send;
    this.partnerName = partnerName;
    this.pickColor = pickColor;
    this.onGameStarted = onGameStarted;
    this.game = null;
    this.state = null;
    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('submit', (e) => this.onSubmit(e));
    this.reset();
  }

  get name() {
    return esc(this.partnerName());
  }

  reset() {
    this.game = null;
    this.state = null;
    this.render();
  }

  update({ game, state, startedBy }) {
    const isNew = this.game !== game;
    this.game = game;
    this.state = state;
    if (isNew && startedBy === 'them') {
      toast(`${this.partnerName()} hat „${TITLES[game]}“ gestartet.`);
      this.onGameStarted();
    }
    this.render();
  }

  ended(by) {
    if (by === 'them' && this.game) toast(`${this.partnerName()} hat das Spiel beendet.`);
    this.reset();
  }

  action(action) {
    this.send({ type: 'game:action', action });
  }

  // ---------- Events ----------

  async onClick(e) {
    const t = e.target.closest('button');
    if (!t || t.disabled) return;
    const d = t.dataset;
    if (d.start) return this.send({ type: 'game:start', game: d.start });
    if ('quit' in d) return this.send({ type: 'game:quit' });

    // Kartenduell
    if (d.card) {
      if (d.wild) {
        const color = await this.pickColor();
        if (color) this.action({ kind: 'play', cardId: d.card, color });
      } else {
        this.action({ kind: 'play', cardId: d.card });
      }
      return;
    }
    if ('draw' in d) return this.action({ kind: 'draw' });
    if ('pass' in d) return this.action({ kind: 'pass' });
    if ('rematch' in d) return this.action({ kind: 'rematch' });

    // Fragen
    if (d.qdraw) return this.action({ kind: 'draw', category: d.qdraw });

    // Dies oder Das
    if (d.choose) return this.action({ kind: 'choose', choice: Number(d.choose) });
    if ('next' in d) return this.action({ kind: 'next' });
  }

  onSubmit(e) {
    if (!e.target.matches('[data-qcustom]')) return;
    e.preventDefault();
    const input = e.target.elements.q;
    const text = input.value.trim();
    if (text.length < 3) return toast('Deine Frage ist zu kurz.');
    this.action({ kind: 'custom', text });
  }

  // ---------- Rendering ----------

  render() {
    if (!this.game) {
      this.root.innerHTML = this.lobbyHtml();
      return;
    }
    const body = {
      cards: () => this.cardsHtml(),
      questions: () => this.questionsHtml(),
      thisorthat: () => this.totHtml(),
    }[this.game]();
    this.root.innerHTML = `
      <div class="game">
        <div class="game-head">
          <b>${TITLES[this.game]}</b>
          <button class="btn ghost small" data-quit>Beenden</button>
        </div>
        ${body}
      </div>`;
  }

  lobbyHtml() {
    return `
      <div class="games-lobby">
        <p class="muted">Spielt etwas zusammen, während ihr redet. Beide sehen das Spiel sofort.</p>
        <button class="game-tile" data-start="cards">
          <span class="gt-icon cards">+2</span>
          <span><b>Kartenduell</b><small>Lege gleiche Farbe oder Zahl ab. Wer zuerst keine Karten mehr hat, gewinnt.</small></span>
        </button>
        <button class="game-tile" data-start="questions">
          <span class="gt-icon questions">?</span>
          <span><b>Fragen</b><small>Zieht abwechselnd Fragekarten oder stellt eure eigenen Fragen.</small></span>
        </button>
        <button class="game-tile" data-start="thisorthat">
          <span class="gt-icon tot">A/B</span>
          <span><b>Dies oder Das</b><small>Wählt heimlich und deckt dann auf. Wie gut passt ihr zusammen?</small></span>
        </button>
      </div>`;
  }

  cardsHtml() {
    const s = this.state;
    const name = this.name;
    const backs = Array.from({ length: Math.min(s.opponentCount, 12) }, () => '<span class="gcard back"></span>').join('');

    let status;
    let detail = this.cardsEventText(s);
    if (s.winner === 'me') {
      status = 'Du hast gewonnen! 🎉';
      detail = 'Lust auf eine Revanche?';
    } else if (s.winner === 'them') {
      status = `${name} hat gewonnen.`;
      detail = 'Lust auf eine Revanche?';
    } else if (s.myTurn) {
      status = s.hasDrawn ? 'Spiel die gezogene Karte oder passe.' : 'Du bist dran.';
    } else {
      status = `${name} ist dran …`;
    }

    return `
      <div class="cg-score"><span>Runde ${s.round}</span><span>Du <b>${s.scores.me}</b> : <b>${s.scores.them}</b> ${name}</span></div>
      <div class="opp-hand">${backs}<span>${name}: ${s.opponentCount} ${s.opponentCount === 1 ? 'Karte' : 'Karten'}</span></div>
      <div class="cg-table">
        <button class="pile" data-draw ${s.myTurn && !s.hasDrawn ? '' : 'disabled'} title="Karte ziehen">
          <span class="gcard back"></span>Ziehen (${s.drawPile})
        </button>
        <div class="discard" style="--cur: var(--c-${s.color})">
          ${cardHtml(s.top, { inert: true })}
          <span>Farbe: ${COLOR_NAME[s.color]}</span>
        </div>
      </div>
      <div class="cg-status ${s.myTurn ? 'turn' : ''}"><b>${status}</b><small>${detail}</small></div>
      <div class="my-hand">${s.hand.map((c) => cardHtml(c, { playable: c.playable })).join('')}</div>
      <div class="cg-actions">
        ${s.hasDrawn ? '<button class="btn small" data-pass>Passen</button>' : ''}
        ${s.winner ? '<button class="btn primary small" data-rematch>Revanche</button>' : ''}
      </div>`;
  }

  cardsEventText(s) {
    const ev = s.event;
    const name = this.name;
    if (!ev || ev.type === 'deal') return s.round > 1 ? 'Neue Runde, neues Glück.' : 'Jeder hat 7 Karten. Viel Spaß!';
    if (ev.type === 'draw') return ev.by === 'me' ? 'Du hast eine Karte gezogen.' : `${name} hat eine Karte gezogen.`;
    if (ev.type === 'pass') return ev.by === 'me' ? 'Du hast gepasst.' : `${name} hat gepasst.`;
    if (ev.type === 'play') {
      const who = ev.by === 'me' ? 'Du hast' : `${name} hat`;
      let text = `${who} ${esc(cardLabel(ev.card))} gelegt`;
      if (!ev.card.color) text += ` und ${COLOR_NAME[ev.color]} gewählt`;
      if (ev.forced) text += ev.by === 'me' ? ` – ${name} zieht ${ev.forced}` : ` – du ziehst ${ev.forced}`;
      if (['skip', 'reverse'].includes(ev.card.value)) text += ev.by === 'me' ? ` – ${name} setzt aus` : ' – du setzt aus';
      return `${text}.`;
    }
    return '';
  }

  questionsHtml() {
    const s = this.state;
    const name = this.name;
    const card = s.current
      ? `<div class="q-card">
           <span class="q-meta">${s.current.by === 'me' ? `Du fragst ${name}` : `${name} fragt dich`} · ${esc(s.current.category)}</span>
           <p class="q-text">${esc(s.current.text)}</p>
         </div>`
      : `<div class="q-card empty"><p class="q-text">Wer traut sich zuerst?</p><span>Zieht eine Karte und beantwortet sie laut.</span></div>`;

    const actions = s.myTurn
      ? `<div class="q-actions">
           <p>${s.current && s.current.by === 'them' ? 'Antworte laut – und dann stell du eine Frage:' : `Zieh eine Frage für ${name}:`}</p>
           <div class="q-cats">${s.categories.map((c) => `<button class="chip" data-qdraw="${esc(c.key)}">${esc(c.label)}</button>`).join('')}</div>
           <form class="q-custom" data-qcustom>
             <input name="q" maxlength="200" placeholder="… oder stell deine eigene Frage" autocomplete="off">
             <button class="btn primary small">Fragen</button>
           </form>
         </div>`
      : `<p class="waiting">${s.current ? `${name} antwortet und sucht dann eine Frage für dich aus …` : `${name} sucht eine Frage für dich aus …`}</p>`;

    return `${card}${actions}<p class="game-sub">${s.count} ${s.count === 1 ? 'Frage' : 'Fragen'} gestellt</p>`;
  }

  totHtml() {
    const s = this.state;
    const name = this.name;
    const pct = s.answered ? Math.round((s.agree / s.answered) * 100) : 0;

    if (s.finished) {
      return `<div class="tot-final">
          <div class="big">${pct}%</div>
          <p>Ihr habt bei ${s.agree} von ${s.answered} Fragen gleich gewählt.</p>
        </div>`;
    }

    const opt = (i) => {
      const tags = [];
      if (s.myChoice === i) tags.push('<span>Du</span>');
      if (s.revealed && s.theirChoice === i) tags.push(`<span class="them">${name}</span>`);
      return `<button class="tot-btn ${s.myChoice === i ? 'mine' : ''} ${s.revealed && s.theirChoice === i ? 'theirs' : ''}"
                data-choose="${i}" ${s.myChoice !== null ? 'disabled' : ''}>
                ${esc(s.pair[i])}<span class="tot-tags">${tags.join('')}</span>
              </button>`;
    };

    let status;
    let statusCls = '';
    if (s.revealed) {
      const same = s.myChoice === s.theirChoice;
      status = same ? 'Ihr seid euch einig! 💞' : 'Gegensätze ziehen sich an?';
      if (same) statusCls = 'yes';
    } else if (s.myChoice !== null) {
      status = `Warte auf ${name} …`;
    } else if (s.theyChose) {
      status = `${name} hat schon gewählt – du bist dran.`;
    } else {
      status = `Wähl heimlich. ${name} sieht deine Wahl erst, wenn ihr beide gewählt habt.`;
    }

    return `
      <div class="tot-meta"><span>Frage ${s.round} von ${s.total}</span><span><b>${pct}%</b> gleich</span></div>
      <div class="tot-choices">${opt(0)}<span class="tot-or">oder</span>${opt(1)}</div>
      <p class="tot-status ${statusCls}">${status}</p>
      ${s.revealed ? '<button class="btn primary small" data-next>Nächste Frage</button>' : ''}`;
  }
}
