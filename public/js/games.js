import { esc, toast } from './ui.js';
import whoami from './games/whoami.js';
import dice from './games/dice.js';
import chess from './games/chess.js';
import mill from './games/mill.js';

// Spiele mit eigener Datei (Aufbau siehe games/common.js)
const MODULES = { whoami, dice, chess, mill };

const LOBBY = {
  questions: {
    title: 'Fragen',
    icon: '<span class="gt-icon questions">?</span>',
    info: 'Fragt euch abwechselnd: aus der Liste aussuchen, zufällig ziehen oder selbst schreiben.',
  },
  whoami,
  thisorthat: {
    title: 'Dies oder Das',
    icon: '<span class="gt-icon tot">A/B</span>',
    info: 'Wählt heimlich und deckt dann auf. Wie gut passt ihr zusammen?',
  },
  cards: {
    title: 'Kartenduell',
    icon: '<span class="gt-icon cards">+2</span>',
    info: 'Lege gleiche Farbe oder Zahl ab. Wer zuerst keine Karten mehr hat, gewinnt.',
  },
  dice,
  chess,
  mill,
};

const SYMBOL = { skip: '⊘', reverse: '⇄', draw2: '+2', wild: '✦', wild4: '+4' };
const VALUE_NAME = { skip: 'Aussetzen', reverse: 'Richtungswechsel', draw2: '+2', wild: 'Farbwahl', wild4: '+4 Farbwahl' };
const COLOR_NAME = { rose: 'Rosé', sky: 'Himmel', mint: 'Minze', sun: 'Sonne' };

function cardLabel(c) {
  const v = VALUE_NAME[c.value] ?? c.value;
  return c.color ? `${COLOR_NAME[c.color]} ${v}` : v;
}

// Karten als Fächer: --o ist der Platz neben der Mitte, --a der Winkel und --t
// sorgt dafür, dass die Karten auf einem Bogen liegen. Den Abstand rechnet das CSS
// aus der verfügbaren Breite aus (siehe .fan).
function fanStyle(i, count) {
  const gaps = Math.max(count - 1, 1);
  const place = i - (count - 1) / 2;
  const angle = place * Math.min(7, 44 / gaps);
  const slope = Math.tan((angle / 2) * (Math.PI / 180));
  return `--o:${place};--a:${angle.toFixed(2)}deg;--t:${slope.toFixed(4)};--gaps:${gaps}`;
}

