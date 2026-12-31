// Draws the bands that transit.ts lays out.

import type { FeatureCollection } from 'geojson';
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { BANDS, bandAt, SIZES, widest, type Band } from './transit.ts';

type Colors = Record<string, { light: string; dark: string }>;
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
const PARTS = ['lines', 'marks', 'labels'] as const;
const KIND = ['bus-back', 'bus', 'rail-back', 'rail', 'stop', 'names', 'station', 'station-names'];
const layerIds = (z: number) => KIND.map((k) => `transit-${z}-${k}`);
export const TRANSIT_LAYERS = BANDS.flatMap(layerIds);
export const TRANSIT_HOVER = ['station', 'stop', 'rail', 'bus'].flatMap((k) => BANDS.map((z) => `transit-${z}-${k}`));

/** For each map: its theme, and the bands it already holds. */
const maps = new WeakMap<MapLibreMap, { dark: boolean; colors: Colors; ready: Set<number> }>();

const byWidth = (f: (px: number) => ExpressionSpecification) => ['interpolate', ['linear'], ['zoom'], ...SIZES.flatMap(([z, px]) => [z, f(px)])] as unknown as ExpressionSpecification;

/** Add the layers, hidden and empty. `under` and `over` are the layers that lines and names go beneath. */
export function addTransit(m: MapLibreMap, dark: boolean, colors: Colors, under?: string, over?: string) {
  m.setMissingStyleImageResolver((id) => { if (/^(names|mark):/.test(id)) draw(m, id); });
  maps.set(m, { dark, colors, ready: new Set() });
  const ink = dark ? '#e8eff1' : '#14232e', edge = dark ? '#0a1f28' : '#ffffff';
  const hidden = { visibility: 'none' as const };
  const color = ['match', ['get', 'type'], ...Object.entries(colors).flatMap(([k, v]) => [k, dark ? v.dark : v.light]), '#77777a'] as unknown as ExpressionSpecification;
  const attribution = '<a href="https://maps.rideuta.com" target="_blank" rel="noopener">UTA</a>';
  for (const z of BANDS) {
    const id = (kind: string) => `transit-${z}-${kind}`;
    for (const part of PARTS) m.addSource(id(part), { type: 'geojson', data: EMPTY, tolerance: 0.1, attribution });

    // Thin buses never drop below 1.3 pixels, where they would flicker in and out
    const width = (extra: number) => byWidth((px) => ['+', ['max', ['*', ['get', 'width'], px], 1.3], extra]);
    for (const rail of [false, true]) {
      const kind = rail ? 'rail' : 'bus';
      const shared = {
        type: 'line' as const, source: id('lines'), filter: ['==', ['get', 'rail'], rail] as ExpressionSpecification,
        layout: { ...hidden, 'line-join': 'round' as const, 'line-cap': 'round' as const, 'line-sort-key': ['get', 'order'] as ExpressionSpecification },
      };
      const offset = byWidth((px) => ['*', ['get', 'side'], px]);
      m.addLayer({ id: id(`${kind}-back`), ...shared, paint: { 'line-color': edge, 'line-width': width(rail ? 3 : z < 12 ? 1.2 : 2), 'line-offset': offset } }, under);
      m.addLayer({ id: id(kind), ...shared, paint: { 'line-color': color, 'line-width': width(0), 'line-offset': offset } }, under);
    }

    const mark = (station: boolean) =>
      m.addLayer({
        id: id(station ? 'station' : 'stop'), type: 'symbol', source: id('marks'), filter: ['==', ['get', 'station'], station],
        layout: {
          ...hidden, 'icon-image': ['get', 'icon'], 'icon-size': byWidth((px) => ['literal', px / widest(z)] as unknown as ExpressionSpecification), 'icon-offset': ['interpolate', ['linear'], ['get', 'shift'], -100, ['literal', [-100, 0]], 100, ['literal', [100, 0]]],
          'icon-rotate': ['get', 'rotate'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': !station,
        },
      }, station ? over : under);
    mark(false);
    m.addLayer({
      id: id('names'), type: 'symbol', source: id('labels'),
      layout: { ...hidden, 'icon-image': ['get', 'icon'], 'icon-padding': 5, 'symbol-sort-key': ['-', 0, ['get', 'order']] },
    }, over);
    mark(true);
    m.addLayer({
      id: id('station-names'), type: 'symbol', source: id('marks'), minzoom: 10,
      filter: ['all', ['get', 'named'], ['any', ['get', 'big'], ['>=', ['zoom'], 12.5]]],
      layout: {
        ...hidden, 'text-field': ['get', 'title'], 'text-font': ['Segoe UI Semibold'], 'text-size': ['case', ['get', 'big'], 14, 12.5],
        'text-variable-anchor-offset': ['get', 'spot'] as unknown as ExpressionSpecification, 'text-justify': 'auto', 'text-max-width': 9, 'text-optional': true,
      },
      paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.9 },
    }, over);
  }
}

