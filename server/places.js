'use strict';

// Orte suchen und Entfernungen berechnen. Die Liste stammt von GeoNames (CC BY 4.0),
// siehe scripts/orte.js. So erfährt kein fremder Kartendienst, wo jemand wohnt.

const fs = require('node:fs');
const path = require('node:path');
const { aliasesOf, transliterate } = require('./ortsnamen');

const MAX_RESULTS = 6;
const MIN_RANGE = 10; // km, kleiner würde zu genau verraten, wo jemand wohnt
const MAX_RANGE = 500;
const CITY_STATES = ['Berlin', 'Hamburg', 'Wien'];

/** „München“, „Muenchen“ und „munchen“ sind dasselbe, „Sankt“ und „St.“ auch. */
function normalize(text) {
  return text
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([aou])e/g, '$1')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\bsankt\b/g, 'st')
    .trim();
}

const places = []; // die wichtigsten zuerst
for (const line of fs.readFileSync(path.join(__dirname, 'data', 'orte.tsv'), 'utf8').split(/\r?\n/)) {
  if (!line) continue;
  const [, name, region, lat, lon, also] = line.split('\t');
  places.push({ name, region, lat: Number(lat), lon: Number(lon), key: normalize(name), also: [also, ...aliasesOf(name)].filter(Boolean).map(normalize) });
}

/** Standort aus dem Profil: { lat, lon }, auf etwa einen Kilometer gerundet, sonst null */
function cleanSpot(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const { lat, lon } = raw;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 };
}

const cleanRange = (km) => (Number.isInteger(km) && km >= MIN_RANGE && km <= MAX_RANGE ? km : 0); // 0 = überall

/** Name des nächsten Ortes, höchstens 60 km entfernt */
function nearestPlace(spot) {
  const width = Math.cos((spot.lat * Math.PI) / 180);
  let best = null;
  let least = Infinity;
  for (const p of places) {
    const dy = p.lat - spot.lat;
    const dx = (p.lon - spot.lon) * width;
    const d = dx * dx + dy * dy;
    if (d < least) [best, least] = [p, d];
  }
  if (!best || distance(best, spot) > 60) return null;
  // „Mitte“ allein sagt nichts, „Mitte, Berlin“ schon.
  return CITY_STATES.includes(best.region) && best.name !== best.region ? `${best.name}, ${best.region}` : best.name;
}

/** -> [{ name, region, lat, lon }]: erst genau dieser Name, dann Namen, die so beginnen */
function searchPlaces(text) {
  const q = typeof text === 'string' ? normalize(text.slice(0, 60)) : '';
  if (q.length < 2) return [];
  const found = find(q);
  return found.length || !/[а-я]/.test(q) ? found : find(normalize(transliterate(text.slice(0, 60))));
}

function find(q) {
  if (q.length < 2) return [];
  const exact = [];
  const starts = [];
  const inside = [];
  for (const p of places) {
    if (p.key === q || p.also.includes(q)) exact.push(p);
    else if (p.key.startsWith(q) || p.also.some((a) => a.startsWith(q))) starts.push(p);
    else if (inside.length < MAX_RESULTS && p.key.includes(` ${q}`)) inside.push(p);
    if (exact.length >= MAX_RESULTS) break;
  }
  return [...exact, ...starts, ...inside].slice(0, MAX_RESULTS).map(({ name, region, lat, lon }) => ({ name, region, lat, lon }));
}

/** Luftlinie in km */
function distance(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Absichtlich grob, damit niemand den Wohnort herausrechnen kann. 0 heißt: unter 10 km. */
function roughDistance(a, b) {
  const km = distance(a, b);
  if (km < 10) return 0;
  const step = km < 100 ? 10 : 50;
  return Math.round(km / step) * step;
}

module.exports = { cleanSpot, cleanRange, nearestPlace, searchPlaces, distance, roughDistance };
