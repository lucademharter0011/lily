'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { WebSocket } = require('ws');
const { Lobby } = require('../server/lobby');
const { Gifs } = require('../server/gifs');
const { cleanAudio, cleanGif } = require('../server/media');
const { createServer } = require('../server');

const dev = (n) => `geraet-${String(n).padStart(12, '0')}`;
const data = 'QUJD'.repeat(50);
const clip = { mime: 'audio/webm', secs: 7, data };
const CLIP = 'aufnahme-0001';
const gif = { url: 'https://static.klipy.com/a/b.webp', w: 220, h: 160 };

function person(lobby, n) {
  const sent = [];
  const client = lobby.connect({ readyState: 1, send: (raw) => sent.push(JSON.parse(raw)) });
  const send = (msg) => lobby.handle(client, msg);
  return {
    client,
    sent,
    send,
    join: (prompts = []) => send({ type: 'join', profile: { name: `P${n}`, age: 30, gender: 'd', seeking: 'all', prompts }, device: dev(n) }),
    all: (type) => sent.filter((m) => m.type === type),
    last: (type) => sent.findLast((m) => m.type === type),
  };
}

function kept(lobby) {
  const [a, b] = [person(lobby, 1), person(lobby, 2)];
  a.join();
  b.join();
  a.send({ type: 'swipe', dir: 'right' });
  b.send({ type: 'swipe', dir: 'right' });
  const { call } = a.last('paired');
  a.send({ type: 'keep', call });
  b.send({ type: 'chat:join', chat: call });
  return { a, b, call };
}

test('Aufnahmen: nur echte Tonformate in erlaubter Größe', () => {
  assert.deepEqual(cleanAudio({ ...clip, fremd: 1 }), clip);
  for (const bad of [null, 'x', { ...clip, mime: 'text/html' }, { ...clip, data: '<b>' }, { ...clip, data: 'A'.repeat(700_001) }, { ...clip, secs: 0 }, { ...clip, secs: 61 }, { ...clip, secs: 'x' }]) {
    assert.equal(cleanAudio(bad), null);
  }
});

test('GIFs: nur eingebaute und Bilder von KLIPY', () => {
  assert.deepEqual(cleanGif({ ...gif, extra: 1 }), gif);
  assert.deepEqual(cleanGif({ b: 'herz' }), { b: 'herz' });
  for (const url of ['http://static.klipy.com/a.gif', 'https://boese.example/a.gif', 'https://klipy.com.boese.example/a.gif', 'https://boeseklipy.com/a.gif', 'https://x@static.klipy.com/a.gif', 'https://static.klipy.com/a.svg', 'javascript:alert(1)']) {
    assert.equal(cleanGif({ ...gif, url }), null, url);
  }
  assert.equal(cleanGif({ ...gif, w: '1" onload="x' }), null);
  assert.equal(cleanGif({ b: '<img>' }), null);
});

test('Prompt mit Aufnahme: Die andere Person lädt sie erst beim Antippen', () => {
  const lobby = new Lobby();
  const [a, b] = [person(lobby, 1), person(lobby, 2)];
  a.send({ type: 'clip:put', id: CLIP, ...clip });
  a.join([{ title: 'Über mich', text: '', audio: { id: CLIP } }, { title: 'Leer', text: '', audio: { id: 'gibt-es-nicht' } }]);
  b.join();
  assert.deepEqual(b.last('paired').partner.prompts, [{ title: 'Über mich', text: '', audio: { id: CLIP, secs: 7 } }]);
  assert.ok(!JSON.stringify(b.last('paired')).includes(data));
  b.send({ type: 'clip:get', id: CLIP });
  assert.deepEqual(b.last('clip'), { type: 'clip', id: CLIP, clip });
  b.send({ type: 'swipe', dir: 'left' });
  const n = b.all('clip').length;
  b.send({ type: 'clip:get', id: CLIP });
  assert.equal(b.all('clip').length, n, 'nach dem Gespräch nicht mehr');
});

test('Nicht mehr benutzte Aufnahmen vergisst der Server beim nächsten Beitreten', () => {
  const lobby = new Lobby();
  const a = person(lobby, 1);
  a.send({ type: 'clip:put', id: CLIP, ...clip });
  a.join([{ title: 'T', audio: { id: CLIP } }]);
  assert.equal(a.client.clips.size, 1);
  a.join([{ title: 'T', text: 'nur Text' }]);
  assert.equal(a.client.clips.size, 0);
  for (let i = 0; i < 30; i++) a.send({ type: 'clip:put', id: `aufnahme-${1000 + i}`, ...clip });
  assert.equal(a.client.clips.size, 12);
});

