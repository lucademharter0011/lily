'use strict';
// Baut server/data/orte.tsv aus der Ortsliste von GeoNames (CC BY 4.0).
//   1. https://download.geonames.org/export/dump/cities500.zip laden und entpacken
//   2. node scripts/orte.js pfad/zu/cities500.txt

const fs = require('node:fs');
const path = require('node:path');

const ALL = new Set(['DE', 'AT', 'CH', 'LI', 'LU']); // hier alle Orte, sonst nur größere
const MIN_POPULATION = 15000;

const REGIONS = {
  DE: { '01': 'Baden-Württemberg', '02': 'Bayern', '03': 'Bremen', '04': 'Hamburg', '05': 'Hessen', '06': 'Niedersachsen', '07': 'Nordrhein-Westfalen', '08': 'Rheinland-Pfalz', '09': 'Saarland', 10: 'Schleswig-Holstein', 11: 'Brandenburg', 12: 'Mecklenburg-Vorpommern', 13: 'Sachsen', 14: 'Sachsen-Anhalt', 15: 'Thüringen', 16: 'Berlin' },
  AT: { '01': 'Burgenland', '02': 'Kärnten', '03': 'Niederösterreich', '04': 'Oberösterreich', '05': 'Salzburg', '06': 'Steiermark', '07': 'Tirol', '08': 'Vorarlberg', '09': 'Wien' },
};

// GeoNames nennt diese Städte auf Englisch oder in der Landessprache.
const GERMAN = {
  'DE:Munich': 'München', 'DE:Nuremberg': 'Nürnberg', 'DE:Cologne': 'Köln', 'DE:Hanover': 'Hannover', 'AT:Vienna': 'Wien', 'CH:Geneva': 'Genf',
  'IT:Bolzano': 'Bozen', 'IT:Merano': 'Meran', 'IT:Bressanone': 'Brixen', 'IT:Trento': 'Trient', 'IT:Rome': 'Rom', 'IT:Milan': 'Mailand', 'IT:Venice': 'Venedig', 'IT:Florence': 'Florenz', 'IT:Naples': 'Neapel', 'IT:Turin': 'Turin', 'IT:Trieste': 'Triest', 'IT:Genoa': 'Genua',
  'CZ:Prague': 'Prag', 'CZ:Brno': 'Brünn', 'PL:Warsaw': 'Warschau', 'PL:Kraków': 'Krakau', 'PL:Wrocław': 'Breslau', 'PL:Gdańsk': 'Danzig', 'PL:Poznań': 'Posen', 'PL:Szczecin': 'Stettin',
  'FR:Strasbourg': 'Straßburg', 'FR:Nice': 'Nizza', 'BE:Brussels': 'Brüssel', 'BE:Liège': 'Lüttich', 'BE:Antwerpen': 'Antwerpen', 'NL:The Hague': 'Den Haag', 'LU:Luxembourg': 'Luxemburg',
  'DK:Copenhagen': 'Kopenhagen', 'PT:Lisbon': 'Lissabon', 'GR:Athens': 'Athen', 'RU:Moscow': 'Moskau', 'RO:Bucharest': 'Bukarest', 'RS:Belgrade': 'Belgrad', 'HU:Győr': 'Raab', 'SK:Bratislava': 'Pressburg', 'SI:Ljubljana': 'Laibach', 'SI:Maribor': 'Marburg an der Drau',
};
const KEEP_LOCAL = new Set(['HU:Győr', 'SK:Bratislava', 'SI:Ljubljana', 'SI:Maribor']); // heute sagt man es so, gesucht wird beides

const countries = new Intl.DisplayNames(['de'], { type: 'region' });
const near = (a, b) => Math.abs(a.lat - b.lat) < 0.06 && Math.abs(a.lon - b.lon) < 0.09;

const rows = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map((line) => {
  const r = line.split('\t');
  return { id: Number(r[0]), name: r[1], lat: Number(r[4]), lon: Number(r[5]), code: r[7], cc: r[8], admin: r[10], pop: Number(r[14]) || 0 };
});

const places = rows
  .filter((p) => !['PPLH', 'PPLQ', 'PPLW', 'PPLCH'].includes(p.code)) // verlassene Orte
  .filter((p) => ALL.has(p.cc) || (p.pop >= MIN_POPULATION && p.code !== 'PPLX'))
  .map((p) => {
    const german = GERMAN[`${p.cc}:${p.name}`];
    const local = KEEP_LOCAL.has(`${p.cc}:${p.name}`);
    const region = REGIONS[p.cc]?.[p.admin] || (p.cc === 'CH' ? `Schweiz, ${p.admin}` : countries.of(p.cc));
    return { ...p, name: german && !local ? german : p.name, also: german && german !== p.name ? (local ? german : p.name) : '', region };
  })
  .sort((a, b) => (ALL.has(b.cc) - ALL.has(a.cc)) || b.pop - a.pop || a.id - b.id); // DACH zuerst, dann nach Größe

// Viele Orte stehen doppelt drin, einmal als Ort und einmal als Gemeinde.
const seen = new Map();
const unique = places.filter((p) => {
  const key = `${p.name}|${p.region}`;
  const same = seen.get(key) || [];
  if (same.some((o) => near(o, p))) return false;
  seen.set(key, [...same, p]);
  return true;
});

const out = path.join(__dirname, '..', 'server', 'data', 'orte.tsv');
fs.writeFileSync(out, `${unique.map((p) => [p.id, p.name, p.region, p.lat.toFixed(2), p.lon.toFixed(2), p.also].join('\t')).join('\n')}\n`);
console.log(`${unique.length} Orte in ${out}`);
