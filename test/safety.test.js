'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { Lobby } = require('../server/lobby');
const { Moderation, deviceKey } = require('../server/moderation');
const { createServer } = require('../server');

const DAY = 24 * 60 * 60 * 1000;
const profile = { name: 'Kim', age: 30, gender: 'd', seeking: 'all' };
const dev = (n) => `geraet-${String(n).padStart(12, '0')}`;

test.beforeEach((t) => { t.mock.method(console, 'warn', () => {}); });

function person(lobby, n, extra = {}) {
  const sent = [];
  const client = lobby.connect({ readyState: 1, send: (raw) => sent.push(JSON.parse(raw)) });
  return {
    client,
    sent,
    send: (msg) => lobby.handle(client, msg),
    join: (more = {}) => lobby.handle(client, { type: 'join', profile: { ...profile, name: `P${n}`, ...extra }, device: dev(n), ...more }),
    last: (type) => sent.findLast((m) => m.type === type),
  };
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lily-'));
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true })); // erst wenn kein Server mehr läuft
  return dir;
}

test('Blockierte begegnen sich nie wieder – auch nach neuem Verbinden', () => {
  const lobby = new Lobby({ skipCooldownMs: 0 });
  const a = person(lobby, 1);
  const b = person(lobby, 2);
  a.join();
  b.join();
  const { ref, call } = a.last('paired');
  a.send({ type: 'block', call });
  assert.equal(a.last('blocked').name, 'P2');
  assert.equal(b.last('partner-left').reason, 'skipped', 'die andere Person erfährt nichts vom Blockieren');
  assert.equal(lobby.moderation.entries.length, 0, 'Blockieren ist keine Meldung');

  lobby.disconnect(a.client);
  lobby.disconnect(b.client);
  const a2 = person(lobby, 1);
  const b2 = person(lobby, 2);
  b2.join();
  a2.join({ blocked: [ref] });
  assert.equal(a2.last('paired'), undefined);
  const c = person(lobby, 3);
  c.join();
  assert.ok(c.last('paired'), 'mit anderen geht es weiter');
});

test('Kürzel sind für jeden anders und verraten die Geräte-Kennung nicht', () => {
  const lobby = new Lobby({ skipCooldownMs: 0 });
  const [a, b, c] = [1, 2, 3].map((n) => person(lobby, n));
  a.join();
  b.join();
  const first = a.last('paired').ref;
  a.send({ type: 'leave' });
  c.join();
  b.join();
  assert.equal(c.last('paired').partner.name, 'P2');
  assert.notEqual(first, c.last('paired').ref);
  for (const p of [a, b, c]) {
    assert.doesNotMatch(JSON.stringify(p.sent), /geraet-/);
    assert.equal(JSON.stringify(p.sent).includes(deviceKey(dev(2))), false);
  }
});

test('Melden geht im Gespräch und noch nach dem Auflegen', () => {
  const lobby = new Lobby();
  const a = person(lobby, 1);
  const b = person(lobby, 2, { prompts: [{ title: 'Über mich', text: 'Text' }] });
  a.join();
  b.join();
  const { call } = a.last('paired');
  b.send({ type: 'leave' });
  a.send({ type: 'report', reason: 'Beleidigend', note: 'hat geschimpft', call });
  const [entry] = lobby.moderation.entries;
  assert.equal(entry.reason, 'Beleidigend');
  assert.equal(entry.note, 'hat geschimpft');
  assert.deepEqual(entry.against, { device: deviceKey(dev(2)), name: 'P2', age: 30, prompts: [{ title: 'Über mich', text: 'Text' }] });
  assert.equal(entry.from, deviceKey(dev(1)));

  a.send({ type: 'report', reason: 'x', call: 'gibt-es-nicht' });
  for (let i = 0; i < 5; i++) a.send({ type: 'report', reason: 'x', call });
  a.send({ type: 'report', reason: 'x', call: { toString: null } });
  a.send({ type: 'block', call: null });
  assert.equal(lobby.moderation.entries.length, 1, 'dasselbe Gespräch zählt nur einmal');
});

test('Drei verschiedene Geräte melden: für einen Tag gesperrt, Gespräch endet', () => {
  let now = 1_000_000;
  const moderation = new Moderation({ now: () => now });
  const lobby = new Lobby({ skipCooldownMs: 0, moderation });
  const bad = person(lobby, 99);
  for (const n of [1, 1, 2]) { // zweimal dasselbe Gerät zählt nur einmal
    const p = person(lobby, n);
    p.join();
    bad.join();
    p.send({ type: 'report', reason: 'Unangemessen' });
    p.send({ type: 'leave' });
    bad.send({ type: 'leave' });
    lobby.disconnect(p.client);
  }
  assert.equal(bad.last('banned'), undefined);
  const third = person(lobby, 3);
  third.join();
  bad.join();
  third.send({ type: 'report', reason: 'Unangemessen' });
  assert.equal(bad.last('banned').until, now + DAY);
  assert.equal(bad.client.room, null);

  const again = person(lobby, 99);
  again.join();
  assert.ok(again.last('banned'), 'neu verbinden hilft nicht');
  assert.equal(again.last('queued'), undefined);
  now += DAY + 1;
  again.join();
  assert.ok(again.last('paired') || again.last('queued'));
});

