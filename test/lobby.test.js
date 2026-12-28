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
  assert.deepEqual(validateProfile({ ...anna, name: '  Anna\n ' }), { ...anna, place: null, range: 0, prompts: [] });
});

test('Prompts werden gesäubert, begrenzt und Unvollständige weggelassen', () => {
  const prompts = (list) => validateProfile({ ...anna, prompts: list }).prompts;
  assert.deepEqual(prompts([
    { title: ' Das  mag ich ', text: ' Konzerte \r\n\n  Pizza\t& Pasta ' },
    { title: 'Über mich', text: '   ' },
    { title: '', text: 'ohne Titel' },
    null,
    { title: 5, text: {} },
  ]), [{ title: 'Das mag ich', text: 'Konzerte\nPizza & Pasta' }]);

  const many = prompts(Array.from({ length: 20 }, () => ({ title: 't'.repeat(99), text: 'x'.repeat(999) })));
  assert.equal(many.length, 6);
  assert.equal(many[0].title.length, 40);
  assert.equal(many[0].text.length, 300);

  assert.deepEqual(prompts('kein Array'), []);
});

test('Prompts sieht nur die verbundene Person, Vorlieben bleiben geheim', () => {
  const lobby = new Lobby();
  const a = person(lobby);
  const b = person(lobby);
  const c = person(lobby);
  const about = [{ title: 'Über mich', text: 'Ich lache viel.' }];
  a.send({ type: 'join', profile: { ...anna, prompts: about } });
  c.send({ type: 'join', profile: dana });
  b.send({ type: 'join', profile: ben });
  assert.deepEqual(b.ws.last('paired').partner, { name: 'Anna', age: 25, prompts: about });
  assert.deepEqual(a.ws.last('paired').partner, { name: 'Ben', age: 27, prompts: [] });
  assert.equal(JSON.stringify(c.ws.sent).includes('Ich lache viel'), false);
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
  assert.deepEqual(pa.partner, { name: 'Ben', age: 27, prompts: [] });
  assert.deepEqual(pb.partner, { name: 'Anna', age: 25, prompts: [] });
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

  b.send({ type: 'game:start', game: 'questions' });
  assert.equal(b.ws.last('game:state').state.myTurn, true, 'wer startet, fragt zuerst');
  assert.equal(a.ws.last('game:state').state.myTurn, false);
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

test('Auf „ping“ antwortet der Server, damit die App tote Leitungen erkennt', () => {
  const lobby = new Lobby();
  const p = person(lobby, anna);
  p.send({ type: 'ping' });
  assert.ok(p.ws.last('pong'));
});
