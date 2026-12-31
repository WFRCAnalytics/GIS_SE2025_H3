// The optional map layers. Data comes straight from UGRC and UTA when a layer is
// first switched on, so ridership and boundaries are as current as the source.

import type { FeatureCollection, Geometry } from 'geojson';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { XY } from './network.ts';
import { isMain, metersPerPixel, routeFinder, toMeters, type Band, type Route, type Stop } from './transit.ts';
import { addTransit, fillTransit, TRANSIT_HOVER, TRANSIT_LAYERS } from './transitLayers.ts';
import type { Answer, Ask } from './transit.worker.ts';

export type OverlayId = 'roads' | 'counties' | 'cities' | 'transit';
export const OVERLAYS: { id: OverlayId; name: string }[] = [
  { id: 'roads', name: 'Roads' },
  { id: 'counties', name: 'County lines' },
  { id: 'cities', name: 'City limits' },
  { id: 'transit', name: 'Transit' },
];
export const DEFAULT_OVERLAYS: Record<OverlayId, boolean> = { roads: true, counties: true, cities: false, transit: false };
/** The layers named in a link. Lines and stops were once two layers. */
export const overlaysIn = (list: string) => new Set(list.split(',').map((id) => (id === 'lines' || id === 'stops' ? 'transit' : id)));

const UTA = 'https://maps.rideuta.com/server/rest/services/Hosted';
const UGRC = 'https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services';
const PAGE = 2000;

type Collection = FeatureCollection<Geometry, Record<string, unknown>>;
const EMPTY: Collection = { type: 'FeatureCollection', features: [] };

async function query(service: string, fields: string, more: Record<string, string> = {}): Promise<Collection> {
  const features: Collection['features'] = [];
  for (let offset = 0; ; offset += PAGE) {
    const q = new URLSearchParams({
      where: '1=1', outFields: fields, outSR: '4326', geometryPrecision: '5', f: 'geojson',
      resultOffset: String(offset), resultRecordCount: String(PAGE), ...more,
    });
    const response = await fetch(`${service}/FeatureServer/0/query?${q}`);
    const page = response.ok ? await response.json() : null;
    if (!page?.features) throw new Error('The service did not answer');
    features.push(...page.features);
    if (page.features.length < PAGE) return { type: 'FeatureCollection', features };
  }
}

/** UTA's own line colors, with lighter versions where they would sink into a dark map. */
export const KINDS: Record<string, { name: string; light: string; dark: string; width: number; rail?: boolean }> = {
  FrontRunner: { name: 'FrontRunner', light: '#c227b9', dark: '#e05bd8', width: 1, rail: true },
  'Blue Line': { name: 'TRAX Blue', light: '#004a97', dark: '#4b9bf0', width: 1, rail: true },
  'Red Line': { name: 'TRAX Red', light: '#be2036', dark: '#f05469', width: 1, rail: true },
  'Green Line': { name: 'TRAX Green', light: '#2eb566', dark: '#43cf7d', width: 1, rail: true },
  'S Line': { name: 'S-Line streetcar', light: '#77777a', dark: '#b3b3b8', width: 1, rail: true },
  BRT: { name: 'Bus rapid transit', light: '#1191d0', dark: '#3bb3ee', width: 1 },
  Frequent: { name: 'Frequent bus', light: '#2eb566', dark: '#43cf7d', width: 0.6 },
  Regular: { name: 'Bus', light: '#004a97', dark: '#4b9bf0', width: 0.4 },
  Limited: { name: 'Limited bus', light: '#be2036', dark: '#f05469', width: 0.4 },
  Ski: { name: 'Ski bus', light: '#14232e', dark: '#cfd9dd', width: 0.4 },
};
/** Rail names on the map: in full up close, and short from afar. */
const RAIL_NAMES: Record<string, [name: string, short: string]> = {
  FrontRunner: ['FrontRunner', 'FR'], 'Blue Line': ['Blue', 'B'], 'Red Line': ['Red', 'R'], 'Green Line': ['Green', 'G'], 'S Line': ['S-Line', 'S'],
};
/** Stops call some routes by name. The routes themselves have only a number. */
const NUMBERS: Record<string, string> = { FrontRunner: '750', 'Blue Line': '701', 'Red Line': '703', 'Green Line': '704', 'S-Line': '720', UVX: '830X', MVX: '50X', OGX: '603X' };

const ACRONYMS = /\b(slc|uvu|byu|wsu|ogx|uvx|mvx|brt|trax|uta|atc|bdo|sl)\b/gi;
export const titleCase = (text: string) =>
  text.toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase()).replace(ACRONYMS, (w) => w.toUpperCase());

