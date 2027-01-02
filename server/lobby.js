'use strict';

const crypto = require('crypto');
const { createGame, GAME_NAMES } = require('./games');
const { Moderation, deviceKey, hash } = require('./moderation');
const { Contacts } = require('./contacts');
const { cleanAudio, cleanImage, cleanGif, cleanPhone, REACTIONS } = require('./media');
const { cleanSpot, cleanRange, nearestPlace, searchPlaces, distance, roughDistance } = require('./places');

const GENDERS = ['w', 'm', 'd'];
const SEEKING = ['w', 'm', 'all'];
const DEFAULT_SKIP_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_CHAT = 500;
const MAX_BLOCKED = 500;
const MAX_RECENT = 3; // so viele frühere Gespräche kann man noch melden
const MAX_FEEDBACK = 5; // je Verbindung
const MAX_LOGINS = 10; // je Verbindung
const MAX_MAILS = 5; // je Verbindung
const MAX_PLAN_REQUESTS = 20; // je Verbindung
const REASONS = ['Beleidigend', 'Unangemessen', 'Minderjährig', 'Fake/Spam', 'Sonstiges'];
const MAX_PROMPTS = 6;
const MAX_PROMPT_TITLE = 40;
const MAX_PROMPT_TEXT = 300;
const MAX_CLIPS = MAX_PROMPTS * 2; // alte und neue Aufnahmen, bis das neue Profil da ist
const MAX_CLIP_REQUESTS = 40; // je Gespräch
const MAX_AUDIO_TOTAL = 150_000_000; // für alle zusammen, der Server hat nur 512 MB
const CLIP_ID = /^[\w-]{8,64}$/;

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

// Prompts sind freiwillig: Unvollständige fallen einfach weg. Eine Antwort ist Text,
// eine Aufnahme (clips: ID -> Aufnahme) oder beides.
function cleanPrompts(list, clips) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, MAX_PROMPTS)
    .map((p) => {
      const prompt = { title: cleanText(p && p.title, MAX_PROMPT_TITLE), text: cleanLines(p && p.text, MAX_PROMPT_TEXT) };
      const id = p && p.audio && p.audio.id;
      const clip = clips && clips.get(id);
      return clip ? { ...prompt, audio: { id, secs: clip.secs } } : prompt;
    })
    .filter((p) => p.title && (p.text || p.audio));
}

function validateProfile(p, clips) {
  if (!p || typeof p !== 'object') return null;
  const name = cleanText(p.name, 20);
  const age = Number(p.age);
  if (!name) return null;
  if (!Number.isInteger(age) || age < 18 || age > 99) return null;
  if (!GENDERS.includes(p.gender) || !SEEKING.includes(p.seeking)) return null;
  // Ältere Apps kennen Standort und Umkreis noch nicht.
  const place = cleanSpot(p.place);
  const range = place ? cleanRange(p.range) : 0;
  return { name, age, gender: p.gender, seeking: p.seeking, place, range, prompts: cleanPrompts(p.prompts, clips) };
}

// Meldungen landen auch im Log, deshalb steht dort nur, dass es eine Aufnahme gibt.
const promptForReport = ({ title, text, audio }) => ({
  title,
  text: audio ? [text, `[Aufnahme, ${audio.secs} s]`].filter(Boolean).join('\n') : text,
});

function wants(seeking, gender) {
  return seeking === 'all' || seeking === gender;
}

// Beide Umkreise müssen passen. Wer keinen Standort angibt, trifft nur Leute, die überall suchen.
function inRange(a, b) {
  const limit = Math.min(a.range || Infinity, b.range || Infinity);
  if (limit === Infinity) return true;
  return Boolean(a.place && b.place) && distance(a.place, b.place) <= limit;
}

