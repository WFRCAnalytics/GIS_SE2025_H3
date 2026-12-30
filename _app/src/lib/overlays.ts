// The optional map layers. Data comes straight from UGRC and UTA when a layer is
// first switched on, so ridership and boundaries are as current as the source.

import type { Feature, FeatureCollection, Geometry, Point } from 'geojson';
import { COUNTY_IN_FULL, COUNTY_SIZES, COUNTY_SPACING, countiesFrom, placeCounties } from './countyNames.ts';
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';

export type OverlayId = 'roads' | 'counties' | 'cities' | 'lines' | 'stops';
export const OVERLAYS: { id: OverlayId; name: string }[] = [
  { id: 'roads', name: 'Roads' },
  { id: 'counties', name: 'Counties' },
  { id: 'cities', name: 'City limits' },
  { id: 'lines', name: 'Transit lines' },
  { id: 'stops', name: 'Transit stops' },
];
export const DEFAULT_OVERLAYS: Record<OverlayId, boolean> = { roads: true, counties: true, cities: false, lines: false, stops: false };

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
export const KINDS: Record<string, { name: string; light: string; dark: string; width: number; rail?: boolean; from: number }> = {
  FrontRunner: { name: 'FrontRunner', light: '#c227b9', dark: '#e05bd8', width: 1, rail: true, from: 8 },
  'Blue Line': { name: 'TRAX Blue', light: '#004a97', dark: '#4b9bf0', width: 1, rail: true, from: 9 },
  'Red Line': { name: 'TRAX Red', light: '#be2036', dark: '#f05469', width: 1, rail: true, from: 9 },
  'Green Line': { name: 'TRAX Green', light: '#2eb566', dark: '#43cf7d', width: 1, rail: true, from: 9 },
  'S Line': { name: 'S-Line streetcar', light: '#77777a', dark: '#b3b3b8', width: 0.85, rail: true, from: 11 },
  BRT: { name: 'Bus rapid transit', light: '#1191d0', dark: '#3bb3ee', width: 0.8, from: 10 },
  Frequent: { name: 'Frequent bus', light: '#2eb566', dark: '#43cf7d', width: 0.6, from: 11 },
  Regular: { name: 'Bus', light: '#004a97', dark: '#4b9bf0', width: 0.4, from: 12.3 },
  Limited: { name: 'Limited bus', light: '#be2036', dark: '#f05469', width: 0.4, from: 12.3 },
  Ski: { name: 'Ski bus', light: '#14232e', dark: '#cfd9dd', width: 0.4, from: 12.3 },
};
/** Shown beside each other where TRAX lines share a track, green on the west side. */
const SIDE: Record<string, number> = { 'Blue Line': -1, 'Red Line': 0, 'Green Line': 1 };
const RAIL_BADGE: Record<string, string> = { FrontRunner: 'FrontRunner', 'Blue Line': 'Blue', 'Red Line': 'Red', 'Green Line': 'Green', 'S Line': 'S-Line' };

const ACRONYMS = /\b(slc|uvu|byu|wsu|ogx|uvx|mvx|brt|trax|uta|atc|bdo|sl)\b/gi;
export const titleCase = (text: string) =>
  text.toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase()).replace(ACRONYMS, (w) => w.toUpperCase());

function everyMinutes(text: string | null) {
  const n = /^[\d-]+/.exec(text ?? '')?.[0];
  return n ? `Every ${n.replace('-', ' to ')} minutes${/peak/.test(text!) ? ' at peak' : ''}` : '';
}

