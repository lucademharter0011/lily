'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Lobby } = require('../server/lobby');

const dev = (n) => `geraet-${String(n).padStart(12, '0')}`;

function person(lobby, n) {
  const sent = [];
  const client = lobby.connect({ readyState: 1, send: (raw) => sent.push(JSON.parse(raw)) });
  const send = (msg) => lobby.handle(client, msg);
  return {
    client,
    sent,
    send,
    join: () => send({ type: 'join', profile: { name: `P${n}`, age: 30, gender: 'd', seeking: 'all' }, device: dev(n) }),
    identify: (chats) => send({ type: 'identify', device: dev(n), chats }),
    all: (type) => sent.filter((m) => m.type === type),
    last: (type) => sent.findLast((m) => m.type === type),
  };
}

function match(lobby) {
  const a = person(lobby, 1);
  const b = person(lobby, 2);
  a.join();
  b.join();
  a.send({ type: 'swipe', dir: 'right' });
  b.send({ type: 'swipe', dir: 'right' });
  return { a, b, call: a.last('paired').call };
}

function kept(lobby) {
  const m = match(lobby);
  m.a.send({ type: 'keep', call: m.call });
  m.b.send({ type: 'chat:join', chat: m.call });
  return m;
}

test('Ein Like sieht die andere Person sofort', () => {
  const lobby = new Lobby();
  const a = person(lobby, 1);
  const b = person(lobby, 2);
  a.join();
  b.join();
  a.send({ type: 'swipe', dir: 'right' });
  assert.ok(a.last('liked'));
  assert.ok(b.last('partner-liked'));
  assert.equal(a.last('partner-liked'), undefined);
});

test('Behalten beendet das Gespräch, sucht weiter und fragt die andere Person', () => {
  const lobby = new Lobby();
  const { a, b, call } = match(lobby);
  a.send({ type: 'keep', call });
  assert.ok(a.last('queued'), 'für die eine kommt die nächste Person');
  assert.deepEqual(b.last('partner-left'), { type: 'partner-left', call, reason: 'kept', wasMatch: true });
  assert.equal(a.last('chat:active'), undefined, 'erst wenn beide wollen');
  b.send({ type: 'chat:join', chat: call });
  assert.ok(a.last('chat:active'));
  assert.ok(b.last('chat:active'));
});

test('Vor dem Match lässt sich nichts behalten', () => {
  const lobby = new Lobby();
  const a = person(lobby, 1);
  const b = person(lobby, 2);
  a.join();
  b.join();
  a.send({ type: 'keep', call: a.last('paired').call });
  assert.equal(b.last('partner-left'), undefined);
  assert.equal(a.client.chats.size, 0);
});

test('Wischen beide gleichzeitig, behalten beide den Chat', () => {
  const lobby = new Lobby();
  const { a, b, call } = match(lobby);
  a.send({ type: 'keep', call });
  b.send({ type: 'keep', call });
  assert.ok(a.last('chat:active'));
  assert.ok(b.last('chat:active'));
});

test('Nach links nach dem Match: nächste Person, kein Chat', () => {
  const lobby = new Lobby();
  const { a, b } = match(lobby);
  a.send({ type: 'swipe', dir: 'left' });
  assert.ok(a.last('queued'));
  assert.equal(b.last('partner-left').reason, 'skipped');
  assert.equal(a.client.chats.size, 0);
});

test('Lehnt die andere Person ab, verschwindet der Chat', () => {
  const lobby = new Lobby();
  const { a, b, call } = match(lobby);
  a.send({ type: 'keep', call });
  b.send({ type: 'chat:leave', chat: call });
  assert.ok(a.last('chat:gone'));
  assert.equal(lobby.contacts.contacts.size, 0);
});

test('Nachrichten kommen an, auch wenn jemand gerade offline ist', () => {
  const lobby = new Lobby();
  const { a, b, call } = kept(lobby);
  lobby.disconnect(b.client);
  a.send({ type: 'chat:send', chat: call, id: 'nachricht1', text: ' Hallo\n du ' });
  a.send({ type: 'chat:send', chat: call, id: 'nachricht1', text: 'Hallo du' }); // noch einmal geschickt

  const b2 = person(lobby, 2);
  b2.identify([call]);
  assert.deepEqual(b2.all('chat:msg').map((m) => m.text), ['Hallo du']);
  assert.equal(a.last('chat:delivered'), undefined);
  b2.send({ type: 'chat:got', chat: call, id: 'nachricht1' });
  assert.equal(a.last('chat:delivered').id, 'nachricht1');

  const b3 = person(lobby, 2);
  b3.identify([call]);
  assert.equal(b3.all('chat:msg').length, 0, 'zugestellt heißt: auf dem Server weg');
});

