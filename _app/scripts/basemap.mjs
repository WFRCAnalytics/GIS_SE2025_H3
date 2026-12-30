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

const isRoad = (l) => l['source-layer'].startsWith('Roads');
const ground = ['WesternStates', 'Utah', 'Cemeteries_Poly', 'GolfCourses', 'ParksLocal', 'UtahMajorRiversPoly', 'StreamsNHDHighRes', 'LakesNHDHighRes_OLD', 'GSLWaterLevel2016_simplified50', 'Railroads', 'Buildings'];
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
      // Shield numbers keep their own colors. Other labels must read over hexagons.
      if (l.type === 'symbol' && !l.layout['icon-image']) {
        layer.paint = { ...l.paint, 'text-color': ink, 'text-halo-color': halo, 'text-halo-width': 1.5 };
      }
      return layer;
    });
  const places = (l) => l.type === 'symbol' && l['source-layer'] === 'CitiesTownsLocations_VT';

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
      ...take(base, 'base', 'roads', (l) => l.type === 'line' && isRoad(l)),
      ...take(base, 'base', 'labels', (l) => l.type === 'symbol' && waterAndParks.includes(l['source-layer'])),
      ...take(labels, 'labels', 'roads', (l) => l.type === 'symbol' && isRoad(l)),
      ...take(labels, 'labels', 'labels', places),
    ],
  };
  const folder = fileURLToPath(new URL('../public/basemap/', import.meta.url));
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}${theme}.json`, JSON.stringify(style));
  console.log(theme, style.layers.length, 'layers');
}
