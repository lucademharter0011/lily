'use strict';

// Gespeicherte Chats nach einem Match.
// Der Verlauf liegt nur auf den Geräten. Der Server merkt sich, wer zu einem Chat gehört,
// und hält Nachrichten fest, bis sie angekommen sind – mit DATA_DIR auch über einen Neustart
// (mailbox.js). Danach melden beide Geräte ihre Chats einfach wieder an.
// Die Chat-ID ist die zufällige ID des Gesprächs, die nur diese zwei Personen kennen.

const ID = /^[\w-]{8,64}$/;
const MAX_CHATS_PER_CLIENT = 200;
const MAX_CONTACTS = 5000;
const MAX_QUEUE = 200; // unzugestellte Nachrichten je Chat
const MAX_BIG_QUEUE = 20; // davon Sprachnachrichten und eigene Sticker je Person, wie in public/js/chats.js
const KEEP_MS = 30 * 24 * 60 * 60 * 1000; // steht auch im Datenschutz

// Was viel Platz braucht
const big = (content) => content.audio || content.image;

class Contacts {
  constructor({ now = Date.now, mailbox = null } = {}) {
    this.now = now;
    this.contacts = new Map(); // Chat-ID -> { members, live, queue, goneBy, at }
    this.box = mailbox?.box;
    for (const { id, members, ...rest } of mailbox?.waiting || []) {
      const nobody = () => ({ name: '', age: null, prompts: [] }); // Profile speichert der Server nicht
      this.contacts.set(id, { ...rest, members: new Map(members.map((device) => [device, nobody()])), live: new Set() });
    }
    this.prune();
  }

  drop(id) {
    this.contacts.delete(id);
    this.box?.forget(id);
  }

  /** Eine Person öffnet einen Chat oder meldet ihn nach dem Verbinden wieder an. */
  join(client, id) {
    if (!client.device || typeof id !== 'string' || !ID.test(id)) return;
    if (client.chats.size >= MAX_CHATS_PER_CLIENT) return;
    let contact = this.contacts.get(id);
    if (contact && contact.goneBy) {
      if (contact.goneBy === client.device) return;
      client.send({ type: 'chat:gone', chat: id });
      this.drop(id);
      return;
    }
    if (!contact) {
      this.prune();
      contact = { members: new Map(), live: new Set(), queue: [], goneBy: null, at: 0 };
      this.contacts.set(id, contact);
    }
    if (!contact.members.has(client.device) && contact.members.size >= 2) return;
    contact.at = this.now();
    if (client.profile || !contact.members.has(client.device)) {
      const { name = '', age = null, prompts = [] } = client.profile || {};
      contact.members.set(client.device, { name, age, prompts });
    }
    contact.live.add(client);
    client.chats.add(id);
    if (contact.queue.length) this.box?.save(id, contact);
    if (contact.members.size === 2) {
      for (const c of contact.live) c.send({ type: 'chat:active', chat: id });
    }
    for (const m of contact.queue) if (m.from !== client.device) this.deliver(client, id, m);
  }

  deliver(client, chat, { id, content, at }) {
    client.send({ type: 'chat:msg', chat, id, ...content, at });
  }

  /** content: { text, gif?, audio?, image? }, schon gesäubert. */
  message(client, chat, id, content) {
    const contact = this.contacts.get(chat);
    if (!contact || !contact.live.has(client) || !content || typeof id !== 'string' || !ID.test(id)) return;
    let m = contact.queue.find((q) => q.id === id && q.from === client.device);
    if (!m) {
      if (contact.queue.length >= MAX_QUEUE) return; // das Gerät schickt sie später noch einmal
      if (big(content) && contact.queue.filter((q) => big(q.content) && q.from === client.device).length >= MAX_BIG_QUEUE) return;
      m = { id, content, at: this.now(), from: client.device };
      contact.queue.push(m);
      contact.at = m.at;
      this.box?.save(chat, contact);
      this.box?.add(chat, m);
    }
    for (const c of contact.live) if (c.device !== client.device) this.deliver(c, chat, m);
  }

  received(client, chat, id) {
    const contact = this.contacts.get(chat);
    if (!contact || !contact.live.has(client)) return;
    const waiting = contact.queue.length;
    contact.queue = contact.queue.filter((m) => m.id !== id || m.from === client.device);
    if (contact.queue.length < waiting) {
      this.box?.remove(chat, id, client.device);
      if (!contact.queue.length) this.box?.forget(chat);
    }
    for (const c of contact.live) if (c.device !== client.device) c.send({ type: 'chat:delivered', chat, id });
  }

  /** Chat löschen oder gar nicht erst behalten. */
  leave(client, id) {
    client.chats.delete(id);
    const contact = this.contacts.get(id);
    if (!contact || !client.device || contact.goneBy) return;
    const others = [...contact.live].filter((c) => c.device !== client.device);
    for (const c of others) {
      c.send({ type: 'chat:gone', chat: id });
      c.chats.delete(id);
    }
    const someoneElse = [...contact.members.keys()].some((device) => device !== client.device);
    if (others.length || !someoneElse) {
      this.drop(id);
      return;
    }
    // Die andere Person erfährt es, sobald sie wieder da ist.
    Object.assign(contact, { goneBy: client.device, queue: [], at: this.now() });
    contact.live.clear();
    this.box?.save(id, contact);
  }

  disconnect(client) {
    for (const id of client.chats) this.contacts.get(id)?.live.delete(client);
    client.chats.clear();
    this.prune();
  }

  /** Die andere Person in einem Chat, für Meldungen: { device, name, age, prompts } */
  other(client, id) {
    const contact = this.contacts.get(id);
    if (!contact || !contact.members.has(client.device)) return null;
    const entry = [...contact.members].find(([device]) => device !== client.device);
    return entry ? { device: entry[0], ...entry[1] } : null;
  }

  /** So viel Platz brauchen die wartenden Aufnahmen und Bilder. */
  bigSize() {
    let sum = 0;
    for (const c of this.contacts.values()) for (const m of c.queue) sum += big(m.content)?.data.length || 0;
    return sum;
  }

  prune() {
    const old = this.now() - KEEP_MS;
    let extra = this.contacts.size - MAX_CONTACTS;
    for (const [id, c] of this.contacts) {
      if (c.live.size || (c.at > old && extra <= 0)) continue;
      this.drop(id);
      extra--;
    }
  }
}

module.exports = { Contacts };