test('Nach einem Neustart des Servers geht der Chat weiter', () => {
  const { call } = kept(new Lobby());
  const lobby = new Lobby();
  const a = person(lobby, 1);
  const b = person(lobby, 2);
  a.identify([call]);
  a.send({ type: 'chat:send', chat: call, id: 'nachricht1', text: 'Noch da?' });
  b.identify([call]);
  assert.equal(b.last('chat:msg').text, 'Noch da?');
});

test('Dritte kommen nicht in einen Chat', () => {
  const lobby = new Lobby();
  const { a, call } = kept(lobby);
  const c = person(lobby, 3);
  c.identify([call]);
  c.send({ type: 'chat:send', chat: call, id: 'nachricht1', text: 'Hihi' });
  a.send({ type: 'chat:send', chat: call, id: 'nachricht2', text: 'geheim' });
  assert.equal(a.last('chat:msg'), undefined);
  assert.equal(c.last('chat:msg'), undefined);
});

test('Gelöschter Chat: die andere Person erfährt es auch später', () => {
  const lobby = new Lobby();
  const { a, b, call } = kept(lobby);
  lobby.disconnect(b.client);
  a.send({ type: 'chat:leave', chat: call });
  const b2 = person(lobby, 2);
  b2.identify([call]);
  assert.ok(b2.last('chat:gone'));
  assert.equal(lobby.contacts.contacts.size, 0);
});

test('Aus einem gespeicherten Chat heraus melden', (t) => {
  t.mock.method(console, 'warn', () => {});
  const lobby = new Lobby();
  const { call } = kept(lobby);
  const a = person(lobby, 1); // neu verbunden, ohne Profil und ohne letztes Gespräch
  a.identify([call]);
  a.send({ type: 'report', call, reason: 'Beleidigend', name: 'P2' });
  const [entry] = lobby.moderation.entries;
  assert.equal(entry.against.name, 'P2');
  assert.ok(entry.against.device);

  const fresh = new Lobby(); // Server neu gestartet, die andere Person ist nicht da
  const a2 = person(fresh, 1);
  a2.identify([call]);
  a2.send({ type: 'report', call, reason: 'Beleidigend', name: 'P2' });
  assert.equal(fresh.moderation.entries[0].against.name, 'P2');
});

test('Wer sich schon schreibt, wird nicht noch einmal verbunden', () => {
  const lobby = new Lobby({ skipCooldownMs: -1 });
  const { a, b, call } = kept(lobby);
  a.join();
  b.join();
  assert.equal(b.client.room, null);
  b.send({ type: 'chat:leave', chat: call });
  b.join();
  assert.ok(b.client.room);
});

test('Gelöschter Chat nach einem Neustart: auch wer noch nicht wieder da war, erfährt es', () => {
  const { call } = kept(new Lobby());
  const lobby = new Lobby();
  const a = person(lobby, 1);
  a.identify([call]);
  a.send({ type: 'chat:leave', chat: call });
  const b = person(lobby, 2);
  b.identify([call]);
  assert.ok(b.last('chat:gone'));
  assert.equal(lobby.contacts.contacts.size, 0);
});

test('Telefonnummer schicken: nur im gespeicherten Chat und nur echte Nummern', () => {
  const lobby = new Lobby();
  const { a, b, call } = match(lobby);
  a.send({ type: 'chat', phone: '+436601234567' });
  assert.equal(b.last('chat'), undefined, 'nicht im Gespräch');
  a.send({ type: 'keep', call });
  b.send({ type: 'chat:join', chat: call });
  a.send({ type: 'chat:send', chat: call, id: 'nachricht1', phone: '+436601234567' });
  assert.equal(b.last('chat:msg').phone, '+436601234567');
  assert.equal(b.last('chat:msg').text, '📞 +436601234567', 'ältere Apps zeigen den Text');
  for (const phone of ['06601234567', '+43 660 1234567', '+4366', '+0123456789', '"><b>', 436601234567, {}]) {
    a.send({ type: 'chat:send', chat: call, id: 'nachricht2', phone });
  }
  assert.equal(b.all('chat:msg').length, 1);
});

test('Nummern lassen sich so eintippen, wie man sie kennt', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const code = fs.readFileSync(path.join(__dirname, '../public/js/phone.js'), 'utf8').replace(/^import .*$/gm, '');
  const { readPhone } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
  for (const text of ['+43 660 1234567', '0043 660/1234567', '+43 (0) 660 123-45-67', ' +43.660.1234567 ']) {
    assert.equal(readPhone(text), '+436601234567', text);
  }
  for (const text of ['', '0660 1234567', 'hallo', '+43', '+43 660 12345678901234', '+43660abc4567']) assert.equal(readPhone(text), null, text);
});
