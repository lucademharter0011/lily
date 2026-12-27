'use strict';

const crypto = require('crypto');
const { createGame, GAME_NAMES } = require('./games');
const { Moderation, deviceKey, hash } = require('./moderation');
const { Contacts } = require('./contacts');

const GENDERS = ['w', 'm', 'd'];
const SEEKING = ['w', 'm', 'all'];
const DEFAULT_SKIP_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_CHAT = 500;
const MAX_BLOCKED = 500;
const MAX_RECENT = 3; // so viele frühere Gespräche kann man noch melden
const MAX_FEEDBACK = 5; // je Verbindung
const REASONS = ['Beleidigend', 'Unangemessen', 'Minderjährig', 'Fake/Spam', 'Sonstiges'];
const MAX_PROMPTS = 6;
const MAX_PROMPT_TITLE = 40;
const MAX_PROMPT_TEXT = 300;

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  // Steuerzeichen raus, Whitespace zusammenfassen.
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

// Wie cleanText, aber Zeilenumbrüche bleiben (für kleine Listen in den Prompts).
function cleanLines(value, max) {
  if (typeof value !== 'string') return '';
  const lines = value.split(/\r\n|\r|\n/).map((line) => cleanText(line, max)).filter(Boolean);
  return lines.join('\n').slice(0, max).trim();
}

// Prompts sind freiwillig: Unvollständige fallen einfach weg.
function cleanPrompts(list) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, MAX_PROMPTS)
    .map((p) => ({ title: cleanText(p && p.title, MAX_PROMPT_TITLE), text: cleanLines(p && p.text, MAX_PROMPT_TEXT) }))
    .filter((p) => p.title && p.text);
}

function validateProfile(p) {
  if (!p || typeof p !== 'object') return null;
  const name = cleanText(p.name, 20);
  const age = Number(p.age);
  if (!name) return null;
  if (!Number.isInteger(age) || age < 18 || age > 99) return null;
  if (!GENDERS.includes(p.gender) || !SEEKING.includes(p.seeking)) return null;
  return { name, age, gender: p.gender, seeking: p.seeking, prompts: cleanPrompts(p.prompts) };
}

function wants(seeking, gender) {
  return seeking === 'all' || seeking === gender;
}

class Lobby {
  constructor({ skipCooldownMs = DEFAULT_SKIP_COOLDOWN_MS, iceConfig = () => ({}), moderation = new Moderation() } = {}) {
    this.skipCooldownMs = skipCooldownMs;
    this.iceConfig = iceConfig; // STUN/TURN-Server für das nächste Gespräch
    this.clients = new Map();
    this.queue = [];
    this.rooms = new Map();
    this.contacts = new Contacts(); // gespeicherte Chats nach einem Match
    this.moderation = moderation;
    moderation.onBan = (device) => this.kick(device);
  }

  onlineCount() {
    return this.clients.size;
  }

  connect(ws) {
    const client = {
      id: crypto.randomUUID(),
      ws,
      profile: null,
      room: null,
      skipped: new Map(), // partnerId -> Zeitpunkt, damit man sich nicht sofort wieder trifft
      device: null, // Hash der Geräte-Kennung, für Blockieren und Sperren
      blocked: new Set(), // Kürzel blockierter Personen, gelten nur für dieses Gerät
      recent: [], // letzte Gespräche, damit man auch nach dem Auflegen melden kann
      reported: new Set(), // je Gespräch zählt nur eine Meldung
      feedbacks: 0,
      chats: new Set(), // IDs der gespeicherten Chats
      send(obj) {
        if (ws.readyState === 1) ws.send(JSON.stringify(obj));
      },
    };
    this.clients.set(client.id, client);
    client.send({ type: 'hello', online: this.onlineCount() });
    return client;
  }

  disconnect(client) {
    this.removeFromQueue(client);
    if (client.room) this.endRoom(client, 'disconnected');
    this.contacts.disconnect(client);
    this.clients.delete(client.id);
  }

