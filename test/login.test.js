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
const { MailCodes } = require('../server/mailcodes');
const { openReview } = require('../server/review');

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
  const tokens = { verify: async (id) => { if (id === 'kaputt') throw new Error('Google weg'); return id ? { provider: id.startsWith('g-') ? 'google' : 'phone', id } : null; } };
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

  const session = await a.login('+431');
  a.join();
  assert.equal(a.last('error').code, 'identity', 'ein altes Konto nur mit Nummer muss Google nachholen');
  assert.equal(lobby.queue.length, 0);
  const { account } = a.client;
  await a.send({ type: 'account:change', token: 'g-1' });
  assert.equal(a.client.account, account, 'und bleibt dabei dasselbe Konto');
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
  assert.equal(await late.login('+431'), null, 'nicht beliebig oft probieren');
});

test('Eine Sperre gilt für das Konto auf jedem Gerät, auch nach dem Löschen', async (t) => {
  const { lobby, person } = setup(t);
  const bad = person(1);
  bad.identify();
  const session = await bad.login('+436');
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
  await back.login('+436');
  back.join();
  assert.ok(back.last('banned'));
  assert.equal(back.last('queued'), undefined);
});

test('Konto löschen meldet alle Geräte ab und lässt nichts übrig', async (t) => {
  const { lobby, person } = setup(t);
  const a = person(1);
  const b = person(2);
  a.identify();
  const session = await a.login('+431');
  const { account } = a.client;
  b.identify(session);
  b.join();
  a.send({ type: 'account:delete' });
  assert.equal(b.last('session').session, null);
  assert.equal(lobby.queue.length, 0);
  assert.deepEqual(lobby.login.accounts.devices(account), []);
  assert.equal(lobby.login.accounts.resume(session), null);
});

test('Mit Google geht es erst weiter, wenn die Nummer bestätigt ist', async (t) => {
  const { lobby, person } = setup(t);
  const { accounts } = lobby.login;
  const a = person(1);
  a.identify();
  await a.send({ type: 'login:phone', token: '+431' });
  assert.equal(a.last('phone:ok'), undefined, 'ohne Anmeldung gibt es nichts zu bestätigen');
  const session = await a.login('g-1');
  assert.equal(a.last('session').phone, false);
  a.join();
  assert.equal(a.last('error').code, 'phone');
  assert.equal(lobby.queue.length, 0);
  await a.send({ type: 'login:phone', token: 'g-2' });
  assert.equal(a.last('phone:ok'), undefined, 'ein zweites Google-Konto ist keine Nummer');

  await a.send({ type: 'login:phone', token: '+431' });
  assert.ok(a.last('phone:ok'));
  a.join();
  assert.ok(a.last('queued'));

  const b = person(2);
  b.identify(session);
  b.join();
  assert.equal(b.last('error'), undefined, 'gilt auf jedem Gerät');
  const c = person(3);
  await c.login('+431');
  assert.equal(c.last('session').phone, true);
  assert.equal(c.client.account, a.client.account, 'Nummer und Google führen ins selbe Konto');
  assert.equal(accounts.linkPhone(a.client.account, '+439'), a.client.account);
  await c.login('+439');
  assert.notEqual(c.client.account, a.client.account, 'eine zweite Nummer kommt nicht dazu');
});

test('Hat die Nummer schon ein Konto, zieht Google samt Geräten und Sperre dorthin um', async (t) => {
  const { lobby, person } = setup(t);
  const { accounts } = lobby.login;
  const old = person(1);
  old.identify();
  await old.login('+431');
  const { account } = old.client;
  const a = person(2);
  a.identify();
  const session = await a.login('g-1');
  const twin = person(3);
  twin.identify(session);
  await a.send({ type: 'login:phone', token: '+431' });
  assert.equal(a.client.account, account);
  assert.equal(twin.client.account, account);
  assert.equal(accounts.resume(session), account);
  assert.equal(accounts.devices(account).length, 3);
  const back = person(4);
  await back.login('g-1');
  assert.equal(back.client.account, account);
  assert.equal(back.last('session').phone, true);

  const bad = person(5);
  bad.identify();
  await bad.login('g-böse');
  lobby.moderation.ban(bad.client.device, { name: 'Kim' });
  await bad.send({ type: 'login:phone', token: '+431' });
  old.join();
  assert.ok(old.last('banned'), 'eine Sperre lässt sich mit einer anderen Nummer nicht abstreifen');
});

