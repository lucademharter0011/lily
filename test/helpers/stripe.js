'use strict';

// Nachgebautes Stripe für die Tests: merkt sich Kunden, Abos und Aufrufe.
const crypto = require('node:crypto');

const DAY = 24 * 60 * 60 * 1000;

function fakeStripe({ now = Date.now } = {}) {
  const s = {
    calls: [],
    down: false,
    price: { id: 'price_1', active: true, unit_amount: 499, currency: 'eur', recurring: { interval: 'month', interval_count: 1 } },
    subs: new Map(),
    sessions: new Map(),
    customers: 0,
  };
  s.subscribe = (account, customer, changes = {}) => {
    const sub = {
      id: `sub_${s.subs.size + 1}`, status: 'active', customer, metadata: { account }, cancel_at_period_end: false, cancel_at: null,
      items: { data: [{ current_period_end: Math.floor((now() + 30 * DAY) / 1000) }] }, ...changes,
    };
    s.subs.set(sub.id, sub);
    return sub;
  };
  s.fetch = async (url, { method, body, headers }) => {
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace('/v1/', '');
    const params = Object.fromEntries(body || searchParams);
    s.calls.push({ method, path, params, headers });
    const answer = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (s.down) return answer({ error: { type: 'api_error' } }, 500);
    if (path === 'prices/price_1') return answer(s.price);
    if (path === 'customers') return answer({ id: `cus_${++s.customers}` });
    if (path === 'checkout/sessions' && method === 'POST') {
      const id = `cs_${s.sessions.size + 1}`;
      s.sessions.set(id, { id, status: 'open', ...params });
      return answer({ id, url: `https://checkout.stripe.com/c/${id}` });
    }
    if (path === 'checkout/sessions') return answer({ data: [...s.sessions.values()].filter((x) => x.status === 'open' && x.customer === params.customer) });
    if (path.endsWith('/expire')) {
      s.sessions.get(path.split('/')[2]).status = 'expired';
      return answer({});
    }
    if (path === 'billing_portal/sessions') return answer({ url: 'https://billing.stripe.com/p/1' });
    if (path === 'subscriptions') return answer({ data: [...s.subs.values()].filter((x) => x.customer === params.customer) });
    const sub = s.subs.get(path.replace('subscriptions/', ''));
    if (!sub) return answer({ error: { code: 'resource_missing' } }, 404);
    if (method === 'DELETE') sub.status = 'canceled';
    return answer(sub);
  };
  return s;
}

const sign = (body, secret, at = Date.now()) => {
  const t = Math.floor(at / 1000);
  return `t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
};

module.exports = { fakeStripe, sign };
