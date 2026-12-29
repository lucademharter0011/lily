'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Datei der Datenbank mit open() öffnen. Ist sie kaputt, soll lily trotzdem starten: Die alte
 * bleibt als „.kaputt“ zum Nachsehen liegen. Geht es auch dann nicht, kommt null zurück.
 */
function openOrReset(file, label, open) {
  try {
    return open();
  } catch (err) {
    console.error(`[${label}] nicht lesbar, beginne neu:`, err.message);
  }
  try {
    for (const end of ['', '-wal', '-shm', '-journal']) {
      if (fs.existsSync(file + end)) fs.renameSync(file + end, `${file}.kaputt${end}`);
    }
    return open();
  } catch (err) {
    console.error(`[${label}] Festplatte geht nicht, nur im Arbeitsspeicher:`, err.message);
    return null;
  }
}

/** SQLite-Datei öffnen und mit setup(db) vorbereiten; bei einem Fehler bleibt nichts offen. */
function openDb(file, setup) {
  // Erst hier laden: Ohne DATA_DIR und Anmeldung läuft lily auch mit einem älteren Node.
  const { DatabaseSync } = require('node:sqlite');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    // Gelöschtes soll sofort weg sein: überschreiben statt nur freigeben, und kein WAL,
    // denn darin bliebe es noch lange stehen.
    db.exec('PRAGMA journal_mode = TRUNCATE; PRAGMA secure_delete = ON; PRAGMA foreign_keys = ON;');
    setup(db);
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

module.exports = { openDb, openOrReset };