  handle(client, msg) {
    switch (msg.type) {
      case 'join':
        this.identify(client, msg);
        return this.join(client, msg.profile);
      case 'identify':
        this.identify(client, msg);
        return this.openChats(client, msg.chats);
      case 'ping': return client.send({ type: 'pong' });
      case 'cancel': return this.removeFromQueue(client);
      case 'signal': return this.relaySignal(client, msg.data);
      case 'swipe':
        if (msg.dir === 'right') return this.like(client);
        if (msg.dir === 'left') return this.skip(client);
        return;
      case 'keep': return this.keep(client, msg.call);
      case 'leave': return this.leave(client);
      case 'chat:join': return this.openChats(client, [msg.chat]);
      case 'chat:send': return this.contacts.message(client, msg.chat, msg.id, cleanText(msg.text, MAX_CHAT));
      case 'chat:got': return this.contacts.received(client, msg.chat, msg.id);
      case 'chat:leave': return this.contacts.leave(client, msg.chat);
      case 'chat': return this.chat(client, msg.text);
      case 'game:start': return this.startGame(client, msg.game);
      case 'game:action': return this.gameAction(client, msg.action);
      case 'game:quit': return this.quitGame(client);
      case 'report': return this.report(client, msg);
      case 'block': return this.block(client, msg);
      case 'feedback': return this.feedback(client, msg.text);
      default: return;
    }
  }

  // ---------- Matching ----------

  // Ältere Apps schicken keine Kennung mit – dann gilt Blockieren nur bis zum Trennen.
  identify(client, { device, blocked }) {
    client.device = deviceKey(device) || client.device;
    if (!Array.isArray(blocked)) return;
    client.blocked = new Set(blocked.slice(-MAX_BLOCKED).filter((ref) => typeof ref === 'string' && ref.length <= 32));
  }

  join(client, rawProfile) {
    if (client.room) return;
    if (this.refuseBanned(client)) return;
    const profile = rawProfile ? validateProfile(rawProfile) : client.profile;
    if (!profile) {
      client.send({ type: 'error', message: 'Bitte gib einen Namen, dein Alter (18+) und deine Vorlieben an.' });
      return;
    }
    client.profile = profile;
    this.enqueue(client);
  }

  enqueue(client) {
    this.removeFromQueue(client);
    if (this.refuseBanned(client)) return;
    const partner = this.queue.find((other) => this.compatible(client, other));
    if (partner) {
      this.removeFromQueue(partner);
      this.pair(partner, client);
    } else {
      this.queue.push(client);
      client.send({ type: 'queued', online: this.onlineCount() });
    }
  }

  removeFromQueue(client) {
    const i = this.queue.indexOf(client);
    if (i !== -1) this.queue.splice(i, 1);
  }

  recentlySkipped(a, b) {
    const at = a.skipped.get(b.id);
    if (at === undefined) return false;
    if (Date.now() - at > this.skipCooldownMs) {
      a.skipped.delete(b.id);
      return false;
    }
    return true;
  }

  compatible(a, b) {
    if (a === b || !a.profile || !b.profile) return false;
    if (!wants(a.profile.seeking, b.profile.gender)) return false;
    if (!wants(b.profile.seeking, a.profile.gender)) return false;
    if (this.hasBlocked(a, b) || this.hasBlocked(b, a)) return false;
    for (const id of a.chats) if (b.chats.has(id)) return false; // die beiden schreiben sich schon
    return !this.recentlySkipped(a, b) && !this.recentlySkipped(b, a);
  }

  // Kürzel, unter dem ein Gerät eine andere Person wiedererkennt. Es ist für jeden
  // anders: Zwei Leute können ihre Kürzel nicht vergleichen, um jemanden zu verfolgen.
  refFor(viewer, other) {
    return viewer.device && other.device ? hash(`${viewer.device}|${other.device}`) : null;
  }

  hasBlocked(a, b) {
    return a.blocked.size > 0 && a.blocked.has(this.refFor(a, b));
  }

