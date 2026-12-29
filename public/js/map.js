// Kleine Karte: Die Nadel steht fest in der Mitte, man schiebt die Karte darunter. Der Kreis
// zeigt den Umkreis. Die Daten kommen von OpenFreeMap (https://openfreemap.org), gezeichnet
// wird hier auf dem Gerät. Farben und Schrift stehen in mapstyle.js.

import { LAND, prepare, drawTile, drawLabels } from './mapstyle.js';

const SOURCE = 'https://tiles.openfreemap.org/planet';
const MAX_TILES = 48; // so viele Kacheln bleiben im Speicher
const SIZE = 256;
const MIN_ZOOM = 3;
const MAX_ZOOM = 14; // genauer als etwa 1 km merkt sich lily ohnehin nichts
const EQUATOR = 40075016.686; // m

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

// Web-Mercator, die ganze Welt ist 1 x 1
const toWorld = ({ lat, lon }) => {
  const s = Math.sin((clamp(lat, -85, 85) * Math.PI) / 180);
  return { x: (lon + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
};
const toPlace = ({ x, y }) => ({
  lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
  lon: (x - Math.floor(x)) * 360 - 180,
});

/** onMove({ lat, lon }): Die Person hat die Karte verschoben. */
export function createMap(root, { onMove }) {
  const canvas = root.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const circle = root.querySelector('.map-circle');
  const tiles = new Map(); // "z/x/y" -> { data, loading, failed }
  const pointers = new Map(); // Finger auf der Karte
  let center = toWorld({ lat: 49.5, lon: 11.5 });
  let km = 0;
  let zoom = 5;
  let width = 0;
  let height = 0;
  let moved = false;
  let timer = null;
  let frame = 0;
  let address = null; // Promise mit der Adresse der aktuellen Kartendaten

  // Ein Meter in der Natur, gemessen in „Welten“
  const metre = () => 1 / (EQUATOR * Math.cos((toPlace(center).lat * Math.PI) / 180));

  /** So nah heran, dass der ganze Kreis zu sehen ist. */
  function fit() {
    if (!width) return;
    zoom = km ? clamp(Math.log2((Math.min(width, height) * 0.42) / (km * 1000 * metre() * SIZE)), MIN_ZOOM, MAX_ZOOM) : 5;
  }

  /** Kacheln, die man gerade sieht. Eine ist 256 bis 512 Pixel breit. */
  function visible() {
    const z = clamp(Math.ceil(zoom) - 1, 1, 14);
    const count = 2 ** z;
    const size = (SIZE * 2 ** zoom) / count;
    const range = (c, length) => [Math.floor(c * count - length / 2 / size), Math.floor(c * count + length / 2 / size)];
    const [x0, x1] = range(center.x, width);
    const [y0, y1] = range(center.y, height);
    const list = [];
    for (let y = Math.max(0, y0); y <= Math.min(count - 1, y1); y++) {
      for (let x = x0; x <= x1; x++) {
        list.push({ z, x: ((x % count) + count) % count, y, size, left: width / 2 + x * size - center.x * count * size, top: height / 2 + (y - center.y * count) * size });
      }
    }
    return list;
  }

  function draw() {
    frame = 0;
    if (!width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const [w, h] = [Math.round(width * dpr), Math.round(height * dpr)];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = LAND;
    ctx.fillRect(0, 0, width, height);

    const labels = [];
    for (const spot of visible()) {
      // Fehlt eine Kachel noch, hilft so lange ein Ausschnitt aus einer gröberen.
      for (let up = 0; up <= Math.min(5, spot.z); up++) {
        const n = 2 ** up;
        const [x, y] = [Math.floor(spot.x / n), Math.floor(spot.y / n)];
        const tile = tiles.get(`${spot.z - up}/${x}/${y}`)?.data;
        if (!tile) continue;
        const box = { size: spot.size * n, left: spot.left - (spot.x - x * n) * spot.size, top: spot.top - (spot.y - y * n) * spot.size };
        drawTile(ctx, tile, box, spot, zoom);
        for (const l of tile.labels) {
          const at = { x: box.left + l.x * box.size, y: box.top + l.y * box.size };
          const inside = at.x >= spot.left && at.x < spot.left + spot.size && at.y >= spot.top && at.y < spot.top + spot.size;
          if (inside) labels.push({ ...l, ...at });
        }
        break;
      }
    }
    const [cx, cy] = [width / 2, height / 2];
    const far = 9999;
    drawLabels(ctx, labels, [
      [cx - 15, cy - 34, cx + 15, cy - 8], // Nadel
      [width - 52, 0, far, 96], // Zoom-Knöpfe
      [width - 180, height - 22, far, far], // Quellenangabe
      [-far, -far, 0, far], [width, -far, far, far], [-far, -far, far, 0], [-far, height, far, far], // nichts am Rand abschneiden
    ], zoom);

    const r = km * 1000 * metre() * SIZE * 2 ** zoom;
    circle.hidden = !km;
    circle.style.width = `${2 * r}px`;
    circle.style.height = `${2 * r}px`;
  }

  const redraw = () => { frame ||= requestAnimationFrame(draw); };

  // Die Adresse enthält das Datum der Kartendaten und ändert sich jede Woche.
  function findAddress() {
    address ||= fetch(SOURCE, { credentials: 'omit' })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`Karte antwortet mit ${res.status}`))))
      .then(({ tiles: [url] }) => {
        if (!url.startsWith('https://tiles.openfreemap.org/')) throw new Error('Unbekannte Adresse für die Karte');
        return url;
      })
      .catch((err) => {
        address = null; // beim nächsten Mal neu versuchen
        throw err;
      });
    return address;
  }

  async function loadTile({ z, x, y }) {
    const key = `${z}/${x}/${y}`;
    const known = tiles.get(key);
    if (known) {
      tiles.delete(key); // gerade gebraucht: ans Ende, vorn fliegt zuerst raus
      tiles.set(key, known);
      if (known.data || known.loading || Date.now() - known.failed < 3000) return;
    }
    const tile = { data: null, loading: true, failed: 0 };
    tiles.set(key, tile);
    try {
      const url = (await findAddress()).replace('{z}', z).replace('{x}', x).replace('{y}', y);
      const res = await fetch(url, { credentials: 'omit' });
      if (!res.ok) throw new Error(`Karte antwortet mit ${res.status}`);
      tile.data = prepare(new Uint8Array(await res.arrayBuffer()));
    } catch (err) {
      console.warn('[Karte]', err.message);
      tile.failed = Date.now();
    }
    tile.loading = false;
    redraw();
  }

  function load() {
    if (!width) return;
    visible().forEach(loadTile);
    for (const key of tiles.keys()) {
      if (tiles.size <= MAX_TILES) break;
      tiles.delete(key);
    }
    redraw();
  }

  function refresh() {
    redraw();
    clearTimeout(timer);
    timer = setTimeout(load, 120); // beim Ziehen nicht jede Zwischenstufe laden
  }

  function shift(dx, dy) {
    const world = SIZE * 2 ** zoom;
    center = { x: center.x - dx / world, y: clamp(center.y - dy / world, 0.05, 0.95) };
    center.x -= Math.floor(center.x);
    moved = true;
  }

  function settle() {
    if (!moved) return;
    moved = false;
    onMove(toPlace(center));
  }

  function zoomBy(steps) {
    zoom = clamp(zoom + steps, MIN_ZOOM, MAX_ZOOM);
    refresh();
  }

  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  root.addEventListener('pointerdown', (e) => {
    if (e.target.closest('a, button') || pointers.size >= 2) return;
    root.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  root.addEventListener('pointermove', (e) => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    const before = pointers.size === 2 ? spread() : 0;
    const now = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, now);
    if (before) zoom = clamp(zoom + Math.log2(Math.max(spread(), 1) / Math.max(before, 1)), MIN_ZOOM, MAX_ZOOM);
    else if (now.x !== last.x || now.y !== last.y) shift(now.x - last.x, now.y - last.y);
    refresh();
  });
  for (const type of ['pointerup', 'pointercancel']) {
    root.addEventListener(type, (e) => {
      if (pointers.delete(e.pointerId) && !pointers.size) settle();
    });
  }
  root.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key];
    if (e.target !== root || (!step && !['+', '-'].includes(e.key))) return;
    e.preventDefault();
    if (!step) return void zoomBy(e.key === '+' ? 1 : -1);
    shift(...step);
    refresh();
    settle();
  });
  root.querySelector('[data-zoom="1"]').addEventListener('click', () => zoomBy(1));
  root.querySelector('[data-zoom="-1"]').addEventListener('click', () => zoomBy(-1));

  // Erst wenn die Karte wirklich zu sehen ist, lädt sie Daten.
  new ResizeObserver(() => {
    const first = !width;
    width = root.clientWidth;
    height = root.clientHeight;
    if (!width) return;
    if (first) fit();
    load();
  }).observe(root);

  return {
    show(spot) {
      center = toWorld(spot);
      fit();
      refresh();
    },
    setRange(next) {
      km = next;
      fit();
      refresh();
    },
  };
}
