// Turns UTA's routes and stops into what the map draws at each zoom. It runs in a
// worker (transit.worker.ts), because laying the lines out takes too long to do between
// two frames. Nothing here depends on the light or dark theme.

import type { Feature, FeatureCollection, Point } from 'geojson';
import { layout, type Placed, type Strand, type XY } from './network.ts';

/** `type` is a key of `KINDS` in overlays.ts, which holds the colors. */
export interface Route {
  id: string; name: string; short: string; title: string; type: string; detail: string; riders: number | null;
  width: number; rail: boolean; frequent: boolean; parts: XY[][];
}
export interface Stop { name: string; at: XY; routes: string[]; station: boolean; riders: number | null }
export interface Band { lines: FeatureCollection; marks: FeatureCollection; labels: FeatureCollection }

/** The network is laid out once for each of these zooms, and shown until the next. */
export const BANDS = [7, 9, 10, 11, 12, 13, 14, 15];
export const bandAt = (zoom: number) => BANDS.findLast((z) => zoom >= z) ?? BANDS[0];
/** Width in pixels of a rail line at each zoom. */
export const SIZES: [number, number][] = [[7, 1.6], [8, 1.92], [10, 3.2], [12, 4.8], [14, 6.8], [16, 9.6]];
const widthAt = (zoom: number) => {
  const i = Math.max(1, SIZES.findIndex(([z]) => z >= zoom));
  const [[a, p], [b, q]] = [SIZES[i - 1], SIZES[i]];
  return p + ((q - p) * (zoom - a)) / (b - a);
};
/** The widest a rail line gets in a band. Stops are drawn to match it, so the map hardly has to shrink them. */
export const widest = (band: number) => widthAt(BANDS[BANDS.indexOf(band) + 1] ?? 16);
/** Local buses, their stops, one line per route, and full route names each appear from a zoom of their own. */
const BUSES = 12, BUS_STOPS = 14, EACH_ROUTE = 15, FULL_NAMES = 13;
/** Space between lines that share a street, in line widths. */
const GAP = 0.13;

/** Rail and bus rapid transit, which run side by side. Local buses go beneath them. */
export const isMain = (r: Route) => r.rail || r.width >= 0.8;

const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const between = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const sum = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : a + b);
const collection = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features });

/** Web Mercator, scaled to true meters at the Wasatch Front. */
const SHRINK = Math.cos((40.7 * Math.PI) / 180), RADIUS = 6378137 * SHRINK;
const degrees = (n: number) => +((n * 180) / Math.PI).toFixed(6);
export const toMeters = ([x, y]: XY): XY => [((x * Math.PI) / 180) * RADIUS, Math.log(Math.tan(Math.PI / 4 + (y * Math.PI) / 360)) * RADIUS];
const toDegrees = ([x, y]: XY): XY => [degrees(x / RADIUS), degrees(2 * Math.atan(Math.exp(y / RADIUS)) - Math.PI / 2)];
export const metersPerPixel = (zoom: number) => (78271.517 * SHRINK) / 2 ** zoom;

/** Finds the routes that run past a point, given in meters, whichever lines are drawn there. */
export function routeFinder(routes: { id: string; parts: XY[][] }[]) {
  const SIZE = 200, cells = new Map<string, { id: string; a: XY; b: XY }[]>();
  const cell = (n: number) => Math.floor(n / SIZE);
  for (const { id, parts } of routes) for (const p of parts) for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i];
    for (let x = cell(Math.min(a[0], b[0])); x <= cell(Math.max(a[0], b[0])); x++) for (let y = cell(Math.min(a[1], b[1])); y <= cell(Math.max(a[1], b[1])); y++) {
      const key = `${x},${y}`, there = cells.get(key);
      if (there) there.push({ id, a, b });
      else cells.set(key, [{ id, a, b }]);
    }
  }
  /** With a bearing, only routes running that way count, not those that cross. */
  return (at: XY, reach: number, bearing?: number) => {
    const found = new Set<string>();
    for (let x = cell(at[0] - reach); x <= cell(at[0] + reach); x++) for (let y = cell(at[1] - reach); y <= cell(at[1] + reach); y++) for (const { id, a, b } of cells.get(`${x},${y}`) ?? []) {
      const dx = b[0] - a[0], dy = b[1] - a[1], long = dx * dx + dy * dy;
      const t = long ? Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / long)) : 0;
      if (dist(at, between(a, b, t)) < reach && (bearing === undefined || Math.abs(Math.sin(Math.atan2(dx, dy) - bearing)) < 0.35)) found.add(id);
    }
    return found;
  };
}

