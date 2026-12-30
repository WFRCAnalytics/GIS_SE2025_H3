// The pieces behind a main variable, for the box beside the pointer.

import { HEX_AREA, JOBS_PER_HOUSEHOLD, type Blender } from './blend.ts';
import { MEASURES, VARIABLES, variable, type Variable } from './variables.ts';

export interface Piece {
  name: string;
  text: (hexagon: number) => string;
  /** Where the dot sits on its line, from 0 to 1. NaN when there is nothing to place. */
  at?: (hexagon: number) => number;
}

const DESTINATIONS = VARIABLES.filter((v) => v.id.startsWith('destinations_')).map((v) => v.id);
const partIds = (v: Variable) => (v.id === 'destinations' ? DESTINATIONS : (v.parts ?? []));
const percent = (v: number) => (Number.isNaN(v) ? 'No data' : `${Math.round(v * 100)}%`);

/** The main variable that `v` is a piece of. */
export const parentOf = (v: Variable) => MEASURES.find((m) => partIds(m).includes(v.id));

/** Blends the whole map once, so moving the pointer only has to look values up. */
export function piecesOf(v: Variable, b: Blender, weights: readonly number[]): Piece[] {
  if (v.id === 'density') {
    const homes = b.blend('residential_units', weights).map((h) => h / HEX_AREA[b.data.id]);
    const jobs = b.blend('total_jobs', weights).map((j) => j / JOBS_PER_HOUSEHOLD / HEX_AREA[b.data.id]);
    const total = homes.map((h, i) => h + jobs[i]);
    return [
      { name: 'From homes', text: (i) => v.format(homes[i]), at: (i) => homes[i] / total[i] },
      // What is left after homes, so the two rounded numbers add up to the one above them
      { name: 'From jobs', text: (i) => v.format(Math.round(total[i]) - Math.round(homes[i])), at: (i) => jobs[i] / total[i] },
    ];
  }
  if (v.id === 'mix') {
    const households = b.blend('households', weights);
    const jobs = b.blend('total_jobs', weights);
    return [
      { name: 'Jobs for each household', text: (i) => (households[i] > 0 ? (jobs[i] / households[i]).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : 'No homes') },
      { name: 'Regional average', text: () => JOBS_PER_HOUSEHOLD.toFixed(1) },
    ];
  }
  if (v.id === 'income_mix') {
    const groups = ['income_low', 'income_mid', 'income_high'].map((c) => b.blend(c, weights));
    return ['Lower income', 'Middle income', 'Higher income'].map((name, k) => {
      const at = (i: number) => groups[k][i] / (groups[0][i] + groups[1][i] + groups[2][i]);
      return { name, at, text: (i) => percent(at(i)) };
    });
  }
  return partIds(v).map(variable).map((p) => {
    const values = p.compute(b, weights);
    return { name: p.name, at: (i) => values[i], text: (i) => (Number.isNaN(values[i]) ? 'No data' : p.format(values[i])) };
  });
}
