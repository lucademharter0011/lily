// Gespeicherte Chats: Nach dem Match noch einmal nach rechts gewischt.
// Der Verlauf liegt nur auf diesem Gerät. Der Server reicht Nachrichten weiter.

import { t, locale } from './i18n.js';
import { $, $$, esc, toast, showScreen, currentScreen } from './ui.js';
import { clips, chatClip } from './clips.js';
import { gifHtml, isSticker } from './gifs.js';
import { imageHtml, loadImages, rememberImage, forgetImage } from './images.js';
import { reactionButtons } from './reactions.js';
import { phoneHtml, setupPhone } from './phone.js';
import { startRecording, stopRecording, cancelRecording, stopVoice, voiceHtml, paintVoices, secsText } from './voice.js';

const KEY = 'lily.chats';
const MAX_MESSAGES = 500; // je Chat
const MAX_AUDIO_SECS = 60;
const MAX_WAITING = 20; // nicht zugestellte Sprachnachrichten und eigene Sticker, wie in server/contacts.js

function load() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
const timeText = (at) => new Date(at).toLocaleString(locale, { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

// Für die Liste und Hinweise
const preview = (m) => (m.audio ? t('🎤 Sprachnachricht') : m.image ? t('Sticker') : m.gif ? (isSticker(m.gif) ? t('Sticker') : t('GIF')) : m.phone ? t('📞 Telefonnummer') : m.text);

/**
 * send(msg) -> true, wenn die Nachricht rausging
 * pickGif() -> Promise<GIF oder null>
 * onReport({ call, name, ref }): Person melden oder blockieren
 */
export function setupChats({ send, pickGif, onReport }) {
  // { id, name, age, ref, active, ended, unread, draft, at, messages: [{ id, me, text, phone?, gif?, audio?: { secs }, image?: { w, h }, at, sent }] }
  // Aufnahmen und Bilder selbst liegen in clips.
  // Eine Nachricht kann mine und theirs haben: die Reaktionen von mir und der anderen Person.
  // chat.reacts: meine Reaktionen, die noch nicht angekommen sind, [{ id, to, e }]
  // active: beide haben behalten. sent: ist auf dem anderen Gerät angekommen.
  let list = load();
  let openId = null;

  let reactTo = null; // ID der Nachricht, für die gerade die Smileys offen sind
  let shownKey = ''; // was zuletzt gezeichnet wurde
  let recording = null; // Chat-ID, für die gerade aufgenommen wird
  const form = $('#saved-form');
  const input = $('#saved-input');
  const deleteBtn = $('#btn-chat-delete');
  const deleteBox = $('#chat-delete-overlay');
  let deleteId = null; // Chat, nach dem der Löschen-Dialog fragt
  const askPhone = setupPhone();
  const find = (id) => list.find((c) => c.id === id);
  const isOpen = () => currentScreen() === 'chats';
  const visible = (id) => isOpen() && openId === id;

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      toast(t('Der Speicher ist voll. Lösche alte Chats, sonst gehen Nachrichten verloren.'));
    }
    render();
  }

  function push(chat, message) {
    chat.messages.push(message);
    for (const old of chat.messages.splice(0, chat.messages.length - MAX_MESSAGES)) dropClip(chat, old);
    chat.at = message.at;
  }

  function dropClip(chat, m) {
    if (!m.audio && !m.image) return;
    clips.del(chatClip(chat.id, m.id)).catch(() => {});
    forgetImage(chatClip(chat.id, m.id));
  }

  // ---------- Anzeige ----------

  function render() {
    const unread = list.reduce((n, c) => n + (c.unread || 0), 0);
    for (const b of $$('[data-chats]')) {
      const badge = $('.badge', b);
      badge.hidden = !unread;
      badge.textContent = unread;
    }
    const chat = find(openId);
    document.body.classList.toggle('chat-open', isOpen() && Boolean(chat));
    if (!isOpen()) return;
    $('#contacts').hidden = Boolean(chat);
    $('#saved-list').hidden = !chat;
    form.hidden = !chat || !chat.active || chat.ended;
    $('#saved-note').hidden = !chat || (chat.active && !chat.ended);
    $('#btn-chats-back').hidden = !chat;
    $('#btn-chat-report').hidden = !chat;
    deleteBtn.hidden = !chat;
    $('#chats-title').textContent = chat ? chat.name : t('Deine Chats');
    if (chat) renderChat(chat);
    else renderList();
  }

  function renderList() {
    $('#contacts').innerHTML = [...list].sort((a, b) => b.at - a.at).map((c) => {
      const last = c.messages.at(-1);
      const line = c.ended ? t('Chat beendet')
        : !c.active ? t`Wartet darauf, dass ${c.name} den Chat auch behält`
          : last ? `${last.me ? t('Du: ') : ''}${preview(last)}` : t('Schreib die erste Nachricht');
      return `<li><button type="button" class="contact" data-open="${esc(c.id)}">
        <i aria-hidden="true">${esc([...c.name][0])}</i>
        <span><b>${esc(c.name)}, ${esc(c.age)}</b><small>${esc(line)}</small></span>
        ${c.unread ? `<em class="badge">${c.unread}</em>` : ''}
      </button><button type="button" class="icon-btn" data-delete="${esc(c.id)}" title="${t('Chat löschen')}" aria-label="${t`Chat mit ${esc(c.name)} löschen`}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg></button></li>`;
    }).join('') || `<li class="chat-empty">${t('Noch keine Chats. Wisch nach einem Match noch einmal nach rechts.')}</li>`;
  }

  function renderChat(chat) {
    const ul = $('#saved-list');
    const body = (m) => (m.audio ? voiceHtml(chatClip(chat.id, m.id), m.audio.secs) : m.image ? imageHtml(chatClip(chat.id, m.id), m.image) : m.gif ? gifHtml(m.gif) : m.phone ? phoneHtml(m) : esc(m.text));
    const canReact = canWrite(chat);
    const reacted = (m) => [m.mine, m.theirs].filter(Boolean).join('');
    const smiley = (m) => (canReact ? `<button type="button" class="react-btn" data-react-to="${esc(m.id)}" title="${t('Reagieren')}" aria-label="${t('Auf diese Nachricht reagieren')}" aria-expanded="${reactTo === m.id}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 14q4 4 8 0M9 9.5v.5M15 9.5v.5"/></svg></button>` : '');
    const key = `${chat.id}/${chat.messages.at(-1)?.id}`;
    const scroll = key === shownKey ? ul.scrollTop : null;
    shownKey = key;
    ul.innerHTML = chat.messages.map((m) => `<li class="${m.me ? 'me' : 'them'}${m.gif || m.image ? ' has-gif' : ''}${m.image || (m.gif && isSticker(m.gif)) ? ' has-sticker' : ''}">
      ${body(m)}${reacted(m) ? `<span class="reacted" aria-label="${t`Reaktionen: ${esc(reacted(m))}`}">${esc(reacted(m))}</span>` : ''}
      <small>${timeText(m.at)}${m.me && !m.sent ? t(' · noch nicht zugestellt') : ''}${smiley(m)}</small>
      ${canReact && reactTo === m.id ? `<span class="react-row" data-mine="${esc(m.mine || '')}">${reactionButtons()}</span>` : ''}</li>`).join('')
      || `<li class="chat-empty">${t('Hier könnt ihr euch weiter schreiben.')}</li>`;
    loadImages(ul);
    ul.scrollTop = scroll ?? ul.scrollHeight; // beim Reagieren nicht wegspringen
    paintVoices();
    $('#saved-note').innerHTML = chat.ended
      ? `${t`${esc(chat.name)} hat den Chat beendet.`} <button type="button" class="link-btn" data-delete="${esc(chat.id)}">${t('Chat löschen')}</button>`
      : t`Sobald ${esc(chat.name)} den Chat auch behält, könnt ihr euch schreiben.`;
  }

  function show(id) {
    const before = find(openId);
    if (before) before.draft = input.value;
    if (openId !== id) {
      cancelRecording();
      stopVoice();
    }
    openId = id;
    reactTo = null;
    shownKey = '';
    const chat = find(id);
    if (chat) {
      chat.unread = 0;
      input.value = chat.draft || '';
    }
    showScreen('chats');
    save();
    updateButtons();
  }

  /** Vor dem Wechsel auf einen anderen Bildschirm: sichert Entwurf und beendet Aufnahmen. */
  function close() {
    if (isOpen() && openId) show(null);
  }

  /** Vom Chat zur Liste. false, wenn schon die Liste zu sehen war. */
  function back() {
    if (!openId) return false;
    show(null);
    return true;
  }

  // ---------- Bedienung ----------

  $('#btn-chats-back').addEventListener('click', back);
  $('#contacts').addEventListener('click', (e) => {
    const b = e.target.closest('[data-open]');
    if (b) show(b.dataset.open);
    else askDelete(e.target.closest('[data-delete]')?.dataset.delete);
  });

  $('#saved-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const chat = find(openId);
    const text = input.value.trim();
    if (!chat || !text) return;
    input.value = '';
    chat.draft = '';
    post(chat, { text });
    updateButtons();
  });

  function post(chat, content, id = newId()) {
    const message = { id, me: true, text: '', ...content, at: Date.now(), sent: false };
    push(chat, message);
    save();
    transmit(chat, message); // ohne Verbindung geht sie beim nächsten Mal raus
  }

  const canWrite = (chat) => chat && chat.active && !chat.ended && list.includes(chat);

  // Leeres Feld: Mikrofon. Steht etwas drin: Senden.
  function updateButtons() {
    const empty = !input.value.trim();
    $('#btn-voice').hidden = !empty;
    $('#btn-saved-send').hidden = empty;
  }
  input.addEventListener('input', updateButtons);

  $('#btn-saved-gif').addEventListener('click', async () => {
    const chat = find(openId);
    const choice = await pickGif();
    if (!choice || !canWrite(chat)) return;
    if (choice.gif) return void post(chat, { gif: choice.gif });
    if (tooManyWaiting(chat)) return;
    const { image } = choice;
    const id = newId();
    if (await store(chatClip(chat.id, id), image)) post(chat, { image: { w: image.w, h: image.h } }, id);
  });

  $('#btn-saved-phone').addEventListener('click', async () => {
    const chat = find(openId);
    if (!canWrite(chat)) return;
    const phone = await askPhone(chat.name);
    if (phone && canWrite(chat)) post(chat, { phone });
  });

  // Smiley antippen: Auswahl auf und zu. Denselben noch einmal: Reaktion weg.
  $('#saved-list').addEventListener('click', (e) => {
    const chat = find(openId);
    if (!canWrite(chat)) return;
    const opener = e.target.closest('[data-react-to]');
    const choice = e.target.closest('[data-react]');
    if (opener) {
      reactTo = reactTo === opener.dataset.reactTo ? null : opener.dataset.reactTo;
      renderChat(chat);
      $('.react-row', $('#saved-list'))?.scrollIntoView({ block: 'nearest' });
    } else if (choice) {
      const m = chat.messages.find((x) => x.id === reactTo);
      reactTo = null;
      if (!m) return;
      m.mine = m.mine === choice.dataset.react ? '' : choice.dataset.react;
      const react = { id: newId(), to: m.id, e: m.mine };
      chat.reacts = [...(chat.reacts || []).filter((r) => r.to !== m.id), react];
      save();
      transmitReact(chat, react);
    }
  });

  const transmitReact = (chat, { id, to, e }) => send({ type: 'chat:send', chat: chat.id, id, react: { to, e } });

  function tooManyWaiting(chat) {
    if (chat.messages.filter((m) => m.me && (m.audio || m.image) && !m.sent).length < MAX_WAITING) return false;
    toast(t`Warte, bis ${chat.name} deine letzten Sprachnachrichten und Sticker bekommen hat.`);
    return true;
  }

  async function store(key, clip) {
    try {
      await clips.put(key, clip);
      return true;
    } catch {
      toast(t('Das ließ sich nicht speichern. Ist der Speicher voll?'));
      return false;
    }
  }

  function showRecorder(on) {
    $('#saved-recorder').hidden = !on;
    $('#saved-compose').hidden = on;
  }

  $('#btn-voice').addEventListener('click', () => {
    const chat = find(openId);
    if (!canWrite(chat) || recording) return;
    if (tooManyWaiting(chat)) return;
    recording = chat.id;
    $('#saved-recorder time').textContent = t('Mikrofon startet …');
    showRecorder(true);
    startRecording({
      maxSecs: MAX_AUDIO_SECS,
      onTick: (s) => { $('#saved-recorder time').textContent = `${secsText(s)} / ${secsText(MAX_AUDIO_SECS)}`; },
      async onDone(clip) {
        recording = null;
        showRecorder(false);
        if (!clip || !canWrite(chat)) return;
        const id = newId();
        if (await store(chatClip(chat.id, id), clip)) post(chat, { audio: { secs: clip.secs } }, id);
      },
    });
  });
  $('#btn-voice-cancel').addEventListener('click', cancelRecording);
  $('#btn-voice-send').addEventListener('click', stopRecording);

  $('#btn-chat-report').addEventListener('click', () => {
    const chat = find(openId);
    if (chat) onReport({ call: chat.id, name: chat.name, ref: chat.ref });
  });

  function askDelete(id) {
    const chat = find(id);
    if (!chat) return;
    deleteId = id;
    $('#chat-delete-title').textContent = t`Chat mit ${chat.name} löschen?`;
    $('#chat-delete-text').textContent = t`Alle Nachrichten verschwinden von deinem Gerät.${chat.ended ? '' : t` ${chat.name} sieht, dass du den Chat beendet hast, und kann dir nicht mehr schreiben.`} Das lässt sich nicht rückgängig machen.`;
    deleteBox.hidden = false;
  }
  deleteBtn.addEventListener('click', () => askDelete(openId));
  $('#saved-note').addEventListener('click', (e) => askDelete(e.target.closest('[data-delete]')?.dataset.delete));
  $('#btn-chat-delete-cancel').addEventListener('click', () => { deleteBox.hidden = true; });
  $('#btn-chat-delete-ok').addEventListener('click', () => {
    deleteBox.hidden = true;
    toast(remove(deleteId) ? t('Chat gelöscht.') : t('Keine Verbindung. Versuch es bitte gleich noch einmal.'));
  });

  // ---------- Server ----------

  async function transmit(chat, m) {
    const msg = { type: 'chat:send', chat: chat.id, id: m.id, text: m.text };
    if (m.gif) msg.gif = m.gif;
    if (m.phone) msg.phone = m.phone;
    if (m.audio || m.image) {
      const clip = await clips.get(chatClip(chat.id, m.id)).catch(() => null);
      if (!clip) return;
      msg[m.audio ? 'audio' : 'image'] = clip;
    }
    send(msg);
  }

  /** Entfernt den Chat hier und meldet ihn beim Server ab. */
  function remove(id) {
    const chat = find(id);
    if (!chat) return true;
    if (!chat.ended && !send({ type: 'chat:leave', chat: id })) return false;
    list = list.filter((c) => c !== chat);
    for (const m of chat.messages) dropClip(chat, m);
    if (openId === id) {
      cancelRecording();
      stopVoice();
      openId = null;
    }
    save();
    return true;
  }

  async function handle(msg) {
    let chat = find(msg.chat);
    if (!chat) return;
    switch (msg.type) {
      case 'chat:active':
        if (chat.active) return;
        chat.active = true;
        toast(t`${chat.name} hat euren Chat auch behalten. Schreibt euch!`);
        break;
      case 'chat:msg':
        if ((msg.audio || msg.image) && !chat.messages.some((m) => m.id === msg.id)) {
          // Erst sichern, dann quittieren: Danach hat der Server sie nicht mehr.
          try {
            await clips.put(chatClip(chat.id, msg.id), msg.audio || msg.image);
          } catch {
            toast(t('Eine Nachricht passt nicht mehr in den Speicher. Lösche alte Chats.'));
            return;
          }
          chat = find(msg.chat); // inzwischen gelöscht?
          if (!chat) return void clips.del(chatClip(msg.chat, msg.id)).catch(() => {});
        }
        send({ type: 'chat:got', chat: chat.id, id: msg.id });
        if (msg.react) {
          const m = chat.messages.find((x) => x.id === msg.react.to);
          if (!m || (m.theirs || '') === msg.react.e) return;
          m.theirs = msg.react.e;
          if (m.theirs && !visible(chat.id)) toast(t`${chat.name} reagiert mit ${m.theirs}`);
          break;
        }
        if (chat.messages.some((m) => m.id === msg.id)) return; // schon da, nur die Quittung ging verloren
        chat.active = true;
        push(chat, { id: msg.id, me: false, text: msg.text, ...(msg.gif && { gif: msg.gif }), ...(msg.phone && { phone: msg.phone }), ...(msg.audio && { audio: { secs: msg.audio.secs } }), ...(msg.image && { image: { w: msg.image.w, h: msg.image.h } }), at: msg.at });
        if (!visible(chat.id)) {
          chat.unread = (chat.unread || 0) + 1;
          const text = preview(msg);
          toast(`${chat.name}: ${text.length > 80 ? `${text.slice(0, 80)} …` : text}`);
        }
        break;
      case 'chat:delivered': {
        if (chat.reacts?.some((r) => r.id === msg.id)) {
          chat.reacts = chat.reacts.filter((r) => r.id !== msg.id);
          break;
        }
        const m = chat.messages.find((x) => x.id === msg.id);
        if (!m || m.sent) return;
        m.sent = true;
        break;
      }
      case 'chat:gone':
        if (openId === chat.id) cancelRecording();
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
  updateButtons();

  return {
    handle,
    open: () => show(null),
    clipKeys: () => list.flatMap((c) => c.messages.filter((m) => m.audio || m.image).map((m) => chatClip(c.id, m.id))),
    back,
    close,
    remove,
    ids: () => list.filter((c) => !c.ended).map((c) => c.id),
    /** Nach dem Verbinden: alles, was noch nicht angekommen ist. */
    async resend() {
      for (const c of list) {
        if (c.ended) continue;
        for (const m of c.messages) if (m.me && !m.sent) await transmit(c, m);
        for (const r of c.reacts || []) transmitReact(c, r);
      }
    },
    /** person: { call, name, age, ref }, log: Chat aus dem Gespräch */
    add(person, log) {
      if (find(person.call)) return;
      const messages = log.map((m) => {
        const id = m.id || newId();
        if (!m.image) return { ...m, id, sent: true };
        const key = chatClip(person.call, id);
        rememberImage(key, m.image);
        clips.put(key, m.image).catch(() => toast(t('Ein Sticker ließ sich nicht speichern. Ist der Speicher voll?')));
        return { ...m, id, sent: true, image: { w: m.image.w, h: m.image.h } };
      });
      list.push({
        id: person.call,
        name: person.name,
        age: person.age,
        ref: person.ref,
        active: false,
        ended: false,
        unread: 0,
        at: Date.now(),
        messages,
      });
      save();
    },
    leaveAll() {
      for (const c of list) if (!c.ended) send({ type: 'chat:leave', chat: c.id });
    },
  };
}
