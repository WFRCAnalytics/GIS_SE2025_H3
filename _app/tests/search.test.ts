import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrange } from '../src/lib/search.ts';

const PLACES = ['Salt Lake City', 'North Salt Lake', 'Orem', 'Provo'];
const point = (text: string, n = 1) => ({ text, magicKey: `${n}-opensgid.location.address_points` });
const place = (text: string, n = 1) => ({ text, magicKey: `${n}-opensgid.location.gnis_place_names` });

test('addresses in the region come first, in ordinary letters', () => {
  const found = arrange([point('350 N STATE ST, SALINA'), point('350 N STATE ST UNIT 2, OREM'), point('350 N 1ST AVE, CITY OF NORTH SALT LAKE')], PLACES);
  assert.deepEqual(found.map((f) => [f.name, f.detail]), [['350 N State St Unit 2', 'Orem'], ['350 N 1st Ave', 'North Salt Lake'], ['350 N State St', 'Salina']]);
});
test('a city typed after the comma narrows the list', () => {
  const found = arrange([point('350 N STATE ST, OREM'), point('350 N STATE ST, SALT LAKE CITY')], PLACES, 'salt');
  assert.deepEqual(found.map((f) => f.detail), ['Salt Lake City']);
});
test('places that share a name are listed once and keep every key', () => {
  const [park, ...rest] = arrange([place('Liberty Park', 1), place('Liberty Park', 2)], PLACES);
  assert.equal(rest.length, 0);
  assert.equal(park.keys?.length, 2);
});
test('cities the app already lists are not repeated', () => {
  assert.deepEqual(arrange([{ text: 'Provo', magicKey: '1-opensgid.boundaries.municipal_boundaries' }], PLACES), []);
});
