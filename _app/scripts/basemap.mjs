// Builds the light and dark basemap styles from UGRC's published vector styles.
// Tiles, fonts and labels still come live from UGRC. This only merges its three
// styles per theme into one, in an order that leaves room for the hexagons, and
// drops what competes with the data. Run `npm run basemap` to pick up changes.

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TILES = 'https://tiles.arcgis.com/tiles/99lidPhWCzftIe9K/arcgis/rest/services';
const ITEMS = 'https://www.arcgis.com/sharing/rest/content/items';
const service = (name) => `${TILES}/${name}/VectorTileServer/resources/styles/root.json`;
const item = (id) => `${ITEMS}/${id}/resources/styles/root.json`;
const THEMES = {
  // "Utah Lite Base Map": https://www.arcgis.com/home/item.html?id=98104c602b7c44419c0a952f28c65815
  light: { hillshade: service('VectorHillshade'), base: service('LiteBase'), labels: service('LiteLabels') },
  // "Utah Dark Basemap": https://www.arcgis.com/home/item.html?id=00be227f54bf4795953af5d7e9a26cf9
  dark: {
    hillshade: item('e91dd08e21f345cd8005ecb85dbe37bf'),
    base: item('a8140cb623c64580b5d6be3c745cc03a'),
    labels: item('d3899e1857de4b4993d9ca05c67d531b'),
  },
};
const LABEL = { light: ['#3a464d', 'rgba(255,255,255,0.88)'], dark: ['#e8eff1', 'rgba(10,31,40,0.9)'] };

// UGRC draws every street with a white line and a gray edge, which buries the
// hexagons. These replace that with its own road classes at three strengths.
const ROAD = { light: '#ffffff', dark: '#0c1c24' };
// Under the hexagons, dark roads need to show against dark ground instead
const ROAD_UNDER = { light: '#ffffff', dark: '#75838a' };
const STREETS = 'Roads - white version';
const FREEWAYS = 'Roads - Interstates and Ramps - white version';
const grow = (...stops) => ['interpolate', ['exponential', 1.4], ['zoom'], ...stops];
function road(theme, id, layer, classes, minzoom, width, opacity) {
  const below = id.startsWith('under');
  return {
    id: `road-${id}`, type: 'line', source: 'base', 'source-layer': layer, minzoom,
    filter: ['in', ['get', '_symbol'], ['literal', classes]],
    layout: { 'line-join': 'round' },
    paint: { 'line-color': (below ? ROAD_UNDER : ROAD)[theme], 'line-width': width, 'line-opacity': opacity },
    // The first group sits under the hexagons, the second over them
    metadata: { group: below ? 'streets' : 'roads' },
  };
}
const under = (theme) => {
  // In the dark theme the base is wider, so it edges the dark line drawn over it
  const edge = theme === 'dark' ? 2.4 : 0;
  return [
    road(theme, 'under-street', STREETS, [4, 5, 6, 7], 12, grow(12, 0.8, 16, 5), 1),
    road(theme, 'under-highway', STREETS, [2, 3], 7, grow(7, 0.6 + edge / 2, 11, 1.4 + edge, 13, 2.2 + edge, 16, 7 + edge), 1),
    road(theme, 'under-freeway', FREEWAYS, [0], 6, grow(6, 0.8 + edge / 2, 10, 2.4 + edge, 13, 4 + edge, 16, 11 + edge), 1),
  ];
};
const over = (theme) => [
  road(theme, 'local', STREETS, [5, 7], 14.2, grow(14.2, 0.6, 16, 2), ['interpolate', ['linear'], ['zoom'], 14.2, 0, 15, 0.45]),
  road(theme, 'collector', STREETS, [4, 6], 11, grow(11, 0.5, 13, 1, 16, 4), ['interpolate', ['linear'], ['zoom'], 11, 0.25, 14, 0.6]),
  road(theme, 'highway', STREETS, [2, 3], 7, grow(7, 0.6, 11, 1.4, 13, 2.2, 16, 7), 0.85),
  road(theme, 'ramp', FREEWAYS, [1], 12, grow(12, 0.8, 16, 4), 0.85),
  road(theme, 'freeway', FREEWAYS, [0], 6, grow(6, 0.8, 10, 2.4, 13, 4, 16, 11), 0.95),
];

