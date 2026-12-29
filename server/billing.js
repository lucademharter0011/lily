'use strict';

// Abo über Stripe: Gratis gibt es jeden Tag FREE_SWIPES neue Leute, mit Abo beliebig viele.
// Bezahlt und gekündigt wird auf den Seiten von Stripe, Kartendaten sieht lily nie.

const crypto = require('crypto');

const { confirmPurchase } = require('./contract');

const API = 'https://api.stripe.com/v1';
const API_VERSION = '2025-03-31.basil'; // fest, damit neue Fassungen von Stripe nichts ändern
const FREE_SWIPES = 20;
const PRICE = { unit_amount: 499, currency: 'eur', interval: 'month' }; // steht so auch in public/index.html
const DAY = 24 * 60 * 60 * 1000;
const SLACK_MS = 3 * DAY; // falls die Nachricht über die Verlängerung später kommt
const SIGNATURE_AGE_S = 300;
const RUNNING = ['active', 'trialing'];
const OPEN = [...RUNNING, 'past_due', 'unpaid', 'paused']; // hier gibt es noch etwas zu verwalten

// { a: { b: 1 } } -> a[b]=1, so will es Stripe
function formBody(value, prefix = '', out = new URLSearchParams()) {
  for (const [key, v] of Object.entries(value)) {
    const name = prefix ? `${prefix}[${key}]` : key;
    if (v && typeof v === 'object') formBody(v, name, out);
    else if (v !== undefined) out.append(name, String(v));
  }
  return out;
}

class Billing {
  constructor({ key, webhookSecret, price, url, accounts, confirm = async () => {}, fetch: call = fetch, now = Date.now }) {
    Object.assign(this, { key, webhookSecret, price, url, accounts, confirm, call, now });
    this.onChange = () => {}; // (Konto) – Abo begonnen, verlängert oder beendet
  }