test('Löschen trennt Google und Nummer, das Gratis-Limit bleibt auf beiden Wegen', () => {
  const accounts = openAccounts(null);
  const google = { provider: 'google', id: 'g-1' };
  const phone = { provider: 'phone', id: '+431' };
  const { account } = accounts.login(google);
  accounts.linkPhone(account, phone.id);
  for (let i = 0; i < 7; i++) accounts.countSwipe(account);
  accounts.remove(account);
  const byPhone = accounts.login(phone).account;
  assert.notEqual(byPhone, account);
  assert.equal(accounts.swipes(byPhone), 7);
  const again = accounts.login(google).account;
  assert.equal(accounts.hasPhone(again), false, 'nach dem Löschen muss man die Nummer neu bestätigen');
  assert.equal(accounts.linkPhone(again, phone.id), byPhone);
  assert.equal(accounts.swipes(byPhone), 7);
  accounts.close();
});

test('Im Profil: Nummer und Google-Konto ändern, das alte führt nicht mehr ins Konto', async (t) => {
  const { lobby, person } = setup(t);
  const a = person(1);
  a.identify();
  const session = await a.login('+431');
  const { account } = a.client;
  assert.equal(a.last('ways').google, null);
  const first = a.last('ways').phone;
  const b = person(2);
  b.identify(session);
  for (let i = 0; i < 5; i++) lobby.login.accounts.countSwipe(account);

  await a.send({ type: 'account:change', token: '+432' });
  assert.ok(a.last('account:changed'));
  assert.notEqual(b.last('ways').phone, first, 'auch das andere Gerät erfährt es');
  await a.send({ type: 'account:change', token: 'g-1' });
  await a.send({ type: 'account:change', token: 'g-2' });
  assert.ok(a.last('ways').google);

  const login = async (id) => { const p = person(9); await p.login(id); return p; };
  for (const id of ['+432', 'g-2']) assert.equal((await login(id)).client.account, account, id);
  const old = await login('+431');
  assert.notEqual(old.client.account, account, 'die alte Nummer fängt neu an');
  assert.equal(old.last('session').phone, true);
  assert.equal(lobby.login.accounts.swipes(old.client.account), 5, 'aber am selben Tag nicht mit neuen Gratis-Swipes');
  assert.equal((await login('+431')).client.account, old.client.account);
  const oldGoogle = await login('g-1');
  assert.notEqual(oldGoogle.client.account, account);
  assert.equal(oldGoogle.last('session').phone, false);

  await a.send({ type: 'account:change', token: '+431' });
  assert.equal(a.last('login:failed').reason, 'taken', 'gehört jetzt jemand anderem');
  assert.equal((await login('+432')).client.account, account);
  old.send({ type: 'account:delete' });
  await a.send({ type: 'account:change', token: '+431' });
  assert.equal(a.last('ways').phone, first, 'zurück zur ersten Nummer geht auch');
  assert.equal((await login('+431')).client.account, account);
  assert.notEqual((await login('+432')).client.account, account);

  await a.send({ type: 'account:change', token: 'g-1' });
  assert.equal(oldGoogle.client.account, account, 'eine Google-Anmeldung ohne Nummer geht darin auf');
  assert.equal(lobby.login.accounts.resume(session), account);
});

test('Ändern geht nur angemeldet, mit Nummer und ohne Sperre', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { lobby, person } = setup(t);
  const a = person(1);
  a.identify();
  const refused = async (token) => {
    const n = a.sent.length;
    await a.send({ type: 'account:change', token });
    assert.deepEqual(a.sent.slice(n), [{ type: 'login:failed' }]);
  };
  await refused('+431');
  await a.login('g-1');
  await refused('g-2');
  await a.send({ type: 'login:phone', token: '+431' });
  await refused('');
  await refused('kaputt');
  lobby.moderation.ban(a.client.device, { name: 'Kim' });
  await refused('+432');
});

