'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { openMail } = require('../server/mail');
const { createServer } = require('../server');
const { fakeStripe, sign } = require('./helpers/stripe');

const env = {
  FIREBASE_PROJECT_ID: 'lily-test', STRIPE_SECRET_KEY: 'sk', STRIPE_WEBHOOK_SECRET: 'wh', STRIPE_PRICE_ID: 'price_1',
  OPERATOR_NAME: 'Kim Beispiel', OPERATOR_ADDRESS: 'Weg 1|12345 Ort', CONTACT_EMAIL: 'hallo@example.org', PUBLIC_URL: 'https://lily.test',
};

async function start(t, { mail, extra = {} } = {}) {
  const stripe = fakeStripe();
  const { server, close } = createServer({ env: { ...env, ...extra }, stripe: { fetch: stripe.fetch }, ...(mail !== undefined && { mail }) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(close);
  const url = `http://127.0.0.1:${server.address().port}`;
  return { stripe, get: (path) => fetch(url + path), post: (path, fields, headers) => fetch(url + path, { method: 'POST', headers, body: typeof fields === 'string' ? fields : new URLSearchParams(fields) }) };
}

function outbox() {
  const sent = [];
  const mail = { operator: 'hallo@example.org', fail: null, async send(m) { if (mail.fail?.(m)) throw new Error('weg'); sent.push(m); } };
  return { mail, sent };
}

test('AGB, Widerruf und Kündigung gibt es genau dann, wenn es das Abo gibt', async (t) => {
  const on = await start(t, { mail: outbox().mail, extra: { OPERATOR_PHONE: '+49 30 123' } });
  for (const path of ['/agb', '/widerruf', '/widerrufen', '/kuendigen']) {
    const text = await (await on.get(path)).text();
    assert.match(text, /href="\/widerrufen">Vertrag widerrufen</, path);
    assert.match(text, /href="\/kuendigen">Verträge hier kündigen</, path);
    assert.doesNotMatch(text, /\{\{|undefined|abo-->/, path);
  }
  for (const path of ['/agb', '/widerruf']) assert.match(await (await on.get(path)).text(), /Kim Beispiel[\s\S]*Telefon: \+49 30 123/);
  assert.match(await (await on.get('/widerrufen')).text(), /<button class="main">Widerruf bestätigen</);
  assert.match(await (await on.get('/kuendigen')).text(), /<button class="main">Jetzt kündigen</);

  const off = await start(t, { mail: null });
  for (const path of ['/agb', '/widerruf', '/widerrufen', '/kuendigen']) assert.equal((await off.get(path)).status, 404, path);
  assert.doesNotMatch(await (await off.get('/regeln')).text(), /AGB|widerrufen|kündigen/);
});

test('Widerruf ohne Anmeldung: Betreiber und Person bekommen Inhalt und Uhrzeit', async (t) => {
  const { mail, sent } = outbox();
  const { post } = await start(t, { mail });
  const res = await post('/widerrufen', { name: 'Mira <b>M</b> https://werbung.example/x', email: 'Mira@Example.org' });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Dein Widerruf ist eingegangen/);
  assert.deepEqual(sent.map((m) => m.to), ['hallo@example.org', 'mira@example.org']);
  assert.equal(sent[0].replyTo, 'mira@example.org');
  for (const { html } of sent) {
    assert.match(html, /Hiermit widerrufe ich den Vertrag/);
    assert.match(html, /Eingegangen am.*\d{4} um \d{2}:\d{2}:\d{2} Uhr/);
    assert.doesNotMatch(html, /<b>M<|werbung/);
  }
});

test('Kündigung: Art, Grund und Zeitpunkt stehen in der Bestätigung', async (t) => {
  const { mail, sent } = outbox();
  const { post } = await start(t, { mail });
  const who = { name: 'Mira', email: 'mira@example.org' };
  assert.equal((await post('/kuendigen', { ...who, kind: 'wichtig' })).status, 400, 'ohne Grund');
  assert.equal(sent.length, 0);
  assert.equal((await post('/kuendigen', { ...who, kind: 'wichtig', reason: 'Darum' })).status, 200);
  assert.match(sent[1].html, /außerordentlich[\s\S]*Darum/);
  await post('/kuendigen', { ...who, kind: 'normal', date: '2027-03-01' });
  assert.match(sent[3].html, /ordentlich[\s\S]*01\.03\.2027[\s\S]*Jetzt kündigen/);
  await post('/kuendigen', { ...who, date: '"><script>' });
  assert.match(sent[5].html, /nächstmöglichen Zeitpunkt/);
  assert.doesNotMatch(sent[5].html, /script/);
});

test('Falsche Angaben, zu viele Anfragen und kaputter Versand', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { mail, sent } = outbox();
  const { post } = await start(t, { mail });
  for (const fields of [{}, { name: 'M', email: 'x' }, { name: 'M', email: 'a@b.de,c@d.de' }, { name: ' ', email: 'a@b.de' }]) {
    assert.equal((await post('/widerrufen', fields)).status, 400);
  }
  mail.fail = () => true;
  const lost = await post('/widerrufen', { name: 'M', email: 'a@b.de' });
  assert.equal(lost.status, 502, 'nie behaupten, es sei angekommen');
  assert.match(await lost.text(), /hallo@example\.org/);
  mail.fail = (m) => m.to === 'a@b.de';
  const half = await post('/widerrufen', { name: 'M', email: 'a@b.de' });
  assert.equal(half.status, 200);
  assert.match(await half.text(), /konnten wir nicht verschicken/);
  mail.fail = null;
  assert.equal((await post('/widerrufen', { name: 'M', email: 'a@b.de' })).status, 200);
  const n = sent.length;
  assert.equal((await post('/widerrufen', { name: 'M', email: 'a@b.de' })).status, 429);
  assert.equal(sent.length, n);
});

test('Für fremde oder gelöschte Konten geht keine Vertrags-E-Mail raus', async (t) => {
  const { mail, sent } = outbox();
  const { stripe, post } = await start(t, { mail });
  // Ohne Kennung in den Angaben gehört ein Abo nicht zu lily, mit unbekanntem Konto wird es gekündigt.
  const event = (sub, type = 'checkout.session.completed') => {
    const body = JSON.stringify({ type, data: { object: { id: sub.id, subscription: sub.id, customer_details: { email: 'mira@example.org' } } } });
    return post('/stripe', body, { 'stripe-signature': sign(body, 'wh') });
  };
  const gone = stripe.subscribe('weg', 'cus_1');
  assert.equal((await event(gone)).status, 200);
  assert.equal(gone.status, 'canceled');
  await event(stripe.subscribe(undefined, 'cus_2'));
  assert.equal(sent.length, 0);
});

test('Brevo bekommt Absender, Empfänger und Text, ohne Schlüssel gibt es keinen Versand', async () => {
  assert.equal(openMail({ CONTACT_EMAIL: 'a@b.de' }), null);
  assert.equal(openMail({ BREVO_API_KEY: 'k' }), null);
  let call;
  let status = 201;
  const mail = openMail({ BREVO_API_KEY: 'k', CONTACT_EMAIL: 'a@b.de' }, { fetch: async (url, options) => { call = { url, ...options }; return new Response('{}', { status }); } });
  await mail.send({ to: 'c@d.de', subject: 'S', html: '<p>H</p>' });
  assert.equal(call.headers['api-key'], 'k');
  assert.deepEqual(JSON.parse(call.body), { sender: { name: 'lily', email: 'a@b.de' }, to: [{ email: 'c@d.de' }], replyTo: { name: 'lily', email: 'a@b.de' }, subject: 'S', htmlContent: '<p>H</p>' });
  status = 401;
  await assert.rejects(mail.send({ to: 'c@d.de', subject: 'S', html: '' }));
});