  pair(a, b) {
    const room = {
      id: crypto.randomUUID(),
      a,
      b,
      likes: new Set(),
      matched: false,
      game: null,
    };
    this.rooms.set(room.id, room);
    a.room = room;
    b.room = room;
    // a hat länger gewartet und baut die WebRTC-Verbindung auf.
    // Die TURN-Zugangsdaten bekommen nur Leute, die wirklich ein Gespräch beginnen.
    const ice = this.iceConfig();
    for (const [me, other] of [[a, b], [b, a]]) {
      me.send({
        type: 'paired',
        call: room.id,
        ref: this.refFor(me, other),
        initiator: me === a,
        partner: this.publicProfile(other),
        ...ice,
      });
    }
  }

  publicProfile(client) {
    const { name, age, prompts } = client.profile;
    return { name, age, prompts };
  }

  partnerOf(client) {
    const room = client.room;
    if (!room) return null;
    return room.a === client ? room.b : room.a;
  }

  endRoom(client, reason) {
    const room = client.room;
    if (!room) return null;
    const partner = this.partnerOf(client);
    this.rooms.delete(room.id);
    room.a.room = null;
    room.b.room = null;
    const now = Date.now();
    for (const [me, other] of [[client, partner], [partner, client]]) {
      me.skipped.set(other.id, now);
      me.recent.unshift({ call: room.id, kept: reason === 'kept', ...this.identity(me, other) });
      me.recent.length = Math.min(me.recent.length, MAX_RECENT);
    }
    partner.send({ type: 'partner-left', call: room.id, reason, wasMatch: room.matched });
    return partner;
  }

  // ---------- Swipes ----------

  like(client) {
    const room = client.room;
    if (!room || room.matched) return;
    room.likes.add(client.id);
    if (room.likes.size === 2) {
      room.matched = true;
      room.a.send({ type: 'match' });
      room.b.send({ type: 'match' });
    } else {
      client.send({ type: 'liked' });
      this.partnerOf(client).send({ type: 'partner-liked' });
    }
  }

  // Nach dem Match noch einmal nach rechts: Der Chat bleibt, und es geht mit der nächsten
  // Person weiter. Die andere Person entscheidet selbst, ob sie den Chat auch behält.
  keep(client, call) {
    const room = client.room;
    if (room && room.id === call && room.matched) {
      this.endRoom(client, 'kept');
      this.openChats(client, [call]);
      this.enqueue(client);
    } else if (client.recent.some((r) => r.call === call && r.kept)) {
      this.openChats(client, [call]); // beide haben im selben Moment gewischt
    }
  }

  openChats(client, ids) {
    if (!Array.isArray(ids) || this.moderation.isBanned(client.device)) return;
    for (const id of ids.slice(0, 200)) this.contacts.join(client, id);
  }

  skip(client) {
    if (!client.room) return;
    this.endRoom(client, 'skipped');
    this.enqueue(client);
  }

  leave(client) {
    this.removeFromQueue(client);
    if (client.room) this.endRoom(client, 'left');
  }

  // ---------- Weiterleitungen ----------

  relaySignal(client, data) {
    const partner = this.partnerOf(client);
    if (!partner || !data || typeof data !== 'object') return;
    partner.send({ type: 'signal', data });
  }

  chat(client, text) {
    const partner = this.partnerOf(client);
    const clean = cleanText(text, MAX_CHAT);
    if (!partner || !clean) return;
    partner.send({ type: 'chat', text: clean });
  }

  // ---------- Melden, Blockieren, Sperren ----------

  identity(viewer, other) {
    const { name, age, prompts } = other.profile;
    return { id: other.id, ref: this.refFor(viewer, other), device: other.device, name, age, prompts };
  }

