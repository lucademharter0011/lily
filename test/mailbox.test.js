'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Lobby } = require('../server/lobby');
const { openMailbox } = require('../server/mailbox');

const DAY = 24 * 60 * 60 * 1000;
const CHAT = 'chat-0000-0001';
const dev = (n) => `geraet-${String(n).padStart(12, '0')}`;
const audio = { mime: 'audio/webm', secs: 3, data: Buffer.alloc(3000, 7).toString('base64') };

const filesWith = (dir, text) => fs.readdirSync(dir).filter((f) => fs.readFileSync(path.join(dir, f)).includes(text));

// restart() ist ein harter Absturz: Der alte Server darf nichts mehr sichern.
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lily-'));
  let lobby;
  let mailbox;
  const restart = () => {
    mailbox?.box.close();
    mailbox = openMailbox(dir);
    lobby = new Lobby({ mailbox });
    return lobby;
  };
  t.after(() => {
    mailbox.box.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  restart();
  const person = (n, chats = [CHAT]) => {
    const sent = [];
    const client = lobby.connect({ readyState: 1, send: (raw) => sent.push(JSON.parse(raw)) });
    const send = (msg) => lobby.handle(client, msg);
    send({ type: 'identify', device: dev(n), chats });
    return { client, send, all: (type) => sent.filter((m) => m.type === type) };
  };
  const rows = (table) => mailbox.box.db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  return { dir, restart, person, rows, box: () => mailbox.box, lobby: () => lobby };
}

test('Wartende Nachrichten kommen nach einem Neustart an, ohne dass der Absender da ist', (t) => {
  const s = setup(t);
  const a = s.person(1);
  const b = s.person(2);
  s.lobby().disconnect(b.client);
  a.send({ type: 'chat:send', chat: CHAT, id: 'nachricht1', text: 'Hallo 👋' });
  a.send({ type: 'chat:send', chat: CHAT, id: 'nachricht2', audio });
  a.send({ type: 'chat:send', chat: CHAT, id: 'nachricht3', react: { to: 'nachricht0', e: '' } });
  const before = s.lobby().contacts.contacts.get(CHAT).queue;

  s.restart();
  assert.deepEqual(s.lobby().contacts.contacts.get(CHAT).queue, before);
  const b2 = s.person(2);
  assert.deepEqual(b2.all('chat:msg').map((m) => m.id), ['nachricht1', 'nachricht2', 'nachricht3']);
  assert.equal(b2.all('chat:msg')[0].text, 'Hallo 👋');
  assert.equal(b2.all('chat:msg')[1].audio.data, audio.data);

  b2.send({ type: 'chat:got', chat: CHAT, id: 'nachricht1' });
  s.restart();
  assert.deepEqual(s.person(2).all('chat:msg').map((m) => m.id), ['nachricht2', 'nachricht3'], 'Zugestelltes kommt nicht wieder');
});

test('Schickt der Absender nach dem Neustart noch einmal, kommt nichts doppelt', (t) => {
  const s = setup(t);
  s.person(1).send({ type: 'chat:send', chat: CHAT, id: 'nachricht1', text: 'Hallo' });
  s.restart();
  s.person(1).send({ type: 'chat:send', chat: CHAT, id: 'nachricht1', text: 'Hallo' });
  assert.equal(s.person(2).all('chat:msg').length, 1);
  assert.equal(s.rows('messages'), 1);
});

test('Ist alles zugestellt, steht nichts mehr auf der Festplatte', (t) => {
  const s = setup(t);
  const a = s.person(1);
  const b = s.person(2);
  a.send({ type: 'chat:send', chat: CHAT, id: 'nachricht1', text: 'Streng-geheimer-Text' });
  assert.equal(s.rows('chats'), 1);
  a.send({ type: 'chat:got', chat: CHAT, id: 'nachricht1' }); // der Absender selbst zählt nicht
  assert.equal(s.rows('messages'), 1);
  b.send({ type: 'chat:got', chat: CHAT, id: 'nachricht1' });
  assert.equal(s.rows('chats') + s.rows('messages'), 0);
  // Im laufenden Betrieb nachsehen: Beim Schließen räumt SQLite Zwischendateien ohnehin weg.
  assert.deepEqual(filesWith(s.dir, 'geheimer'), [], 'auch nicht als Rest in einer Datei');
});

test('Eine Datei aus der ersten Fassung (mit WAL) wird übernommen und aufgeräumt', (t) => {
  const s = setup(t);
  s.box().db.exec('PRAGMA journal_mode = WAL');
  const a = s.person(1);
  const b = s.person(2);
  a.send({ type: 'chat:send', chat: CHAT, id: 'nachricht1', text: 'Streng-geheimer-Text' });
  b.send({ type: 'chat:got', chat: CHAT, id: 'nachricht1' });
  a.send({ type: 'chat:send', chat: CHAT, id: 'nachricht2', text: 'wartet noch' });
  assert.deepEqual(filesWith(s.dir, 'geheimer'), ['chats.db-wal']);
  s.restart();
  assert.deepEqual(filesWith(s.dir, 'geheimer'), []);
  assert.equal(s.person(2).all('chat:msg')[0].text, 'wartet noch');
});

test('Dritte kommen auch nach einem Neustart nicht an wartende Nachrichten', (t) => {
  const s = setup(t);
  const a = s.person(1);
  s.lobby().disconnect(s.person(2).client);
  a.send({ type: 'chat:send', chat: CHAT, id: 'nachricht1', text: 'nur für dich' });
  s.restart();
  assert.equal(s.person(3).all('chat:msg').length, 0);
  assert.equal(s.person(2).all('chat:msg').length, 1);
});

test('Gelöschter Chat: Hinweis übersteht den Neustart, die Nachrichten nicht', (t) => {
  const s = setup(t);
  const a = s.person(1);
  s.lobby().disconnect(s.person(2).client);
  a.send({ type: 'chat:send', chat: CHAT, id: 'nachricht1', text: 'doch nicht' });
  a.send({ type: 'chat:leave', chat: CHAT });
  assert.equal(s.rows('messages'), 0);
  s.restart();
  const b = s.person(2);
  assert.equal(b.all('chat:gone').length, 1);
  assert.equal(b.all('chat:msg').length, 0);
  assert.equal(s.rows('chats'), 0);
});

test('Nach 30 Tagen ist auch auf der Festplatte Schluss', (t) => {
  const s = setup(t);
  s.person(1).send({ type: 'chat:send', chat: CHAT, id: 'nachricht1', text: 'alt' });
  s.box().db.prepare('UPDATE chats SET at = ?').run(Date.now() - 31 * DAY);
  s.restart();
  assert.equal(s.lobby().contacts.contacts.size, 0);
  assert.equal(s.rows('chats') + s.rows('messages'), 0);
});

test('Namen und Profile landen nicht auf der Festplatte', (t) => {
  const s = setup(t);
  const a = s.person(1);
  a.send({ type: 'join', profile: { name: 'Rumpelstilz', age: 30, gender: 'd', seeking: 'all' }, device: dev(1) });
  a.send({ type: 'chat:join', chat: CHAT });
  a.send({ type: 'chat:send', chat: CHAT, id: 'nachricht1', text: 'Hallo' });
  s.box().close();
  const file = fs.readFileSync(path.join(s.dir, 'chats.db'));
  assert.ok(file.includes('nachricht1'));
  assert.ok(!file.includes('Rumpelstilz') && !file.includes(dev(1)));
});

test('Kaputte Datei oder volle Festplatte: lily läuft trotzdem', (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const s = setup(t);
  s.box().close();
  fs.writeFileSync(path.join(s.dir, 'chats.db'), 'das ist keine Datenbank'.repeat(100));
  s.restart();
  assert.ok(fs.existsSync(path.join(s.dir, 'chats.db.kaputt')));
  s.box().sql.add = { run() { throw new Error('disk full'); } };
  const a = s.person(1);
  const b = s.person(2);
  a.send({ type: 'chat:send', chat: CHAT, id: 'nachricht1', text: 'geht noch' });
  assert.equal(b.all('chat:msg')[0].text, 'geht noch');
  assert.equal(errors.mock.callCount(), 2);
});