function everyMinutes(text: string | null) {
  const n = /^[\d-]+/.exec(text ?? '')?.[0];
  return n ? `Every ${n.replace('-', ' to ')} minutes${/peak/.test(text!) ? ' at peak' : ''}` : '';
}

interface Network { routes: Map<string, Route>; near: ReturnType<typeof routeFinder>; band: (zoom: number) => Promise<Band> }

async function loadTransit(): Promise<Network> {
  const [lines, points] = await Promise.all([
    query(`${UTA}/UTA_Routes_and_Most_Recent_Ridership`, 'lineabbr,linename,frequency,routetype,avgbrd'),
    query(`${UTA}/UTA_Stops_and_Most_Recent_Ridership`, 'stopname,mode,route,avgboard', { orderByFields: 'objectid' }),
  ]);
  const routes = new Map<string, Route>();
  for (const { geometry: g, properties } of lines.features) {
    const p = properties as { lineabbr: string; linename: string; frequency: string | null; routetype: string; avgbrd: number | null };
    const parts = (g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : []) as XY[][];
    const same = routes.get(p.lineabbr);
    if (same) {
      same.parts.push(...parts);
      continue;
    }
    const type = p.routetype in KINDS ? p.routetype : 'Regular';
    const { name, width, rail = false } = KINDS[type];
    const [full, short] = RAIL_NAMES[type] ?? [p.lineabbr, p.lineabbr];
    routes.set(p.lineabbr, {
      id: p.lineabbr, name: full, short, title: rail ? name : `${p.lineabbr} ${titleCase(p.linename)}`, type,
      detail: everyMinutes(p.frequency), riders: p.avgbrd, width, rail, frequent: type === 'Frequent', parts,
    });
  }
  const stops = points.features.flatMap(({ geometry: g, properties }): Stop[] => {
    const p = properties as { stopname: string | null; mode: string | null; route: string | null; avgboard: number | null };
    // Relief points are where crews change over, not a place to board
    if (g?.type !== 'Point' || /relief point/i.test(p.stopname ?? '')) return [];
    const name = p.stopname ?? 'Stop';
    return [{
      // A few names arrive in capitals
      name: name === name.toUpperCase() ? titleCase(name) : name,
      at: g.coordinates as XY, station: /FrontRunner|TRAX|BRT/.test(p.mode ?? ''), riders: p.avgboard,
      routes: (p.route ?? '').split(', ').map((r) => NUMBERS[r] ?? r),
    }];
  });

  const worker = new Worker(new URL('./transit.worker.ts', import.meta.url), { type: 'module' });
  const ask = (message: Ask) => worker.postMessage(message);
  ask({ routes: [...routes.values()], stops });
  const bands = new Map<number, Promise<Band>>();
  const band = (zoom: number) => {
    const made = bands.get(zoom) ?? new Promise<Band>((resolve, reject) => {
      worker.addEventListener('message', ({ data }: MessageEvent<Answer>) => data.zoom === zoom && resolve(data.band));
      worker.addEventListener('error', () => {
        // Start over the next time the layer is switched on
        network = undefined;
        reject(new Error('The transit lines could not be laid out'));
      });
      ask({ zoom });
    });
    bands.set(zoom, made);
    return made;
  };
  const near = routeFinder([...routes.values()].map((r) => ({ id: r.id, parts: r.parts.map((p) => p.map(toMeters)) })));
  return { routes, near, band };
}

let network: Promise<Network> | undefined;
/** Set once the network has loaded, for the box beside the pointer. */
let known: Network | undefined;
const transit = () =>
  (network ??= loadTransit().then((n) => (known = n), (e) => {
    // Forget a failure so that switching the layer on again retries
    network = undefined;
    throw e;
  }));