test('Meldungen und Sperren überstehen einen Neustart und werden nach 180 Tagen gelöscht', (t) => {
  const dir = tempDir(t);
  let now = 1_000_000;
  const first = new Moderation({ dir, now: () => now });
  first.report({ from: 'a', fromName: 'A', against: { device: 'x', name: 'X', age: 20, prompts: [] }, reason: 'Sonstiges', note: '' });
  first.ban('x', { name: 'X' });
  first.ban('y', { name: 'Y', ms: DAY });

  const second = new Moderation({ dir, now: () => now });
  assert.equal(second.entries.length, 1);
  assert.ok(second.isBanned('x'));
  now += 181 * DAY;
  second.feedback({ from: null, text: 'neu' });
  const third = new Moderation({ dir, now: () => now });
  assert.deepEqual(third.entries.map((e) => e.kind), ['feedback']);
  assert.ok(third.isBanned('x'), 'dauerhaft bleibt dauerhaft');
  assert.equal(third.bans.has('y'), false);
});

test('Rückmeldungen kommen an, aber nicht beliebig viele', () => {
  const lobby = new Lobby();
  const a = person(lobby, 1);
  for (let i = 0; i < 9; i++) a.send({ type: 'feedback', text: ` Ton ${i}\nweg ` });
  a.send({ type: 'feedback', text: { toString: null } });
  assert.equal(lobby.moderation.entries.length, 5);
  assert.equal(lobby.moderation.entries[0].text, 'Ton 0\nweg');
  assert.ok(a.last('feedback:ok'));
});

async function web(t, env) {
  const { server, close } = createServer({ env });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(close);
  return `http://127.0.0.1:${server.address().port}`;
}

test('Rechtsseiten zeigen die Angaben des Betreibers, sicher maskiert', async (t) => {
  const url = await web(t, { OPERATOR_NAME: 'Erika <b>Muster', OPERATOR_ADDRESS: 'Weg 1|12345 Ort', CONTACT_EMAIL: 'hallo@example.org' });
  for (const page of ['datenschutz', 'regeln', 'kinderschutz', 'impressum']) {
    const res = await fetch(`${url}/${page}`);
    const html = await res.text();
    assert.equal(res.status, 200, page);
    assert.match(html, /hallo@example\.org/, page);
    assert.doesNotMatch(html, /\{\{|undefined|<b>Muster|noch nicht eingetragen/, page);
  }
  assert.match(await (await fetch(`${url}/impressum`)).text(), /Erika &lt;b&gt;Muster<\/b><br>Weg 1<br>12345 Ort/);
  assert.match(await (await fetch(`${await web(t, {})}/impressum`)).text(), /noch nicht eingetragen/);
});

test('Meldungen sieht und bearbeitet nur, wer das Passwort kennt', async (t) => {
  const dir = tempDir(t);
  const seed = new Moderation({ dir });
  const device = deviceKey(dev(7));
  seed.report({ from: 'a', fromName: 'A', against: { device, name: '<script>x', age: 20, prompts: [] }, reason: 'Sonstiges', note: 'Notiz' });

  assert.equal((await fetch(`${await web(t, { ADMIN_PASSWORD: 'kurz' })}/moderation`)).status, 404, 'zu kurzes Passwort: Seite aus');

  const password = 'ein-langes-testpasswort';
  const url = await web(t, { DATA_DIR: dir, ADMIN_PASSWORD: password });
  const auth = (pw) => ({ Authorization: `Basic ${Buffer.from(`admin:${pw}`).toString('base64')}` });
  assert.equal((await fetch(`${url}/moderation`)).status, 401);
  assert.equal((await fetch(`${url}/moderation`, { headers: auth('falsch-falsch') })).status, 401);

  const html = await (await fetch(`${url}/moderation`, { headers: auth(password) })).text();
  assert.match(html, /Notiz/);
  assert.doesNotMatch(html, /<script>/);
  const token = html.match(/name="token" value="(\w+)"/)[1];
  const post = (body, pw = password) => fetch(`${url}/moderation/ban`, {
    method: 'POST', redirect: 'manual', headers: auth(pw), body: new URLSearchParams(body),
  });
  const ban = { device, name: 'X', days: '7', id: seed.entries[0].id };
  assert.equal((await post(ban)).status, 403, 'ohne Formular-Kennung');
  assert.equal((await post({ ...ban, token }, 'falsch-falsch')).status, 401);
  assert.equal(new Moderation({ dir }).isBanned(device), null);
  assert.equal((await post({ ...ban, token })).status, 303);
  const saved = new Moderation({ dir });
  assert.ok(saved.isBanned(device));
  assert.equal(saved.entries[0].open, false);
});
