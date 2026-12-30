// Builds downloads in the visitor's browser: any set of hexagons, with values
// computed from the weights on screen. The full files with the default weights
// are linked straight from GitHub instead.

import { zipSync, strToU8 } from 'fflate';
import { cellToBoundary } from 'h3-js';
import type { Blender } from './blend.ts';
import { VARIABLES, type Variable } from './variables.ts';

export const FORMATS = [
  { id: 'gpkg', name: 'GeoPackage', ending: '.gpkg', gdal: 'GPKG' },
  { id: 'gdb', name: 'File geodatabase', ending: '.gdb.zip', gdal: 'OpenFileGDB' },
  { id: 'shp', name: 'Shapefile', ending: '.shp.zip', gdal: 'ESRI Shapefile' },
  { id: 'parquet', name: 'GeoParquet', ending: '.parquet', gdal: '' },
  { id: 'geojson', name: 'GeoJSON', ending: '.geojson', gdal: '' },
  { id: 'csv', name: 'CSV table', ending: '.csv', gdal: '' },
] as const;
export type FormatId = (typeof FORMATS)[number]['id'];

type Cell = string | number | null;
interface Column {
  name: string;
  short: string;
  about: string;
  values: Cell[];
}

export const weightsText = (w: readonly number[]) => w.map((v) => `${+(v * 100).toFixed(2)}%`).join(' / ');
export const rowName = (names: string[], index: number) => (index < 0 ? null : names[index]);

export function buildColumns(b: Blender, rows: readonly number[], weights: readonly number[]): Column[] {
  const { data } = b;
  const measured = (v: Variable): Column => {
    const values = v.compute(b, weights);
    return {
      name: v.field,
      short: v.short,
      about: `${v.name}. ${v.about}`,
      // Six significant digits is well past the precision of the inputs
      values: rows.map((i) => (Number.isNaN(values[i]) ? null : Number(values[i].toPrecision(6)))),
    };
  };
  return [
    { name: 'hex_id', short: 'hex_id', about: 'H3 index of the hexagon.', values: rows.map((i) => data.ids[i]) },
    { name: 'place', short: 'place', about: 'City or town at the center of the hexagon. Blank outside all of them.', values: rows.map((i) => rowName(data.places, data.place[i])) },
    { name: 'county', short: 'county', about: 'County at the center of the hexagon.', values: rows.map((i) => rowName(data.counties, data.county[i])) },
    ...VARIABLES.map(measured),
    { name: 'neighbor_weights', short: 'weights', about: 'Share given to the hexagon itself, then to each ring around it.', values: rows.map(() => weightsText(weights)) },
  ];
}

const ring = (id: string) => cellToBoundary(id, true);

export function toCsv(columns: Column[]): string {
  const cell = (v: Cell) => (v === null ? '' : typeof v === 'string' && /[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : String(v));
  const lines = [columns.map((c) => c.name).join(',')];
  for (let i = 0; i < columns[0].values.length; i++) lines.push(columns.map((c) => cell(c.values[i])).join(','));
  return lines.join('\r\n') + '\r\n';
}

export function toGeoJson(columns: Column[], naming: 'name' | 'short' = 'name'): string {
  const features = columns[0].values.map((id, i) =>
    JSON.stringify({
      type: 'Feature',
      properties: Object.fromEntries(columns.map((c) => [c[naming], c.values[i]])),
      geometry: { type: 'Polygon', coordinates: [ring(id as string)] },
    }),
  );
  return `{"type":"FeatureCollection","name":"hexagons","features":[\n${features.join(',\n')}\n]}\n`;
}

/** Well-known binary for one polygon, the encoding GeoParquet asks for. */
function wkb(points: number[][]): Uint8Array {
  const bytes = new Uint8Array(13 + points.length * 16);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, 1);
  view.setUint32(1, 3, true);
  view.setUint32(5, 1, true);
  view.setUint32(9, points.length, true);
  points.forEach(([x, y], i) => {
    view.setFloat64(13 + i * 16, x, true);
    view.setFloat64(21 + i * 16, y, true);
  });
  return bytes;
}