  async stripe(method, path, params) {
    const query = method === 'GET' && params ? `?${formBody(params)}` : '';
    const res = await this.call(`${API}/${path}${query}`, {
      method,
      headers: { Authorization: `Bearer ${this.key}`, 'Stripe-Version': API_VERSION },
      ...(method === 'POST' && { body: formBody(params) }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = await res.json();
    if (!res.ok) throw Object.assign(new Error(`Stripe ${res.status}: ${body.error?.code || body.error?.type}`), { code: body.error?.code });
    return body;
  }

  // ---------- Limit ----------

  status(account) {
    const { until = 0, ends = 0 } = this.accounts.plan(account) || {};
    const plus = until + SLACK_MS > this.now() && until > 0;
    return { plus, ...(plus && { until, ends: Boolean(ends) }), free: FREE_SWIPES, left: Math.max(0, FREE_SWIPES - this.accounts.swipes(account)) };
  }

  mayMeet(account) {
    const { plus, left } = this.status(account);
    return plus || left > 0;
  }

  // Klappt das Zählen nicht (Festplatte voll), soll das Gespräch trotzdem beginnen.
  count(account) {
    try {
      this.accounts.countSwipe(account);
    } catch (err) {
      console.error('[Abo] Zählen fehlgeschlagen:', err.message);
    }
  }

  // ---------- Kaufen, verwalten, kündigen ----------

  // Im Dialog von lily steht der Preis. Verlangt Stripe etwas anderes, wird nichts verkauft.
  async checkPrice() {
    if (this.priceOk) return;
    const p = await this.stripe('GET', `prices/${this.price}`);
    const same = p.active && p.unit_amount === PRICE.unit_amount && p.currency === PRICE.currency
      && p.recurring?.interval === PRICE.interval && p.recurring.interval_count === 1;
    if (!same) throw new Error('Der Preis bei Stripe passt nicht zu dem in lily (4,99 € im Monat)');
    this.priceOk = true;
  }

  async customer(account) {
    const known = this.accounts.plan(account)?.customer;
    if (known) return known;
    const { id } = await this.stripe('POST', 'customers', { metadata: { account } });
    this.accounts.setCustomer(account, id);
    return id;
  }

  /** Adresse, auf der man das Abo abschließt – oder verwaltet, wenn schon eines läuft. */
  async buy(account) {
    await this.checkPrice();
    const customer = await this.customer(account);
    const { data } = await this.stripe('GET', 'subscriptions', { customer, status: 'all', limit: 20 });
    const open = data.find((s) => OPEN.includes(s.status));
    if (open) {
      this.store(open); // vielleicht kam die Nachricht darüber nie an
      return this.manage(account);
    }
    const session = await this.stripe('POST', 'checkout/sessions', {
      mode: 'subscription',
      customer,
      line_items: { 0: { price: this.price, quantity: 1 } },
      subscription_data: { metadata: { account } },
      // Sonst verkauft bei neuen Konten Stripe selbst, mit eigenen Gebühren und Bedingungen.
      managed_payments: { enabled: false },
      locale: 'de',
      custom_text: {
        submit: {
          message: `4,99 € im Monat. Das Abo verlängert sich jeden Monat, bis du kündigst. Kündigen kannst du jederzeit zum Ende des bezahlten Monats. Es gelten die [AGB](${this.url}/agb). Du kannst 14 Tage lang widerrufen: [Widerrufsbelehrung](${this.url}/widerruf).`,
        },
      },
      success_url: `${this.url}/?abo=ok`,
      cancel_url: `${this.url}/`,
    });
    return session.url;
  }

  async manage(account) {
    const { customer } = this.accounts.plan(account) || {};
    if (!customer) throw new Error('kein Abo');
    return (await this.stripe('POST', 'billing_portal/sessions', { customer, locale: 'de', return_url: `${this.url}/` })).url;
  }

  /** Vor dem Löschen des Kontos: Niemand soll danach weiter bezahlen. */
  async cancelAll(account) {
    const { customer } = this.accounts.plan(account) || {};
    if (!customer) return;
    // Auch ein noch offenes Bezahlfenster darf kein neues Abo mehr beginnen.
    const sessions = await this.stripe('GET', 'checkout/sessions', { customer, status: 'open', limit: 100 });
    for (const s of sessions.data) await this.stripe('POST', `checkout/sessions/${s.id}/expire`, {});
    const { data } = await this.stripe('GET', 'subscriptions', { customer, status: 'all', limit: 100 });
    for (const s of data) if (OPEN.includes(s.status)) await this.cancel(s.id);
  }

  cancel(id) {
    return this.stripe('DELETE', `subscriptions/${id}`);
  }

  // ---------- Nachrichten von Stripe ----------

  /** Ist die Nachricht wirklich von Stripe und frisch? */
  signed(raw, header) {
    const parts = String(header || '').split(',').map((p) => p.trim().split('='));
    const t = parts.find(([k]) => k === 't')?.[1];
    if (!/^\d+$/.test(t || '') || Math.abs(this.now() / 1000 - Number(t)) > SIGNATURE_AGE_S) return false;
    const wanted = crypto.createHmac('sha256', this.webhookSecret).update(`${t}.`).update(raw).digest();
    return parts.some(([k, v]) => {
      const given = k === 'v1' ? Buffer.from(v || '', 'hex') : Buffer.alloc(0);
      return given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
    });
  }

  // Nachrichten können doppelt oder vertauscht kommen. Deshalb sagen sie nur, wo sich etwas
  // geändert hat, und den Stand holen wir frisch.
  async webhook({ type, data }) {
    const { object } = data;
    const id = type === 'checkout.session.completed' ? object.subscription
      : type.startsWith('customer.subscription.') ? object.id : null;
    if (typeof id !== 'string') return;
    const subscription = await this.stripe('GET', `subscriptions/${encodeURIComponent(id)}`);
    if (this.store(subscription)) {
      // Geht die E-Mail schief, meldet sich Stripe später noch einmal mit derselben Nachricht.
      const email = object.customer_details?.email;
      if (type === 'checkout.session.completed' && subscription.metadata?.account && email) await this.confirm({ email, created: this.now() });
      return;
    }
    if (!OPEN.includes(subscription.status)) return;
    await this.cancel(subscription.id); // das Konto gibt es nicht mehr
  }

  /** false, wenn es das Konto nicht (mehr) gibt. */
  store(s) {
    const account = s.metadata?.account;
    if (!account) return true; // nicht von lily
    if (!this.accounts.exists(account)) return false;
    const runs = RUNNING.includes(s.status);
    const old = this.accounts.plan(account);
    // Ein altes, beendetes Abo darf das neue nicht abschalten.
    if (!runs && old?.subscription && old.subscription !== s.id) return true;
    const end = s.items?.data?.[0]?.current_period_end ?? s.current_period_end ?? 0;
    this.accounts.setPlan(account, {
      customer: typeof s.customer === 'string' ? s.customer : s.customer?.id,
      subscription: s.id,
      until: runs ? end * 1000 : 0,
      ends: Boolean(s.cancel_at_period_end || s.cancel_at),
    });
    this.onChange(account);
    return true;
  }
}

/**
 * Alle drei Angaben von Stripe, die Anmeldung und der E-Mail-Versand sind nötig, sonst gibt es
 * weder Limit noch Abo: Ohne Bestätigung per E-Mail darf man kein Abo verkaufen.
 */
function openBilling(env, login, { mail, ...options } = {}) {
  const [key, webhookSecret, price] = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_PRICE_ID'].map((k) => (env[k] || '').trim());
  if (!login || !mail || !key || !webhookSecret || !price) return null;
  const url = (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/+$/, '');
  return new Billing({ key, webhookSecret, price, url, accounts: login.accounts, confirm: confirmPurchase(env, { mail, url }), ...options });
}

module.exports = { Billing, openBilling, FREE_SWIPES };
