'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Die Datei ist für den Browser, Node hielte sie sonst für ein altes Modul.
const source = fs.readFileSync(path.join(__dirname, '../public/js/maptile.js'), 'utf8');
const load = () => import(`data:text/javascript,${encodeURIComponent(source)}`);

// Kleinste Kartendatei von Hand: jedes Feld ist [Nummer, Inhalt], Zahlen bleiben unter 128.
const field = (n, content) => (typeof content === 'number' ? [n << 3, content] : [(n << 3) | 2, content.length, ...content]);
const text = (s) => [...Buffer.from(s)];
const layer = (name, geometry) => field(3, [
  ...field(1, text(name)),
  ...field(2, [...field(2, [0, 0]), ...field(3, 3), ...field(4, geometry)]),
  ...field(3, text('class')),
  ...field(4, field(1, text('Seeä'))),
  ...field(5, 100),
]);
const SQUARE = [9, 4, 6, 18, 20, 0, 0, 19, 15]; // nach 2,3, dann 10 rechts, 10 hoch, schließen

test('Kartendaten lesen: Ebenen, Eigenschaften und Formen', async () => {
  const { readTile, trace } = await load();
  const bytes = Uint8Array.from([...layer('water', SQUARE), ...layer('poi', SQUARE)]);
  const tile = readTile(bytes, new Set(['water']));
  assert.deepEqual(Object.keys(tile), ['water']);
  assert.equal(tile.water.extent, 100);
  const [lake] = tile.water.features;
  assert.equal(lake.type, 3);
  assert.deepEqual(lake.props, { class: 'Seeä' });
  const steps = [];
  trace(lake.geometry, { moveTo: (x, y) => steps.push(['M', x, y]), lineTo: (x, y) => steps.push(['L', x, y]), closePath: () => steps.push(['Z']) });
  assert.deepEqual(steps, [['M', 2, 3], ['L', 12, 3], ['L', 12, -7], ['Z']]);
});

test('Kaputte Kartendaten brechen ab, statt endlos zu lesen', async () => {
  const { readTile } = await load();
  assert.throws(() => readTile(Uint8Array.from(layer('water', SQUARE).slice(0, -8)), new Set(['water'])));
  assert.deepEqual(readTile(new Uint8Array(0), new Set(['water'])), {});
});
