import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { cellToLatLng } from 'h3-js';
import { areaBounds, slug } from '../src/lib/area.ts';
import { parseLevel } from '../src/lib/data.ts';

const file = readFileSync(new URL('../public/data/l9.bin', import.meta.url));
const data = await parseLevel('l9', file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);

test('every city and county in the data has its own working link name', () => {
  const names = [...data.places, ...data.counties.map((c) => `${c} County`)];
  assert.equal(new Set(names.map(slug)).size, names.length);
  for (const [i, name] of data.counties.entries()) assert.equal(!!areaBounds(slug(`${name} County`), data), data.county.includes(i), name);
  for (const [i, name] of data.places.entries()) assert.equal(!!areaBounds(slug(name), data), data.place.includes(i), name);
});
test('a county and a city that share a name differ', () => {
  const [city, county] = [areaBounds('tooele', data)!, areaBounds('tooele-county', data)!];
  assert.ok(county[2] - county[0] > city[2] - city[0]);
});
test('names are forgiving, and unknown ones are refused', () => {
  assert.deepEqual(areaBounds('Salt Lake City', data), areaBounds('salt-lake-city', data));
  assert.equal(areaBounds('atlantis', data), undefined);
});
test('a county is shown whole, not only where it has hexagons', () => {
  const boxes = data.counties.map((c) => areaBounds(`${c} County`, data)!);
  data.ids.forEach((id, i) => {
    if (data.county[i] < 0) return;
    const [lat, lng] = cellToLatLng(id);
    const [west, south, east, north] = boxes[data.county[i]];
    assert.ok(lng > west - 0.01 && lng < east + 0.01 && lat > south - 0.01 && lat < north + 0.01, id);
  });
  assert.ok(areaBounds('provo', data)![2] > -111.6);
  // Up to the crest of the Wasatch, well past the last homes
  assert.ok(areaBounds('salt-lake-county', data)![2] > -111.56);
});