test('Code per E-Mail: gilt einmal, kurz und nicht für beliebig viele Versuche', async () => {
  const clock = { now: NOW };
  const mails = [];
  const codes = new MailCodes({ send: async (m) => mails.push(m) }, { now: () => clock.now });
  const lastCode = () => />(\d{6})</.exec(mails.at(-1).html)[1];
  for (const junk of [null, 5, {}, '', 'kim', 'kim@x', 'a@b.de, c@d.de', `${'x'.repeat(120)}@b.de`]) assert.deepEqual(await codes.send(junk), { reason: 'email' });
  const { id } = await codes.send('  Kim@Example.org ');
  assert.equal(mails[0].to, 'kim@example.org');
  assert.equal(mails[0].subject.includes(lastCode()), false);
  const wrong = lastCode() === '000000' ? '000001' : '000000';
  assert.deepEqual(codes.check(id, wrong), { reason: 'code' });
  assert.deepEqual(codes.check('andere', lastCode()), { reason: 'expired' });
  assert.deepEqual(codes.check(id, lastCode()), { provider: 'email', id: 'kim@example.org' });
  assert.deepEqual(codes.check(id, lastCode()), { reason: 'expired' }, 'nur einmal');

  const second = await codes.send('kim@example.org');
  for (let i = 0; i < 5; i++) assert.equal(codes.check(second.id, wrong === lastCode() ? '111111' : wrong).reason, 'code');
  assert.equal(codes.check(second.id, lastCode()).reason, 'expired', 'nach 5 Versuchen ist Schluss');
  const third = await codes.send('kim@example.org');
  clock.now += 10 * 60 * 1000;
  assert.equal(codes.check(third.id, lastCode()).reason, 'expired');
  await codes.send('kim@example.org');
  assert.deepEqual(await codes.send('KIM@example.org'), { reason: 'too-many' });
  for (let i = 0; i < 300; i++) await codes.send(`p${i}@example.org`);
  assert.equal(mails.length, 200, 'der Rest des Tages bleibt für Verträge');
  clock.now += DAY;
  assert.ok((await codes.send('kim@example.org')).id);
});

