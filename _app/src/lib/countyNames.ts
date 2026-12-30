// Picks where each county's name goes. UGRC pins a county name to one point, so it
// is off screen or lost behind a city name at most zooms. Here every county with
// enough room on screen gets one name, in the most open spot of the part you see.

import type { FeatureCollection, Geometry } from 'geojson';

type XY = [number, number];
export interface County {
  name: string;
  rings: XY[][];
}
export interface View {
  width: number;
  height: number;
  zoom: number;
  project: (at: XY) => XY;
  unproject: (at: XY) => XY;
}

const STEP = 24;
/** Text size by zoom. The map layer uses the same stops. */
export const COUNTY_SIZES: [number, number][] = [[7, 11], [10, 17], [16, 20]];
export const COUNTY_SPACING = 0.3;
/** From this zoom names end in “County”, as city names there use similar capitals. */
export const COUNTY_IN_FULL = 11.5;

export function countiesFrom(data: FeatureCollection<Geometry, Record<string, unknown>>): County[] {
  return data.features.map((f) => {
    const g = f.geometry;
    const polygons = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    // Placing a name does not need every bend of a river
    const thin = (ring: number[][]) => {
      const kept: XY[] = [];
      for (const [x, y] of ring) {
        const last = kept.at(-1);
        if (!last || Math.hypot(x - last[0], y - last[1]) > 0.003) kept.push([x, y]);
      }
      return kept;
    };
    return { name: String(f.properties.NAME).toUpperCase(), rings: polygons.flat().map(thin) };
  });
}

export function inside(rings: XY[][], [x, y]: XY) {
  let odd = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
    }
  }
  return odd;
}

function halfWidth(name: string, zoom: number) {
  const k = COUNTY_SIZES.findIndex(([z]) => z >= zoom);
  const [a, b] = k === -1 ? [COUNTY_SIZES.at(-1)!, COUNTY_SIZES.at(-1)!] : [COUNTY_SIZES[Math.max(0, k - 1)], COUNTY_SIZES[k]];
  const size = a === b ? a[1] : a[1] + ((zoom - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
  const letters = name.length + (zoom >= COUNTY_IN_FULL ? ' COUNTY'.length : 0);
  return (letters * size * (0.85 + COUNTY_SPACING)) / 2;
}

/** `towns` are the places whose own names should stay readable. `before` holds the last answer, kept while it still works. */
export function placeCounties(counties: County[], towns: XY[], view: View, before: ReadonlyMap<string, XY>): Map<string, XY> {
  const { width, height, zoom, project, unproject } = view;
  const near = towns.map(project).filter(([x, y]) => x > -80 && y > -40 && x < width + 80 && y < height + 40);
  const placed = new Map<string, XY>();
  for (const { name, rings } of counties) {
    const half = halfWidth(name, zoom);
    const fits = ([x, y]: XY) =>
      x > half + 12 && x < width - half - 12 && y > 24 && y < height - 24 &&
      [-half, 0, half].every((dx) => inside(rings, unproject([x + dx, y])));
    /** Distance to the closest town name, counting less sideways because names are wide. */
    const room = ([x, y]: XY) => Math.min(140, ...near.map(([a, b]) => Math.hypot(Math.max(0, Math.abs(a - x) - half - 30), (b - y) * 1.6)));
    const old = before.get(name);
    if (old && fits(project(old)) && room(project(old)) > 40) {
      placed.set(name, old);
      continue;
    }
    const open: XY[] = [];
    for (let y = 36; y < height - 24; y += STEP) for (let x = 24; x < width - 12; x += STEP) if (fits([x, y])) open.push([x, y]);
    if (!open.length) continue;
    const mid = [0, 1].map((k) => open.reduce((s, p) => s + p[k], 0) / open.length);
    const score = (p: XY) => room(p) - 0.15 * Math.hypot(p[0] - mid[0], p[1] - mid[1]);
    placed.set(name, unproject(open.reduce((best, p) => (score(p) > score(best) ? p : best))));
  }
  return placed;
}
