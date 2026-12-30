// The app recomputes every blended variable in the browser. With the default
// weights the results have to equal the files index.R publishes.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { cellArea, cellToLatLng, greatCircleDistance, gridDisk } from 'h3-js';
import { Blender, DEFAULT_WEIGHTS, HEX_AREA, MAX_RINGS, RING_MILES, setWeight, taper } from '../src/lib/blend.ts';
import { LEVELS, parseLevel } from '../src/lib/data.ts';
import { INCOME_COLUMNS } from '../src/lib/income.ts';
import { VARIABLES } from '../src/lib/variables.ts';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const db = new DatabaseSync(at('../../_output/wfrc_se_2025_rtp23.gpkg'), { readOnly: true });

for (const id of LEVELS) {
  const file = readFileSync(at(`../public/data/${id}.bin`));
  const data = await parseLevel(id, file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
  const blender = new Blender(data);
  const published = (field: string) => {
    const rows = db.prepare(`SELECT hex_id, "${field}" AS v FROM wfrc_se_2025_rtp23_${id}`).all();
    return new Map(rows.map((r) => [r.hex_id as string, r.v as number | null]));
  };
  const compare = (name: string, field: string, values: ArrayLike<number>) =>
    test(`${id} ${name} matches ${field}`, () => {
      const expected = published(field);
      assert.equal(expected.size, data.n);
      let worst = 0;
      let missing = 0;
      data.ids.forEach((h, i) => {
        const want = expected.get(h);
        if (want === undefined) assert.fail(`${h} is not in the published file`);
        // Counts that R left empty are shown as missing in both places
        if (want === null || Number.isNaN(values[i])) {
          if ((want === null) !== Number.isNaN(values[i])) missing++;
          return;
        }
        worst = Math.max(worst, Math.abs(values[i] - want) / Math.max(1e-3, Math.abs(want)));
      });
      assert.equal(missing, 0, `${missing} hexagons are empty in one place but not the other`);
      assert.ok(worst < 1e-5, `largest relative difference ${worst}`);
    });

  for (const v of VARIABLES) {
    compare(v.id, v.field, v.compute(blender, DEFAULT_WEIGHTS[id]));
    if (v.blended) compare(`${v.id}, hexagon only`, `${v.field.replace(/_smoothed$/, '')}_raw`, v.compute(blender, [1]));
  }

  for (const c of ['income_low', 'income_mid', 'income_high', 'mf_units', 'total_units', 'renter_under30', 'renter_total'])
    compare(c, c, data.columns.get(c)!);

  test(`${id} area and ring distance are those of the region's hexagons`, () => {
    const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];
    const near = (used: number, real: number) => assert.ok(Math.abs(used / real - 1) < 0.005, `${used} is not close to ${real}`);
    const MILE = 1609.344;
    near(HEX_AREA[id], middle(data.ids.map((h) => cellArea(h, 'm2') / MILE ** 2)));
    // Neighbors are not all equally far, so this takes the average of the six
    near(RING_MILES[id], middle(data.ids.map((h) => gridDisk(h, 1).reduce((s, n) => s + greatCircleDistance(cellToLatLng(h), cellToLatLng(n), 'm'), 0) / 6 / MILE)));
  });

  test(`${id} wider reach keeps the inner rings the same`, () => {
    const before = blender.blend('total_jobs', DEFAULT_WEIGHTS[id]);
    blender.blend('total_jobs', taper(MAX_RINGS[id]));
    assert.deepEqual(blender.blend('total_jobs', DEFAULT_WEIGHTS[id]), before);
  });
}

test('three tapered rings are the default for small hexagons', () => {
  taper(3).forEach((w, k) => assert.ok(Math.abs(w - DEFAULT_WEIGHTS.l9[k]) < 1e-12));
});

test('weights always add to one', () => {
  for (const [ring, value] of [[0, 1], [0, 0], [2, 0.7], [3, -1], [1, 5]]) {
    const total = setWeight(taper(3), ring, value).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(total - 1) < 1e-12);
  }
  assert.ok(Math.abs(setWeight([1, 0, 0], 0, 0.4).reduce((a, b) => a + b, 0) - 1) < 1e-12);
});

test('the data dictionary lists exactly the published columns', async () => {
  const { DICTIONARY } = await import('../src/methods/dictionary.ts');
  // The small layer keeps two leftovers from its source, noted on the page
  const skip = ['fid', 'geom', 'Shape_Length', 'Shape_Area'];
  for (const level of LEVELS) {
    const columns = db.prepare(`PRAGMA table_info("wfrc_se_2025_rtp23_${level}")`).all().map((c) => c.name as string);
    assert.deepEqual(DICTIONARY.map((d) => d.field).sort(), columns.filter((c) => !skip.includes(c)).sort());
  }
});

test('the income limits in the text are the ones index.R used', () => {
  const census = new DatabaseSync(at('../../_data/remote/demographics/bg_income_dist.gpkg'), { readOnly: true });
  const { name } = census.prepare('SELECT table_name AS name FROM gpkg_contents').get() as { name: string };
  const share = (from: DatabaseSync, table: string, parts: string[]) => {
    const row = from.prepare(`SELECT ${parts.map((p, i) => `sum(${p}) AS v${i}`).join(', ')} FROM "${table}"`).get()!;
    const sums = Object.values(row) as number[];
    return sums.map((v) => v / sums.reduce((a, b) => a + b, 0));
  };
  const columns = Object.values(INCOME_COLUMNS).map(([first, last]) =>
    Array.from({ length: last - first + 1 }, (_, k) => `"B19001_${String(first + k).padStart(3, '0')}"`).join(' + '));
  const expected = share(census, name, columns);
  const published = share(db, 'wfrc_se_2025_rtp23_l9', ['income_low', 'income_mid', 'income_high']);
  // Moving a limit by one bracket shifts a share by far more than the homes lost outside the grid
  published.forEach((p, i) => assert.ok(Math.abs(p - expected[i]) < 0.01, `group ${i + 1} holds ${p}, but its limits give ${expected[i]}`));
});

test('shapefile field names are short and unique', () => {
  const names = ['hex_id', 'place', 'county', 'weights', ...VARIABLES.map((v) => v.short)];
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.every((n) => n.length <= 10));
  assert.equal(VARIABLES.length, 32);
});