async function loadLines(): Promise<Collection> {
  const data = await query(`${UTA}/UTA_Routes_and_Most_Recent_Ridership`, 'lineabbr,linename,frequency,routetype,avgbrd');
  for (const f of data.features) {
    const p = f.properties as { lineabbr: string; linename: string; frequency: string | null; routetype: string; avgbrd: number | null };
    const type = p.routetype in KINDS ? p.routetype : 'Regular';
    const kind = KINDS[type];
    // Sideways shifts depend on direction, so all TRAX lines must run north to south
    if (type in SIDE && f.geometry.type === 'LineString') {
      const c = f.geometry.coordinates;
      if (c[0][1] < c[c.length - 1][1]) c.reverse();
    }
    f.properties = {
      type,
      rail: !!kind.rail,
      width: kind.width,
      side: SIDE[type] ?? 0,
      from: kind.from,
      order: kind.rail ? 1000 : kind.width * 100,
      badge: RAIL_BADGE[type] ?? p.lineabbr,
      title: kind.rail ? kind.name : `${p.lineabbr} ${titleCase(p.linename)}`,
      detail: everyMinutes(p.frequency),
      riders: p.avgbrd,
    };
  }
  return data;
}

/** FrontRunner, then TRAX, streetcar and bus rapid transit, then every other stop. */
type StopKind = 'commuter' | 'station' | 'stop';

async function loadStops(): Promise<Collection> {
  const data = await query(`${UTA}/UTA_Stops_and_Most_Recent_Ridership`, 'stopname,mode,route,avgboard', { orderByFields: 'objectid' });
  const stations: Feature<Point, { kind: StopKind; named: boolean; title: string; routes: string; riders: number | null; n: number }>[] = [];
  const stops: Collection['features'] = [];
  for (const f of data.features) {
    if (f.geometry?.type !== 'Point') continue;
    const p = f.properties as { stopname: string | null; mode: string | null; route: string | null; avgboard: number | null };
    // Where crews change over, not a place to board
    if (/relief point/i.test(p.stopname ?? '')) continue;
    const mode = p.mode ?? '';
    const kind: StopKind = /FrontRunner/.test(mode) ? 'commuter' : /TRAX|BRT/.test(mode) ? 'station' : 'stop';
    const [x, y] = f.geometry.coordinates;
    const plain = (p.stopname ?? 'Stop').replace(/ station$/i, '');
    // A few names arrive in capitals
    const title = plain === plain.toUpperCase() ? titleCase(plain) : plain;
    const made = { kind, named: true, title, routes: p.route ?? '', riders: p.avgboard, n: 1 };
    if (kind === 'stop') {
      stops.push({ type: 'Feature', geometry: f.geometry, properties: made });
      continue;
    }
    // Each platform is its own record. Merge those of one station into one dot, but
    // keep FrontRunner and TRAX apart so that each dot stays on its own line.
    const same = stations.find((s) => s.properties.kind === kind && s.properties.title === title && Math.abs(s.geometry.coordinates[0] - x) < 0.005 && Math.abs(s.geometry.coordinates[1] - y) < 0.005);
    if (!same) {
      stations.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [x, y] }, properties: made });
      continue;
    }
    const q = same.properties;
    const c = same.geometry.coordinates;
    same.geometry.coordinates = [(c[0] * q.n + x) / (q.n + 1), (c[1] * q.n + y) / (q.n + 1)];
    q.n++;
    q.routes = [...new Set([...q.routes.split(', '), ...made.routes.split(', ')])].filter(Boolean).join(', ');
    if (made.riders !== null) q.riders = (q.riders ?? 0) + made.riders;
  }
  // Where both share a name, the FrontRunner dot carries the label
  const commuter = new Set(stations.filter((s) => s.properties.kind === 'commuter').map((s) => s.properties.title));
  for (const s of stations) s.properties.named = s.properties.kind === 'commuter' || !commuter.has(s.properties.title);
  return { type: 'FeatureCollection', features: [...stops, ...stations] };
}

const boundary = (service: string) => () => query(`${UGRC}/${service}`, 'NAME', { maxAllowableOffset: '0.0001' });
const LOADERS: Partial<Record<OverlayId, () => Promise<Collection>>> = {
  counties: boundary('UtahCountyBoundaries'),
  cities: boundary('UtahMunicipalBoundaries'),
  lines: loadLines,
  stops: loadStops,
};
const loaded: Partial<Record<OverlayId, Promise<Collection>>> = {};
function load(id: OverlayId): Promise<Collection> {
  return (loaded[id] ??= LOADERS[id]!().catch((e) => {
    // Forget a failure so that switching the layer on again retries
    delete loaded[id];
    throw e;
  }));
}