test('Google, Apple oder E-Mail: mit derselben Nummer ist es dasselbe Konto', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { lobby, person } = setup(t);
  const mails = [];
  const mail = { send: async (m) => { if (mail.down) throw new Error('weg'); mails.push(m); } };
  const a = person(1);
  assert.deepEqual(a.last('hello').ways, { google: true, apple: false, email: false });
  a.identify();
  await a.send({ type: 'email:send', email: 'kim@example.org' });
  assert.ok(a.last('login:failed'), 'ohne Einrichtung gibt es keinen Code');

  lobby.login.codes = new MailCodes(mail);
  lobby.login.tokens.verify = async (id) => ({ provider: { g: 'google', a: 'apple', '+': 'phone' }[id[0]], id });
  assert.equal(person(9).last('hello').ways.email, true);
  const proof = async (p, email) => {
    await p.send({ type: 'email:send', email });
    return { mail: p.last('email:sent').mail, code: />(\d{6})</.exec(mails.at(-1).html)[1] };
  };
  const first = await proof(a, 'kim@example.org');
  await a.send({ type: 'login', ...first, code: 'x' });
  assert.equal(a.last('login:failed').reason, 'code');
  assert.equal(a.client.account, null);
  await a.send({ type: 'login', ...first });
  assert.equal(a.last('session').phone, false);
  a.join();
  assert.equal(a.last('error').code, 'phone');
  await a.send({ type: 'login:phone', ...await proof(a, 'zwei@example.org') });
  assert.equal(a.last('phone:ok'), undefined, 'eine E-Mail-Adresse ist keine Nummer');
  await a.send({ type: 'login:phone', token: '+431' });
  a.join();
  assert.ok(a.last('queued'));
  const { account } = a.client;

  const b = person(2);
  await b.login('apple-1');
  assert.notEqual(b.client.account, account);
  await b.send({ type: 'login:phone', token: '+431' });
  assert.equal(b.client.account, account);
  const both = b.last('ways');
  assert.ok(both.apple && both.email && !both.google);

  await b.send({ type: 'account:change', token: 'g-1' });
  const now = b.last('ways');
  assert.ok(now.google && now.phone && !now.apple && !now.email, 'nach dem Ändern gilt nur noch die neue Anmeldung');
  const c = person(3);
  await c.send({ type: 'login', ...await proof(c, 'kim@example.org') });
  assert.notEqual(c.client.account, account);
  assert.equal(c.last('session').phone, false);
  mail.down = true;
  const n = c.sent.length;
  await c.send({ type: 'email:send', email: 'neu@example.org' });
  assert.deepEqual(c.sent.slice(n), [{ type: 'login:failed' }]);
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

test('Zugang für Prüfer: nur mit Passwort von Render, lang genug und nicht endlos zu raten', () => {
  assert.equal(openReview({}), null);
  assert.equal(openReview({ REVIEW_PASSWORD_1: 'zu-kurz' }), null);
  const clock = { now: NOW };
  const review = openReview({ REVIEW_PASSWORD_1: 'erstes-passwort' }, { now: () => clock.now });
  assert.equal(review.check(' Reviewer1 ', 'erstes-passwort ').id, 'pruefer:reviewer1');
  for (const [name, password] of [['reviewer1', 'falsch'], ['reviewer1', ''], ['reviewer2', ''], ['reviewer2', 'erstes-passwort'], ['constructor', 'x'], [null, null], [{}, {}]]) {
    assert.deepEqual(review.check(name, password), { reason: 'review' });
  }
  for (let i = 0; i < 100; i++) review.check('reviewer1', `falsch${i}`);
  assert.deepEqual(review.check('reviewer1', 'erstes-passwort'), { reason: 'wait' });
  clock.now += 11 * 60 * 1000;
  assert.ok(review.check('reviewer1', 'erstes-passwort').id);
});

test('Prüfer kommen ohne Google und SMS hinein, aber nur über die Anmeldung', async (t) => {
  const accounts = openAccounts(null);
  t.after(() => accounts.close());
  const review = openReview({ REVIEW_PASSWORD_1: 'erstes-passwort', REVIEW_PASSWORD_2: 'zweites-passwort' });
  const lobby = new Lobby({ login: { accounts, tokens: makeTokens(), review } });
  const join = (n) => {
    const got = [];
    const client = lobby.connect({ readyState: 1, OPEN: 1, send: (raw) => got.push(JSON.parse(raw)), close() {} });
    client.device = dev(n);
    return { client, last: (type) => got.filter((m) => m.type === type).at(-1) };
  };
  const [a, b] = [join(1), join(2)];
  assert.equal(a.last('hello').ways.review, true);
  await lobby.signIn(a.client, { review: 'reviewer1', password: 'falsch' });
  assert.equal(a.last('login:failed').reason, 'review');
  assert.equal(a.client.account, null);
  await lobby.signIn(a.client, { review: 'reviewer1', password: 'erstes-passwort' });
  await lobby.signIn(b.client, { review: 'reviewer2', password: 'zweites-passwort' });
  assert.equal(a.last('session').phone, true);
  assert.ok(a.last('ways').phone && a.last('ways').email);
  assert.notEqual(a.client.account, b.client.account);

  // Ein anderes Konto lässt sich damit weder bestätigen noch übernehmen.
  const c = join(3);
  await lobby.signIn(c.client, { token: 'quatsch', review: undefined });
  assert.equal(c.client.account, null);
  const before = a.client.account;
  await lobby.changeWay(a.client, { review: 'reviewer2', password: 'zweites-passwort' });
  assert.equal(a.last('account:changed'), undefined);
  assert.equal(a.client.account, before);

  // Löscht ein Prüfer sein Konto, kommt er trotzdem wieder hinein.
  accounts.remove(before);
  const d = join(4);
  await lobby.signIn(d.client, { review: 'reviewer1', password: 'erstes-passwort' });
  assert.equal(d.last('session').phone, true);

  // Ohne Passwörter gibt es den Zugang nicht.
  lobby.login.review = null;
  const e = join(5);
  assert.equal('review' in e.last('hello').ways, false);
  await lobby.signIn(e.client, { review: 'reviewer1', password: 'erstes-passwort' });
  assert.equal(e.client.account, null);
});
