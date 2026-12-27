'use strict';

const crypto = require('crypto');
const { createGame, GAME_NAMES } = require('./games');

const GENDERS = ['w', 'm', 'd'];
const SEEKING = ['w', 'm', 'all'];
const DEFAULT_SKIP_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_CHAT = 500;
const MAX_REPORTS = 1000;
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
  constructor({ skipCooldownMs = DEFAULT_SKIP_COOLDOWN_MS, iceConfig = () => ({}) } = {}) {
    this.skipCooldownMs = skipCooldownMs;
    this.iceConfig = iceConfig; // STUN/TURN-Server für das nächste Gespräch
    this.clients = new Map();
    this.queue = [];
    this.rooms = new Map();
    this.reports = [];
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
    this.clients.delete(client.id);
  }

  handle(client, msg) {
    switch (msg.type) {
      case 'join': return this.join(client, msg.profile);
      case 'ping': return client.send({ type: 'pong' });
      case 'cancel': return this.removeFromQueue(client);
      case 'signal': return this.relaySignal(client, msg.data);
      case 'swipe':
        if (msg.dir === 'right') return this.like(client);
        if (msg.dir === 'left') return this.skip(client);
        return;
      case 'leave': return this.leave(client);
      case 'chat': return this.chat(client, msg.text);
      case 'game:start': return this.startGame(client, msg.game);
      case 'game:action': return this.gameAction(client, msg.action);
      case 'game:quit': return this.quitGame(client);
      case 'report': return this.report(client, msg.reason);
      default: return;
    }
  }

  // ---------- Matching ----------

  join(client, rawProfile) {
    if (client.room) return;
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
    return !this.recentlySkipped(a, b) && !this.recentlySkipped(b, a);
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
    a.send({ type: 'paired', initiator: true, partner: this.publicProfile(b), ...ice });
    b.send({ type: 'paired', initiator: false, partner: this.publicProfile(a), ...ice });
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
    client.skipped.set(partner.id, now);
    partner.skipped.set(client.id, now);
    partner.send({ type: 'partner-left', reason, wasMatch: room.matched });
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
    }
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

  report(client, reason) {
    const partner = this.partnerOf(client);
    if (!partner) return;
    const entry = {
      at: new Date().toISOString(),
      from: client.profile && client.profile.name,
      against: partner.profile && partner.profile.name,
      againstId: partner.id,
      reason: cleanText(reason, 200) || 'ohne Angabe',
      prompts: partner.profile ? partner.profile.prompts : [], // damit Texte im Profil prüfbar sind
    };
    this.reports.push(entry);
    if (this.reports.length > MAX_REPORTS) this.reports.shift();
    console.warn('[Meldung]', JSON.stringify(entry));
    client.send({ type: 'reported' });
    this.skip(client);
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
