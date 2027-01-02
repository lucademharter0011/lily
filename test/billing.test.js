'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { Lobby } = require('../server/lobby');
const { openAccounts } = require('../server/accounts');
const { confirmPurchase } = require('../server/contract');
const { Billing, FREE_SWIPES } = require('../server/billing');
const { createServer } = require('../server');
const { fakeStripe, sign } = require('./helpers/stripe');

const DAY = 24 * 60 * 60 * 1000;
const NOON = Date.parse('2027-01-10T12:00:00+01:00');
const profile = { name: 'Kim', age: 30, gender: 'd', seeking: 'all' };
const settle = () => new Promise((resolve) => { setImmediate(() => setTimeout(resolve, 20)); });

function setup(t) {
  const clock = { now: NOON };
  const now = () => clock.now;
  const accounts = openAccounts(null, { now });
  t.after(() => accounts.close());
  const stripe = fakeStripe({ now });
  const mails = [];
  const mail = { down: false, async send(m) { if (mail.down) throw new Error('E-Mail weg'); mails.push(m); } };
  const confirm = confirmPurchase({ CONTACT_EMAIL: 'hallo@example.org' }, { mail, url: 'https://lily.test' });
  const billing = new Billing({ confirm, key: 'sk', webhookSecret: 'wh', price: 'price_1', url: 'https://lily.test', accounts, fetch: stripe.fetch, now });
  const lobby = new Lobby({ skipCooldownMs: -1, billing, login: { accounts, tokens: { verify: async (id) => ({ provider: id.startsWith('g-') ? 'google' : 'phone', id }) } } });
  let n = 0;
  const person = async (id) => {
    const sent = [];
    const client = lobby.connect({ readyState: 1, send: (raw) => sent.push(JSON.parse(raw)) });
    const send = (msg) => lobby.handle(client, msg);
    const last = (type) => sent.findLast((m) => m.type === type);
    send({ type: 'identify', device: `geraet-${String(++n).padStart(12, '0')}` });
    await send({ type: 'login', token: id });
    await send({ type: 'account:change', token: `g-${id}` });
    return { client, sent, send, last, count: (type) => sent.filter((m) => m.type === type).length, join: () => send({ type: 'join', profile }) };
  };
  const event = (sub, type = 'customer.subscription.updated') => billing.webhook({ type, data: { object: { id: sub.id } } });
  return { mails, mail, clock, accounts, stripe, billing, lobby, person, event };
}

// Beide suchen, wischen weiter und treffen sich gleich wieder.
function meet(a, b, times) {
  a.join();
  b.join();
  for (let i = 1; i < times; i++) {
    a.send({ type: 'swipe', dir: 'left' });
    b.join();
  }
}

test('Nach 20 neuen Leuten ist bis Mitternacht Schluss, der laufende Anruf bleibt', async (t) => {
  const { clock, person, lobby } = setup(t);
  const [a, b] = [await person('a'), await person('b')];
  assert.deepEqual(a.last('plan'), { type: 'plan', plus: false, free: FREE_SWIPES, left: FREE_SWIPES });
  meet(a, b, FREE_SWIPES);
  assert.equal(a.count('paired'), FREE_SWIPES);
  assert.equal(a.last('plan').left, 0);
  assert.equal(a.last('limit'), undefined);
  assert.ok(a.client.room, 'der letzte Anruf läuft weiter');
  a.send({ type: 'swipe', dir: 'left' });
  assert.ok(a.last('limit'));
  assert.equal(lobby.queue.length, 0);

  const second = await person('a');
  second.join();
  assert.ok(second.last('limit'), 'ein anderes Gerät mit demselben Konto hilft nicht');
  a.send({ type: 'account:delete' });
  await settle();
  const fresh = await person('a');
  fresh.join();
  assert.ok(fresh.last('limit'), 'Konto löschen und neu anmelden hilft auch nicht');

  clock.now = Date.parse('2027-01-10T23:59:00+01:00');
  fresh.join();
  assert.equal(fresh.last('queued'), undefined);
  clock.now = Date.parse('2027-01-11T00:01:00+01:00');
  fresh.join();
  assert.ok(fresh.last('queued'), 'neuer Tag, neue Swipes');
});