  // Um wen geht es? Ohne Angabe um das laufende Gespräch, sonst auch um ein früheres.
  personIn(client, call) {
    const partner = this.partnerOf(client);
    if (partner && (call === undefined || call === client.room.id)) return this.identity(client, partner);
    const recent = client.recent.find((r) => r.call === call);
    if (recent) return recent;
    // Aus einem gespeicherten Chat heraus: seine ID ist die des Gesprächs.
    const other = this.contacts.other(client, call);
    return other && { ...other, id: null, ref: hash(`${client.device}|${other.device}`) };
  }

  // Nie wieder verbinden. Dauerhaft merkt sich das Kürzel nur das Gerät selbst.
  avoid(client, person) {
    if (person.id) client.skipped.set(person.id, Infinity);
    if (person.ref) client.blocked.add(person.ref);
    const partner = this.partnerOf(client);
    if (partner && (partner.id === person.id || (person.device && partner.device === person.device))) this.skip(client);
  }

  report(client, { reason, note, call, name }) {
    // Nach einem Neustart kennt der Server die andere Person im Chat erst wieder, wenn sie
    // da ist. Die Meldung darf trotzdem nicht verloren gehen.
    const person = this.personIn(client, call)
      || (typeof call === 'string' && client.chats.has(call) ? { device: null, name: '', age: null, prompts: [] } : null);
    const id = call ?? client.room?.id;
    if (!person || client.reported.has(id)) return;
    client.reported.add(id);
    this.moderation.report({
      from: client.device,
      fromName: client.profile ? client.profile.name : '',
      against: { device: person.device, name: person.name || cleanText(name, 20), age: person.age, prompts: person.prompts }, // Texte im Profil bleiben prüfbar
      reason: REASONS.includes(reason) ? reason : 'Sonstiges',
      note: cleanLines(note, 500),
    });
    client.send({ type: 'reported', name: person.name || cleanText(name, 20) });
    this.avoid(client, person);
  }

  block(client, { call, name }) {
    const person = this.personIn(client, call);
    if (!person) return;
    client.send({ type: 'blocked', name: person.name || cleanText(name, 20) });
    this.avoid(client, person);
  }

  feedback(client, text) {
    const clean = cleanLines(text, 1000);
    if (!clean || client.feedbacks >= MAX_FEEDBACK) return;
    client.feedbacks++;
    this.moderation.feedback({ from: client.device, text: clean });
    client.send({ type: 'feedback:ok' });
  }

  refuseBanned(client) {
    const ban = this.moderation.isBanned(client.device);
    if (!ban) return false;
    client.send({ type: 'banned', until: ban.until });
    return true;
  }

  // Gerade gesperrt: laufendes Gespräch sofort beenden.
  kick(device) {
    for (const client of this.clients.values()) {
      if (client.device !== device) continue;
      this.leave(client);
      this.contacts.disconnect(client);
      this.refuseBanned(client);
    }
  }

  // ---------- Spiele ----------

  startGame(client, name) {
    const room = client.room;
    if (!room || !GAME_NAMES.includes(name)) return;
    // Wer das Spiel startet, steht vorn und ist zuerst dran (Kartenduell, Fragen).
    room.game = createGame(name, [client.id, this.partnerOf(client).id]);
    room.gameStartedBy = client.id;
    this.pushGame(room);
  }

  gameAction(client, action) {
    const room = client.room;
    if (!room || !room.game) return;
    const error = room.game.act(client.id, action);
    if (error) {
      client.send({ type: 'game:error', message: error });
      return;
    }
    this.pushGame(room);
  }

  quitGame(client) {
    const room = client.room;
    if (!room || !room.game) return;
    room.game = null;
    for (const p of [room.a, room.b]) p.send({ type: 'game:ended', by: p === client ? 'me' : 'them' });
  }

  pushGame(room) {
    for (const p of [room.a, room.b]) {
      p.send({
        type: 'game:state',
        game: room.game.name,
        startedBy: room.gameStartedBy === p.id ? 'me' : 'them',
        state: room.game.view(p.id),
      });
    }
  }
}

module.exports = { Lobby, validateProfile };