/** Fill the band for the zoom in view, then the rest while the map is idle, nearest first. */
export async function fillTransit(m: MapLibreMap, band: (zoom: number) => Promise<Band>, ahead: boolean, current: () => boolean) {
  const { ready } = maps.get(m)!;
  const add = async (z: number) => {
    const data = await band(z);
    if (!current() || ready.has(z)) return;
    ready.add(z);
    for (const part of PARTS) (m.getSource(`transit-${z}-${part}`) as GeoJSONSource).setData(data[part]);
    shareZooms(m, ready);
  };
  await add(bandAt(m.getZoom()));
  if (!ahead) return;
  void (async () => {
    while (current() && ready.size < BANDS.length) {
      await new Promise((done) => setTimeout(done, 40));
      if (!current()) return;
      const zoom = m.getZoom();
      const now = bandAt(zoom);
      await add(ready.has(now) ? BANDS.filter((z) => !ready.has(z)).reduce((a, b) => (Math.abs(b - zoom) < Math.abs(a - zoom) ? b : a)) : now);
    }
  })().catch(() => {});
}

/** Each band shows until the next one that is ready, so the network never disappears while another is laid out. */
function shareZooms(m: MapLibreMap, ready: Set<number>) {
  const have = BANDS.filter((z) => ready.has(z));
  have.forEach((z, i) => {
    const from = i ? z : 0, to = have[i + 1] ?? 24;
    for (const id of layerIds(z)) {
      const l = m.getLayer(id)!, low = id.endsWith('station-names') ? Math.max(from, 10) : from;
      if (l.minzoom !== low || l.maxzoom !== to) m.setLayerZoomRange(id, low, Math.max(low, to));
    }
  });
}

/** Route names and stops are drawn once each, when the map first asks for them. */
let canvas: HTMLCanvasElement | undefined;
function draw(m: MapLibreMap, id: string) {
  if (m.hasImage(id)) return;
  const { dark, colors } = maps.get(m)!;
  // A little sharper than the screen. Much more would leave jagged edges once the map shrinks it.
  const SCALE = Math.max(2, 1.5 * m.getPixelRatio());
  const g = (canvas ??= document.createElement('canvas')).getContext('2d', { willReadFrequently: true })!;
  const edge = dark ? '#0a1f28' : '#ffffff';
  const colorOf = (type: string) => (colors[type] ? (dark ? colors[type].dark : colors[type].light) : '#56656e');
  const size = (w: number, h: number) => {
    canvas!.width = Math.ceil(w * SCALE);
    canvas!.height = Math.ceil(h * SCALE);
    g.scale(SCALE, SCALE);
  };
  const box = (x: number, y: number, w: number, h: number, r: number, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
  };
  if (id.startsWith('names:')) {
    const names = id.slice(6).split('|').map((n) => n.split('~'));
    // Up to four in a row, in rows of about the same length
    const per = Math.ceil(names.length / Math.ceil(names.length / 4));
    const FONT = '700 11.5px "Overpass Variable", sans-serif', TALL = 17, GAP = 1.5, PAD = 2, EDGE = 1.6;
    g.font = FONT;
    const boxes = names.map(([text, type]) => ({ text, type, wide: Math.max(TALL * 1.2, g.measureText(text).width + 10) }));
    const rows = Array.from({ length: Math.ceil(boxes.length / per) }, (_, i) => boxes.slice(i * per, (i + 1) * per));
    const wide = rows.map((r) => r.reduce((t, b) => t + b.wide + GAP, -GAP));
    const full = Math.max(...wide) + 2 * PAD;
    size(full, rows.length * (TALL + GAP) - GAP + 2 * PAD);
    g.font = FONT;
    g.textAlign = 'center';
    // All edges first, so that none covers the box beside it
    for (const edges of [true, false]) rows.forEach((row, j) => {
      let x = (full - wide[j]) / 2;
      const y = PAD + j * (TALL + GAP);
      for (const b of row) {
        if (edges) box(x - EDGE, y - EDGE, b.wide + 2 * EDGE, TALL + 2 * EDGE, 4.5 + EDGE, edge);
        else {
          box(x, y, b.wide, TALL, 4.5, colorOf(b.type));
          g.fillStyle = dark ? '#0a1f28' : '#ffffff';
          // Overpass capitals and figures are 0.7em tall, so this centers them exactly
          g.fillText(b.text, x + b.wide / 2, y + TALL / 2 + 0.35 * 11.5);
        }
        x += b.wide + GAP;
      }
    });
  } else {
    const [kind, span, type, line] = id.slice(5).split('~');
    const station = kind === 'station';
    // One shape for every stop, sized with its line. Only the length changes, never the thickness.
    const k = +line, thick = (station ? 1.7 : 1.05) * k, ring = (station ? 0.32 : 0.21) * k, halo = station ? 0.12 * k : 0, pad = halo + 1;
    const long = type ? thick : thick + +span * k;
    size(long + 2 * pad, thick + 2 * pad);
    // Whole pixels leave a sliver over, which is shared between both sides
    const left = (canvas!.width / SCALE - long) / 2, top = (canvas!.height / SCALE - thick) / 2;
    const pill = (inset: number, color: string) => box(left + inset, top + inset, long - 2 * inset, thick - 2 * inset, thick / 2 - inset, color);
    if (halo) pill(-halo, edge);
    pill(0, colorOf(type));
    pill(ring, '#ffffff');
  }
  m.addImage(id, g.getImageData(0, 0, canvas!.width, canvas!.height), { pixelRatio: SCALE });
}