class Lobby {
  constructor({ skipCooldownMs = DEFAULT_SKIP_COOLDOWN_MS, iceConfig = () => ({}), moderation = new Moderation(), giphyKey = '', mailbox = null, login = null, billing = null } = {}) {
    this.skipCooldownMs = skipCooldownMs;
    this.iceConfig = iceConfig; // STUN/TURN-Server für das nächste Gespräch
    this.clients = new Map();
    this.queue = [];
    this.rooms = new Map();
    this.contacts = new Contacts({ mailbox }); // gespeicherte Chats nach einem Match
    this.moderation = moderation;
    this.login = login; // { accounts, tokens, apple, codes, review } – ohne geht es ohne Anmeldung (zu Hause, Tests)
    this.billing = billing; // zählt Swipes und verkauft das Abo, null = alles gratis
    if (billing) billing.onChange = (account) => this.sendPlan(account);
    this.giphyKey = giphyKey; // GIPHY verlangt, dass die Geräte selbst dort suchen
    moderation.onBan = () => this.kickBanned();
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
      account: null, // angemeldet mit diesem Konto
      logins: 0,
      mails: 0,
      planRequests: 0,
      blocked: new Set(), // Kürzel blockierter Personen, gelten nur für dieses Gerät
      recent: [], // letzte Gespräche, damit man auch nach dem Auflegen melden kann
      reported: new Set(), // je Gespräch zählt nur eine Meldung
      feedbacks: 0,
      clips: new Map(), // Aufnahmen im Profil: ID -> { mime, secs, data }
      chats: new Set(), // IDs der gespeicherten Chats
      send(obj) {
        if (ws.readyState === 1) ws.send(JSON.stringify(obj));
      },
    };
    this.clients.set(client.id, client);
    client.send({ type: 'hello', online: this.onlineCount(), ...(this.giphyKey && { giphy: this.giphyKey }), ...(this.login && { login: true, ways: { google: true, apple: Boolean(this.login.apple), email: Boolean(this.login.codes), ...(this.login.review && { review: true }) } }), ...(this.billing && { abo: true }) });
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
        this.resume(client, msg.session);
        return this.openChats(client, msg.chats);
      case 'login': return this.signIn(client, msg);
      case 'login:phone': return this.linkPhone(client, msg);
      case 'account:change': return this.changeWay(client, msg);
      case 'email:send': return this.sendEmailCode(client, msg);
      case 'logout': return this.signOut(client, msg.session);
      case 'account:delete': return this.deleteAccount(client);
      case 'plan:buy': return this.planPage(client, 'buy');
      case 'plan:manage': return this.planPage(client, 'manage');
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
      case 'chat:send': return this.contacts.message(client, msg.chat, msg.id, this.content(msg));
      case 'chat:got': return this.contacts.received(client, msg.chat, msg.id);
      case 'chat:leave': return this.contacts.leave(client, msg.chat);
      case 'chat': return this.chat(client, msg);
      case 'place:search': return client.send({ type: 'place:results', q: cleanText(msg.q, 60), items: searchPlaces(msg.q) });
      case 'place:near': return this.nearPlace(client, msg);
      case 'clip:put': return this.putClip(client, msg);
      case 'clip:get': return this.getClip(client, msg.id);
      case 'react': return this.react(client, msg.e);
      case 'game:start': return this.startGame(client, msg.game);
      case 'game:action': return this.gameAction(client, msg.action);
      case 'game:quit': return this.quitGame(client);
      case 'report': return this.report(client, msg);
      case 'block': return this.block(client, msg);
      case 'feedback': return this.feedback(client, msg.text);
      default: return;
    }
  }

  // ---------- Anmeldung ----------

  resume(client, session) {
    if (!this.login || !session) return;
    client.account = this.login.accounts.resume(session, client.device);
    if (!client.account) client.send({ type: 'session', session: null }); // abgelaufen oder gelöscht
    this.sendWays(client.account);
    this.sendPlan(client.account);
  }

  /** Wer ist das? { provider, id }, { reason } oder null. Ausweis von Firebase oder Code aus der E-Mail. */
  async prove({ token, mail, code }) {
    if (mail) return this.login.codes ? this.login.codes.check(mail, code) : null;
    return this.login.tokens.verify(token);
  }

  async sendEmailCode(client, { email, lang }) {
    if (!this.login?.codes || client.mails >= MAX_MAILS) return void client.send({ type: 'login:failed', reason: 'too-many' });
    client.mails++;
    try {
      const { id, reason } = await this.login.codes.send(email, lang);
      client.send(id ? { type: 'email:sent', mail: id } : { type: 'login:failed', reason });
    } catch (err) {
      console.error('[Code per E-Mail]', err.message);
      client.send({ type: 'login:failed' });
    }
  }

  async signIn(client, msg) {
    if (!this.login || client.logins >= MAX_LOGINS) return void client.send({ type: 'login:failed' });
    client.logins++;
    try {
      // Prüfer von Google Play haben feste Zugänge, die nur hier gelten (review.js).
      const who = msg.review === undefined ? await this.prove(msg) : this.login.review?.check(msg.review, msg.password);
      if (!this.clients.has(client.id)) return; // inzwischen getrennt
      if (!who?.provider) return void client.send({ type: 'login:failed', reason: who?.reason });
      const { account: first, session } = this.login.accounts.login(who, client.device);
      const account = who.phone ? this.login.accounts.linkPhone(first, who.phone) : first;
      client.account = account;
      client.send({ type: 'session', session, phone: this.login.accounts.hasPhone(account) });
      this.sendWays(account);
      this.sendPlan(account);
    } catch (err) {
      console.error('[Anmeldung]', err.message);
      client.send({ type: 'login:failed' });
    }
  }

  // Zweiter Schritt: die eigene Nummer per SMS bestätigen
  async linkPhone(client, msg) {
    if (!this.login || !client.account || client.logins >= MAX_LOGINS) return void client.send({ type: 'login:failed' });
    client.logins++;
    try {
      const who = await this.prove(msg);
      if (!this.clients.has(client.id)) return;
      const before = client.account;
      if (!before || who?.provider !== 'phone') return void client.send({ type: 'login:failed' });
      const account = this.login.accounts.linkPhone(before, who.id);
      for (const other of this.clients.values()) if (other.account === before) other.account = account;
      client.send({ type: 'phone:ok' });
      this.sendWays(account);
      this.sendPlan(account);
    } catch (err) {
      console.error('[Nummer]', err.message);
      client.send({ type: 'login:failed' });
    }
  }

  // Im Profil: neue Nummer oder andere Anmeldung. Alte Konten nur mit Nummer holen die Anmeldung so nach.
  async changeWay(client, msg) {
    if (!this.login || !client.account || client.logins >= MAX_LOGINS) return void client.send({ type: 'login:failed' });
    client.logins++;
    try {
      const who = await this.prove(msg);
      if (!this.clients.has(client.id)) return;
      const { accounts } = this.login;
      if (who?.reason) return void client.send({ type: 'login:failed', reason: who.reason });
      // Gesperrte dürfen ihre Nummer nicht freibekommen, und ohne Nummer geht es über login:phone.
      if (!who || !client.account || !accounts.hasPhone(client.account) || this.banOf(client)) return void client.send({ type: 'login:failed' });
      const { account } = client;
      const old = [...this.clients.values()].filter((other) => other.account);
      if (!accounts.change(account, who)) return void client.send({ type: 'login:failed', reason: 'taken' });
      for (const other of old) if (!accounts.exists(other.account)) other.account = account;
      client.send({ type: 'account:changed' });
      this.sendWays(account);
    } catch (err) {
      console.error('[Konto ändern]', err.message);
      client.send({ type: 'login:failed' });
    }
  }

  /** Welche Anmeldewege das Konto hat, für alle seine Geräte */
  sendWays(account) {
    if (!account) return;
    const ways = this.login.accounts.ways(account);
    for (const client of this.clients.values()) if (client.account === account) client.send({ type: 'ways', ...ways });
  }

  signOut(client, session) {
    if (!this.login) return;
    this.leave(client);
    this.login.accounts.logout(session);
    client.account = null;
  }

  async deleteAccount(client) {
    const { account } = client;
    if (!this.login || !account) return;
    try {
      if (this.billing) await this.billing.cancelAll(account);
    } catch (err) {
      console.error('[Abo] Kündigen beim Löschen:', err.message);
      return void client.send({ type: 'account:delete-failed' });
    }
    this.login.accounts.remove(account, { keep: Boolean(this.banOf(client)) });
    for (const other of this.clients.values()) {
      if (other.account !== account) continue;
      this.leave(other);
      other.account = null;
      other.send({ type: 'session', session: null });
    }
  }

  // ---------- Swipe-Limit und Abo ----------

  sendPlan(account) {
    if (!this.billing || !account) return;
    const plan = this.billing.status(account);
    for (const client of this.clients.values()) if (client.account === account) client.send({ type: 'plan', ...plan });
  }

  refuseAtLimit(client) {
    if (!this.billing || this.billing.mayMeet(client.account)) return false;
    client.send({ type: 'limit', ...this.billing.status(client.account) });
    return true;
  }

  async planPage(client, action) {
    if (!this.billing || !client.account || !this.login.accounts.hasPhone(client.account) || client.planRequests >= MAX_PLAN_REQUESTS) return void client.send({ type: 'plan:failed' });
    client.planRequests++;
    try {
      client.send({ type: 'plan:url', url: await this.billing[action](client.account) });
    } catch (err) {
      console.error('[Abo]', err.message);
      client.send({ type: 'plan:failed' });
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
    if (this.login && !client.account) {
      // Den Text sehen nur Apps, die noch keine Anmeldung kennen.
      client.send({ type: 'error', code: 'login', message: 'lily braucht jetzt eine Anmeldung. Bitte hol dir die neue Version.' });
      return;
    }
    if (this.login && !this.login.accounts.hasPhone(client.account)) {
      client.send({ type: 'error', code: 'phone', message: 'lily braucht jetzt deine Handynummer. Bitte lade die Seite neu.' });
      return;
    }
    if (this.login && !this.login.accounts.hasIdentity(client.account)) {
      client.send({ type: 'error', code: 'identity', message: 'lily braucht jetzt auch eine Anmeldung mit Google, Apple oder E-Mail. Bitte hol dir die neue Version.' });
      return;
    }
    const profile = rawProfile ? validateProfile(rawProfile, client.clips) : client.profile;
    if (!profile) {
      client.send({ type: 'error', message: 'Bitte gib einen Namen, dein Alter (18+) und deine Vorlieben an.' });
      return;
    }
    client.profile = profile;
    const used = new Set(profile.prompts.map((p) => p.audio && p.audio.id));
    for (const id of client.clips.keys()) if (!used.has(id)) client.clips.delete(id);
    this.enqueue(client);
  }

  enqueue(client) {
    this.removeFromQueue(client);
    if (this.refuseBanned(client) || this.refuseAtLimit(client)) return;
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
    if (!inRange(a.profile, b.profile)) return false;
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
        partner: this.publicProfile(other, me),
        ...ice,
      });
      if (this.billing) {
        this.billing.count(me.account);
        this.sendPlan(me.account);
      }
    }
  }

  // Der Standort selbst bleibt geheim, die andere Person erfährt nur die ungefähre Entfernung.
  publicProfile(client, viewer) {
    const { name, age, prompts, place } = client.profile;
    const from = viewer.profile.place;
    return { name, age, prompts, ...(place && from && { distance: roughDistance(from, place) }) };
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
    if (!Array.isArray(ids) || this.banOf(client)) return;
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

  // Smiley, der im Gespräch über die Karte fliegt
  react(client, e) {
    const partner = this.partnerOf(client);
    if (partner && REACTIONS.includes(e)) partner.send({ type: 'react', e });
  }

  // Mit der ID passen Reaktionen auch dann zur Nachricht, wenn der Chat später gespeichert wird.
  chat(client, { text, gif, image, id }) {
    const partner = this.partnerOf(client);
    if (image && !client.room?.matched) return; // vor dem Match soll niemand Bilder zeigen
    const content = this.content({ text, gif, image });
    if (!partner || !content) return;
    partner.send({ type: 'chat', ...content, ...(typeof id === 'string' && CLIP_ID.test(id) && { id }) });
  }

  // Text, GIF, Sticker, eigenes Bild, Sprachnachricht, Telefonnummer oder Reaktion auf eine Nachricht. Ältere Apps zeigen
  // davon nur den Text.
  content({ text, gif, audio, image, react, phone }) {
    if (react) {
      const { to, e } = react;
      if (typeof to !== 'string' || !CLIP_ID.test(to) || !(e === '' || REACTIONS.includes(e))) return null;
      return { text: e ? `Reagiert mit ${e}` : 'Reaktion entfernt', react: { to, e } };
    }
    if (audio) {
      const clip = cleanAudio(audio);
      return clip && this.hasRoomFor(clip) ? { text: '🎤 Sprachnachricht', audio: clip } : null;
    }
    if (image) {
      const clean = cleanImage(image);
      return clean && this.hasRoomFor(clean) ? { text: 'Sticker', image: clean } : null;
    }
    if (phone) {
      const clean = cleanPhone(phone);
      return clean && { text: `📞 ${clean}`, phone: clean };
    }
    if (gif) {
      const clean = cleanGif(gif);
      return clean && { text: clean.st || clean.sticker ? 'Sticker' : 'GIF', gif: clean };
    }
    const clean = cleanText(text, MAX_CHAT);
    return clean ? { text: clean } : null;
  }

  nearPlace(client, { lat, lon }) {
    const spot = cleanSpot({ lat, lon });
    if (spot) client.send({ type: 'place:near', ...spot, name: nearestPlace(spot) });
  }

  // ---------- Aufnahmen im Profil ----------

  hasRoomFor(clip) {
    let sum = clip.data.length + this.contacts.bigSize();
    for (const c of this.clients.values()) for (const { data } of c.clips.values()) sum += data.length;
    return sum <= MAX_AUDIO_TOTAL;
  }

  // Kommt vor dem Profil an, das die Aufnahme über ihre ID nennt.
  putClip(client, msg) {
    const clip = cleanAudio(msg);
    if (!clip || typeof msg.id !== 'string' || !CLIP_ID.test(msg.id)) return;
    if (client.clips.size >= MAX_CLIPS || !this.hasRoomFor(clip)) return;
    client.clips.set(msg.id, clip);
  }

  // Erst beim Antippen laden, sonst würde jedes Gespräch langsamer beginnen.
  getClip(client, id) {
    const partner = this.partnerOf(client);
    const room = client.room;
    if (!partner || typeof id !== 'string') return;
    room.clipRequests = (room.clipRequests || 0) + 1;
    const known = room.clipRequests <= MAX_CLIP_REQUESTS && partner.profile.prompts.some((p) => p.audio && p.audio.id === id);
    client.send({ type: 'clip', id, clip: (known && partner.clips.get(id)) || null });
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
      against: { device: person.device, name: person.name || cleanText(name, 20), age: person.age, prompts: person.prompts.map(promptForReport) }, // Texte im Profil bleiben prüfbar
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

  // Gesperrt sind Geräte. Ein Konto zählt mit, wenn es auf einem gesperrten Gerät benutzt wurde.
  banOf({ device, account }) {
    const devices = [device, ...(account ? this.login.accounts.devices(account) : [])];
    return devices.map((d) => this.moderation.isBanned(d)).find(Boolean) || null;
  }

  refuseBanned(client) {
    const ban = this.banOf(client);
    if (!ban) return false;
    client.send({ type: 'banned', until: ban.until });
    return true;
  }

  // Gerade gesperrt: laufendes Gespräch sofort beenden.
  kickBanned() {
    for (const client of this.clients.values()) {
      if (!this.banOf(client)) continue;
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