export async function toGeoParquet(columns: Column[]): Promise<ArrayBuffer> {
  const { parquetWriteBuffer } = await import('hyparquet-writer');
  const shapes = columns[0].values.map((id) => ring(id as string));
  const bbox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of shapes.flat()) {
    bbox[0] = Math.min(bbox[0], x);
    bbox[1] = Math.min(bbox[1], y);
    bbox[2] = Math.max(bbox[2], x);
    bbox[3] = Math.max(bbox[3], y);
  }
  // With no crs given, GeoParquet means longitude and latitude (OGC:CRS84)
  const geo = { version: '1.1.0', primary_column: 'geometry', columns: { geometry: { encoding: 'WKB', geometry_types: ['Polygon'], bbox } } };
  return parquetWriteBuffer({
    columnData: [
      ...columns.map((c) => ({
        name: c.name,
        data: c.values,
        type: c.values.some((v) => typeof v === 'string') ? ('STRING' as const) : ('DOUBLE' as const),
      })),
      { name: 'geometry', data: shapes.map(wkb), type: 'BYTE_ARRAY' as const },
    ],
    kvMetadata: [{ key: 'geo', value: JSON.stringify(geo) }],
  });
}

function runGdal(message: Record<string, string>, onStep: (step: 'loading' | 'writing') => void): Promise<Record<string, Uint8Array>> {
  // One worker per file: GDAL can stall when the same copy writes a second
  // format. The browser keeps the download, so later files still start quickly.
  const w = new Worker(`${import.meta.env.BASE_URL}export-worker.js`);
  onStep('loading');
  return new Promise((resolve, reject) => {
    const fail = (text: string) => {
      w.terminate();
      reject(new Error(text));
    };
    w.onmessage = ({ data }) => {
      if (data.step) onStep(data.step);
      else if (data.error) fail(data.error);
      else {
        w.terminate();
        resolve(data.files);
      }
    };
    w.onerror = () => fail('The file writer could not be loaded. Check your connection, or choose GeoJSON or CSV.');
    w.postMessage({ ...message, path: new URL(`${import.meta.env.BASE_URL}gdal`, location.href).href });
  });
}

export async function makeFile(
  format: FormatId,
  name: string,
  columns: Column[],
  onStep: (step: 'loading' | 'writing') => void = () => {},
): Promise<{ name: string; blob: Blob }> {
  const f = FORMATS.find((x) => x.id === format)!;
  const file = (parts: BlobPart[], type = 'application/octet-stream') => ({ name: name + f.ending, blob: new Blob(parts, { type }) });
  const bytes = (u: Uint8Array) => u as Uint8Array<ArrayBuffer>;
  if (format === 'csv') return file(['\uFEFF', toCsv(columns)], 'text/csv');
  if (format === 'geojson') return file([toGeoJson(columns)], 'application/geo+json');
  if (format === 'parquet') return file([await toGeoParquet(columns)]);

  const shapefile = format === 'shp';
  const files = await runGdal(
    { geojson: toGeoJson(columns, shapefile ? 'short' : 'name'), driver: f.gdal, layer: shapefile ? name : 'hexagons', name },
    onStep,
  );
  if (format === 'gpkg') return file([bytes(Object.values(files)[0])]);
  if (shapefile) {
    // Shapefiles cut field names to 10 characters, so spell them out in a list
    files[`${name}_fields.txt`] = strToU8(columns.map((c) => `${c.short.padEnd(12)}${c.name.padEnd(32)}${c.about}`).join('\r\n') + '\r\n');
  }
  return file([bytes(zipSync(files))], 'application/zip');
}

export function save({ name, blob }: { name: string; blob: Blob }) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
