'use strict';

// Konten: Wer sich mit Google, Apple oder E-Mail anmeldet, bekommt hier ein Konto.
// Gespeichert wird nur ein Prüfwert der ID, E-Mail-Adresse oder Nummer, nie der Name, die
// Adresse oder die Nummer selbst. Welche Geräte dazugehören, steht dabei, damit eine Sperre auch dann gilt,
// wenn sich jemand mit demselben Konto auf einem anderen Gerät anmeldet.
//
// Jedes Konto braucht eine dieser Anmeldungen und eine bestätigte Nummer, und jede Nummer gehört
// zu genau einem Konto. Wer sich mit derselben Nummer auf einem anderen Weg anmeldet, landet
// deshalb wieder in seinem Konto.

const crypto = require('crypto');
const path = require('path');
const { hash } = require('./moderation');
const { openDb, openOrReset } = require('./db');

const DAY = 24 * 60 * 60 * 1000;
const KEEP_MS = 365 * DAY; // ohne Nutzung, steht auch im Datenschutz
const MAX_DEVICES = 10;
// Ein neuer Tag beginnt für alle um Mitternacht deutscher und österreichischer Zeit.
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });
const SESSION = /^[\w-]{43}$/;

const IDENTITIES = ['google', 'apple', 'email'];

const keyOf = ({ provider, id }) => hash(`lily-konto:${provider}:${id}`);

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
        CREATE TABLE IF NOT EXISTS plans (
          account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
          customer TEXT NOT NULL, subscription TEXT, until INTEGER NOT NULL DEFAULT 0, ends INTEGER NOT NULL DEFAULT 0
        );
        -- Weitere Anmeldewege: Prüfwert der Nummer oder Google-ID -> Konto
        CREATE TABLE IF NOT EXISTS aliases (
          id TEXT PRIMARY KEY, provider TEXT NOT NULL, account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE
        );
        -- Konten, deren ursprüngliche Nummer oder Google-ID nicht mehr gilt, weil sie geändert wurde
        CREATE TABLE IF NOT EXISTS detached (id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE);
        -- Bleibt bis zum nächsten Tag, auch wenn das Konto gelöscht wird: Sonst gäbe es
        -- mit Löschen und neu Anmelden beliebig viele Gratis-Swipes.
        CREATE TABLE IF NOT EXISTS swipes (account TEXT PRIMARY KEY, day TEXT NOT NULL, count INTEGER NOT NULL);
      `);
      const sql = (text) => db.prepare(text);
      this.sql = {
        add: sql('INSERT INTO accounts (id, provider, created, used) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING'),
        use: sql('UPDATE accounts SET used = ? WHERE id = ?'),
        remove: sql('DELETE FROM accounts WHERE id = ?'),
        prune: sql('DELETE FROM accounts WHERE used < ? AND id NOT IN (SELECT account FROM plans WHERE until > ?)'),
        exists: sql('SELECT 1 FROM accounts WHERE id = ?'),
        alias: sql('SELECT account FROM aliases WHERE id = ?'),
        aliases: sql('SELECT id FROM aliases WHERE account = ?'),
        moveAliases: sql('UPDATE aliases SET account = ? WHERE account = ?'),
        dropAliases: sql('DELETE FROM aliases WHERE account = ? AND provider = ?'),
        provider: sql('SELECT provider FROM accounts WHERE id = ? AND id NOT IN (SELECT id FROM detached)'),
        way: sql('SELECT id FROM aliases WHERE account = ? AND provider = ? ORDER BY rowid DESC LIMIT 1'),
        detach: sql('INSERT OR IGNORE INTO detached (id) VALUES (?)'),
        attach: sql('DELETE FROM detached WHERE id = ?'),
        addAlias: sql('INSERT INTO aliases (id, provider, account) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET account = excluded.account'),
        moveSessions: sql('UPDATE sessions SET account = ? WHERE account = ?'),
        moveDevices: sql('INSERT OR IGNORE INTO devices (account, device, used) SELECT ?, device, used FROM devices WHERE account = ?'),
        keepSwipes: sql(`INSERT INTO swipes (account, day, count) SELECT ?, day, count FROM swipes WHERE account = ? AND day = ?
          ON CONFLICT DO UPDATE SET count = CASE WHEN day = excluded.day THEN max(count, excluded.count) ELSE excluded.count END, day = excluded.day`),
        plan: sql('SELECT customer, subscription, until, ends FROM plans WHERE account = ?'),
        setCustomer: sql('INSERT INTO plans (account, customer) VALUES (?, ?) ON CONFLICT DO UPDATE SET customer = excluded.customer'),
        setPlan: sql(`INSERT INTO plans (account, customer, subscription, until, ends) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE
          SET customer = excluded.customer, subscription = excluded.subscription, until = excluded.until, ends = excluded.ends`),
        swipes: sql('SELECT count FROM swipes WHERE account = ? AND day = ?'),
        swipe: sql(`INSERT INTO swipes (account, day, count) VALUES (?, ?, 1) ON CONFLICT DO UPDATE
          SET count = CASE WHEN day = excluded.day THEN count + 1 ELSE 1 END, day = excluded.day`),
        oldSwipes: sql('DELETE FROM swipes WHERE day <> ?'),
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
    this.sql.prune.run(this.now() - KEEP_MS, this.now()); // ein laufendes Abo hält das Konto
    this.sql.oldSwipes.run(this.today());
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
    const key = keyOf({ provider, id });
    const now = this.now();
    let account = this.owner(key);
    if (!account && this.exists(key)) {
      // Diese Nummer oder Google-ID wurde bei ihrem alten Konto ersetzt und fängt neu an.
      account = crypto.randomBytes(32).toString('hex');
      this.sql.add.run(account, 'linked', now, now);
      this.sql.addAlias.run(key, provider, account);
      this.sql.keepSwipes.run(account, key, this.today());
    } else if (!account) {
      account = key;
      this.sql.add.run(account, provider, now, now);
    }
    this.touch(account, device);
    const session = crypto.randomBytes(32).toString('base64url');
    this.sql.addSession.run(hash(session), account);
    return { account, session };
  }

  /** Konto, in das diese Nummer oder Google-ID gerade führt, oder null */
  owner(key) {
    return this.sql.alias.get(key)?.account ?? (this.sql.provider.get(key) ? key : null);
  }

  /** Prüfwert der Nummer oder Google-ID, mit der man in dieses Konto kommt, oder null */
  way(account, provider) {
    return this.sql.way.get(account, provider)?.id ?? (this.sql.provider.get(account)?.provider === provider ? account : null);
  }

  hasPhone(account) {
    return Boolean(this.way(account, 'phone'));
  }

  hasIdentity(account) {
    return IDENTITIES.some((provider) => this.way(account, provider));
  }

  /**
   * Fürs Profil. Die kurzen Kennungen verraten nichts, an ihnen merkt ein Gerät nur, ob die
   * Nummer und E-Mail-Adresse noch stimmen, die es sich selbst gemerkt hat.
   */
  ways(account) {
    const tag = (provider) => this.way(account, provider)?.slice(0, 12) ?? null;
    return { phone: tag('phone'), google: tag('google'), apple: tag('apple'), email: tag('email') };
  }

  transaction(work) {
    this.db.exec('BEGIN');
    try {
      work();
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // Ein Konto ohne Nummer geht in einem anderen auf. Geräte ziehen mit, damit eine Sperre bleibt.
  merge(from, into) {
    const own = IDENTITIES.map((provider) => [this.way(from, provider), provider]).filter(([key]) => key);
    this.sql.moveSessions.run(into, from);
    this.sql.moveDevices.run(into, from);
    this.sql.keepSwipes.run(into, from, this.today());
    this.sql.moveAliases.run(into, from);
    this.sql.remove.run(from);
    for (const [key, provider] of own) this.sql.addAlias.run(key, provider, into);
  }

  /**
   * Bestätigte Nummer zur Anmeldung. Gibt das Konto zurück, das danach gilt: Hat die
   * Nummer schon eines, zieht die Anmeldung dorthin um. Ohne Nummer kann man weder
   * suchen noch bezahlen, deshalb gehen dabei kein Abo und keine Chats verloren.
   */
  linkPhone(account, id) {
    if (this.hasPhone(account)) return account;
    const key = keyOf({ provider: 'phone', id });
    const owner = this.owner(key);
    this.transaction(() => {
      if (owner) return void this.merge(account, owner);
      this.sql.addAlias.run(key, 'phone', account);
      this.sql.keepSwipes.run(account, key, this.today());
    });
    return owner ?? account;
  }

  /**
   * Neue bestätigte Nummer oder andere Anmeldung fürs selbe lily-Konto. Mit der alten
   * kommt man danach nicht mehr hinein, auch nicht, wenn sie von einem anderen Anbieter ist. false: gehört schon zu einem anderen Konto.
   */
  change(account, { provider, id }) {
    const key = keyOf({ provider, id });
    const owner = this.owner(key);
    const old = provider === 'phone' ? ['phone'] : IDENTITIES;
    if (owner === account && old.every((kind) => this.way(account, kind) === (kind === provider ? key : null))) return true;
    if (owner && owner !== account && this.hasPhone(owner)) return false;
    this.transaction(() => {
      // Angefangene Anmeldung ohne Nummer: Die gehört zur selben Person.
      if (owner && owner !== account) this.merge(owner, account);
      for (const kind of old) this.sql.dropAliases.run(account, kind);
      if (key === account) return void this.sql.attach.run(account);
      if (old.includes(this.sql.provider.get(account)?.provider)) this.sql.detach.run(account);
      this.sql.addAlias.run(key, provider, account);
      this.sql.keepSwipes.run(account, key, this.today());
    });
    return true;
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

  exists(account) {
    return Boolean(this.sql.exists.get(account));
  }

  // ---------- Swipes und Abo (billing.js) ----------

  today() {
    return dayFormat.format(this.now());
  }

  swipes(account) {
    return this.sql.swipes.get(account, this.today())?.count ?? 0;
  }

  countSwipe(account) {
    this.sql.swipe.run(account, this.today());
  }

  plan(account) {
    return this.sql.plan.get(account) || null;
  }

  setCustomer(account, customer) {
    this.sql.setCustomer.run(account, customer);
  }

  setPlan(account, { customer, subscription, until, ends }) {
    this.sql.setPlan.run(account, customer, subscription, until, ends ? 1 : 0);
  }

  /** keep: gesperrt. Dann bleibt das Konto stehen, sonst wäre die Sperre mit Löschen umgangen. */
  remove(account, { keep = false } = {}) {
    if (keep) return void this.sql.endSessions.run(account);
    // Das Gratis-Limit gilt auch, wenn man danach auf dem anderen Weg wiederkommt.
    for (const { id } of this.sql.aliases.all(account)) this.sql.keepSwipes.run(id, account, this.today());
    this.sql.remove.run(account);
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
