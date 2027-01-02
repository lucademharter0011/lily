'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Lobby, validateProfile } = require('../server/lobby');
const { searchPlaces, nearestPlace, distance, roughDistance } = require('../server/places');

const first = (q) => searchPlaces(q)[0];
const near = (value, expected, by) => assert.ok(Math.abs(value - expected) <= by, `${value} statt ${expected}`);

function person(lobby, name, city, range) {
  const sent = [];
  const client = lobby.connect({ readyState: 1, send: (raw) => sent.push(JSON.parse(raw)) });
  return {
    last: (type) => sent.findLast((m) => m.type === type),
    send: (msg) => lobby.handle(client, msg),
    join: (r = range) => lobby.handle(client, { type: 'join', profile: { name, age: 30, gender: 'd', seeking: 'all', ...(city && { place: first(city) }), range: r } }),
  };
}

test('Ortssuche: Umlaute, Schreibweisen und wichtige Städte zuerst', () => {
  for (const q of ['München', 'muenchen', 'MUNCHEN', 'Munich', 'münch']) assert.equal(first(q).name, 'München', q);
  assert.deepEqual(first('Wien'), { name: 'Wien', region: 'Wien', lat: 48.21, lon: 16.37 });
  assert.equal(first('st. gallen').name, first('sankt gallen').name);
  assert.equal(first('köln').name, 'Köln');
  assert.equal(first('Graz').region, 'Steiermark');
  assert.equal(first('prag').name, 'Prag');
  assert.ok(searchPlaces('ber').length <= 6);
});

test('Ortssuche: auch auf Englisch, Spanisch und Russisch', () => {
  const wanted = { Вена: 'Wien', Кёльн: 'Köln', кельн: 'Köln', мюнх: 'München', Дармштадт: 'Darmstadt', Вупперталь: 'Wuppertal', Viena: 'Wien', Colonia: 'Köln', Cologne: 'Köln', Múnich: 'München', Прага: 'Prag', Londres: 'London' };
  for (const [q, name] of Object.entries(wanted)) assert.equal(first(q)?.name, name, q);
  assert.deepEqual(searchPlaces('ъъъъ'), []);
});

test('Ortssuche: Unsinn ergibt nichts', () => {
  for (const q of ['', 'x', '  ', '<b>', 'qqqqqq', null, 5, {}, '.*']) assert.deepEqual(searchPlaces(q), []);
});

test('Entfernung: Luftlinie, für andere nur gerundet', () => {
  const [wien, graz, berlin] = ['wien', 'graz', 'berlin'].map(first);
  near(distance(wien, graz), 145, 5);
  near(distance(wien, berlin), 524, 8);
  assert.equal(roughDistance(wien, wien), 0);
  assert.equal(roughDistance(wien, graz), 150);
});

test('Umkreis muss für beide passen', () => {
  const pairs = [
    ['Wien', 200, 'Graz', 200, true],
    ['Wien', 200, 'Graz', 50, false],
    ['Wien', 50, 'Graz', 0, false],
    ['Wien', 0, 'Berlin', 0, true],
    ['Wien', 10, 'Wien', 10, true],
    ['Wien', 0, null, 0, true], // ältere App ohne Stadt
    ['Wien', 100, null, 0, false],
  ];
  for (const [cityA, rangeA, cityB, rangeB, expected] of pairs) {
    const lobby = new Lobby();
    const [a, b] = [person(lobby, 'A', cityA, rangeA), person(lobby, 'B', cityB, rangeB)];
    a.join();
    b.join();
    assert.equal(Boolean(a.last('paired')), expected, `${cityA} ${rangeA} / ${cityB} ${rangeB}`);
  }
});

test('Andere sehen nur die ungefähre Entfernung, nie die Stadt', () => {
  const lobby = new Lobby();
  const [a, b] = [person(lobby, 'A', 'Wien', 0), person(lobby, 'B', 'Graz', 0)];
  a.join();
  b.join();
  assert.deepEqual(a.last('paired').partner, { name: 'B', age: 30, prompts: [], distance: 150 });
  assert.doesNotMatch(JSON.stringify(a.last('paired')), /Graz|lat|lon/);
});

test('Überall suchen hebt den Umkreis auf, ohne neu zu verbinden', () => {
  const lobby = new Lobby();
  const [a, b] = [person(lobby, 'A', 'Wien', 50), person(lobby, 'B', 'Berlin', 0)];
  a.join();
  b.join();
  assert.equal(a.last('paired'), undefined);
  a.join(0);
  assert.ok(a.last('paired') && b.last('paired'));
});

test('Unsinnige Standorte und Umkreise zählen nicht, echte werden gerundet', () => {
  const base = { name: 'A', age: 30, gender: 'd', seeking: 'all' };
  for (const place of [null, 5, 'Wien', {}, { lat: '48', lon: 16 }, { lat: 91, lon: 0 }, { lat: 0, lon: NaN }]) {
    const profile = validateProfile({ ...base, place, range: 50 });
    assert.equal(profile.place, null);
    assert.equal(profile.range, 0);
  }
  const place = { lat: 48.20849, lon: 16.37208, name: 'Zuhause' };
  assert.deepEqual(validateProfile({ ...base, place, range: 50 }).place, { lat: 48.21, lon: 16.37 });
  for (const range of [1, 9, 501, 20.5, '50', -10, undefined]) assert.equal(validateProfile({ ...base, place, range }).range, 0);
});

test('Zu einer Stelle auf der Karte gibt es den nächsten Ort', () => {
  assert.equal(nearestPlace({ lat: 47.07, lon: 15.44 }), 'Graz');
  assert.equal(nearestPlace({ lat: 40, lon: -40 }), null); // Atlantik
  const a = person(new Lobby(), 'A');
  a.send({ type: 'place:near', lat: 47.0707, lon: 15.4395 });
  assert.deepEqual(a.last('place:near'), { type: 'place:near', lat: 47.07, lon: 15.44, name: 'Graz' });
  a.send({ type: 'place:near', lat: 'x' });
});