const isRoad = (l) => l['source-layer'].startsWith('Roads');
const ground = ['WesternStates', 'Utah', 'Cemeteries_Poly', 'GolfCourses', 'ParksLocal', 'UtahMajorRiversPoly', 'StreamsNHDHighRes', 'LakesNHDHighRes_OLD', 'GSLWaterLevel2016_simplified50', 'Contours_10MeterDEM_50ft_generalized', 'Railroads', 'Buildings'];
/** County names, and the city names from zoom 12 to 14. */
const outlined = (l) => /^(Counties|AnnoPoints|muni_pts)/.test(l['source-layer']);
const waterAndParks = ['LakesNHDHighRes_OLD/label', 'GSLWaterLevel2016_simplified50/label', 'ParksLocal/label'];

async function read(url) {
  const response = await fetch(url);
  const style = await response.json();
  if (!style.layers) throw new Error(`No style at ${url}`);
  return style;
}

for (const [theme, urls] of Object.entries(THEMES)) {
  const [hillshade, base, labels] = await Promise.all([urls.hillshade, urls.base, urls.labels].map(read));
  const [ink, halo] = LABEL[theme];
  const take = (style, source, group, keep) =>
    style.layers.filter((l) => l['source-layer'] && keep(l)).map((l) => {
      const layer = { ...l, id: `${source}:${l.id}`, source, metadata: { group } };
      if (l['source-layer'] === 'Buildings') layer.minzoom = 14;
      // UGRC's contours are too faint to notice beside colored hexagons
      if (l.type === 'line' && l['source-layer'].startsWith('Contours')) layer.paint = { ...l.paint, 'line-opacity': theme === 'light' ? 0.45 : 0.75 };
      // Shield numbers and contour heights keep UGRC's colors, and so do its outlined
      // county and city names, except in the dark theme where they are too dim to
      // read over hexagons. Every label keeps UGRC's font, size and spacing.
      const kept = l.layout?.['icon-image'] || l['source-layer'].startsWith('Contours') || (theme === 'light' && outlined(l));
      if (l.type === 'symbol' && !kept) {
        layer.paint = { ...l.paint, 'text-color': ink, 'text-halo-color': halo, 'text-halo-width': 1.5 };
      }
      return layer;
    });
  const cities = (l) => l['source-layer'] === 'CitiesTownsLocations_VT' || l['source-layer'] === 'muni_pts';

  const source = (name, maxzoom) => ({
    type: 'vector',
    tiles: [`${TILES}/${name}/VectorTileServer/tile/{z}/{y}/{x}.pbf`],
    maxzoom,
    attribution: '<a href="https://gis.utah.gov/products/sgid/base-maps/" target="_blank" rel="noopener">UGRC</a>',
  });
  const style = {
    version: 8,
    name: `Urban Form Explorer ${theme}, from UGRC`,
    glyphs: `${TILES}/LiteBase/VectorTileServer/resources/fonts/{fontstack}/{range}.pbf`,
    sprite: theme === 'light' ? `${TILES}/LiteLabels/VectorTileServer/resources/sprites/sprite` : labels.sprite,
    sources: { hillshade: source('VectorHillshade', 14), base: source('LiteBase', 16), labels: source('LiteLabels', 16) },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': theme === 'light' ? '#f2f2f0' : '#1f1f1f' } },
      ...take(hillshade, 'hillshade', 'ground', () => true),
      ...take(base, 'base', 'ground', (l) => l.type !== 'symbol' && ground.includes(l['source-layer'])),
      ...under(theme),
      ...over(theme),
      ...take(base, 'base', 'labels', (l) => l.type === 'symbol' && l['source-layer'].startsWith('Contours')),
      ...take(base, 'base', 'labels', (l) => l.type === 'symbol' && waterAndParks.includes(l['source-layer'])),
      ...take(labels, 'labels', 'roads', (l) => l.type === 'symbol' && isRoad(l)),
      // Place names come last, which puts them on top and gives them the first claim to space
      ...take(labels, 'labels', 'places', (l) => l.type === 'symbol' && outlined(l) && !cities(l)),
      ...take(labels, 'labels', 'places', (l) => l.type === 'symbol' && cities(l)),
    ],
  };
  const folder = fileURLToPath(new URL('../public/basemap/', import.meta.url));
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}${theme}.json`, JSON.stringify(style));
  console.log(theme, style.layers.length, 'layers');
}
