// Neighbor blending, the browser version of section 5 in index.R.
//
// Every hexagon is placed once on a dense (i, j) grid. A ring is then the same
// set of grid offsets for every hexagon, so ring totals need no lookups, and a
// new set of weights only has to be multiplied by totals that already exist.

import { cellToLocalIj } from 'h3-js';
import type { LevelData } from './data.ts';

export const JOBS_PER_HOUSEHOLD = 1.8;
/** Square miles of a typical hexagon in this region, as in index.R. H3's world averages are 6 to 7% smaller. */
export const HEX_AREA = { l9: 0.0433, l8: 0.3031, l7: 2.1195, l6: 14.834 } as const;
/** The two largest sizes already span whole neighborhoods, so neighbors only count there when someone adds them. */
export const DEFAULT_WEIGHTS = { l9: [0.4, 0.3, 0.2, 0.1], l8: [0.5, 0.5], l7: [1], l6: [1] } as const;
/** Farthest ring people can choose. */
export const MAX_RINGS = { l9: 8, l8: 3, l7: 3, l6: 3 } as const;
/** Miles between the centers of neighboring hexagons in this region. */
export const RING_MILES = { l9: 0.224, l8: 0.592, l7: 1.565, l6: 4.14 } as const;

/** Weight of each single hexagon in ring k, given the weight of the whole ring. */
const perHexagon = (ringWeight: number, k: number) => (k === 0 ? ringWeight : ringWeight / (6 * k));

export class Blender {
  readonly data: LevelData;
  private readonly cell: Int32Array;
  private readonly width: number;
  private readonly size: number;
  private readonly totals = new Map<string, { rings: number; sums: Float64Array }>();

  constructor(data: LevelData) {
    this.data = data;
    const { n, ids } = data;
    const origin = ids[n >> 1];
    const I = new Int32Array(n);
    const J = new Int32Array(n);
    let [minI, maxI, minJ, maxJ] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let q = 0; q < n; q++) {
      const { i, j } = cellToLocalIj(origin, ids[q]);
      I[q] = i;
      J[q] = j;
      minI = Math.min(minI, i);
      maxI = Math.max(maxI, i);
      minJ = Math.min(minJ, j);
      maxJ = Math.max(maxJ, j);
    }
    // The empty margin lets edge hexagons read past the study area as zero
    const margin = MAX_RINGS[data.id];
    this.width = maxJ - minJ + 1 + 2 * margin;
    this.size = this.width * (maxI - minI + 1 + 2 * margin);
    this.cell = Int32Array.from(I, (i, q) => (i - minI + margin) * this.width + J[q] - minJ + margin);
  }

  /** Total of `column` over each ring around each hexagon. Missing values count as zero. With `count`, how many hexagons have a value. */
  private ringTotals(column: string, rings: number, count = false) {
    const key = count ? `${column}, count` : column;
    const known = this.totals.get(key);
    if (known && known.rings >= rings) return known;
    const values = this.data.columns.get(column);
    if (!values) throw new Error(`Column "${column}" is missing from the app data. Run index.R again.`);
    const { cell, width } = this;
    const grid = new Float64Array(this.size);
    for (let q = 0; q < cell.length; q++) grid[cell[q]] = count ? +!Number.isNaN(values[q]) : values[q] || 0;
    const offsets: number[][] = Array.from({ length: rings + 1 }, () => []);
    for (let i = -rings; i <= rings; i++) {
      for (let j = -rings; j <= rings; j++) {
        const k = Math.max(Math.abs(i), Math.abs(j), Math.abs(i - j));
        if (k <= rings) offsets[k].push(i * width + j);
      }
    }
    const sums = new Float64Array(cell.length * (rings + 1));
    for (let q = 0, p = 0; q < cell.length; q++) {
      for (let k = 0; k <= rings; k++, p++) {
        let s = 0;
        for (const o of offsets[k]) s += grid[cell[q] + o];
        sums[p] = s;
      }
    }
    const result = { rings, sums };
    this.totals.set(key, result);
    return result;
  }

  /** Weighted total around each hexagon. `weights[k]` is the share given to ring k as a whole. */
  blend(column: string, weights: readonly number[], count = false): Float64Array {
    const { rings, sums } = this.ringTotals(column, weights.length - 1, count);
    const w = weights.map(perHexagon);
    const out = new Float64Array(this.cell.length);
    for (let q = 0; q < out.length; q++) {
      const p = q * (rings + 1);
      let s = 0;
      for (let k = 0; k < w.length; k++) s += w[k] * sums[p + k];
      out[q] = s;
    }
    return out;
  }

  /** Weighted average of the hexagons that have a value. Fills gaps, and stays empty where no neighbor has one. */
  average(column: string, weights: readonly number[]): Float64Array {
    const share = this.blend(column, weights, true);
    return this.blend(column, weights).map((v, q) => (share[q] > 0 ? v / share[q] : NaN));
  }

  /** Ring totals for one hexagon, for the worked examples. */
  ringsAt(column: string, hexagon: number, rings: number): number[] {
    const t = this.ringTotals(column, rings);
    const p = hexagon * (t.rings + 1);
    return Array.from(t.sums.subarray(p, p + rings + 1));
  }
}

/** Opacity of each ring around a chosen hexagon. It follows the ring's weight, but never past the point of being readable. */
export function ringOpacity(weights: readonly number[]): number[] {
  const used = weights.filter((w) => w > 0);
  const [lo, hi] = [Math.min(...used), Math.max(...used)];
  return weights.map((w) => (w === 0 ? BEYOND : hi === lo ? 0.9 : 0.48 + (0.47 * (w - lo)) / (hi - lo)));
}
/** Opacity of the hexagons that do not count toward the chosen one. */
export const BEYOND = 0.2;

/** Weights that fall by an equal step to the edge. Three rings give 40, 30, 20 and 10. */
export function taper(rings: number): number[] {
  const total = ((rings + 1) * (rings + 2)) / 2;
  return Array.from({ length: rings + 1 }, (_, k) => (rings + 1 - k) / total);
}

/** Set one ring's weight and scale the others so everything still adds to 1. */
export function setWeight(weights: readonly number[], ring: number, value: number): number[] {
  if (weights.length === 1) return [1];
  const v = Math.min(1, Math.max(0, value));
  const others = 1 - weights[ring];
  return weights.map((w, k) => (k === ring ? v : others > 1e-9 ? (w / others) * (1 - v) : (1 - v) / (weights.length - 1)));
}

export const sameWeights = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((w, k) => Math.abs(w - b[k]) < 5e-4);
