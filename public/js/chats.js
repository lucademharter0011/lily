// Gespeicherte Chats: Nach dem Match noch einmal nach rechts gewischt.
// Der Verlauf liegt nur auf diesem Gerät. Der Server reicht Nachrichten weiter.

import { $, $$, esc, toast } from './ui.js';

const KEY = 'lily.chats';
const MAX_MESSAGES = 500; // je Chat

function load() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
const timeText = (at) => new Date(at).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * send(msg) -> true, wenn die Nachricht rausging
 * onReport({ call, name, ref }): Person melden oder blockieren
 */
export function setupChats({ send, onReport }) {
  // { id, name, age, ref, active, ended, unread, draft, at, messages: [{ id, me, text, at, sent }] }
  // active: beide haben behalten. sent: ist auf dem anderen Gerät angekommen.
  let list = load();
  let openId = null;

  const overlay = $('#chats-overlay');
  const input = $('#saved-input');
  const deleteBtn = $('#btn-chat-delete');
  const find = (id) => list.find((c) => c.id === id);
  const visible = (id) => !overlay.hidden && openId === id;

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      toast('Der Speicher ist voll. Lösche alte Chats, sonst gehen Nachrichten verloren.');
    }
    render();
  }

  function push(chat, message) {
    chat.messages = [...chat.messages, message].slice(-MAX_MESSAGES);
    chat.at = message.at;
  }

  // ---------- Anzeige ----------

  function render() {
    const unread = list.reduce((n, c) => n + (c.unread || 0), 0);
    for (const b of $$('[data-chats]')) {
      b.hidden = !list.length;
      const badge = $('.badge', b);
      badge.hidden = !unread;
      badge.textContent = unread;
    }
    if (overlay.hidden) return;
    const chat = find(openId);
    $('#contacts').hidden = Boolean(chat);
    $('#saved-list').hidden = !chat;
    $('#saved-form').hidden = !chat || !chat.active || chat.ended;
    $('#saved-note').hidden = !chat || (chat.active && !chat.ended);
    $('#btn-chat-report').hidden = !chat;
    deleteBtn.hidden = !chat;
    $('#chats-title').textContent = chat ? chat.name : 'Deine Chats';
    if (chat) renderChat(chat);
    else renderList();
  }

  function renderList() {
    $('#contacts').innerHTML = [...list].sort((a, b) => b.at - a.at).map((c) => {
      const last = c.messages.at(-1);
      const line = c.ended ? 'Chat beendet'
        : !c.active ? `Wartet darauf, dass ${c.name} den Chat auch behält`
          : last ? `${last.me ? 'Du: ' : ''}${last.text}` : 'Schreib die erste Nachricht';
      return `<li><button data-open="${esc(c.id)}">
        <i aria-hidden="true">${esc([...c.name][0])}</i>
        <span><b>${esc(c.name)}, ${esc(c.age)}</b><small>${esc(line)}</small></span>
        ${c.unread ? `<em class="badge">${c.unread}</em>` : ''}
      </button></li>`;
    }).join('') || '<li class="chat-empty">Noch keine Chats. Wisch nach einem Match noch einmal nach rechts.</li>';
  }

  function renderChat(chat) {
    const ul = $('#saved-list');
    ul.innerHTML = chat.messages.map((m) => `<li class="${m.me ? 'me' : 'them'}">${esc(m.text)}<small>${timeText(m.at)}${m.me && !m.sent ? ' · noch nicht zugestellt' : ''}</small></li>`).join('')
      || '<li class="chat-empty">Hier könnt ihr euch weiter schreiben.</li>';
    ul.scrollTop = ul.scrollHeight;
    $('#saved-note').textContent = chat.ended
      ? `${chat.name} hat den Chat beendet.`
      : `Sobald ${chat.name} den Chat auch behält, könnt ihr euch schreiben.`;
  }

  function show(id) {
    const before = find(openId);
    if (before) before.draft = input.value;
    openId = id;
    disarm();
    const chat = find(id);
    if (chat) {
      chat.unread = 0;
      input.value = chat.draft || '';
    }
    overlay.hidden = false;
    save();
  }

  function close() {
    if (overlay.hidden) return;
    show(null); // sichert den Entwurf
    overlay.hidden = true;
  }

  const back = () => (openId ? show(null) : close());

  // ---------- Bedienung ----------

  for (const b of $$('[data-chats]')) b.addEventListener('click', () => show(null));
  $('#btn-chats-back').addEventListener('click', back);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  $('#contacts').addEventListener('click', (e) => {
    const b = e.target.closest('[data-open]');
    if (b) show(b.dataset.open);
  });

  $('#saved-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const chat = find(openId);
    const text = input.value.trim();
    if (!chat || !text) return;
    const message = { id: newId(), me: true, text, at: Date.now(), sent: false };
    push(chat, message);
    input.value = '';
    chat.draft = '';
    save();
    transmit(chat, message); // ohne Verbindung geht sie beim nächsten Mal raus
  });

  $('#btn-chat-report').addEventListener('click', () => {
    const chat = find(openId);
    if (chat) onReport({ call: chat.id, name: chat.name, ref: chat.ref });
  });

  // Löschen braucht zwei Tipps, der Verlauf ist danach weg.
  function disarm() {
    deleteBtn.classList.remove('armed');
  }
  deleteBtn.addEventListener('click', () => {
    if (!deleteBtn.classList.contains('armed')) {
      deleteBtn.classList.add('armed');
      toast('Noch einmal tippen löscht den Chat endgültig.');
      setTimeout(disarm, 3200);
      return;
    }
    if (!remove(openId)) toast('Keine Verbindung. Versuch es bitte gleich noch einmal.');
  });

  // ---------- Server ----------

  const transmit = (chat, m) => send({ type: 'chat:send', chat: chat.id, id: m.id, text: m.text });

  /** Entfernt den Chat hier und meldet ihn beim Server ab. */
  function remove(id) {
    const chat = find(id);
    if (!chat) return true;
    if (!chat.ended && !send({ type: 'chat:leave', chat: id })) return false;
    list = list.filter((c) => c !== chat);
    if (openId === id) openId = null;
    disarm();
    save();
    return true;
  }

  function handle(msg) {
    const chat = find(msg.chat);
    if (!chat) return;
    switch (msg.type) {
      case 'chat:active':
        if (chat.active) return;
        chat.active = true;
        toast(`${chat.name} hat euren Chat auch behalten. Schreibt euch!`);
        break;
      case 'chat:msg':
        send({ type: 'chat:got', chat: chat.id, id: msg.id });
        if (chat.messages.some((m) => m.id === msg.id)) return; // schon da, nur die Quittung ging verloren
        chat.active = true;
        push(chat, { id: msg.id, me: false, text: msg.text, at: msg.at });
        if (!visible(chat.id)) {
          chat.unread = (chat.unread || 0) + 1;
          toast(`${chat.name}: ${msg.text.length > 80 ? `${msg.text.slice(0, 80)} …` : msg.text}`);
        }
        break;
      case 'chat:delivered': {
        const m = chat.messages.find((x) => x.id === msg.id);
        if (!m || m.sent) return;
        m.sent = true;
        break;
      }
      case 'chat:gone':
        if (chat.active) chat.ended = true; // der Verlauf bleibt lesbar
        else {
          list = list.filter((c) => c !== chat);
          if (openId === chat.id) openId = null;
        }
        break;
      default:
        return;
    }
    if (visible(chat.id)) chat.draft = input.value;
    save();
  }

  render();

  return {
    handle,
    back,
    close,
    remove,
    ids: () => list.filter((c) => !c.ended).map((c) => c.id),
    /** Nach dem Verbinden: alles, was noch nicht angekommen ist. */
    resend() {
      for (const c of list) {
        if (c.ended) continue;
        for (const m of c.messages) if (m.me && !m.sent) transmit(c, m);
      }
    },
    /** person: { call, name, age, ref }, log: Chat aus dem Gespräch */
    add(person, log) {
      if (find(person.call)) return;
      list.push({
        id: person.call,
        name: person.name,
        age: person.age,
        ref: person.ref,
        active: false,
        ended: false,
        unread: 0,
        at: Date.now(),
        messages: log.map((m) => ({ ...m, id: newId(), sent: true })),
      });
      save();
    },
    leaveAll() {
      for (const c of list) if (!c.ended) send({ type: 'chat:leave', chat: c.id });
    },
  };
}
