import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countiesFrom, inside, placeCounties, type View } from '../src/lib/countyNames.ts';

const box = (NAME: string, x: number, y: number, w: number, h: number) => ({
  type: 'Feature' as const, properties: { NAME },
  geometry: { type: 'Polygon' as const, coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]] },
});
const counties = countiesFrom({ type: 'FeatureCollection', features: [box('Left', 0, 0, 500, 600), box('Right', 500, 0, 500, 600), box('Away', 5000, 0, 500, 600)] });
const view: View = { width: 1000, height: 600, zoom: 10, project: (p) => p, unproject: (p) => p };

test('each county on screen gets one name inside it', () => {
  const placed = placeCounties(counties, [], view, new Map());
  assert.deepEqual([...placed.keys()], ['LEFT', 'RIGHT']);
  for (const c of counties.slice(0, 2)) assert.ok(inside(c.rings, placed.get(c.name)!));
});
test('county names keep clear of town names', () => {
  const [x, y] = placeCounties(counties, [[250, 300]], view, new Map()).get('LEFT')!;
  assert.ok(Math.abs(y - 300) > 30 || Math.abs(x - 250) > 100);
});
test('a name stays put while its spot still works, and moves when it leaves the screen', () => {
  const before = new Map<string, [number, number]>([['LEFT', [200, 200]], ['RIGHT', [990, 300]]]);
  const placed = placeCounties(counties, [], view, before);
  assert.deepEqual(placed.get('LEFT'), [200, 200]);
  assert.notDeepEqual(placed.get('RIGHT'), [990, 300]);
});