/** Route badges are drawn once each, in the app's own typeface. */
function addBadge(m: MapLibreMap, id: string, text: string, color: string, ink: string, edge: string) {
  if (m.hasImage(id)) return;
  const scale = 2;
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d')!;
  const font = `700 ${12 * scale}px "Overpass Variable", sans-serif`;
  g.font = font;
  const h = 19 * scale;
  const w = Math.max(h * 1.25, Math.ceil(g.measureText(text).width) + 13 * scale);
  canvas.width = w;
  canvas.height = h;
  g.font = font;
  g.beginPath();
  g.roundRect(scale, scale, w - 2 * scale, h - 2 * scale, 6 * scale);
  g.fillStyle = color;
  g.fill();
  g.lineWidth = 1.5 * scale;
  g.strokeStyle = edge;
  g.stroke();
  g.fillStyle = ink;
  g.textAlign = 'center';
  // Overpass capitals and figures are 0.7em tall, so this centers them exactly
  g.fillText(text, w / 2, h / 2 + 0.35 * 12 * scale);
  m.addImage(id, g.getImageData(0, 0, w, h), { pixelRatio: scale });
}

const byZoom = (stops: [number, ExpressionSpecification | number][]) =>
  ['interpolate', ['linear'], ['zoom'], ...stops.flat()] as ExpressionSpecification;
const LAYERS: Record<Exclude<OverlayId, 'roads'>, string[]> = {
  counties: ['counties-back', 'counties', 'county-names'],
  cities: ['cities-back', 'cities'],
  lines: ['bus-back', 'bus', 'rail-back', 'rail', 'badges'],
  stops: ['stops', 'stations', 'commuter-back', 'commuter', 'station-names', 'commuter-names'],
};
export const HOVER_LAYERS = ['commuter', 'stations', 'stops', 'rail', 'bus'];

