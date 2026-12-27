'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const WebSocket = require('ws');
const { createServer } = require('../server');
const { IceServers } = require('../server/ice');

const HOUR = 60 * 60 * 1000;
const TURN = [
  { urls: ['stun:stun.cloudflare.com:3478'] },
  { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'geheim' },
];
const KEYS = { TURN_KEY_ID: 'id', TURN_KEY_API_TOKEN: 'k1token' };
const person = { name: 'Kim', age: 30, gender: 'd', seeking: 'all' };

async function run(t, options) {
  const { server, close } = createServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let closing;
  const stop = () => (closing ??= close());
  t.after(stop);
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    stop,
    async client() {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      const inbox = [];
      const waiting = [];
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw);
        const i = waiting.findIndex((w) => w.type === msg.type);
        if (i === -1) inbox.push(msg);
        else waiting.splice(i, 1)[0].resolve(msg);
      });
      await once(ws, 'open');
      return {
        ws,
        send: (msg) => ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)),
        next(type) {
          const i = inbox.findIndex((m) => m.type === type);
          if (i !== -1) return Promise.resolve(inbox.splice(i, 1)[0]);
          return new Promise((resolve) => { waiting.push({ type, resolve }); });
        },
      };
    },
  };
}

async function pairUp(server) {
  const a = await server.client();
  const b = await server.client();
  a.send({ type: 'join', profile: person });
  await a.next('queued');
  b.send({ type: 'join', profile: person });
  return { a, b, pairedA: await a.next('paired'), pairedB: await b.next('paired') };
}

test('Kaputte Nachrichten beenden den Server nicht', async (t) => {
  t.mock.method(console, 'error', () => {});
  const server = await run(t);
  const { a, b } = await pairUp(server);
  const trap = { toString: null }; // lässt sich nicht in Text umwandeln
  a.send('kein json');
  a.send('null');
  a.send({ type: 'join', profile: { ...person, age: trap } });
  for (const [game, action] of [
    ['questions', { kind: 'draw', category: trap }],
    ['whoami', { kind: 'give', category: trap }],
    ['mill', { kind: 'place', to: trap }],
    ['dice', { kind: 'score', field: trap }],
  ]) {
    a.send({ type: 'game:start', game });
    a.send({ type: 'game:action', action });
    b.send({ type: 'game:action', action });
  }
  a.send({ type: 'ping' });
  b.send({ type: 'ping' });
  await Promise.all([a.next('pong'), b.next('pong')]);
  assert.equal((await fetch(`${server.url}/health`)).status, 200);
});

test('Wer den Server mit Nachrichten flutet, wird getrennt – andere nicht', async (t) => {
  const server = await run(t);
  const flood = await server.client();
  const other = await server.client();
  for (let i = 0; i < 1000; i++) flood.send({ type: 'ping' });
  const [code] = await once(flood.ws, 'close');
  assert.equal(code, 1008);
  other.send({ type: 'ping' });
  await other.next('pong');
});

test('TURN-Zugangsdaten bekommen nur zwei verbundene Personen', async (t) => {
  const ice = new IceServers({ env: { ICE_SERVERS: JSON.stringify(TURN), RELAY_ONLY: '1' } });
  const server = await run(t, { ice });
  const { pairedA, pairedB } = await pairUp(server);
  for (const msg of [pairedA, pairedB]) {
    assert.deepEqual(msg.iceServers, TURN);
    assert.equal(msg.relayOnly, true);
  }
  const alone = await server.client();
  assert.doesNotMatch(JSON.stringify(await alone.next('hello')), /geheim/);
  assert.equal((await fetch(`${server.url}/config`)).status, 404);
});

test('Sicherheits-Header sind gesetzt', async (t) => {
  const server = await run(t);
  const res = await fetch(server.url);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'.*frame-ancestors 'none'/);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('Beim Neustart werden alle sauber getrennt', async (t) => {
  const server = await run(t);
  const { ws } = await server.client();
  const closed = once(ws, 'close');
  await server.stop();
  assert.equal((await closed)[0], 1001);
});

test('Cloudflare-Zugangsdaten: holen, rechtzeitig erneuern, sonst STUN', async () => {
  let now = 0;
  const calls = [];
  const ice = new IceServers({
    env: { ...KEYS, RELAY_ONLY: '1' },
    now: () => now,
    fetch: async (url, options) => {
      calls.push({ url, ...options });
      return { ok: true, json: async () => ({ iceServers: TURN }) };
    },
  });
  assert.equal(ice.config().relayOnly, false, 'ohne TURN muss der direkte Weg offen bleiben');

  await ice.refresh();
  assert.equal(calls[0].url, 'https://rtc.live.cloudflare.com/v1/turn/keys/id/credentials/generate-ice-servers');
  assert.equal(calls[0].headers.Authorization, 'Bearer k1token');
  assert.deepEqual(JSON.parse(calls[0].body), { ttl: 6 * 3600 });
  assert.deepEqual(ice.config(), { iceServers: TURN, relayOnly: true });

  now = 3.9 * HOUR;
  assert.deepEqual(ice.config().iceServers, TURN);
  now = 4.1 * HOUR; // hielte kein langes Gespräch mehr durch
  assert.match(JSON.stringify(ice.config()), /stun:/);
  assert.doesNotMatch(JSON.stringify(ice.config()), /turn:/);
});

test('Fällt Cloudflare aus, startet der Server trotzdem', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const ice = new IceServers({ env: KEYS, fetch: async () => ({ ok: false, status: 401 }) });
  t.after(() => ice.stop());
  await ice.start();
  assert.match(warn.mock.calls[0].arguments[0], /401/);
  assert.doesNotMatch(warn.mock.calls[0].arguments[0], /k1token/);
  assert.equal(ice.config().relayOnly, false);
});
