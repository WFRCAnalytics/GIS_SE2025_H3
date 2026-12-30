import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BOUNDARIES, MAP_LAYERS, MEASURES } from '../src/methods/sources.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const script = read('../../index.R');
const overlays = read('../src/lib/overlays.ts');
const listed = [...MEASURES, ...BOUNDARIES];

test('the page lists every web service that index.R downloads, and no other', () => {
  const used = [...script.matchAll(/"(https:\/\/[^"]+)"/g)].map((m) => m[1]).sort();
  const shown = listed.map((s) => s.url).filter((u) => /FeatureServer|gtfsfeed/.test(u)).sort();
  assert.deepEqual(shown, used);
});
test('every filter is the one index.R uses', () => {
  const at = (url: string) => script.indexOf(`"${url}"`);
  const urls = listed.filter((s) => at(s.url) > 0);
  assert.ok(urls.length > 10);
  const filters = [...script.matchAll(/"([^"\n]*(?: LIKE | IN \()[^"\n]*)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(listed.flatMap((s) => s.filter ?? []).sort(), filters);
  // In the table of layers, a filter comes just before the address it belongs to
  for (const s of urls.filter((u) => u.filter && !u.url.includes('hui_for_web2'))) {
    const gap = script.slice(script.indexOf(s.filter!) + s.filter!.length, at(s.url));
    assert.match(gap, /^",\s*$/, s.name);
  }
});
test('every Census table is one index.R asks for', () => {
  const tables = listed.flatMap((s) => (s.url.includes('api.census.gov') ? [/[BH]\d+(_\d+N)?/.exec(s.uses!)![0]] : []));
  for (const t of tables) assert.ok(script.includes(t), t);
  assert.equal(tables.length, (script.match(/\bget_(acs|decennial)\(/g) ?? []).length);
});
test('the map layers are the ones the map loads', () => {
  const names = [...overlays.matchAll(/(?:\$\{UTA\}\/|boundary\(')(\w+)/g)].map((m) => m[1]).sort();
  const shown = MAP_LAYERS.flatMap((s) => /services\/(?:Hosted\/)?(\w+)\/FeatureServer/.exec(s.url)?.[1] ?? []).sort();
  assert.deepEqual(shown, [...new Set(names)]);
});