/** Add every overlay, hidden and empty, to a style that has just loaded. */
export function addOverlays(m: MapLibreMap, dark: boolean) {
  const firstLabel = m.getStyle().layers.find((l) => l.type === 'symbol')?.id;
  // County and city names stay above everything here. The map also places the top layer's text
  // first, so badges and station names give way to them.
  const firstPlace = m.getStyle().layers.find((l) => (l.metadata as { group?: string } | undefined)?.group === 'places')?.id;
  const ink = dark ? '#e8eff1' : '#14232e';
  const edge = dark ? '#0a1f28' : '#ffffff';
  for (const id of ['counties', 'cities', 'lines', 'stops']) {
    const from = id === 'lines' || id === 'stops' ? '<a href="https://maps.rideuta.com" target="_blank" rel="noopener">UTA</a>' : undefined;
    m.addSource(id, { type: 'geojson', data: EMPTY, attribution: from });
  }
  const hidden = { visibility: 'none' as const };

  const outline = (id: 'counties' | 'cities', width: number, dash?: number[]) => {
    m.addLayer({ id: `${id}-back`, type: 'line', source: id, layout: { ...hidden, 'line-join': 'round' }, paint: { 'line-color': edge, 'line-width': width + 2.5, 'line-opacity': 0.6 } }, firstLabel);
    m.addLayer({ id, type: 'line', source: id, layout: { ...hidden, 'line-join': 'round' }, paint: { 'line-color': ink, 'line-width': width, 'line-opacity': 0.8, ...(dash && { 'line-dasharray': dash }) } }, firstLabel);
  };
  outline('cities', 1.3, [3, 2]);
  outline('counties', 2);
  m.addSource('county-names', { type: 'geojson', data: EMPTY });
  // UGRC's own lettering for counties, outlined so that it reads over any hexagon
  m.addLayer({
    id: 'county-names', type: 'symbol', source: 'county-names',
    layout: { ...hidden, 'text-field': ['step', ['zoom'], ['get', 'name'], COUNTY_IN_FULL, ['concat', ['get', 'name'], ' COUNTY']], 'text-font': ['Poller One Regular'], 'text-size': byZoom(COUNTY_SIZES), 'text-letter-spacing': COUNTY_SPACING, 'text-max-width': 100 },
    paint: { 'text-color': dark ? '#e8eff1' : '#ffffff', 'text-halo-color': dark ? '#0a1f28' : '#5f6b70', 'text-halo-width': 1.5 },
  });

  // Width in pixels of a full-size line at each zoom
  const sizes: [number, number][] = [[8, 2.4], [10, 4], [12, 6], [14, 8.5], [16, 12]];
  const width = (extra: number) => byZoom(sizes.map(([z, px]) => [z, ['+', ['*', ['get', 'width'], px], extra]]));
  const offset = byZoom(sizes.map(([z, px]) => [z, ['*', ['get', 'side'], px + 0.6]]));
  const color: ExpressionSpecification = ['match', ['get', 'type'], ...Object.entries(KINDS).flatMap(([k, v]) => [k, dark ? v.dark : v.light]), '#77777a'] as unknown as ExpressionSpecification;
  for (const rail of [false, true]) {
    const id = rail ? 'rail' : 'bus';
    const shared = { type: 'line' as const, source: 'lines', filter: ['==', ['get', 'rail'], rail] as ExpressionSpecification };
    const layout = { ...hidden, 'line-join': 'round' as const, 'line-cap': 'round' as const, 'line-sort-key': ['get', 'order'] as ExpressionSpecification };
    m.addLayer({ id: `${id}-back`, ...shared, layout, paint: { 'line-color': edge, 'line-width': width(rail ? 3 : 2), 'line-offset': offset } }, firstLabel);
    m.addLayer({ id, ...shared, layout, paint: { 'line-color': color, 'line-width': width(0), 'line-offset': offset } }, firstLabel);
  }

  const dot = (id: string, kind: StopKind, minzoom: number, radius: ExpressionSpecification, stroke: ExpressionSpecification, ring = '#14232e', onTop = false) =>
    m.addLayer({
      id, type: 'circle', source: 'stops', minzoom, layout: hidden,
      filter: ['==', ['get', 'kind'], kind],
      paint: { 'circle-radius': radius, 'circle-color': '#ffffff', 'circle-stroke-color': ring, 'circle-stroke-width': stroke },
    }, onTop ? firstPlace : firstLabel);
  dot('stops', 'stop', 13, byZoom([[13, 2], [16, 5]]), byZoom([[13, 1], [16, 2]]));
  dot('stations', 'station', 9.5, byZoom([[8.5, 1.6], [11, 3.2], [13, 5.5], [16, 9]]), byZoom([[8.5, 1], [13, 2.2], [16, 3]]));

  m.addLayer({
    id: 'badges', type: 'symbol', source: 'lines',
    filter: ['>=', ['zoom'], ['get', 'from']],
    layout: {
      ...hidden, 'symbol-placement': 'line', 'symbol-spacing': 260,
      'icon-image': ['concat', 'route-', ['get', 'badge']],
      'icon-rotation-alignment': 'viewport', 'icon-pitch-alignment': 'viewport', 'icon-padding': 6,
      'symbol-sort-key': ['-', 0, ['get', 'order']],
    },
  }, firstPlace);
  // FrontRunner stations are the largest: a ring in the line's color, lifted off the line by an edge.
  // They come after the badges, so that no badge covers one.
  const violet = dark ? KINDS.FrontRunner.dark : KINDS.FrontRunner.light;
  dot('commuter-back', 'commuter', 7, byZoom([[7, 3], [10, 6.4], [13, 10], [16, 14.5]]), byZoom([[7, 1], [13, 2]]), edge, true);
  dot('commuter', 'commuter', 7, byZoom([[7, 1.6], [10, 3.4], [13, 5.8], [16, 8.5]]), byZoom([[7, 1.4], [10, 3], [13, 4.2], [16, 6]]), violet, true);
  m.addLayer({
    id: 'station-names', type: 'symbol', source: 'stops', minzoom: 12.5, filter: ['all', ['==', ['get', 'kind'], 'station'], ['get', 'named']],
    layout: { ...hidden, 'text-field': ['get', 'title'], 'text-font': ['Segoe UI Semibold'], 'text-size': 12.5, 'text-anchor': 'left', 'text-justify': 'left', 'text-offset': [0.95, 0], 'text-max-width': 9, 'text-optional': true },
    paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.8 },
  }, firstPlace);
  m.addLayer({
    id: 'commuter-names', type: 'symbol', source: 'stops', minzoom: 10, filter: ['==', ['get', 'kind'], 'commuter'],
    layout: { ...hidden, 'text-field': ['get', 'title'], 'text-font': ['Segoe UI Semibold'], 'text-size': byZoom([[10, 12], [14, 15]]), 'text-anchor': 'left', 'text-justify': 'left', 'text-offset': [1.15, 0], 'text-max-width': 9, 'text-optional': true },
    paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 2 },
  }, firstPlace);
}

