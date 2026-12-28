// Kleine Karte: Die Nadel steht fest in der Mitte, man schiebt die Karte darunter. Der Kreis
// zeigt den Umkreis. Kartenbilder kommen von OpenStreetMap, geladen wird nur, was man sieht:
// https://operations.osmfoundation.org/policies/tiles/

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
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
  const layer = root.querySelector('.map-tiles');
  const circle = root.querySelector('.map-circle');
  const tiles = new Map(); // "z/x/y" -> img
  const pointers = new Map(); // Finger auf der Karte
  let center = toWorld({ lat: 49.5, lon: 11.5 });
  let km = 0;
  let zoom = 5;
  let width = 0;
  let height = 0;
  let moved = false;
  let timer = null;
  let current = new Set(); // die Bilder, die gerade gebraucht werden

  // Ein Meter in der Natur, gemessen in „Welten“
  const metre = () => 1 / (EQUATOR * Math.cos((toPlace(center).lat * Math.PI) / 180));

  /** So nah heran, dass der ganze Kreis zu sehen ist. */
  function fit() {
    if (!width) return;
    zoom = km ? clamp(Math.log2((Math.min(width, height) * 0.42) / (km * 1000 * metre() * SIZE)), MIN_ZOOM, MAX_ZOOM) : 5;
  }

  function place() {
    const world = SIZE * 2 ** zoom; // Breite der Welt in Pixeln
    for (const [key, img] of tiles) {
      const [z, x, y] = key.split('/').map(Number);
      const size = world / 2 ** z;
      img.style.transform = `translate(${width / 2 + x * size - center.x * world}px, ${height / 2 + y * size - center.y * world}px) scale(${size / SIZE})`;
    }
    const r = km * 1000 * metre() * world;
    circle.hidden = !km;
    circle.style.width = `${2 * r}px`;
    circle.style.height = `${2 * r}px`;
  }

  function load() {
    if (!width) return;
    const z = Math.round(zoom);
    const count = 2 ** z;
    const size = (SIZE * 2 ** zoom) / count;
    const range = (c, length) => [Math.floor(c * count - length / 2 / size), Math.floor(c * count + length / 2 / size)];
    const [x0, x1] = range(center.x, width);
    const [y0, y1] = range(center.y, height);
    const wanted = new Set();
    for (let y = Math.max(0, y0); y <= Math.min(count - 1, y1); y++) for (let x = x0; x <= x1; x++) wanted.add(`${z}/${x}/${y}`);

    const waiting = [];
    for (const key of wanted) {
      if (tiles.has(key)) continue;
      const [, x, y] = key.split('/').map(Number);
      const img = new Image(SIZE, SIZE);
      img.alt = '';
      img.draggable = false;
      img.referrerPolicy = 'strict-origin-when-cross-origin'; // OpenStreetMap will wissen, welche Seite lädt
      waiting.push(new Promise((resolve) => {
        img.onload = resolve;
        img.onerror = () => { img.style.visibility = 'hidden'; resolve(); };
      }));
      img.src = TILES.replace('{z}', z).replace('{x}', ((x % count) + count) % count).replace('{y}', y);
      tiles.set(key, img);
      layer.append(img);
    }
    // Alte Bilder bleiben, bis die neuen da sind, sonst blitzt die Karte weiß auf.
    current = wanted;
    const drop = () => {
      if (current !== wanted) return; // inzwischen weitergeschoben
      for (const [key, img] of tiles) {
        if (current.has(key)) continue;
        img.remove();
        tiles.delete(key);
      }
    };
    Promise.all(waiting).then(drop);
    place();
  }

  function refresh() {
    place();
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

  // Erst wenn die Karte wirklich zu sehen ist, fragt sie nach Bildern.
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
