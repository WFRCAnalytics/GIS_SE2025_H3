// Saves how far each city and county reaches, from UGRC's boundaries. Hexagons
// cover only the settled part, so they cannot show where a place ends. Run
// `npm run extents` after index.R adds places, or when cities have grown.

import { readFileSync, writeFileSync } from 'node:fs';
import { cellToLatLng } from 'h3-js';
import { parseLevel } from '../src/lib/data.ts';

const UGRC = 'https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services';
const PAGE = 2000;

async function boundaries(service) {
  const features = [];
  for (let offset = 0; ; offset += PAGE) {
    const q = new URLSearchParams({ where: '1=1', outFields: 'NAME', outSR: '4326', geometryPrecision: '5', f: 'geojson', resultOffset: `${offset}` });
    const page = await (await fetch(`${UGRC}/${service}/FeatureServer/0/query?${q}`)).json();
    if (!page.features) throw new Error(`${service} did not answer`);
    features.push(...page.features);
    if (page.features.length < PAGE) return features;
  }
}

const boxOf = (points) => points.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [180, 90, -180, -90]);
const plain = (name) => name.toLowerCase().replace(/^city of /, '');

const file = readFileSync(new URL('../public/data/l9.bin', import.meta.url));
const data = await parseLevel('l9', file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const centers = data.ids.map((id) => cellToLatLng(id).reverse());
const [counties, cities] = await Promise.all(['UtahCountyBoundaries', 'UtahMunicipalBoundaries'].map(boundaries));

const extents = {};
function save(key, name, features, of, at) {
  const own = features.filter((f) => [name, `${name} City`, `${name} Town`].some((n) => plain(f.properties.NAME) === plain(n)));
  if (!own.length) return console.log(`No boundary for ${key}`);
  const [w, s, e, n] = boxOf(own.flatMap((f) => f.geometry.coordinates.flat(f.geometry.type === 'Polygon' ? 1 : 2)));
  const hexagons = boxOf(centers.filter((_, i) => of[i] === at));
  // Utah has a few places that share a name. Only one of them is here.
  if (hexagons[0] > e || hexagons[2] < w || hexagons[1] > n || hexagons[3] < s) return console.log(`${key} is somewhere else in Utah`);
  extents[key] = [Math.floor(w * 1e3), Math.floor(s * 1e3), Math.ceil(e * 1e3), Math.ceil(n * 1e3)].map((v) => v / 1e3);
}
data.counties.forEach((name, i) => save(`${name} County`, name, counties, data.county, i));
data.places.forEach((name, i) => save(name, name, cities, data.place, i));

const rows = Object.entries(extents).map(([k, v]) => `  ${JSON.stringify(k)}: [${v.join(', ')}],`);
writeFileSync(new URL('../src/lib/extents.ts', import.meta.url), `// Made by scripts/extents.mjs from UGRC's county and city boundaries.
// West, south, east and north. Places without a city government are not listed.
export const EXTENTS: Record<string, [number, number, number, number]> = {
${rows.join('\n')}
};
`);
console.log(`Saved ${rows.length} extents`);
