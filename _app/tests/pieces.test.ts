import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Blender, DEFAULT_WEIGHTS } from '../src/lib/blend.ts';
import { parseLevel } from '../src/lib/data.ts';
import { parentOf, piecesOf } from '../src/lib/pieces.ts';
import { MEASURES, variable } from '../src/lib/variables.ts';

const file = readFileSync(new URL('../public/data/l9.bin', import.meta.url));
const data = await parseLevel('l9', file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
const b = new Blender(data);
const w = DEFAULT_WEIGHTS.l9;
const number = (text: string) => Number(text.replace(/,/g, ''));

test('homes and jobs add up to activity density', () => {
  const [homes, jobs] = piecesOf(variable('density'), b, w);
  const total = variable('density').compute(b, w);
  for (let i = 0; i < data.n; i += 7) {
    if (!Number.isNaN(total[i])) assert.equal(number(homes.text(i)) + number(jobs.text(i)), Math.round(total[i]));
  }
});

test('the largest and smallest income groups give income diversity', () => {
  const groups = piecesOf(variable('income_mix'), b, w);
  const score = variable('income_mix').compute(b, w);
  for (let i = 0; i < data.n; i += 7) {
    if (Number.isNaN(score[i])) continue;
    const at = groups.map((g) => g.at!(i));
    assert.ok(Math.abs(Math.min(...at) / Math.max(...at) - score[i]) < 1e-9);
  }
});

test('every dot stays on its line', () => {
  for (const v of MEASURES) {
    for (const p of piecesOf(v, b, w)) {
      for (let i = 0; p.at && i < data.n; i += 7) assert.ok(Number.isNaN(p.at(i)) || (p.at(i) >= 0 && p.at(i) <= 1), `${v.id} ${p.name}`);
    }
  }
});

test('a piece knows its main variable', () => {
  assert.equal(parentOf(variable('destinations_grocery'))?.id, 'destinations');
  assert.equal(parentOf(variable('apartments'))?.id, 'rental');
  assert.equal(parentOf(variable('income')), undefined);
  assert.equal(parentOf(variable('density')), undefined);
});