test('In einer Meldung steht, dass es eine Aufnahme gab, aber nicht die Aufnahme', () => {
  const lobby = new Lobby();
  const [a, b] = [person(lobby, 1), person(lobby, 2)];
  a.send({ type: 'clip:put', id: CLIP, ...clip });
  a.join([{ title: 'T', text: 'Hallo', audio: { id: CLIP } }]);
  b.join();
  b.send({ type: 'report', reason: 'Beleidigend' });
  assert.deepEqual(lobby.moderation.entries[0].against.prompts, [{ title: 'T', text: 'Hallo\n[Aufnahme, 7 s]' }]);
});

test('Sprachnachricht und GIF kommen im gespeicherten Chat an, auch später', () => {
  const lobby = new Lobby();
  const { a, b, call } = kept(lobby);
  a.send({ type: 'chat:send', chat: call, id: 'nachricht-1', audio: clip });
  assert.deepEqual(b.last('chat:msg').audio, clip);
  assert.ok(lobby.contacts.audioSize() > 0);
  b.send({ type: 'chat:got', chat: call, id: 'nachricht-1' });
  assert.equal(lobby.contacts.audioSize(), 0, 'nach der Zustellung weg');
  lobby.disconnect(b.client);
  a.send({ type: 'chat:send', chat: call, id: 'nachricht-2', gif });
  a.send({ type: 'chat:send', chat: call, id: 'nachricht-3', gif: { ...gif, url: 'https://boese.example/a.gif' } });
  const again = person(lobby, 2);
  again.send({ type: 'identify', device: dev(2), chats: [call] });
  assert.deepEqual(again.all('chat:msg').map((m) => m.gif), [gif]);
});

test('Höchstens 20 wartende Sprachnachrichten, Text geht weiter', () => {
  const lobby = new Lobby();
  const { a, b, call } = kept(lobby);
  lobby.disconnect(b.client);
  for (let i = 0; i < 25; i++) a.send({ type: 'chat:send', chat: call, id: `nachricht-${100 + i}`, audio: clip });
  a.send({ type: 'chat:send', chat: call, id: 'nachricht-text', text: 'Hi' });
  const { queue } = lobby.contacts.contacts.get(call);
  assert.equal(queue.length, 21);
});

test('Im Gespräch gehen GIFs, aber keine Sprachnachrichten', () => {
  const lobby = new Lobby();
  const [a, b] = [person(lobby, 1), person(lobby, 2)];
  a.join();
  b.join();
  a.send({ type: 'chat', gif: { b: 'herz' } });
  a.send({ type: 'chat', audio: clip });
  assert.deepEqual(b.all('chat'), [{ type: 'chat', text: 'GIF', gif: { b: 'herz' } }]);
});

test('GIF-Suche: ohne Schlüssel aus, mit Schlüssel gefiltert und zwischengespeichert', async () => {
  const off = new Lobby();
  const x = person(off, 1);
  await off.searchGifs(x.client, 'hallo');
  assert.deepEqual(x.last('gif:results'), { type: 'gif:results', kind: 'gifs', q: 'hallo', enabled: false, items: [] });

  const urls = [];
  const fetch = async (url) => {
    urls.push(url);
    return {
      ok: true,
      json: async () => ({ result: true, data: { data: [
        { type: 'gif', file: { sm: { webp: { url: gif.url, width: 220, height: 160 } } } },
        { type: 'ad', content: '<script>' },
        { type: 'gif', file: { sm: { gif: { url: 'https://boese.example/a.gif', width: 1, height: 1 } } } },
      ] } }),
    };
  };
  const lobby = new Lobby({ gifs: new Gifs({ key: 'geheim', fetch }) });
  const p = person(lobby, 1);
  await lobby.searchGifs(p.client, 'Hallo');
  await lobby.searchGifs(p.client, 'hallo');
  assert.deepEqual(p.last('gif:results').items, [gif]);
  assert.equal(urls.length, 1);
  assert.match(urls[0], /\/gifs\/search\?.*content_filter=high.*q=hallo/);
  assert.ok(!JSON.stringify(p.sent).includes('geheim'));
});