test('Abo: abschließen, unbegrenzt swipen, kündigen, auslaufen', async (t) => {
  const { clock, person, stripe, accounts, event } = setup(t);
  const [a, b] = [await person('a'), await person('b')];
  const { account } = a.client;
  meet(a, b, FREE_SWIPES);
  a.send({ type: 'swipe', dir: 'left' });
  await a.send({ type: 'plan:buy' });
  assert.match(a.last('plan:url').url, /^https:\/\/checkout\.stripe\.com\//);
  const call = stripe.calls.find((c) => c.path === 'checkout/sessions');
  assert.equal(call.params['line_items[0][price]'], 'price_1');
  assert.equal(call.params['subscription_data[metadata][account]'], account);
  assert.equal(call.params['managed_payments[enabled]'], 'false');
  assert.match(call.params['custom_text[submit][message]'], /4,99 € im Monat.*lily\.test\/agb.*lily\.test\/widerruf/);
  assert.equal(call.headers.Authorization, 'Bearer sk');

  const sub = stripe.subscribe(account, 'cus_1');
  await event(sub);
  assert.equal(a.last('plan').plus, true, 'erfährt es sofort');
  a.join();
  assert.ok(a.last('queued'));

  await a.send({ type: 'plan:buy' });
  assert.match(a.last('plan:url').url, /^https:\/\/billing\.stripe\.com\//, 'kein zweites Abo');
  assert.equal(stripe.sessions.size, 1);

  sub.cancel_at_period_end = true;
  await event(sub);
  assert.equal(a.last('plan').ends, true);
  assert.equal(a.last('plan').plus, true, 'bis zum Ende des Monats');
  clock.now += 31 * DAY;
  sub.status = 'canceled';
  await event(sub, 'customer.subscription.deleted');
  assert.equal(a.last('plan').plus, false);
  assert.equal(accounts.plan(account).until, 0);
});

test('Nach dem Kauf kommt der Vertrag per E-Mail, fällt der Versand aus, später', async (t) => {
  const { person, stripe, billing, mails, mail, event } = setup(t);
  const { account } = (await person('a')).client;
  const sub = stripe.subscribe(account, 'cus_1');
  const bought = () => billing.webhook({ type: 'checkout.session.completed', data: { object: { subscription: sub.id, customer_details: { email: 'mira@example.org' } } } });
  mail.down = true;
  await assert.rejects(bought(), /E-Mail weg/, 'dann schickt Stripe die Nachricht noch einmal');
  assert.equal(billing.status(account).plus, true, 'das Abo gilt trotzdem schon');
  mail.down = false;
  await bought();
  await event(sub);
  assert.equal(mails.length, 1, 'nur zum Kauf, nicht bei jeder Änderung');
  assert.equal(mails[0].to, 'mira@example.org');
  assert.match(mails[0].html, /4,99 €[\s\S]*Widerrufsbelehrung[\s\S]*AGB für das Abo/);
  assert.doesNotMatch(mails[0].html, /href="\/|\{\{/, 'Links müssen auch in der E-Mail gehen');
});

test('Ohne Nachricht von Stripe endet das Abo nach kurzer Schonfrist', async (t) => {
  const { clock, person, stripe, billing, event } = setup(t);
  const a = await person('a');
  await event(stripe.subscribe(a.client.account, 'cus_1'));
  clock.now += 32 * DAY;
  assert.equal(billing.status(a.client.account).plus, true);
  clock.now += 2 * DAY;
  assert.equal(billing.status(a.client.account).plus, false);
});

test('Ein altes beendetes Abo schaltet das neue nicht ab, eine geplatzte Zahlung schon', async (t) => {
  const { person, stripe, billing, event } = setup(t);
  const { account } = (await person('a')).client;
  const old = stripe.subscribe(account, 'cus_1');
  await event(old);
  const now = stripe.subscribe(account, 'cus_1');
  await event(now);
  old.status = 'canceled';
  await event(old);
  assert.equal(billing.status(account).plus, true);
  now.status = 'past_due';
  await event(now);
  assert.equal(billing.status(account).plus, false);
});

test('Konto löschen beendet das Abo – und klappt das nicht, bleibt das Konto', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { person, stripe, accounts, event } = setup(t);
  const a = await person('a');
  const { account } = a.client;
  await a.send({ type: 'plan:buy' });
  const sub = stripe.subscribe(account, 'cus_1');
  await event(sub);
  stripe.down = true;
  await a.send({ type: 'account:delete' });
  assert.ok(a.last('account:delete-failed'));
  assert.ok(accounts.exists(account));

  stripe.down = false;
  await a.send({ type: 'account:delete' });
  assert.equal(sub.status, 'canceled');
  assert.equal(stripe.sessions.get('cs_1').status, 'expired', 'das offene Bezahlfenster auch');
  assert.equal(accounts.exists(account), false);
  assert.equal(accounts.plan(account), null);

  const late = stripe.subscribe(account, 'cus_1');
  await event(late);
  assert.equal(late.status, 'canceled', 'für gelöschte Konten wird nichts abgebucht');
});

test('Falscher Preis bei Stripe: lieber nichts verkaufen. Ohne Anmeldung auch nicht', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { person, stripe, lobby } = setup(t);
  const a = await person('a');
  stripe.price.unit_amount = 999;
  await a.send({ type: 'plan:buy' });
  assert.ok(a.last('plan:failed'));
  assert.equal(stripe.customers, 0);
  const sent = [];
  const guest = lobby.connect({ readyState: 1, send: (raw) => sent.push(JSON.parse(raw)) });
  await lobby.handle(guest, { type: 'plan:buy' });
  await lobby.handle(guest, { type: 'plan:manage' });
  assert.equal(sent.filter((m) => m.type === 'plan:failed').length, 2);
});

test('Nachrichten von Stripe zählen nur mit echter, frischer Unterschrift', async (t) => {
  t.mock.method(console, 'error', () => {});
  const stripe = fakeStripe();
  const env = { FIREBASE_PROJECT_ID: 'lily-test', STRIPE_SECRET_KEY: 'sk', STRIPE_WEBHOOK_SECRET: 'wh', STRIPE_PRICE_ID: 'price_1' };
  const start = async (e) => {
    const { server, close } = createServer({ env: e, mail: { operator: 'hallo@example.org', send: async () => {} }, stripe: { fetch: stripe.fetch } });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(close);
    return `http://127.0.0.1:${server.address().port}`;
  };
  const url = await start(env);
  const sub = stripe.subscribe('weg', 'cus_1');
  const body = JSON.stringify({ type: 'customer.subscription.updated', data: { object: { id: sub.id } } });
  const post = async (signature, base = url, text = body) => (await fetch(`${base}/stripe`, { method: 'POST', body: text, headers: { 'stripe-signature': signature } })).status;
  assert.equal(await post(''), 400);
  assert.equal(await post(sign(body, 'falsch')), 400);
  assert.equal(await post(sign(body, 'wh', Date.now() - 3600_000)), 400);
  assert.equal(await post(sign(body, 'wh'), url, `${body} `), 400);
  assert.equal(stripe.calls.length, 0);
  assert.equal(await post(sign(body, 'wh')), 200);
  assert.equal(sub.status, 'canceled');
  stripe.down = true;
  assert.equal(await post(sign(body, 'wh')), 500, 'dann schickt Stripe sie noch einmal');

  assert.match(await (await fetch(`${url}/datenschutz`)).text(), /Swipes und Abo/);
  const free = await start({ ...env, STRIPE_PRICE_ID: '' });
  assert.equal(await post(sign(body, 'wh'), free), 404);
  assert.doesNotMatch(await (await fetch(`${free}/datenschutz`)).text(), /Stripe|abo-->/);
});