export interface TransitTip { title: string; rows: { text: string; riders?: number }[]; note?: string }
/** The stop or routes at a point on the map, with their riders. */
export function transitAt(m: MapLibreMap, x: number, y: number): TransitTip | null {
  if (!known) return null;
  const { routes, near } = known;
  const found = m.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: TRANSIT_HOVER }).map((f) => f.properties);
  const count = (n: number) => n.toLocaleString('en-US');
  const stop = found.find((p) => 'station' in p);
  if (stop) {
    const rows = [stop.station ? stop.routes : stop.routes && `${stop.routes.includes(',') ? 'Routes' : 'Route'} ${stop.routes}`, typeof stop.riders === 'number' && `${count(stop.riders)} board on an average weekday`];
    return { title: stop.title, rows: rows.filter(Boolean).map((text) => ({ text })) };
  }
  if (!found.length) return null;
  const main = [...new Set(found.map((p) => p.route as string).filter(Boolean))].map((id) => routes.get(id)!);
  // Buses share one line on a street, so ask which of them run here
  const { lng, lat } = m.unproject([x, y]);
  const buses = found.some((p) => !p.route) ? busesNear([lng, lat], Math.max(28, 6 * metersPerPixel(m.getZoom()))) : [];
  function busesNear(at: XY, reach: number): Route[] {
    const here = [...near(toMeters(at), reach)].map((id) => routes.get(id)!).filter((r) => !isMain(r));
    // At the largest stations buses are drawn a little away from their bays
    return here.length || reach > 200 ? here.sort((a, b) => (b.riders ?? 0) - (a.riders ?? 0)) : busesNear(at, 220);
  }
  const all = [...main, ...buses];
  if (!all.length) return null;
  if (all.length === 1) return { title: all[0].title, rows: [all[0].detail, all[0].riders !== null && `${count(all[0].riders)} riders on an average weekday`].filter((t) => !!t).map((text) => ({ text: text as string })) };
  const MOST = 7, shown = all.length > MOST ? all.slice(0, MOST - 1) : all;
  return {
    title: `${all.length} routes`,
    rows: [...shown.map((r) => ({ text: r.title, riders: r.riders ?? undefined })), ...(all.length > shown.length ? [{ text: `and ${all.length - shown.length} more` }] : [])],
    note: 'Riders on an average weekday',
  };
}

const boundary = (service: string) => () => query(`${UGRC}/${service}`, 'NAME', { maxAllowableOffset: '0.0001' });
const LOADERS: Partial<Record<OverlayId, () => Promise<Collection>>> = {
  counties: boundary('UtahCountyBoundaries'),
  cities: boundary('UtahMunicipalBoundaries'),
};
const loaded: Partial<Record<OverlayId, Promise<Collection>>> = {};
function load(id: OverlayId): Promise<Collection> {
  return (loaded[id] ??= LOADERS[id]!().catch((e) => {
    // Forget a failure so that switching the layer on again retries
    delete loaded[id];
    throw e;
  }));
}

const LAYERS: Record<Exclude<OverlayId, 'roads'>, string[]> = {
  counties: ['counties-back', 'counties'],
  cities: ['cities-back', 'cities'],
  transit: TRANSIT_LAYERS,
};

/** Add every overlay, hidden and empty, to a style that has just loaded. */
export function addOverlays(m: MapLibreMap, dark: boolean) {
  const firstLabel = m.getStyle().layers.find((l) => l.type === 'symbol')?.id;
  // County and city names stay above everything here. The map also places the top layer's text
  // first, so route and station names give way to them.
  const firstPlace = m.getStyle().layers.find((l) => (l.metadata as { group?: string } | undefined)?.group === 'places')?.id;
  const ink = dark ? '#e8eff1' : '#14232e';
  const edge = dark ? '#0a1f28' : '#ffffff';
  for (const id of ['counties', 'cities']) m.addSource(id, { type: 'geojson', data: EMPTY });
  const hidden = { visibility: 'none' as const };

  const outline = (id: 'counties' | 'cities', width: number, dash?: number[]) => {
    m.addLayer({ id: `${id}-back`, type: 'line', source: id, layout: { ...hidden, 'line-join': 'round' }, paint: { 'line-color': edge, 'line-width': width + 2.5, 'line-opacity': 0.6 } }, firstLabel);
    m.addLayer({ id, type: 'line', source: id, layout: { ...hidden, 'line-join': 'round' }, paint: { 'line-color': ink, 'line-width': width, 'line-opacity': 0.8, ...(dash && { 'line-dasharray': dash }) } }, firstLabel);
  };
  outline('cities', 1.3, [3, 2]);
  outline('counties', 2);

  addTransit(m, dark, KINDS, firstLabel, firstPlace);
}

export function showRoads(m: MapLibreMap, on: boolean) {
  for (const l of m.getStyle().layers) {
    if (['roads', 'streets'].includes((l.metadata as { group?: string } | undefined)?.group ?? '')) m.setLayoutProperty(l.id, 'visibility', on ? 'visible' : 'none');
  }
}

/** Switch one overlay. Resolves once its data is on the map. `ahead` also gets transit ready for the other zooms. */
export async function showOverlay(m: MapLibreMap, id: Exclude<OverlayId, 'roads'>, on: boolean, current: () => boolean, ahead = true) {
  if (on && id === 'transit') {
    const [{ band }] = await Promise.all([transit(), document.fonts.load('700 24px "Overpass Variable"')]);
    // The theme may have changed, or the layer been switched off, while waiting
    if (current()) await fillTransit(m, band, ahead, current);
    if (!current()) return;
  } else if (on) {
    const data = await load(id);
    if (!current()) return;
    (m.getSource(id) as GeoJSONSource).setData(data);
  }
  for (const layer of LAYERS[id]) m.setLayoutProperty(layer, 'visibility', on ? 'visible' : 'none');
}
