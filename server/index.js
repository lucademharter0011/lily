'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const { Lobby } = require('./lobby');

const PORT = Number(process.env.PORT) || 3000;

// STUN reicht im selben Netz. Für echte Nutzer hinter strengen NATs braucht es
// zusätzlich einen TURN-Server, z. B. ICE_SERVERS='[{"urls":"turn:…","username":"…","credential":"…"}]'
function loadIceServers() {
  if (process.env.ICE_SERVERS) {
    try {
      return JSON.parse(process.env.ICE_SERVERS);
    } catch {
      console.warn('ICE_SERVERS ist kein gültiges JSON, nutze Standard-STUN.');
    }
  }
  return [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
}

const lobby = new Lobby({
  skipCooldownMs: Number(process.env.SKIP_COOLDOWN_MS) || undefined,
});

const app = express();
app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, '..', 'public')));

// Die Android-App lädt ihre Seite aus der App selbst und fragt den Server
// daher von einer anderen Adresse aus an – das muss erlaubt sein.
const allowAnyOrigin = (req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  next();
};
app.get('/config', allowAnyOrigin, (req, res) => res.json({ iceServers: loadIceServers() }));
app.get('/health', allowAnyOrigin, (req, res) => res.json({ ok: true, online: lobby.onlineCount() }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

wss.on('connection', (ws) => {
  const client = lobby.connect(ws);
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (msg && typeof msg.type === 'string') lobby.handle(client, msg);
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
wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, () => {
  console.log(`lily läuft auf http://localhost:${PORT}`);
});
