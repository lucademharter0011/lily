'use strict';

// Was in gespeicherten Chats noch auf jemanden wartet, übersteht hier einen Neustart:
// unzugestellte Nachrichten und der Hinweis, dass die andere Person den Chat gelöscht hat.
// Sobald nichts mehr wartet, ist der Chat hier wieder weg. Namen und Profile stehen nie
// drin, nur die Hashes der Geräte. Ohne DATA_DIR gibt es keinen Briefkasten.

const path = require('path');
const { openDb, openOrReset } = require('./db');

class Mailbox {
  constructor(file) {
    this.db = openDb(file, (db) => this.prepare(db));
  }

  prepare(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS chats (
        id TEXT PRIMARY KEY, members TEXT NOT NULL, gone_by TEXT, at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS messages (
        nr INTEGER PRIMARY KEY,
        chat TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
        id TEXT NOT NULL, sender TEXT NOT NULL, at INTEGER NOT NULL, content TEXT NOT NULL,
        UNIQUE (chat, id, sender)
      );
    `);
    this.sql = {
      chat: db.prepare(`INSERT INTO chats (id, members, gone_by, at) VALUES (?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET members = excluded.members, gone_by = excluded.gone_by, at = excluded.at`),
      forget: db.prepare('DELETE FROM chats WHERE id = ?'),
      add: db.prepare('INSERT OR IGNORE INTO messages (chat, id, sender, at, content) VALUES (?, ?, ?, ?, ?)'),
      remove: db.prepare('DELETE FROM messages WHERE chat = ? AND id = ? AND sender <> ?'),
      clear: db.prepare('DELETE FROM messages WHERE chat = ?'),
    };
  }

  // Klappt das Speichern nicht (Festplatte voll), läuft der Chat im Arbeitsspeicher weiter.
  run(work) {
    if (!this.db) return;
    try {
      work();
    } catch (err) {
      console.error('[Chats] Speichern fehlgeschlagen:', err.message);
    }
  }

  /** Alles, was beim letzten Mal noch gewartet hat: [{ id, members, goneBy, at, queue }] */
  load() {
    const chats = new Map();
    for (const c of this.db.prepare('SELECT * FROM chats').all()) {
      chats.set(c.id, { id: c.id, members: JSON.parse(c.members), goneBy: c.gone_by, at: c.at, queue: [] });
    }
    for (const m of this.db.prepare('SELECT * FROM messages ORDER BY nr').all()) {
      chats.get(m.chat).queue.push({ id: m.id, content: JSON.parse(m.content), at: m.at, from: m.sender });
    }
    return [...chats.values()];
  }

  /** Stand des Chats festhalten – oder ihn vergessen, wenn nichts mehr wartet. */
  save(id, { members, goneBy, at, queue }) {
    this.run(() => {
      if (!queue.length && !goneBy) return this.sql.forget.run(id);
      this.sql.chat.run(id, JSON.stringify([...members.keys()]), goneBy, at);
      if (goneBy) this.sql.clear.run(id);
    });
  }

  add(chat, m) {
    this.run(() => this.sql.add.run(chat, m.id, m.from, m.at, JSON.stringify(m.content)));
  }

  /** Zugestellt an das Gerät `to`. */
  remove(chat, id, to) {
    this.run(() => this.sql.remove.run(chat, id, to));
  }

  forget(id) {
    this.run(() => this.sql.forget.run(id));
  }

  close() {
    this.db?.close();
    this.db = null;
  }
}

function openMailbox(dir) {
  if (!dir) return null;
  const file = path.join(dir, 'chats.db');
  return openOrReset(file, 'Chats', () => {
    const box = new Mailbox(file);
    try {
      return { box, waiting: box.load() };
    } catch (err) {
      box.close(); // sonst bliebe die Datei offen
      throw err;
    }
  });
}

module.exports = { openMailbox };
