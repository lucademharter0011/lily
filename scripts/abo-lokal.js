'use strict';

// Startet lily auf diesem Computer mit dem Testmodus von Stripe:  npm run abo:lokal
// Braucht STRIPE_SECRET_KEY und STRIPE_PRICE_ID in .env (wird nie hochgeladen).
// Stripe erreicht diesen Computer nicht von außen. Deshalb fragen wir selbst nach neuen
// Nachrichten und geben sie unterschrieben weiter, so wie es Stripe im Internet macht.

const crypto = require('node:crypto');
const path = require('node:path');

try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch {
  // Die Prüfung unten sagt, was fehlt.
}
const key = (process.env.STRIPE_SECRET_KEY || '').trim();
if (!/^(sk|rk)_test_\w{20,}$/.test(key)) {
  console.error('In .env fehlt ein Test-Schlüssel (sk_test_…). Echte Schlüssel sind hier nicht erlaubt.');
  process.exit(1);
}

const port = Number(process.env.PORT) || 3100;
const secret = crypto.randomBytes(24).toString('hex');
const env = {
  FIREBASE_PROJECT_ID: 'lily-dating',
  STRIPE_SECRET_KEY: key,
  STRIPE_PRICE_ID: process.env.STRIPE_PRICE_ID,
  STRIPE_WEBHOOK_SECRET: secret,
  PORT: String(port),
};
const { createServer } = require('../server');
const { openBilling } = require('../server/billing');

// Statt E-Mails zu verschicken, steht hier nur, was rausgegangen wäre.
const mail = { operator: 'betreiber@example.org', send: async ({ to, subject }) => console.log(`E-Mail an ${to}: ${subject}`) };

if (!openBilling(env, { accounts: null }, { mail })) {
  console.error('In .env fehlt STRIPE_PRICE_ID (price_…).');
  process.exit(1);
}

let since = Math.floor(Date.now() / 1000) - 5;
const done = new Set();

async function forward() {
  const res = await fetch(`https://api.stripe.com/v1/events?limit=50&created[gte]=${since}`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(10_000),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Stripe ${res.status}: ${body.error?.code || body.error?.type}`);
  for (const event of body.data.reverse()) {
    if (done.has(event.id)) continue;
    const raw = JSON.stringify(event);
    const t = Math.floor(Date.now() / 1000);
    const v1 = crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex');
    const { status } = await fetch(`http://localhost:${port}/stripe`, { method: 'POST', body: raw, headers: { 'stripe-signature': `t=${t},v1=${v1}` } });
    console.log(`${event.type} -> ${status}`);
    if (status === 200) done.add(event.id);
  }
}

let lastError = '';
async function loop() {
  try {
    await forward();
    if (lastError !== null) console.log('Verbindung zu Stripe steht.');
    lastError = null;
  } catch (err) {
    if (err.message !== lastError) console.error(err.message);
    lastError = err.message;
  }
  setTimeout(loop, 2000);
}

createServer({ env, mail }).server.listen(port, () => {
  console.log(`Abo-Test läuft auf http://localhost:${port}`);
  loop();
});
