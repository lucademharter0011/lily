'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const { Lobby } = require('./lobby');
const { IceServers } = require('./ice');
const { Moderation } = require('./moderation');
const { openMailbox } = require('./mailbox');
const { openAccounts } = require('./accounts');
const { contractForms } = require('./contract');
const { openMail } = require('./mail');
const { FirebaseTokens } = require('./tokens');
const { MailCodes } = require('./mailcodes');
const { openReview } = require('./review');
const { openBilling } = require('./billing');
const { legalPages, moderationPage } = require('./pages');

// Ein Gespräch aufzubauen braucht kurz viele Nachrichten, danach sind es wenige.
// Wer dauerhaft mehr schickt, ist kein Mensch.
const MESSAGE_BURST = 200;
const MESSAGES_PER_SECOND = 20;
// Aufnahmen sind viel größer als alles andere. Sind es zu viele auf einmal, fallen sie weg;
// das Gerät schickt sie beim nächsten Verbinden noch einmal.
const MAX_MESSAGE = 768 * 1024;
const BIG_MESSAGE = 64 * 1024;
const BIG_BURST = 40;
const BIG_PER_SECOND = 0.5;

// Die Anmeldung lädt erst, wer sich anmeldet. Nur dann braucht die Seite Google.
const googleHosts = (projectId) => ({
  script: 'https://www.gstatic.com https://apis.google.com https://www.google.com',
  connect: 'https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.gstatic.com https://www.google.com',
  frame: `https://${projectId}.firebaseapp.com https://www.google.com https://recaptcha.google.com`,
});

const securityHeaders = (google) => ({
  // Nur eigene Skripte – selbst wenn jemand Code in ein Profil schmuggelt, läuft er nicht.
  'Content-Security-Policy': [
    "default-src 'self'",
    ...(google ? [`script-src 'self' ${google.script}`, `frame-src ${google.frame}`] : []),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.giphy.com",
    "media-src 'self' blob:",
    `connect-src 'self' ws: wss: https://api.giphy.com https://tiles.openfreemap.org${google ? ` ${google.connect}` : ''}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  // Niemand darf lily unsichtbar in eine fremde Seite einbauen (Klick-Fallen).
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self)',
  'Strict-Transport-Security': 'max-age=15552000', // gilt nur bei HTTPS
});

function messageBudget(burst, perSecond) {
  let left = burst;
  let at = Date.now();
  return () => {
    const now = Date.now();
    left = Math.min(burst, left + ((now - at) / 1000) * perSecond);
    at = now;
    if (left < 1) return false;
    left--;
    return true;
  };
}

function createServer({ ice = new IceServers(), skipCooldownMs, env = {}, tokens, stripe, mail = openMail(env) } = {}) {
  const projectId = (env.FIREBASE_PROJECT_ID || '').trim();
  // Apple und E-Mail erscheinen erst, wenn sie eingerichtet sind (README.md, „Anmeldung“).
  const login = projectId ? {
    accounts: openAccounts(env.DATA_DIR),
    tokens: tokens || new FirebaseTokens(projectId),
    apple: (env.APPLE_LOGIN || '').trim() === '1',
    codes: mail && new MailCodes(mail),
    review: openReview(env),
  } : null;
  const billing = openBilling(env, login, { mail, ...stripe });
  const headers = securityHeaders(login && googleHosts(projectId));
  const moderation = new Moderation({ dir: env.DATA_DIR });
  const mailbox = openMailbox(env.DATA_DIR);
  const lobby = new Lobby({ skipCooldownMs, moderation, mailbox, login, billing, giphyKey: (env.GIPHY_API_KEY || '').trim(), iceConfig: () => ice.config() });

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set(headers);
    next();
  });
  app.use(express.static(path.join(__dirname, '..', 'public')));
  if (billing) {
    app.post('/stripe', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
      if (!Buffer.isBuffer(req.body) || !billing.signed(req.body, req.get('stripe-signature'))) return res.sendStatus(400);
      try {
        await billing.webhook(JSON.parse(req.body));
        return res.sendStatus(200);
      } catch (err) {
        console.error('[Abo] Nachricht von Stripe:', err.message);
        return res.sendStatus(500); // Stripe versucht es später noch einmal
      }
    });
  }
  app.use(legalPages(env, { billing: Boolean(billing), apple: Boolean(login?.apple), mail: Boolean(login?.codes) }));
  if (billing) app.use(contractForms(env, { mail }));
  app.use(moderationPage(moderation, env.ADMIN_PASSWORD));
  app.get('/health', (req, res) => res.json({ ok: true, online: lobby.onlineCount() }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MESSAGE });

  wss.on('connection', (ws, req) => {
    const client = lobby.connect(ws);
    const mayProceed = messageBudget(MESSAGE_BURST, MESSAGES_PER_SECOND);
    const maySendBig = messageBudget(BIG_BURST, BIG_PER_SECOND);
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    // Lädt jemand im langsamen Netz eine Aufnahme hoch, kommt der Pong erst danach an.
    req.socket.on('data', () => { ws.isAlive = true; });
    ws.on('message', (raw) => {
      if (ws.readyState !== ws.OPEN) return;
      if (!mayProceed()) {
        ws.close(1008, 'Zu viele Nachrichten');
        return;
      }
      if (raw.length > BIG_MESSAGE && !maySendBig()) return;
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      // Eine kaputte Nachricht darf nie den Server für alle beenden.
      try {
        lobby.handle(client, msg);
      } catch (err) {
        console.error('[Fehler]', JSON.stringify(msg.type.slice(0, 30)), err.message);
      }
    });
    ws.on('close', () => lobby.disconnect(client));
    ws.on('error', () => {});
  });

  // Tote Verbindungen (Tab geschlossen, Netz weg) aufräumen.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 15_000); // wechselt jemand vom WLAN ins Mobilnetz, wartet die andere Person höchstens 30 s

  // Neue Version oder Neustart: alle sauber trennen, dann verbinden sie sich sofort neu.
  function close() {
    clearInterval(heartbeat);
    ice.stop();
    for (const ws of wss.clients) ws.close(1001, 'Server startet neu');
    wss.close();
    return new Promise((resolve) => {
      server.close(resolve);
      server.closeIdleConnections();
      setTimeout(() => {
        for (const ws of wss.clients) ws.terminate();
        server.closeAllConnections();
      }, 3000).unref();
    }).then(() => {
      mailbox?.box.close();
      login?.accounts.close();
    });
  }

  return { server, close };
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const ice = new IceServers();
  const { server, close } = createServer({
    ice,
    skipCooldownMs: Number(process.env.SKIP_COOLDOWN_MS) || undefined,
    env: process.env,
  });
  // Erst die TURN-Daten, dann öffnen – sonst liefe das erste Gespräch noch ohne.
  ice.start().then(() => {
    server.listen(port, () => {
      const { iceServers, relayOnly } = ice.config();
      const turn = JSON.stringify(iceServers).includes('"turn');
      console.log(`lily läuft auf http://localhost:${port}`);
      if (!process.env.DATA_DIR) console.log('Meldungen und wartende Nachrichten: nur im Arbeitsspeicher (DATA_DIR ist nicht gesetzt)');
      console.log(`Verbindungen: ${turn ? `mit TURN${relayOnly ? ', IP-Adressen verborgen' : ''}` : 'nur STUN (gut fürs eigene WLAN)'}`);
    });
  });
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => close().then(() => process.exit(0)));
  }
}

module.exports = { createServer };