export function showRoads(m: MapLibreMap, on: boolean) {
  for (const l of m.getStyle().layers) {
    if (['roads', 'streets'].includes((l.metadata as { group?: string } | undefined)?.group ?? '')) m.setLayoutProperty(l.id, 'visibility', on ? 'visible' : 'none');
  }
}

/** Switch one overlay. Resolves once its data is on the map. */
/** Move the county names to the most open spots on screen. */
export async function nameCounties(m: MapLibreMap) {
  const counties = countiesFrom(await load('counties'));
  let placed = new Map<string, [number, number]>();
  return () => {
    const source = m.getSource('county-names') as GeoJSONSource | undefined;
    if (!source || m.isMoving()) return;
    const towns = ['CitiesTownsLocations_VT', 'muni_pts'].flatMap((sourceLayer) =>
      m.querySourceFeatures('labels', { sourceLayer }).flatMap((f) => (f.geometry.type === 'Point' ? [f.geometry.coordinates as [number, number]] : [])));
    const { clientWidth: width, clientHeight: height } = m.getContainer();
    const next = placeCounties(counties, towns, {
      width, height, zoom: m.getZoom(),
      project: (at) => { const p = m.project(at); return [p.x, p.y]; },
      unproject: (at) => m.unproject(at).toArray(),
    }, placed);
    // Setting the same names again would keep the map from ever coming to rest
    if (next.size === placed.size && [...next].every(([name, at]) => placed.get(name) === at)) return;
    placed = next;
    source.setData({ type: 'FeatureCollection', features: [...next].map(([name, coordinates]) => ({ type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates } })) });
  };
}

export async function showOverlay(m: MapLibreMap, id: Exclude<OverlayId, 'roads'>, on: boolean, dark: boolean, current: () => boolean) {
  if (on) {
    const data = await load(id);
    if (id === 'lines') await document.fonts.load('700 24px "Overpass Variable"');
    // The theme may have changed, or the layer been switched off, while waiting
    if (!current()) return;
    if (id === 'lines') {
      for (const { properties: p } of data.features) {
        const kind = KINDS[p.type as string];
        addBadge(m, `route-${p.badge}`, p.badge as string, dark ? kind.dark : kind.light, dark ? '#0a1f28' : '#ffffff', dark ? '#0a1f28' : '#ffffff');
      }
    }
    (m.getSource(id) as GeoJSONSource).setData(data);
  }
  for (const layer of LAYERS[id]) m.setLayoutProperty(layer, 'visibility', on ? 'visible' : 'none');
}
