import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LevelData } from '../src/lib/data.ts';
import { areaNames, keyFor, match, plain, searchLocal } from '../src/lib/search.ts';

const PLACES = ['Salt Lake City', 'North Salt Lake', 'Orem', 'Provo'];
const point = (text: string, n = 1) => ({ text, magicKey: `${n}-opensgid.location.address_points` });
const place = (text: string, n = 1) => ({ text, magicKey: `${n}-opensgid.location.gnis_place_names` });

const names = (found: { name: string; detail: string }[]) => found.map((f) => `${f.name}, ${f.detail}`);

test('addresses in the region come first, whole buildings before units, in ordinary letters', () => {
  const list = [point('350 N STATE ST, SALINA'), point('350 N STATE ST UNIT 2, OREM'), point('350 N STATE ST, OREM'), point('350 N 1ST AVE, CITY OF NORTH SALT LAKE')];
  assert.deepEqual(names(match(list, '350 n', PLACES)), ['350 N 1st Ave, North Salt Lake', '350 N State St, Orem', '350 N State St Unit 2, Orem', '350 N State St, Salina']);
});
test('a city narrows the list, with or without a comma', () => {
  const list = [point('350 N STATE ST, OREM'), point('350 N STATE ST, SALT LAKE CITY')];
  for (const typed of ['350 N State St, Salt', '350 north state street salt lake']) assert.deepEqual(names(match(list, typed, PLACES)), ['350 N State St, Salt Lake City']);
});
test('a street typed without its direction still matches', () => {
  const list = [point('100 S MAIN ST, PROVO'), point('100 N MAPLE DR, PROVO')];
  assert.deepEqual(names(match(list, '100 main', PLACES)), ['100 S Main St, Provo']);
});
test('every longer text asks UGRC the same question', () => {
  assert.deepEqual(['350 N', '350 North State', '350 n state st, Orem'].map(keyFor), ['350 n', '350 n', '350 n']);
  assert.deepEqual(['100 Main', '100 st', '100 s', 'Liberty Park', '84103', '350', 'li'].map(keyFor), ['100 ma', '100 st', '100 s', 'lib', '84103', null, null]);
  assert.equal(plain('350 N State Stre'), '350 n state st');
});
test('places that share a name are listed once and keep every key', () => {
  const [park, ...rest] = match([place('Liberty Park', 1), place('Liberty Park', 2)], 'liberty', PLACES);
  assert.equal(rest.length, 0);
  assert.deepEqual([park.detail, park.keys?.length], ['2 places', 2]);
});
test('cities the app already lists are not repeated', () => {
  assert.deepEqual(match([{ text: 'Provo', magicKey: '1-opensgid.boundaries.municipal_boundaries' }], 'prov', PLACES), []);
  assert.deepEqual(match([place('Provo')], 'prov', PLACES), []);
});
test('counties are listed as areas, once, after a city of the same name', () => {
  const data = { places: ['Salt Lake City', 'Tooele'], counties: ['Salt Lake', 'Tooele'] } as LevelData;
  const found = (text: string) => searchLocal(text, data).map((f) => `${f.name}, ${f.detail}, ${f.kind}`);
  assert.deepEqual(found('salt lake county'), ['Salt Lake County, County, area']);
  assert.deepEqual(found('tooele'), ['Tooele, City or town, area', 'Tooele County, County, area']);
  const fromUgrc = [place('Salt Lake County'), { text: 'Salt Lake County', magicKey: '1-opensgid.boundaries.county_boundaries' }, place('Salt Lake County Metro Jail')];
  assert.deepEqual(names(match(fromUgrc, 'salt lake county', areaNames(data))), ['Salt Lake County Metro Jail, Place']);
});
