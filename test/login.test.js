'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { Lobby } = require('../server/lobby');
const { FirebaseTokens } = require('../server/tokens');
const { openAccounts } = require('../server/accounts');
const { createServer } = require('../server');

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;
const profile = { name: 'Kim', age: 30, gender: 'd', seeking: 'all' };
const dev = (n) => `geraet-${String(n).padStart(12, '0')}`;
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });

function makeToken(changes = {}, { header = {}, key = privateKey } = {}) {
  const s = NOW / 1000;
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${part({ alg: 'RS256', kid: 'k1', ...header })}.${part({
    iss: 'https://securetoken.google.com/lily-test', aud: 'lily-test', sub: 'uid', iat: s, auth_time: s, exp: s + 3600,
    firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['g-1'], email: ['kim@example.org'] } },
    ...changes,
  })}`;
  return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
}

function makeTokens(clock = { now: NOW }) {
  const tokens = new FirebaseTokens('lily-test', {
    now: () => clock.now,
    fetchKeys: async () => {
      tokens.fetches = (tokens.fetches || 0) + 1;
      return new Response(JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' }] }), { headers: { 'cache-control': 'public, max-age=100' } });
    },
  });
  return tokens;
}

test('Ausweis: nur echte, frische und für lily ausgestellte gelten', async () => {
  const tokens = makeTokens();
  const s = NOW / 1000;
  assert.deepEqual(await tokens.verify(makeToken()), { provider: 'google', id: 'g-1' });
  const phone = { firebase: { sign_in_provider: 'phone', identities: { phone: ['+436601234567'] } } };
  assert.deepEqual(await tokens.verify(makeToken(phone)), { provider: 'phone', id: '+436601234567' });

  const good = makeToken().split('.');
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(good[1], 'base64url')), firebase: phone.firebase })).toString('base64url');
  const bad = {
    'fremder Schlüssel': makeToken({}, { key: stranger.privateKey }),
    'Inhalt geändert': [good[0], forged, good[2]].join('.'),
    'ohne Unterschrift': [good[0], good[1], ''].join('.'),
    'alg none': makeToken({}, { header: { alg: 'none' } }),
    'unbekannter Schlüssel': makeToken({}, { header: { kid: 'k9' } }),
    'anderes Projekt': makeToken({ aud: 'andere' }),
    'anderer Aussteller': makeToken({ iss: 'https://example.org' }),
    abgelaufen: makeToken({ exp: s - 120 }),
    'ohne Ablauf': makeToken({ exp: undefined }),
    'alte Anmeldung': makeToken({ auth_time: s - 3600 }),
    'aus der Zukunft': makeToken({ iat: s + 600 }),
    'andere Anmeldeart': makeToken({ firebase: { sign_in_provider: 'anonymous', identities: {} } }),
    'Trick mit Objektnamen': makeToken({ firebase: { sign_in_provider: 'constructor', identities: { constructor: ['x'] } } }),
    'ohne Kennung': makeToken({ firebase: { sign_in_provider: 'phone', identities: {} } }),
  };
  for (const [why, token] of Object.entries(bad)) assert.equal(await tokens.verify(token), null, why);
  for (const junk of [null, undefined, {}, '', 'a.b.c', 'bnVsbA.bnVsbA.x', 'x'.repeat(9000)]) assert.equal(await tokens.verify(junk), null);
});

test('Googles Schlüssel werden gemerkt und erst nach Ablauf neu geholt', async () => {
  const clock = { now: NOW };
  const tokens = makeTokens(clock);
  await Promise.all([tokens.verify(makeToken()), tokens.verify(makeToken())]);
  for (let i = 0; i < 5; i++) await tokens.verify(makeToken({}, { header: { kid: `x${i}` } }));
  assert.equal(tokens.fetches, 1, 'erfundene Kennungen lösen keine Abfragen aus');
  clock.now += 101_000;
  assert.ok(await tokens.verify(makeToken()));
  assert.equal(tokens.fetches, 2);
});

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lily-'));
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('Konten überstehen einen Neustart und enthalten nichts Lesbares', (t) => {
  const dir = tempDir();
  const clock = { now: NOW };
  const options = { now: () => clock.now };
  let accounts = openAccounts(dir, options);
  t.after(() => accounts.close());
  const first = accounts.login({ provider: 'phone', id: '+436601234567' }, 'geraet-a');
  const again = accounts.login({ provider: 'phone', id: '+436601234567' }, 'geraet-b');
  assert.equal(first.account, again.account);
  assert.notEqual(first.session, again.session);
  accounts.close();
  accounts = openAccounts(dir, options);
  assert.equal(accounts.resume(first.session, 'geraet-a'), first.account);
  const file = fs.readFileSync(path.join(dir, 'accounts.db'));
  for (const secret of ['6601234567', first.session, again.session]) assert.equal(file.includes(secret), false);

  for (let i = 0; i < 20; i++) accounts.resume(first.session, `g${i}`);
  assert.equal(accounts.devices(first.account).length, 10);
  accounts.logout(first.session);
  assert.equal(accounts.resume(first.session), null);
  assert.equal(accounts.resume(again.session), again.account, 'andere Geräte bleiben angemeldet');
  for (const junk of [null, 5, {}, '', "' OR 1=1"]) assert.equal(accounts.resume(junk), null);

  clock.now += 364 * DAY;
  accounts.resume(again.session);
  clock.now += 364 * DAY;
  accounts.prune();
  assert.ok(accounts.resume(again.session), 'wer lily nutzt, bleibt');
  clock.now += 366 * DAY;
  accounts.prune();
  assert.equal(accounts.resume(again.session), null);
});

test('Kaputte Konten-Datei: lily startet trotzdem, die alte bleibt liegen', (t) => {
  t.mock.method(console, 'error', () => {});
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'accounts.db'), 'kein sqlite '.repeat(100));
  const accounts = openAccounts(dir);
  assert.ok(accounts.login({ provider: 'google', id: 'x' }).session);
  accounts.close();
  assert.ok(fs.existsSync(path.join(dir, 'accounts.db.kaputt')));
});

function setup(t) {
  const accounts = openAccounts(null);
  t.after(() => accounts.close());
  // Statt eines Ausweises schickt der Test einfach die Kennung
  const tokens = { verify: async (id) => { if (id === 'kaputt') throw new Error('Google weg'); return id ? { provider: 'google', id } : null; } };
  const lobby = new Lobby({ skipCooldownMs: 0, login: { accounts, tokens } });
  const person = (n) => {
    const sent = [];
    const client = lobby.connect({ readyState: 1, send: (raw) => sent.push(JSON.parse(raw)) });
    const last = (type) => sent.findLast((m) => m.type === type);
    const send = (msg) => lobby.handle(client, msg);
    return {
      client, sent, send, last,
      identify: (session) => send({ type: 'identify', device: dev(n), session }),
      login: async (id) => { await send({ type: 'login', token: id }); return last('session')?.session; },
      join: () => send({ type: 'join', profile, device: dev(n) }),
    };
  };
  return { lobby, person };
}

test('Ohne Anmeldung keine Suche, mit Anmeldung schon', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { lobby, person } = setup(t);
  const a = person(1);
  assert.equal(a.last('hello').login, true);
  a.identify();
  a.join();
  assert.equal(a.last('error').code, 'login');
  assert.equal(lobby.queue.length, 0);
  await a.login('');
  await a.login('kaputt');
  assert.equal(a.sent.filter((m) => m.type === 'login:failed').length, 2);
  a.join();
  assert.equal(a.last('queued'), undefined);

  const session = await a.login('g-1');
  a.join();
  assert.ok(a.last('queued'));
  lobby.disconnect(a.client);

  const again = person(1);
  again.identify(session);
  again.join();
  assert.ok(again.last('queued'), 'bleibt nach neuem Verbinden angemeldet');
  again.send({ type: 'logout', session });
  assert.equal(lobby.queue.length, 0);
  again.join();
  assert.equal(again.last('error').code, 'login');

  const late = person(1);
  late.identify(session);
  assert.equal(late.last('session').session, null, 'abgemeldete Sitzung gilt nicht mehr');
  for (let i = 0; i < 20; i++) await late.login('');
  assert.equal(await late.login('g-1'), null, 'nicht beliebig oft probieren');
});

test('Eine Sperre gilt für das Konto auf jedem Gerät, auch nach dem Löschen', async (t) => {
  const { lobby, person } = setup(t);
  const bad = person(1);
  bad.identify();
  const session = await bad.login('g-böse');
  bad.join();
  const other = person(2);
  other.identify(session);
  other.join();
  lobby.moderation.ban(bad.client.device, { name: 'Kim' });
  assert.ok(bad.last('banned'));
  assert.ok(other.last('banned'), 'das zweite Gerät fliegt sofort mit raus');

  other.send({ type: 'account:delete' });
  assert.equal(other.last('session').session, null);
  const back = person(3);
  back.identify();
  await back.login('g-böse');
  back.join();
  assert.ok(back.last('banned'));
  assert.equal(back.last('queued'), undefined);
});

test('Konto löschen meldet alle Geräte ab und lässt nichts übrig', async (t) => {
  const { lobby, person } = setup(t);
  const a = person(1);
  const b = person(2);
  a.identify();
  const session = await a.login('g-1');
  const { account } = a.client;
  b.identify(session);
  b.join();
  a.send({ type: 'account:delete' });
  assert.equal(b.last('session').session, null);
  assert.equal(lobby.queue.length, 0);
  assert.deepEqual(lobby.login.accounts.devices(account), []);
  assert.equal(lobby.login.accounts.resume(session), null);
});

test('Google darf nur auf die Seite, wenn die Anmeldung eingeschaltet ist', async (t) => {
  const csp = async (env) => {
    const { server, close } = createServer({ env });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(close);
    return (await fetch(`http://127.0.0.1:${server.address().port}/`)).headers.get('content-security-policy');
  };
  assert.doesNotMatch(await csp({}), /google|gstatic|firebase/);
  const on = await csp({ FIREBASE_PROJECT_ID: 'lily-test' });
  assert.match(on, /script-src 'self' https:\/\/www\.gstatic\.com/);
  assert.match(on, /frame-src https:\/\/lily-test\.firebaseapp\.com/);
  assert.doesNotMatch(on, /script-src[^;]*unsafe/);
});
