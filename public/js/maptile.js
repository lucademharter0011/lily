// Liest Kartendaten im Format „Mapbox Vector Tile“: Protobuf mit Ebenen, darin Flächen,
// Linien und Punkte. https://github.com/mapbox/vector-tile-spec/tree/master/2.1

class Reader {
  constructor(bytes, pos = 0, end = bytes.length) {
    this.bytes = bytes;
    this.pos = pos;
    this.end = end;
  }

  varint() {
    let value = 0;
    let factor = 1;
    for (;;) {
      if (this.pos >= this.end) throw new Error('Kartendaten sind abgeschnitten');
      const b = this.bytes[this.pos++];
      value += (b & 127) * factor;
      if (b < 128) return value;
      factor *= 128;
    }
  }

  /** Ruft fn(Feldnummer, Wert) auf. Längere Inhalte kommen als eigener Reader. */
  each(fn) {
    while (this.pos < this.end) {
      const tag = this.varint();
      const type = tag & 7;
      let value;
      if (type === 0) value = this.varint();
      else if (type === 2) {
        const length = this.varint();
        if (this.pos + length > this.end) throw new Error('Kartendaten sind abgeschnitten');
        value = new Reader(this.bytes, this.pos, this.pos + length);
        this.pos += length;
      } else if (type === 1 || type === 5) {
        const size = type === 1 ? 8 : 4;
        const view = new DataView(this.bytes.buffer, this.bytes.byteOffset + this.pos, size);
        value = size === 8 ? view.getFloat64(0, true) : view.getFloat32(0, true);
        this.pos += size;
      } else throw new Error('Unbekanntes Kartenformat');
      fn(tag >> 3, value);
    }
  }

  text() {
    return new TextDecoder().decode(this.bytes.subarray(this.pos, this.end));
  }
}

const zigzag = (n) => (n % 2 ? -(n + 1) / 2 : n / 2);

/** target: Path2D oder etwas mit moveTo, lineTo und closePath */
export function trace(geometry, target) {
  const r = new Reader(geometry.bytes, geometry.pos, geometry.end);
  let x = 0;
  let y = 0;
  while (r.pos < r.end) {
    const command = r.varint();
    const kind = command & 7;
    if (kind === 7) {
      target.closePath();
      continue;
    }
    for (let i = command >> 3; i > 0; i--) {
      x += zigzag(r.varint());
      y += zigzag(r.varint());
      if (kind === 1) target.moveTo(x, y);
      else target.lineTo(x, y);
    }
  }
}

/** wanted: Set mit Ebenen -> { ebene: { extent, features: [{ type, props, geometry }] } }
 *  type: 1 Punkt, 2 Linie, 3 Fläche */
export function readTile(bytes, wanted) {
  const layers = {};
  new Reader(bytes).each((field, layer) => {
    if (field !== 3) return;
    let name = '';
    let extent = 4096;
    const raw = [];
    const keys = [];
    const values = [];
    layer.each((f, v) => {
      if (f === 1) name = v.text();
      else if (f === 2) raw.push(v);
      else if (f === 3) keys.push(v);
      else if (f === 4) values.push(v);
      else if (f === 5) extent = v;
    });
    if (!wanted.has(name)) return;
    const names = keys.map((k) => k.text());
    const cache = [];
    const valueAt = (i) => {
      if (!(i in cache)) values[i]?.each((f, v) => { cache[i] = f === 1 ? v.text() : f === 6 ? zigzag(v) : v; });
      return cache[i];
    };
    layers[name] = {
      extent,
      features: raw.map((r) => {
        const feature = { type: 0, props: {}, geometry: null };
        r.each((f, v) => {
          if (f === 3) feature.type = v;
          else if (f === 4) feature.geometry = v;
          else if (f === 2) while (v.pos < v.end) { const key = names[v.varint()]; feature.props[key] = valueAt(v.varint()); }
        });
        return feature;
      }).filter((f) => f.geometry),
    };
  });
  return layers;
}
