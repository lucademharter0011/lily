'use strict';

// Konten: Wer sich mit Google oder Telefonnummer anmeldet, bekommt hier ein Konto.
// Gespeichert wird nur ein Prüfwert der Google-ID oder Nummer, nie Name, E-Mail oder die
// Nummer selbst. Welche Geräte dazugehören, steht dabei, damit eine Sperre auch dann gilt,
// wenn sich jemand mit demselben Konto auf einem anderen Gerät anmeldet.

const crypto = require('crypto');
const path = require('path');
const { hash } = require('./moderation');
const { openDb, openOrReset } = require('./db');

const DAY = 24 * 60 * 60 * 1000;
const KEEP_MS = 365 * DAY; // ohne Nutzung, steht auch im Datenschutz
const MAX_DEVICES = 10;
const SESSION = /^[\w-]{43}$/;

class Accounts {
  constructor(file, { now = Date.now } = {}) {
    this.now = now;
    this.db = openDb(file, (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS accounts (
          id TEXT PRIMARY KEY, provider TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS devices (
          account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
          device TEXT NOT NULL, used INTEGER NOT NULL, PRIMARY KEY (account, device)
        );
      `);
      const sql = (text) => db.prepare(text);
      this.sql = {
        add: sql('INSERT INTO accounts (id, provider, created, used) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING'),
        use: sql('UPDATE accounts SET used = ? WHERE id = ?'),
        remove: sql('DELETE FROM accounts WHERE id = ?'),
        prune: sql('DELETE FROM accounts WHERE used < ?'),
        addSession: sql('INSERT INTO sessions (id, account) VALUES (?, ?)'),
        session: sql('SELECT account FROM sessions WHERE id = ?'),
        endSession: sql('DELETE FROM sessions WHERE id = ?'),
        endSessions: sql('DELETE FROM sessions WHERE account = ?'),
        addDevice: sql('INSERT INTO devices (account, device, used) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET used = excluded.used'),
        devices: sql('SELECT device FROM devices WHERE account = ?'),
        fewDevices: sql(`DELETE FROM devices WHERE account = ?1 AND device NOT IN
          (SELECT device FROM devices WHERE account = ?1 ORDER BY used DESC, rowid DESC LIMIT ${MAX_DEVICES})`),
      };
    });
    this.prune();
  }

  prune() {
    this.sql.prune.run(this.now() - KEEP_MS);
  }

  touch(account, device) {
    const now = this.now();
    this.sql.use.run(now, account);
    if (!device) return;
    this.sql.addDevice.run(account, device, now);
    this.sql.fewDevices.run(account);
  }

  /** Nach geprüfter Anmeldung: Konto finden oder anlegen. Die Sitzung kennt danach nur das Gerät. */
  login({ provider, id }, device) {
    this.prune();
    const account = hash(`lily-konto:${provider}:${id}`);
    const now = this.now();
    this.sql.add.run(account, provider, now, now);
    this.touch(account, device);
    const session = crypto.randomBytes(32).toString('base64url');
    this.sql.addSession.run(hash(session), account);
    return { account, session };
  }

  /** Konto zur Sitzung oder null. */
  resume(session, device) {
    if (typeof session !== 'string' || !SESSION.test(session)) return null;
    const row = this.sql.session.get(hash(session));
    if (!row) return null;
    this.touch(row.account, device);
    return row.account;
  }

  logout(session) {
    if (typeof session === 'string') this.sql.endSession.run(hash(session));
  }

  devices(account) {
    return this.sql.devices.all(account).map((row) => row.device);
  }

  /** keep: gesperrt. Dann bleibt das Konto stehen, sonst wäre die Sperre mit Löschen umgangen. */
  remove(account, { keep = false } = {}) {
    if (keep) this.sql.endSessions.run(account);
    else this.sql.remove.run(account);
  }

  close() {
    this.db.close();
  }
}

function openAccounts(dir, options) {
  const memory = () => new Accounts(':memory:', options);
  if (!dir) return memory();
  const file = path.join(dir, 'accounts.db');
  return openOrReset(file, 'Konten', () => new Accounts(file, options)) || memory();
}

module.exports = { openAccounts };
