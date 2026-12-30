import assert from 'node:assert/strict';
import { test } from 'node:test';
import { difference, placeOnScale, variable } from '../src/lib/variables.ts';

const gap = (id: string, a: number, b: number) => difference(variable(id), a, b);

test('the difference matches the two numbers shown, not the hidden decimals', () => {
  assert.equal(gap('rental', 64.4, 75.8), '12 lower');
  assert.equal(gap('density', 17560, 2201), '15,359 higher');
  assert.equal(gap('mix', 0.51, 0.34), '0.17 higher');
  assert.equal(gap('rental', 75.6, 76.2), 'Same');
});
test('distance, shares and dollars read naturally', () => {
  assert.equal(gap('transit', 0.29, 0.08), '0.21 miles farther');
  assert.equal(gap('transit', 0.08, 0.29), '0.21 miles closer');
  assert.equal(gap('apartments', 0.6, 0.92), '32 points lower');
  assert.equal(gap('income', 98000, 90000), '$8,000 higher');
});
test('a dot sits in the box of its color, and never off the scale', () => {
  const scale = { lo: 0, hi: 100, bins: 10, breaks: [20, 30, 40, 50, 60, 70] };
  assert.equal(placeOnScale(0, scale), 0);
  assert.equal(placeOnScale(65, scale), 5.5 / 7);
  assert.equal(placeOnScale(70, scale), 6 / 7);
  assert.equal(placeOnScale(500, scale), 1);
});
