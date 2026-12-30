// Reads the files that index.R writes to public/data (format documented there).

export type LevelId = 'l9' | 'l8' | 'l7' | 'l6';
/** The hexagon sizes, smallest first, with their H3 resolution. */
export const LEVELS: readonly LevelId[] = ['l9', 'l8', 'l7', 'l6'];
export const RESOLUTION = { l9: 9, l8: 8, l7: 7, l6: 6 } as const;
export const SIZE_NAME = { l9: 'Small', l8: 'Medium', l7: 'Large', l6: 'Super' } as const;

export interface LevelData {
  id: LevelId;
  n: number;
  ids: string[];
  index: Map<string, number>;
  places: string[];
  place: Int32Array;
  counties: string[];
  county: Int32Array;
  columns: Map<string, Float32Array>;
}

async function gunzip(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const [a, b] = new Uint8Array(buffer, 0, 2);
  // Some servers unpack gzip on the way, so check instead of assuming
  if (a !== 0x1f || b !== 0x8b) return buffer;
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export async function parseLevel(id: LevelId, file: ArrayBuffer): Promise<LevelData> {
  const buffer = await gunzip(file);
  const headerLength = new DataView(buffer).getInt32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerLength))) as {
    n: number;
    places: string[];
    counties: string[];
    columns: string[];
  };
  const { n } = header;
  let offset = 4 + headerLength;
  const ints = () => {
    const block = new Int32Array(buffer, offset, n);
    offset += n * 4;
    return block;
  };
  const parts = [ints(), ints(), ints()];
  const place = ints();
  const county = ints();
  const ids = Array.from({ length: n }, (_, i) => parts.map((p) => p[i].toString(16).padStart(5, '0')).join(''));
  const columns = new Map<string, Float32Array>();
  for (const name of header.columns) {
    columns.set(name, new Float32Array(buffer, offset, n));
    offset += n * 4;
  }
  return {
    id,
    n,
    ids,
    index: new Map(ids.map((h, i) => [h, i])),
    places: header.places,
    place,
    counties: header.counties,
    county,
    columns,
  };
}

/** The version in the address keeps browsers from pairing new code with saved old data. */
export async function loadLevel(id: LevelId, base: string): Promise<LevelData> {
  const response = await fetch(`${base}data/${id}.bin?v=${__DATA_VERSION__}`);
  if (!response.ok) throw new Error(`The map data could not be loaded (${response.status}).`);
  return parseLevel(id, await response.arrayBuffer());
}
