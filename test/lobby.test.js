'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Lobby, validateProfile } = require('../server/lobby');

function fakeWs() {
  return {
    readyState: 1,
    sent: [],
    send(raw) { this.sent.push(JSON.parse(raw)); },
    last(type) { return [...this.sent].reverse().find((m) => m.type === type); },
  };
}

function person(lobby, profile) {
  const ws = fakeWs();
  const client = lobby.connect(ws);
  return { ws, client, send: (msg) => lobby.handle(client, msg), profile };
}

const anna = { name: 'Anna', age: 25, gender: 'w', seeking: 'm' };
const ben = { name: 'Ben', age: 27, gender: 'm', seeking: 'w' };
const carl = { name: 'Carl', age: 30, gender: 'm', seeking: 'w' };
const dana = { name: 'Dana', age: 29, gender: 'w', seeking: 'w' };

test('Profil-Validierung lehnt Minderjährige und Unsinn ab', () => {
  assert.equal(validateProfile({ ...anna, age: 17 }), null);
  assert.equal(validateProfile({ ...anna, name: '   ' }), null);
  assert.equal(validateProfile({ ...anna, gender: 'x' }), null);
  assert.deepEqual(validateProfile({ ...anna, name: '  Anna\n ' }), anna);
});

test('passende Vorlieben werden verbunden, unpassende nicht', () => {
  const lobby = new Lobby();
  const a = person(lobby);
  const d = person(lobby);
  const b = person(lobby);
  a.send({ type: 'join', profile: anna });
  d.send({ type: 'join', profile: dana });
  assert.equal(a.ws.last('queued').type, 'queued');
  assert.equal(d.ws.last('paired'), undefined, 'Dana sucht Frauen, Anna sucht Männer');

  b.send({ type: 'join', profile: ben });
  const pa = a.ws.last('paired');
  const pb = b.ws.last('paired');
  assert.ok(pa && pb);
  assert.equal(pa.initiator, true);
  assert.equal(pb.initiator, false);
  assert.deepEqual(pa.partner, { name: 'Ben', age: 27 });
  assert.deepEqual(pb.partner, { name: 'Anna', age: 25 });
});

test('Kamera-Match nur, wenn beide nach rechts swipen', () => {
  const lobby = new Lobby();
  const a = person(lobby);
  const b = person(lobby);
  a.send({ type: 'join', profile: anna });
  b.send({ type: 'join', profile: ben });

  a.send({ type: 'swipe', dir: 'right' });
  assert.ok(a.ws.last('liked'));
  assert.equal(a.ws.last('match'), undefined);
  assert.equal(b.ws.last('liked'), undefined, 'B erfährt nichts vom Like');

  b.send({ type: 'swipe', dir: 'right' });
  assert.ok(a.ws.last('match'));
  assert.ok(b.ws.last('match'));
});

test('nach links swipen trennt, sucht neu und verhindert direktes Wiedertreffen', () => {
  const lobby = new Lobby();
  const a = person(lobby);
  const b = person(lobby);
  const c = person(lobby);
  a.send({ type: 'join', profile: anna });
  b.send({ type: 'join', profile: ben });

  b.send({ type: 'swipe', dir: 'left' });
  assert.equal(a.ws.last('partner-left').reason, 'skipped');
  assert.equal(a.client.room, null);
  assert.ok(b.ws.last('queued'), 'Ben wird automatisch neu eingereiht');

  a.send({ type: 'join' });
  assert.equal(a.client.room, null, 'Anna trifft Ben nicht sofort wieder');

  c.send({ type: 'join', profile: carl });
  assert.equal(c.ws.last('paired').partner.name, 'Anna');
});

test('Signale, Chat und Spiele gehen nur an die verbundene Person', () => {
  const lobby = new Lobby();
  const a = person(lobby);
  const b = person(lobby);
  a.send({ type: 'join', profile: anna });
  b.send({ type: 'join', profile: ben });

  a.send({ type: 'signal', data: { sdp: { type: 'offer', sdp: 'x' } } });
  assert.deepEqual(b.ws.last('signal').data, { sdp: { type: 'offer', sdp: 'x' } });

  a.send({ type: 'chat', text: '  Hallo  du ' });
  assert.equal(b.ws.last('chat').text, 'Hallo du');

  a.send({ type: 'game:start', game: 'questions' });
  assert.equal(a.ws.last('game:state').startedBy, 'me');
  assert.equal(b.ws.last('game:state').startedBy, 'them');
  assert.equal(a.ws.last('game:state').state.myTurn, true);

  b.send({ type: 'game:action', action: { kind: 'draw', category: 'easy' } });
  assert.match(b.ws.last('game:error').message, /dran/);
});

test('Verbindungsabbruch informiert die andere Person', () => {
  const lobby = new Lobby();
  const a = person(lobby);
  const b = person(lobby);
  a.send({ type: 'join', profile: anna });
  b.send({ type: 'join', profile: ben });
  a.send({ type: 'swipe', dir: 'right' });
  b.send({ type: 'swipe', dir: 'right' });
  lobby.disconnect(a.client);
  const left = b.ws.last('partner-left');
  assert.equal(left.reason, 'disconnected');
  assert.equal(left.wasMatch, true);
  assert.equal(lobby.onlineCount(), 1);
});