test('GIF-Suche: Ausfall und zu viele Suchen geben eine leere Antwort', async () => {
  const lobby = new Lobby({ gifs: new Gifs({ key: 'k', fetch: async () => { throw new Error('weg'); } }) });
  const p = person(lobby, 1);
  await lobby.searchGifs(p.client, 'x');
  assert.equal(p.last('gif:results').items, null);
  let calls = 0;
  lobby.gifs = { enabled: true, search: async () => { calls++; return []; } };
  for (let i = 0; i < 60; i++) await lobby.searchGifs(p.client, `s${i}`);
  assert.equal(calls, 39);
});

test('Eine volle Aufnahme passt durch die echte Verbindung', async () => {
  const { server, close } = createServer({ ice: { config: () => ({}), stop() {} } });
  await new Promise((r) => { server.listen(0, r); });
  const open = async (n) => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws`);
    const got = [];
    const waiting = [];
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      got.push(m);
      for (const w of [...waiting]) if (w.type === m.type) w.resolve(m);
    });
    await new Promise((r) => { ws.on('open', r); });
    return {
      ws,
      send: (m) => ws.send(JSON.stringify(m)),
      wait: (type) => got.find((m) => m.type === type) || new Promise((resolve) => { waiting.push({ type, resolve }); }),
      join: (prompts) => ws.send(JSON.stringify({ type: 'join', device: dev(n), profile: { name: `P${n}`, age: 30, gender: 'd', seeking: 'all', prompts } })),
    };
  };
  const [a, b] = [await open(1), await open(2)];
  const big = { ...clip, data: 'A'.repeat(700_000) };
  a.send({ type: 'clip:put', id: CLIP, ...big });
  a.join([{ title: 'T', audio: { id: CLIP } }]);
  await a.wait('queued');
  b.join([]);
  await b.wait('paired');
  b.send({ type: 'clip:get', id: CLIP });
  assert.equal((await b.wait('clip')).clip.data.length, 700_000);
  a.ws.close();
  b.ws.close();
  await close();
});

test('Sticker: eingebaut und aus der Suche', async () => {
  assert.deepEqual(cleanGif({ st: 'kuss', x: 1 }), { st: 'kuss' });
  assert.equal(cleanGif({ st: '<b>' }), null);
  assert.deepEqual(cleanGif({ ...gif, sticker: true }), { ...gif, sticker: true });
  const urls = [];
  const fetch = async (url) => {
    urls.push(url);
    return { ok: true, json: async () => ({ data: { data: [{ file: { sm: { webp: { url: gif.url, width: 220, height: 160 } } } }] } }) };
  };
  const lobby = new Lobby({ gifs: new Gifs({ key: 'k', fetch }) });
  const p = person(lobby, 1);
  await lobby.searchGifs(p.client, 'hi', 'gifs');
  await lobby.searchGifs(p.client, 'hi', 'stickers');
  assert.deepEqual(p.last('gif:results').items, [{ ...gif, sticker: true }]);
  assert.equal(urls.length, 2, 'getrennt gemerkt');
  assert.match(urls[1], /\/stickers\/search\?/);
});

test('Smileys im Gespräch: nur die aus der Liste', () => {
  const lobby = new Lobby();
  const [a, b] = [person(lobby, 1), person(lobby, 2)];
  a.join();
  b.join();
  a.send({ type: 'react', e: '🔥' });
  a.send({ type: 'react', e: '<img>' });
  assert.deepEqual(b.all('react'), [{ type: 'react', e: '🔥' }]);
});

test('Reaktion auf eine Nachricht kommt auch später noch an', () => {
  const lobby = new Lobby();
  const { a, b, call } = kept(lobby);
  lobby.disconnect(b.client);
  a.send({ type: 'chat:send', chat: call, id: 'reaktion-1', react: { to: 'nachricht-1', e: '😂' } });
  a.send({ type: 'chat:send', chat: call, id: 'reaktion-2', react: { to: 'nachricht-1', e: '' } });
  a.send({ type: 'chat:send', chat: call, id: 'reaktion-3', react: { to: 'nachricht-1', e: 'böse' } });
  a.send({ type: 'chat:send', chat: call, id: 'reaktion-4', react: { to: 5, e: '😂' } });
  const again = person(lobby, 2);
  again.send({ type: 'identify', device: dev(2), chats: [call] });
  assert.deepEqual(again.all('chat:msg').map((m) => m.react), [{ to: 'nachricht-1', e: '😂' }, { to: 'nachricht-1', e: '' }]);
});

test('Browser und Server kennen dieselben Smileys', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/js/reactions.js'), 'utf8');
  for (const e of require('../server/media').REACTIONS) assert.ok(source.includes(`'${e}'`), e);
});
