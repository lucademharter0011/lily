'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { WebSocket } = require('ws');
const { Lobby } = require('../server/lobby');
const { cleanAudio, cleanImage, cleanGif } = require('../server/media');
const { createServer } = require('../server');

const dev = (n) => `geraet-${String(n).padStart(12, '0')}`;
const data = 'QUJD'.repeat(50);
const clip = { mime: 'audio/webm', secs: 7, data };
const CLIP = 'aufnahme-0001';
const gif = { url: 'https://media1.giphy.com/media/v1.abc/xyz/200w.webp?cid=1&rid=200w.webp&ct=g', w: 220, h: 160 };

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

test('GIFs: nur eingebaute und Bilder von GIPHY', () => {
  assert.deepEqual(cleanGif({ ...gif, extra: 1 }), gif);
  assert.deepEqual(cleanGif({ b: 'herz' }), { b: 'herz' });
  for (const url of ['http://media1.giphy.com/a.gif', 'https://boese.example/a.gif', 'https://media.giphy.com.boese.example/a.gif', 'https://boesegiphy.com/a.gif', 'https://x@media1.giphy.com/a.gif', 'https://media1.giphy.com/a.svg', 'javascript:alert(1)']) {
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
  assert.ok(lobby.contacts.bigSize() > 0);
  b.send({ type: 'chat:got', chat: call, id: 'nachricht-1' });
  assert.equal(lobby.contacts.bigSize(), 0, 'nach der Zustellung weg');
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

test('Nur mit Schlüssel erfahren die Geräte von GIPHY', () => {
  assert.deepEqual(person(new Lobby(), 1).last('hello'), { type: 'hello', online: 1 });
  assert.equal(person(new Lobby({ giphyKey: 'k' }), 1).last('hello').giphy, 'k');
});

const image = { mime: 'image/png', w: 100, h: 80, data: `iVBORw0KGgo${'A'.repeat(89)}` };

test('Eigene Sticker: nur echte Bilder, kein SVG', () => {
  assert.deepEqual(cleanImage({ ...image, fremd: 1 }), image);
  for (const bad of [null, { ...image, mime: 'image/svg+xml' }, { ...image, mime: 'constructor' }, { ...image, mime: 'image/gif' }, { ...image, data: `${image.data}"` }, { ...image, w: 321 }, { ...image, h: '80' }, { ...image, data: image.data + 'A'.repeat(700_000) }]) {
    assert.equal(cleanImage(bad), null);
  }
});

test('Eigene Sticker gehen erst nach dem Match', () => {
  const lobby = new Lobby();
  const [a, b] = [person(lobby, 1), person(lobby, 2)];
  a.join();
  b.join();
  a.send({ type: 'chat', image });
  assert.equal(b.last('chat'), undefined);
  a.send({ type: 'swipe', dir: 'right' });
  b.send({ type: 'swipe', dir: 'right' });
  a.send({ type: 'chat', image });
  assert.deepEqual(b.last('chat'), { type: 'chat', text: 'Sticker', image });
});

test('Eigene Sticker warten im gespeicherten Chat, zusammen mit Aufnahmen höchstens 20', () => {
  const lobby = new Lobby();
  const { a, b, call } = kept(lobby);
  lobby.disconnect(b.client);
  for (let i = 0; i < 15; i++) a.send({ type: 'chat:send', chat: call, id: `bild-${1000 + i}`, image });
  for (let i = 0; i < 15; i++) a.send({ type: 'chat:send', chat: call, id: `ton-${1000 + i}`, audio: clip });
  const again = person(lobby, 2);
  again.send({ type: 'identify', device: dev(2), chats: [call] });
  assert.equal(again.all('chat:msg').length, 20);
  assert.deepEqual(again.all('chat:msg')[0].image, image);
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

test('Sticker: eingebaut und von GIPHY', () => {
  assert.deepEqual(cleanGif({ st: 'kuss', x: 1 }), { st: 'kuss' });
  assert.equal(cleanGif({ st: '<b>' }), null);
  assert.deepEqual(cleanGif({ ...gif, sticker: true }), { ...gif, sticker: true });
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
