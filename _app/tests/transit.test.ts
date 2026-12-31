import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LineString } from 'geojson';
import { BANDS, bandAt, routeFinder, toMeters, transitBands, type Route, type Stop } from '../src/lib/transit.ts';
import type { XY } from '../src/lib/network.ts';

const route = (id: string, type: string, parts: XY[][], more: Partial<Route> = {}): Route =>
  ({ id, name: id, short: id[0], title: id, type, detail: '', riders: 1, width: 1, rail: true, frequent: false, parts, ...more });
const stop = (name: string, at: XY, routes: string[], more: Partial<Stop> = {}): Stop => ({ name, at, routes, station: true, riders: 100, ...more });

// Red and Blue share a street running south, then Red turns east. A bus runs along it too.
const routes = [
  route('Blue', 'Blue Line', [[[-111.9, 40.8], [-111.9, 40.75], [-111.9, 40.7]]]),
  route('Red', 'Red Line', [[[-111.9, 40.8], [-111.9, 40.75], [-111.85, 40.75]]]),
  route('200', 'Regular', [[[-111.9, 40.8], [-111.9, 40.7]]], { rail: false, width: 0.4 }),
];
const stops = [
  stop('Shared Station', [-111.9, 40.78], ['Blue', 'Red']),
  stop('Shared Station', [-111.9001, 40.7802], ['Blue', 'Red'], { riders: 50 }),
  stop('Alone Station', [-111.9, 40.72], ['Blue']),
  stop('Bus Stop', [-111.9, 40.71], ['200'], { station: false, riders: null }),
];
const band = transitBands(routes, stops);
const at = (zoom: number) => {
  const b = band(zoom);
  return { lines: b.lines.features.map((f) => ({ ...f.properties!, line: (f.geometry as LineString).coordinates })) as { route: string; side: number; line: XY[] }[], marks: b.marks.features.map((f) => f.properties!), labels: b.labels.features.map((f) => f.properties!) };
};

test('lines that share a street run side by side, and one alone runs in the middle', () => {
  const side = (id: string, lat: number) => at(14).lines.filter((l) => l.route === id && l.line.some((p) => p[1] > lat) && l.line.some((p) => p[1] < lat)).map((l) => l.side);
  const [blue] = side('Blue', 40.78), [red] = side('Red', 40.78);
  assert.ok(Math.abs(Math.abs(blue - red) - 1.13) < 1e-9, `${blue} and ${red}`);
  assert.deepEqual(side('Blue', 40.72), [0]);
});
test('Red is on the side it turns to, so it does not cross Blue', () => {
  // Looking south, east is on the left. Slots grow to the right of the line's own direction.
  const [red] = at(14).lines.filter((l) => l.route === 'Red' && Math.abs(l.line[0][1] - l.line.at(-1)![1]) > 0.01);
  const south = red.line[0][1] > red.line.at(-1)![1];
  assert.ok(south ? red.side < 0 : red.side > 0, `${south} ${red.side}`);
});
test('platforms become one stop with all their riders, stretched over the lines that serve it', () => {
  const { marks } = at(14);
  const shared = marks.filter((m) => m.title === 'Shared');
  assert.equal(shared.length, 1);
  assert.equal(shared[0].riders, 150);
  assert.match(shared[0].icon, /^mark:station~1\.13~~/);
  assert.match(marks.find((m) => m.title === 'Alone')!.icon, /^mark:station~0\.00~Blue Line~/);
});
test('buses, bus stops and full names each wait for their zoom', () => {
  const buses = (z: number) => at(z).lines.filter((l) => !l.route).length;
  assert.equal(buses(11), 0);
  assert.ok(buses(12) > 0);
  assert.ok(!at(13).marks.some((m) => !m.station) && at(14).marks.some((m) => !m.station));
  assert.ok(at(12).labels.some((l) => /R~Red Line/.test(l.icon)) && at(13).labels.some((l) => /Red~Red Line/.test(l.icon)));
});
test('every zoom has a band, and routes are found by where they run', () => {
  assert.deepEqual([5, 7, 8.9, 9, 13.5, 20].map(bandAt), [7, 7, 7, 9, 13, 15]);
  for (const z of BANDS) assert.ok(band(z).lines.features.length > 0, `zoom ${z}`);
  const near = routeFinder(routes.map((r) => ({ id: r.id, parts: r.parts.map((p) => p.map(toMeters)) })));
  assert.deepEqual([...near(toMeters([-111.87, 40.75]), 30)], ['Red']);
  assert.deepEqual([...near(toMeters([-111.9, 40.72]), 30)].sort(), ['200', 'Blue']);
});
