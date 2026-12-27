'use strict';

// Meldungen, Rückmeldungen und Sperren.
// Mit DATA_DIR bleiben sie über einen Neustart hinaus gespeichert, sonst stehen sie
// nur im Speicher und im Log.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DAY = 24 * 60 * 60 * 1000;
const KEEP_MS = 180 * DAY; // so lange bleiben Meldungen gespeichert (steht auch im Datenschutz)
const MAX_PER_KIND = 1000;
// Melden drei verschiedene Geräte dieselbe Person innerhalb einer Woche, ist sie für
// einen Tag gesperrt – auch wenn gerade niemand die Meldungen liest.
const AUTO_BAN_REPORTERS = 3;
const AUTO_BAN_WINDOW_MS = 7 * DAY;
const AUTO_BAN_MS = DAY;

const hash = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 32);

// Geräte-Kennung aus App oder Browser. Gespeichert wird nur ihr Hash.
function deviceKey(raw) {
  if (typeof raw !== 'string' || !/^[\w-]{16,128}$/.test(raw)) return null;
  return hash(`lily:${raw}`);
}

class Moderation {
  constructor({ dir = null, now = Date.now } = {}) {
    this.now = now;
    this.file = dir ? path.join(dir, 'moderation.json') : null;
    this.entries = []; // Meldungen und Rückmeldungen, älteste zuerst
    this.bans = new Map(); // Geräte-Hash -> { until (0 = dauerhaft), at, name, auto }
    this.onBan = () => {};
    this.load();
  }

  load() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    if (!fs.existsSync(this.file)) return;
    // Eine unlesbare Datei nicht überschreiben: lieber laut scheitern als Sperren verlieren.
    const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    this.entries = saved.entries;
    this.bans = new Map(saved.bans);
  }

  save() {
    this.prune();
    if (!this.file) return;
    // Erst daneben schreiben, dann tauschen – ein Absturz hinterlässt nie eine halbe Datei.
    const draft = `${this.file}.neu`;
    try {
      fs.writeFileSync(draft, JSON.stringify({ entries: this.entries, bans: [...this.bans] }));
      fs.renameSync(draft, this.file);
    } catch (err) {
      console.error('[Meldungen] Speichern fehlgeschlagen:', err.message);
    }
  }

  prune() {
    const now = this.now();
    const count = {};
    this.entries = this.entries
      .reverse()
      .filter((e) => now - e.at < KEEP_MS && (count[e.kind] = (count[e.kind] || 0) + 1) <= MAX_PER_KIND)
      .reverse();
    for (const [device, ban] of this.bans) if (ban.until && ban.until <= now) this.bans.delete(device);
  }

  add(kind, data) {
    const entry = { id: crypto.randomUUID(), kind, at: this.now(), open: true, ...data };
    this.entries.push(entry);
    // Ohne festen Speicher ist das Log die einzige Kopie, mit Speicher reicht ein Hinweis.
    console.warn(kind === 'report' ? '[Meldung]' : '[Rückmeldung]', this.file ? entry.id : JSON.stringify(entry));
    this.save();
    return entry;
  }

  /** against: { device, name, age, prompts } */
  report({ from, fromName, against, reason, note }) {
    const entry = this.add('report', { from, fromName, against, reason, note });
    if (!against.device || this.isBanned(against.device)) return entry;
    const since = this.now() - AUTO_BAN_WINDOW_MS;
    const reporters = new Set(this.entries
      .filter((e) => e.kind === 'report' && e.open && e.from && e.at > since && e.against.device === against.device)
      .map((e) => e.from));
    if (reporters.size >= AUTO_BAN_REPORTERS) this.ban(against.device, { ms: AUTO_BAN_MS, name: against.name, auto: true });
    return entry;
  }

  feedback({ from, text }) {
    return this.add('feedback', { from, text });
  }

  close(id) {
    const entry = this.entries.find((e) => e.id === id);
    if (!entry) return;
    entry.open = false;
    this.save();
  }

  /** ms = 0 sperrt dauerhaft. */
  ban(device, { ms = 0, name = '', auto = false } = {}) {
    const at = this.now();
    this.bans.set(device, { until: ms ? at + ms : 0, at, name, auto });
    this.save();
    this.onBan(device);
  }

  unban(device) {
    this.bans.delete(device);
    this.save();
  }

  /** Aktive Sperre oder null. */
  isBanned(device) {
    const ban = device ? this.bans.get(device) : null;
    return ban && (!ban.until || ban.until > this.now()) ? ban : null;
  }
}

module.exports = { Moderation, deviceKey, hash };