interface Hub { at: XY; r: number; routes: Set<string> }
/** Rail stations where many buses meet. There they run to one point instead of looping through each bay. */
function findHubs(stops: Stop[], byId: Map<string, Route>): Hub[] {
  const hubs: Hub[] = [];
  const isBus = (id: string) => byId.has(id) && !isMain(byId.get(id)!);
  for (const s of stops) {
    if (!s.station || !s.routes.some((id) => byId.get(id)?.rail)) continue;
    const near = stops.filter((q) => dist(q.at, s.at) < 220 && q.routes.some(isBus));
    const routes = new Set(near.flatMap((q) => q.routes).filter(isBus));
    if (routes.size < 5 || near.length < 4 || hubs.some((h) => dist(h.at, s.at) < 500)) continue;
    const at: XY = [near.reduce((t, q) => t + q.at[0], 0) / near.length, near.reduce((t, q) => t + q.at[1], 0) / near.length];
    hubs.push({ at, r: Math.min(170, Math.max(...near.map((q) => dist(q.at, at))) + 25), routes });
  }
  return hubs;
}
function throughHub(line: XY[], hub: Hub): XY[] {
  const STEP = 40, out: XY[] = [];
  line.forEach((p, i) => {
    const from = i ? line[i - 1] : p;
    const steps = Math.max(1, Math.ceil(dist(from, p) / STEP));
    // Only stretches that come near the hub need the extra points
    const far = Math.min(dist(p, hub.at), dist(from, hub.at)) > hub.r + steps * STEP;
    for (let k = far ? steps : 1; k <= steps; k++) {
      const q = between(from, p, k / steps);
      if (dist(q, hub.at) > hub.r) out.push(q);
      else if (out.at(-1) !== hub.at) out.push(hub.at);
    }
  });
  return out;
}

/** Platforms of one station, and the two sides of a street, become one stop. Their riders add up. */
function mergeStops(stops: Stop[]): Stop[] {
  const merged: Stop[] = [], alike = new Map<string, Stop[]>();
  for (const s of stops) {
    const name = s.name.replace(/\s*\(.*?\)\s*/g, ' ').trim().replace(/ station$/i, '').trim();
    const key = s.station ? name : [...s.routes].sort().join();
    const same = alike.get(key)?.find((q) => q.station === s.station && dist(q.at, s.at) < (s.station ? 450 : 75));
    if (same) {
      same.at = between(same.at, s.at, 0.5);
      same.routes = [...new Set([...same.routes, ...s.routes])];
      same.riders = sum(same.riders, s.riders);
      continue;
    }
    const made = { ...s, name, routes: [...s.routes] };
    merged.push(made);
    alike.set(key, [...(alike.get(key) ?? []), made]);
  }
  return merged;
}