function cardHtml(c, { playable = false, inert = false, style = '' } = {}) {
  const sym = SYMBOL[c.value] ?? c.value;
  const cls = c.color ? `c-${c.color}` : 'c-wild';
  const attrs = inert ? 'tabindex="-1" disabled' : playable ? '' : 'disabled';
  return `<button class="gcard ${cls} ${playable ? 'playable' : ''}" data-card="${esc(c.id)}" data-wild="${c.color ? '' : '1'}" style="${style}" ${attrs} aria-label="${esc(cardLabel(c))}">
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
    this.ui = {};
    this.questionCat = 'general'; // gewähltes Thema in der Fragenliste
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
    if (!LOBBY[game]) {
      toast('Dieses Spiel kennt deine Version noch nicht. Bitte aktualisiere lily.');
      return;
    }
    const isNew = this.game !== game;
    const newQuestion = game === 'questions' && (isNew || this.state.count !== state.count);
    this.game = game;
    this.state = state;
    this.ui = { fresh: true };
    if (isNew && startedBy === 'them') {
      toast(`${this.partnerName()} hat „${LOBBY[game].title}“ gestartet.`);
      this.onGameStarted();
    }
    this.render();
    this.ui.fresh = false;
    if (isNew) this.root.scrollTop = 0;
    if (newQuestion) this.root.scrollTop = 0; // die Frage steht oben
  }

  ended(by) {
    if (by === 'them' && this.game) toast(`${this.partnerName()} hat das Spiel beendet.`);
    this.reset();
  }

  action(action) {
    this.send({ type: 'game:action', action });
  }

  /** Was die Spiele aus games/ zum Zeichnen und Reagieren brauchen */
  get context() {
    return {
      state: this.state,
      ui: this.ui,
      name: this.name,
      act: (action) => this.action(action),
      render: () => this.render(),
    };
  }

  // ---------- Events ----------

  async onClick(e) {
    const t = e.target.closest('button');
    if (!t || t.disabled) return;
    const d = t.dataset;
    if (d.confirm && !t.classList.contains('armed')) return this.arm(t);
    if (d.start) return this.send({ type: 'game:start', game: d.start });
    if ('quit' in d) return this.send({ type: 'game:quit' });
    if (MODULES[this.game]) return MODULES[this.game].click(d, this.context);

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
    if (d.qcat) return this.showQuestions(d.qcat);
    if (d.qdraw) return this.action({ kind: 'draw', category: d.qdraw });
    if (d.qpick) return this.action({ kind: 'pick', category: this.questionCat, text: d.qpick });

    // Dies oder Das
    if (d.choose) return this.action({ kind: 'choose', choice: Number(d.choose) });
    if ('next' in d) return this.action({ kind: 'next' });
  }

  showQuestions(category) {
    this.questionCat = category;
    this.render();
  }

  // Aufgeben und Beenden brauchen einen zweiten Tipp, damit keine Partie aus
  // Versehen weg ist.
  arm(button) {
    const label = button.textContent;
    button.textContent = button.dataset.confirm;
    button.classList.add('armed');
    setTimeout(() => {
      button.textContent = label;
      button.classList.remove('armed');
    }, 3000);
  }

  onSubmit(e) {
    e.preventDefault();
    if (MODULES[this.game]) return MODULES[this.game].submit(e.target, this.context);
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
    const mod = MODULES[this.game];
    const body = mod ? mod.html(this.context) : {
      cards: () => this.cardsHtml(),
      questions: () => this.questionsHtml(),
      thisorthat: () => this.totHtml(),
    }[this.game]();
    const confirmQuit = mod && !mod.over(this.state) ? 'data-confirm="Wirklich beenden?"' : '';

    // Halb Getipptes überlebt das Neuzeichnen, z. B. wenn die andere Person gerade etwas tut
    const typing = this.root.querySelector('[data-keep]');
    const focused = document.activeElement;
    this.root.innerHTML = `
      <div class="game">
        <div class="game-head">
          <b>${LOBBY[this.game].title}</b>
          <button class="btn ghost small" data-quit ${confirmQuit}>Beenden</button>
        </div>
        ${body}
      </div>`;
    const input = typing && this.root.querySelector(`[data-keep="${typing.dataset.keep}"]`);
    if (input) {
      input.value = typing.value;
      if (typing === focused) input.focus();
    }
    // Am Handy ist die Themenleiste scrollbar: das gewählte Thema sichtbar halten
    const chip = this.root.querySelector('.q-cats [aria-pressed="true"]');
    if (chip) chip.parentElement.scrollLeft = chip.offsetLeft - 40;
  }

  lobbyHtml() {
    return `
      <div class="games-lobby">
        <p class="muted">Spielt etwas zusammen, während ihr redet. Beide sehen das Spiel sofort.</p>
        ${Object.entries(LOBBY).map(([key, g]) => `
          <button class="game-tile" data-start="${key}">
            ${g.icon}
            <span><b>${g.title}</b><small>${g.info}</small></span>
          </button>`).join('')}
      </div>`;
  }

  cardsHtml() {
    const s = this.state;
    const name = this.name;
    const shown = Math.min(s.opponentCount, 16);
    const backs = Array.from({ length: shown }, (_, i) => `<i class="gcard back" style="${fanStyle(i, shown)}"></i>`).join('');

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
      <div class="opp-hand"><div class="fan">${backs}</div><span>${name}: ${s.opponentCount} ${s.opponentCount === 1 ? 'Karte' : 'Karten'}</span></div>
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
      <div class="my-hand fan ${s.myTurn ? 'turn' : ''}">${s.hand.map((c, i) => cardHtml(c, { playable: c.playable, style: fanStyle(i, s.hand.length) })).join('')}</div>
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
      : s.myTurn
        ? '' // Platz für die Liste
        : `<div class="q-card empty"><p class="q-text">Gleich geht’s los</p><span>${name} stellt die erste Frage, du antwortest laut.</span></div>`;

    const cat = s.categories.find((c) => c.key === this.questionCat) || s.categories[0];
    const actions = s.myTurn
      ? `<div class="q-actions">
           <p>${s.current && s.current.by === 'them' ? 'Antworte laut – und dann stell du eine Frage:' : `Such eine Frage für ${name} aus:`}</p>
           <form class="q-custom" data-qcustom>
             <input name="q" data-keep="q" maxlength="200" placeholder="Eigene Frage schreiben …" autocomplete="off">
             <button class="btn primary small">Fragen</button>
           </form>
           <div class="q-cats">${s.categories.map((c) => `<button class="chip" data-qcat="${esc(c.key)}" aria-pressed="${c === cat}">${esc(c.label)}</button>`).join('')}</div>
           <div class="q-list">
             <button class="random" data-qdraw="${esc(cat.key)}">Zufällige Frage ziehen</button>
             ${(cat.questions || []).map((q) => `<button class="${q.asked ? 'asked' : ''}" data-qpick="${esc(q.text)}">${esc(q.text)}${q.asked ? '<small>schon gefragt</small>' : ''}</button>`).join('')}
           </div>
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
