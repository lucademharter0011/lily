// So sieht die Karte aus: ruhig und aufgeräumt, in den Farben von lily.

import { lang } from './i18n.js';
import { readTile, trace } from './maptile.js';

export const LAND = '#1a1523';
const FONT = '-apple-system, ui-rounded, system-ui, "Segoe UI", Roboto, sans-serif';

// Von unten nach oben. min: ab dieser Zoomstufe, width: Strichbreite in Pixeln je nach Zoom
const between = (z, z0, a, z1, b) => a + (b - a) * Math.min(1, Math.max(0, (z - z0) / (z1 - z0)));
const is = (...classes) => (p) => classes.includes(p.class);
const surface = (p) => p.brunnel !== 'tunnel';
const STYLE = [
  { layer: 'landuse', fill: '#221b2d', test: is('residential', 'suburb', 'neighbourhood', 'commercial', 'industrial', 'retail') },
  { layer: 'landcover', fill: '#231a38', test: is('wood', 'grass') },
  { layer: 'park', fill: '#271c40' },
  { layer: 'landcover', fill: '#352d47', test: is('ice') },
  { layer: 'water', fill: '#43398c', test: surface },
  { layer: 'waterway', stroke: '#43398c', test: (p) => surface(p) && ['river', 'canal'].includes(p.class), width: (z) => between(z, 7, 0.6, 14, 4) },
  { layer: 'building', fill: '#2b2338', min: 14 },
  { layer: 'boundary', stroke: 'rgba(180, 140, 255, .28)', min: 6, test: (p) => p.admin_level === 4 && !p.maritime, width: () => 1, dash: [3, 3] },
  { layer: 'transportation', stroke: '#352b43', min: 12.5, test: is('minor', 'service'), width: (z) => between(z, 12, 0.5, 15, 3) },
  { layer: 'transportation', stroke: '#43364f', min: 10, test: is('secondary', 'tertiary'), width: (z) => between(z, 10, 0.5, 15, 4.5) },
  { layer: 'transportation', stroke: '#57456a', min: 8, test: is('trunk', 'primary'), width: (z) => between(z, 8, 0.5, 15, 6) },
  { layer: 'transportation', stroke: '#1a1523', min: 9, test: is('motorway'), width: (z) => between(z, 9, 2.6, 15, 10) },
  { layer: 'transportation', stroke: '#8a5180', min: 6, test: is('motorway'), width: (z) => between(z, 6, 0.6, 15, 7) },
  { layer: 'boundary', stroke: 'rgba(255, 143, 188, .75)', test: (p) => p.admin_level === 2 && !p.maritime, width: (z) => between(z, 4, 1, 10, 2) },
];

const LAYERS = new Set([...STYLE.map((s) => s.layer), 'place', 'water_name']);
const PLACES = {
  country: { order: 0, size: 13, color: '#cdb6ff', upper: true, max: 7 },
  city: { order: 1, size: 14, color: '#fff', dot: true },
  town: { order: 2, size: 12.5, color: '#eadff0', dot: true, min: 7.6 },
  village: { order: 3, size: 11.5, color: '#b9adc4', min: 10.5 },
  suburb: { order: 4, size: 11.5, color: '#b9adc4', min: 11.5 },
};

/** Daten einer Kachel -> fertige Pfade und Beschriftungen */
export function prepare(bytes) {
  const data = readTile(bytes, LAYERS);
  const shapes = STYLE.map(({ layer, fill, test }) => {
    const source = data[layer];
    if (!source) return null;
    const path = new Path2D();
    for (const f of source.features) {
      if (f.type === (fill ? 3 : 2) && (!test || test(f.props))) trace(f.geometry, path);
    }
    return { path, extent: source.extent };
  });
  const labels = [];
  for (const layer of ['place', 'water_name']) {
    for (const f of data[layer]?.features || []) {
      const style = layer === 'place' ? PLACES[f.props.class] : { order: 5, size: 11.5, color: '#9c8cf0', italic: true, min: 7 };
      const text = f.props[`name:${lang}`] || f.props[`name_${lang}`] || f.props.name_int || f.props.name;
      if (!style || !text || f.type !== 1) continue;
      let at = null;
      trace(f.geometry, { moveTo: (x, y) => { at ||= { x: x / data[layer].extent, y: y / data[layer].extent }; } });
      // Am Rand stehen Punkte in beiden Kacheln, sie zählen nur in ihrer eigenen.
      if (!at || at.x < 0 || at.y < 0 || at.x >= 1 || at.y >= 1) continue;
      labels.push({ ...at, style, text: style.upper ? text.toUpperCase() : text, rank: f.props.rank || 99 });
    }
  }
  return { shapes, labels };
}

/** Zeichnet eine Kachel. box: { left, top, size } der Kachel, clip: der sichtbare Teil davon */
export function drawTile(ctx, tile, box, clip, zoom) {
  STYLE.forEach((style, i) => {
    const shape = tile.shapes[i];
    if (!shape || zoom < (style.min || 0)) return;
    const scale = box.size / shape.extent;
    ctx.save();
    ctx.beginPath();
    ctx.rect(clip.left - 0.4, clip.top - 0.4, clip.size + 0.8, clip.size + 0.8); // sonst sieht man Nähte
    ctx.clip();
    ctx.translate(box.left, box.top);
    ctx.scale(scale, scale);
    if (style.fill) {
      ctx.fillStyle = style.fill;
      ctx.fill(shape.path);
    } else {
      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = style.width(zoom) / scale;
      ctx.lineJoin = 'round';
      ctx.lineCap = style.dash ? 'butt' : 'round';
      ctx.setLineDash((style.dash || []).map((n) => n / scale));
      ctx.stroke(shape.path);
    }
    ctx.restore();
  });
}

/** labels: [{ x, y in Pixeln, style, text, rank }], taken: schon belegte Flächen [x0, y0, x1, y1] */
export function drawLabels(ctx, labels, taken, zoom) {
  const visible = labels
    .filter(({ style }) => zoom >= (style.min || 0) && zoom <= (style.max || 99))
    .sort((a, b) => a.style.order - b.style.order || a.rank - b.rank);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const { x, y, style, text, rank } of visible) {
    const size = style.size + (style.order === 1 && rank <= 5 ? 2 : 0);
    ctx.font = `${style.italic ? 'italic 500' : '650'} ${size}px ${FONT}`;
    const half = ctx.measureText(text).width / 2;
    const ty = style.dot ? y + size * 0.95 : y; // Name unter dem Punkt
    const area = [x - half - 5, Math.min(y - 3, ty - size / 2) - 3, x + half + 5, ty + size / 2 + 3];
    if (taken.some(([x0, y0, x1, y1]) => area[0] < x1 && area[2] > x0 && area[1] < y1 && area[3] > y0)) continue;
    taken.push(area);
    if (style.dot) {
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, 7);
      ctx.fillStyle = style.color;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = LAND;
      ctx.stroke();
    }
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(20, 15, 28, .85)';
    ctx.strokeText(text, x, ty);
    ctx.fillStyle = style.color;
    ctx.fillText(text, x, ty);
  }
}