export function transitBands(routes: Route[], stops: Stop[]): (zoom: number) => Band {
  const byId = new Map(routes.map((r) => [r.id, { ...r, width: isMain(r) ? 1 : r.width, parts: r.parts.map((p) => p.map(toMeters)) }]));
  const placed = stops.map((s) => ({ ...s, at: toMeters(s.at) }));
  const hubs = findHubs(placed, byId);
  for (const r of byId.values()) for (const h of hubs) if (h.routes.has(r.id)) r.parts = r.parts.map((p) => throughHub(p, h)).filter((p) => p.length > 1);
  const past = routeFinder([...byId.values()]);
  const merged = mergeStops(placed);
  // Lines bend toward those before them: buses to rail, and FrontRunner to TRAX
  const isCommuter = (r: Route) => r.type === 'FrontRunner';
  const sorted = [...byId.values()].sort((a, b) => +b.rail - +a.rail || +isCommuter(a) - +isCommuter(b) || b.width - a.width);

  return (zoom) => {
    const mpp = metersPerPixel(zoom), px = widthAt(zoom);
    // One line per kind of bus on a street, until there is room for one per route
    const keyOf = (r: Route) => (isMain(r) || zoom >= EACH_ROUTE ? r.id : r.type);
    const strands = new Map<string, Strand>(), sample = new Map<string, Route>();
    for (const r of sorted) {
      if (!isMain(r) && zoom < BUSES) continue;
      const key = keyOf(r), s = strands.get(key);
      if (s) s.parts.push(...r.parts);
      else {
        // From afar FrontRunner runs beside TRAX wherever the two would touch
        strands.set(key, { key, parts: [...r.parts], width: r.width, rail: r.rail, group: r.type, snap: isCommuter(r) ? zoom < 12 ? Math.min(300, 3 * mpp) : 8 : r.rail ? 40 : 20 });
        sample.set(key, r);
      }
    }
    const settings = { snap: 20, metersPerPixel: mpp, px, radius: zoom < 11 ? 6 : 10, gap: GAP, tiny: zoom < 14 ? 34 : 14 };
    const all = [...strands.values()], main = all.filter((s) => isMain(sample.get(s.key)!));
    const plans = [layout(main, settings), ...all.filter((s) => !main.includes(s)).map((s) => layout([s], settings))];

    const lines: Feature[] = [];
    const spots: { at: XY; bearing: number; length: number; off: number; routes: string[] }[] = [];
    for (const { pieces } of plans) for (const p of pieces) {
      const r = sample.get(p.key)!;
      lines.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: p.line.map(toDegrees) }, properties: { type: r.type, route: isMain(r) ? r.id : '', width: r.width, side: p.u, rail: r.rail, order: r.rail ? 1000 : r.width * 100 } });
      // Places for names, once for the lines that run together
      if (p.key !== p.routes[0]) continue;
      const along = [0];
      for (let i = 1; i < p.line.length; i++) along.push(along[i - 1] + dist(p.line[i - 1], p.line[i]));
      const length = along.at(-1)!, n = Math.max(1, Math.floor(length / mpp / 45));
      for (let k = 0, i = 1; k < n; k++) {
        const v = (length * (k + 0.5)) / n;
        while (i < along.length - 1 && along[i] < v) i++;
        const a = p.line[i - 1], b = p.line[i], at = between(a, b, (v - along[i - 1]) / (along[i] - along[i - 1] || 1));
        const bearing = Math.atan2(b[0] - a[0], b[1] - a[1]);
        const ids = isMain(r) ? p.routes : busesHere(at, bearing);
        if (ids.length) spots.push({ at, bearing, length: length / mpp, off: Math.abs((k + 0.5) / n - 0.5), routes: ids });
      }
    }
    const marks = markStops(zoom, plans.map((p) => p.place), strands, keyOf);
    return { lines: collection(lines), marks: collection(marks), labels: collection(nameRoutes(zoom, spots, marks)) };
  };

  function busesHere(at: XY, bearing: number) {
    const found = [...past(at, 28, bearing)].map((id) => byId.get(id)!).filter((r) => !isMain(r));
    return found.sort((a, b) => +b.frequent - +a.frequent || a.id.localeCompare(b.id, 'en', { numeric: true })).map((r) => r.id);
  }

  /** Stops too close to tell apart at this zoom become one, if they share a route. */
  function stopsAt(zoom: number): Stop[] {
    const kept = merged.filter((s) => s.station && (zoom >= 11 || s.routes.some((id) => byId.has(id) && isCommuter(byId.get(id)!))));
    if (zoom < BUS_STOPS) return kept;
    const reach = Math.max(60, 15 * metersPerPixel(zoom)), cells = new Map<string, Stop[]>();
    const cell = (n: number) => Math.floor(n / reach);
    for (const s of merged.filter((q) => !q.station).sort((a, b) => b.routes.length - a.routes.length)) {
      if (zoom < EACH_ROUTE && hubs.some((h) => dist(h.at, s.at) < h.r)) continue;
      const [x, y] = [cell(s.at[0]), cell(s.at[1])];
      const near = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => cells.get(`${x + i},${y + j}`) ?? []));
      const into = near.find((q) => dist(q.at, s.at) < reach && q.routes.some((id) => s.routes.includes(id)));
      if (into) {
        into.routes = [...new Set([...into.routes, ...s.routes])];
        into.riders = sum(into.riders, s.riders);
        continue;
      }
      const made = { ...s, routes: [...s.routes] };
      kept.push(made);
      cells.set(`${x},${y}`, [...(cells.get(`${x},${y}`) ?? []), made]);
    }
    return kept;
  }

  /** Each stop is one circle, stretched only in length, to reach the outer lines that serve it. */
  function markStops(zoom: number, places: ((at: XY, keys: string[], far: number) => Placed | null)[], strands: Map<string, Strand>, keyOf: (r: Route) => string): Feature[] {
    const marks: Feature[] = [], mpp = metersPerPixel(zoom);
    for (const s of stopsAt(zoom)) {
      const known = s.routes.flatMap((id) => byId.get(id) ?? []);
      let left = [...new Set(known.filter((r) => !s.station || isMain(r)).map(keyOf))].filter((k) => strands.has(k));
      let named = false;
      // Lines on another path, such as FrontRunner beside TRAX, get a mark of their own
      while (left.length) {
        const hits = places.flatMap((place) => place(s.at, left, s.station ? Math.max(350, mpp * 6) : 60) ?? []);
        if (!hits.length) break;
        const hit = hits.reduce((a, b) => (b.keys.length > a.keys.length ? b : a));
        left = left.filter((k) => !hit.keys.includes(k));
        const only = hit.keys.length === 1 ? strands.get(hit.keys[0])!.group : '';
        // Its name sits just past the end of the bar, on whichever side is free
        const bar = hit.keys.length > 1, shift = hit.u * widest(zoom);
        const away = (0.5 * hit.span * widthAt(Math.min(zoom + 0.5, 16)) + 4) / 13 + 0.75;
        const across = Math.abs(Math.sin((hit.bearing * Math.PI) / 180)) > 0.75;
        marks.push({
          type: 'Feature', geometry: { type: 'Point', coordinates: toDegrees(hit.at) },
          properties: {
            station: s.station, title: s.name, riders: s.riders, named: s.station && !named,
            routes: known.map((r) => r.name).join(', '), big: hit.keys.some((k) => strands.get(k)!.group === 'FrontRunner'),
            icon: `mark:${s.station ? 'station' : 'stop'}~${hit.span.toFixed(2)}~${only}~${widest(zoom).toFixed(2)}`, shift,
            // A lone circle looks the same at any angle, and sharpest at none
            rotate: bar || Math.abs(shift) > 0.01 ? hit.bearing : 0,
            spot: across ? ['bottom', [0, -away * 0.95], 'top', [0, away * 0.95], 'left', [away, 0], 'right', [-away, 0]] : ['left', [away, 0], 'right', [-away, 0], 'top', [0, away * 0.8], 'bottom', [0, -away * 0.8]],
          },
        });
        named = true;
      }
    }
    return marks;
  }

  /** Names of the routes on a street, in one group, repeated only after a stretch without them. */
  function nameRoutes(zoom: number, spots: { at: XY; bearing: number; length: number; off: number; routes: string[] }[], marks: Feature[]): Feature[] {
    const mpp = metersPerPixel(zoom), apart = (zoom < 12 ? 170 : 230) * mpp;
    const text = (r: Route) => (zoom >= FULL_NAMES ? r.name : r.short);
    const stations = marks.filter((f) => f.properties!.station).map((f) => toMeters((f.geometry as Point).coordinates as XY));
    const labels: Feature[] = [], put = new Map<string, XY[]>();
    // The longest stretches first, and the middle of each
    spots.sort((a, b) => Math.min(b.length, 240) - Math.min(a.length, 240) || b.routes.length - a.routes.length || a.off - b.off);
    for (const s of spots) {
      if (s.length <= 26) continue;
      const show = s.routes.map((id) => byId.get(id)!).filter((r) => isMain(r) || zoom >= FULL_NAMES || r.frequent);
      if (show.every((r) => put.get(r.id)?.some((q) => dist(q, s.at) < apart))) continue;
      const wide = show.slice(0, 4).reduce((t, r) => t + 6 + 3.6 * text(r).length, 0);
      const clear = (17 + Math.abs(Math.sin(s.bearing)) * wide) * mpp;
      if (stations.some((q) => dist(q, s.at) < clear)) continue;
      for (const r of show) put.set(r.id, [...(put.get(r.id) ?? []), s.at]);
      // In the same order as the lines on the map, from left to right or top to bottom
      const upright = Math.abs(Math.sin(s.bearing)) < 0.7;
      if ((upright ? Math.cos(s.bearing) : Math.sin(s.bearing)) < 0) show.reverse();
      labels.push({ type: 'Feature', geometry: { type: 'Point', coordinates: toDegrees(s.at) }, properties: { icon: `names:${show.map((r) => `${text(r)}~${r.type}`).join('|')}`, order: Math.max(...show.map((r) => r.width)) } });
    }
    return labels;
  }
}
