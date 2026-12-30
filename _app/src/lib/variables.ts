// Every variable on the map: how it is computed, named, colored and formatted.

import { HEX_AREA, JOBS_PER_HOUSEHOLD, type Blender } from './blend.ts';
import type { LevelId } from './data.ts';

type Weights = readonly number[];

/** Equal-width histogram bins, plus the values where the map changes color. */
export interface Scale {
  lo: number;
  hi: number;
  bins: number;
  breaks: number[];
}

export interface Variable {
  id: string;
  /** Column name in the published files. */
  field: string;
  /** Field name of 10 characters or fewer, for shapefiles. */
  short: string;
  name: string;
  about: string;
  unit: string;
  kind: 'measure' | 'part' | 'count';
  /** False when the variable describes the hexagon alone, so weights do not apply. */
  blended: boolean;
  /** True when a low value means more, as with distance to transit. */
  reversed?: boolean;
  /** Follows the percentile, as in "Denser than 99%". */
  better?: string;
  /** Variables this one averages, shown beside its value. */
  parts?: string[];
  format: (v: number) => string;
  scale: (level: LevelId, blender: Blender) => Scale;
  compute: (b: Blender, w: Weights) => ArrayLike<number>;
}

const whole = (v: number) => Math.round(v).toLocaleString('en-US');
const two = (v: number) => v.toFixed(2);
const percent = (v: number) => `${Math.round(v * 100)}%`;
const small = (v: number) => (v < 10 && v % 1 !== 0 ? v.toFixed(1) : whole(v));

const column = (b: Blender, name: string) => {
  const values = b.data.columns.get(name);
  if (!values) throw new Error(`Column "${name}" is missing from the app data. Run index.R again.`);
  return values;
};
const ratio = (top: ArrayLike<number>, bottom: ArrayLike<number>) =>
  Float64Array.from(top, (t, i) => (bottom[i] > 0 ? t / bottom[i] : NaN));
const clamp01 = (values: Float64Array) => values.map((v) => Math.min(1, Math.max(0, v)));

const shareOfUnits = (b: Blender, w: Weights) => ratio(b.blend('mf_units', w), b.blend('total_units', w));
const shareOfRenters = (b: Blender, w: Weights) => ratio(b.blend('renter_under30', w), b.blend('renter_total', w));

const AMENITIES = ['health', 'school', 'grocery', 'cityhall', 'park', 'ems'];

const fixed = (lo: number, hi: number, bins: number, breaks: number[]) => () => ({ lo, hi, bins, breaks });
const shares = fixed(0, 1, 10, [0.1, 0.2, 0.3, 0.4, 0.6, 0.8]);

/** Fifteen round-numbered bins that reach most of the total, for plain counts. */
const countScales = new Map<string, Scale>();
function countScale(name: string) {
  return (level: LevelId, b: Blender): Scale => {
    const key = `${level}:${name}`;
    let scale = countScales.get(key);
    if (!scale) {
      const sorted = Float64Array.from(column(b, name)).filter((v) => v > 0).sort();
      const total = sorted.reduce((a, v) => a + v, 0);
      let sum = 0;
      let i = 0;
      while (i < sorted.length - 1 && sum + sorted[i] < total * 0.85) sum += sorted[i++];
      const raw = Math.max(sorted[i] / 15, 1);
      const power = 10 ** Math.floor(Math.log10(raw));
      const step = Math.max(1, [1, 2, 3, 4, 5, 8, 10].find((s) => s * power >= raw)! * power);
      scale = { lo: 0, hi: step * 15, bins: 15, breaks: [1, 2, 3, 5, 8, 12].map((s) => s * step) };
      countScales.set(key, scale);
    }
    return scale;
  };
}

const count = (id: string, short: string, name: string, about: string, unit: string): Variable => ({
  id, field: id, short, name, about, unit, kind: 'count', blended: false,
  format: small, scale: countScale(id), compute: (b) => column(b, id),
});

const part = (key: string, short: string, name: string, about: string): Variable => ({
  id: `destinations_${key}`, field: `destinations_${key}`, short, name, about,
  unit: 'of 1.00', kind: 'part', blended: true, format: two, scale: shares,
  compute: (b, w) => clamp01(b.blend(`destinations_${key}_raw`, w)),
});

export const VARIABLES: Variable[] = [
  {
    id: 'density', field: 'density_smoothed', short: 'density', name: 'Activity density',
    about: 'Homes and jobs per square mile. 1.8 jobs count as one home.',
    unit: 'per square mile', kind: 'measure', blended: true, better: 'Denser than',
    format: whole, scale: fixed(0, 15000, 15, [1000, 2000, 3000, 5000, 8000, 12000]),
    compute: (b, w) => {
      const homes = b.blend('residential_units', w);
      const jobs = b.blend('total_jobs', w);
      const known = column(b, 'density_raw');
      return homes.map((h, i) => (Number.isNaN(known[i]) ? NaN : (h + jobs[i] / JOBS_PER_HOUSEHOLD) / HEX_AREA[b.data.id]));
    },
  },
  {
    id: 'mix', field: 'diversity_smoothed', short: 'mix', name: 'Land use diversity',
    about: 'How balanced homes and jobs are. A score of 1 means 1.8 jobs for each household, the regional average.',
    unit: 'of 1.00', kind: 'measure', blended: true, better: 'More balanced than',
    format: two, scale: shares,
    compute: (b, w) => {
      const households = b.blend('households', w);
      const jobs = b.blend('total_jobs', w);
      return households.map((h, i) => {
        const expected = h * JOBS_PER_HOUSEHOLD;
        return expected === 0 && jobs[i] === 0 ? NaN : Math.min(expected, jobs[i]) / Math.max(expected, jobs[i]);
      });
    },
  },
  {
    id: 'streets', field: 'design_smoothed', short: 'streets', name: 'Street connectivity',
    about: 'Street crossings in and around each hexagon. Four-way crossings earn a full point, three-way crossings half.',
    unit: 'points', kind: 'measure', blended: true, better: 'Better connected than',
    format: (v) => v.toFixed(1),
    scale: (level) => {
      const step = { l9: 0.3, l8: 2, l7: 12, l6: 60 }[level];
      return { lo: 0, hi: step * 15, bins: 15, breaks: [1, 2, 3, 5, 8, 12].map((s) => s * step) };
    },
    compute: (b, w) => b.blend('design_raw', w),
  },
  {
    id: 'destinations', field: 'destinations_smoothed', short: 'destin', name: 'Destination choices',
    about: 'Regional centers, plus health care, high schools, groceries, city halls, parks and ambulance stations.',
    unit: 'of 1.00', kind: 'measure', blended: true, better: 'More nearby than',
    format: two,
    // A larger hexagon holds more kinds of places, so its scores start higher
    scale: (level) => ({
      l9: { lo: 0, hi: 0.3, bins: 15, breaks: [0.02, 0.04, 0.06, 0.1, 0.16, 0.24] },
      l8: { lo: 0, hi: 0.3, bins: 15, breaks: [0.04, 0.06, 0.1, 0.14, 0.2, 0.28] },
      l7: { lo: 0, hi: 0.75, bins: 15, breaks: [0.05, 0.1, 0.15, 0.25, 0.35, 0.5] },
      l6: { lo: 0, hi: 0.6, bins: 12, breaks: [0.1, 0.2, 0.3, 0.4, 0.45, 0.5] },
    })[level],
    compute: (b, w) => {
      const centers = b.blend('destinations_center_raw', w);
      const amenities = AMENITIES.map((a) => b.blend(`destinations_${a}_raw`, w));
      return clamp01(centers.map((c, i) => 0.6 * c + (0.4 * amenities.reduce((s, a) => s + a[i], 0)) / 6));
    },
  },
  {
    id: 'transit', field: 'transit_dist_raw', short: 'transit_mi', name: 'Transit access',
    about: 'Straight-line miles to a stop served every 15 minutes or better, or to commuter rail.',
    unit: 'miles', kind: 'measure', blended: false, reversed: true, better: 'Closer than',
    format: (v) => (v < 10 ? v.toFixed(2) : v.toFixed(1)), scale: fixed(0, 7.5, 15, [0.5, 1, 1.5, 2.5, 4, 6]),
    compute: (b) => column(b, 'transit_dist_raw'),
  },
  {
    id: 'income_mix', field: 'income_diversity_smoothed', short: 'income_mix', name: 'Income diversity',
    about: 'Whether lower, middle and higher income households live near each other. 1 means equal numbers of each, 0 means a group is missing.',
    unit: 'of 1.00', kind: 'measure', blended: true, better: 'More mixed than',
    format: two, scale: fixed(0, 1, 10, [0.2, 0.3, 0.4, 0.5, 0.6, 0.8]),
    compute: (b, w) => {
      const [low, mid, high] = ['income_low', 'income_mid', 'income_high'].map((c) => b.blend(c, w));
      return low.map((l, i) => {
        const most = Math.max(l, mid[i], high[i]);
        return most > 0 ? Math.min(l, mid[i], high[i]) / most : NaN;
      });
    },
  },
  {
    id: 'rental', field: 'attainability_index_smoothed', short: 'rental', name: 'Housing attainability',
    about: 'How attainable renting is: the average of apartments among all homes, and renters who pay under 30% of income on rent.',
    unit: 'of 100', kind: 'measure', blended: true, better: 'More attainable than', parts: ['apartments', 'affordable_rent'],
    format: whole, scale: fixed(0, 100, 10, [20, 30, 40, 50, 60, 70]),
    compute: (b, w) => {
      const renters = shareOfRenters(b, w);
      return shareOfUnits(b, w).map((u, i) => ((u + renters[i]) / 2) * 100);
    },
  },
  part('center', 'd_center', 'Regional centers', 'How much of the area lies in a Wasatch Choice center, with larger centers counting more.'),
  part('health', 'd_health', 'Health care', 'Share of the area, by weight, whose hexagon has a health care facility.'),
  part('school', 'd_school', 'High schools', 'Share of the area, by weight, whose hexagon has a high school.'),
  part('grocery', 'd_grocery', 'Groceries', 'Share of the area, by weight, whose hexagon has a grocery store.'),
  part('cityhall', 'd_cityhall', 'City halls', 'Share of the area, by weight, whose hexagon has a city hall or county office.'),
  part('park', 'd_park', 'Parks', 'Share of the area, by weight, whose hexagon touches a park.'),
  part('ems', 'd_ems', 'Ambulance stations', 'Share of the area, by weight, whose hexagon has an ambulance station.'),
  {
    id: 'apartments', field: 'attain_mf_share_smoothed', short: 'apt_share', name: 'Apartment share',
    about: 'Apartments and other multifamily homes as a share of all homes nearby.',
    unit: 'of homes', kind: 'part', blended: true, format: percent, scale: shares, compute: shareOfUnits,
  },
  {
    id: 'affordable_rent', field: 'attain_renter_afford_smoothed', short: 'afford_rnt', name: 'Affordable rent share',
    about: 'Share of renters nearby who pay less than 30% of their income on rent.',
    unit: 'of renters', kind: 'part', blended: true, format: percent,
    scale: fixed(0, 1, 10, [0.3, 0.4, 0.5, 0.6, 0.7, 0.8]), compute: shareOfRenters,
  },
  {
    id: 'income', field: 'demographics_smoothed', short: 'income', name: 'Household income',
    about: 'Estimated median household income in and around each hexagon, from the Census American Community Survey.',
    unit: 'median', kind: 'part', blended: true, better: 'Higher than',
    format: (v) => `$${whole(v)}`, scale: fixed(40000, 220000, 12, [70000, 85000, 100000, 115000, 145000, 175000]),
    compute: (b, w) => b.average('demographics_raw', w),
  },
  count('hhpop', 'residents', 'Residents', 'People living in households in each hexagon.', 'residents'),
  count('households', 'households', 'Households', 'Occupied homes in each hexagon.', 'households'),
  count('residential_units', 'homes', 'Homes', 'All homes in each hexagon, occupied or not.', 'homes'),
  count('total_jobs', 'jobs', 'All jobs', 'Every job located in each hexagon.', 'jobs'),
  count('industrial_jobs', 'jobs_indus', 'Industrial jobs', 'Industrial jobs, the first of three broad types.', 'jobs'),
  count('retail_jobs', 'jobs_ret3', 'Retail jobs', 'Retail jobs, the second of three broad types. This type is wider than the retail sector.', 'jobs'),
  count('office_jobs', 'jobs_off3', 'Office jobs', 'Office jobs, the third of three broad types. This type is wider than the office sector.', 'jobs'),
  count('jobs_accom_food', 'jobs_food', 'Hotels and food', 'Jobs in hotels, restaurants and food service.', 'jobs'),
  count('jobs_gov_edu', 'jobs_goved', 'Government and schools', 'Jobs in government and education.', 'jobs'),
  count('jobs_health', 'jobs_healt', 'Health care jobs', 'Jobs in health care.', 'jobs'),
  count('jobs_manuf', 'jobs_manuf', 'Manufacturing', 'Jobs in manufacturing.', 'jobs'),
  count('jobs_office', 'jobs_offic', 'Office sector', 'Jobs in the office sector.', 'jobs'),
  count('jobs_retail', 'jobs_retai', 'Retail sector', 'Jobs in the retail sector.', 'jobs'),
  count('jobs_wholesale', 'jobs_whole', 'Wholesale', 'Jobs in wholesale trade.', 'jobs'),
  count('jobs_other', 'jobs_other', 'Other jobs', 'Jobs outside the other seven sectors.', 'jobs'),
];

export const variable = (id: string): Variable => VARIABLES.find((v) => v.id === id) ?? VARIABLES[0];
export const MEASURES = VARIABLES.filter((v) => v.kind === 'measure');

export const MORE_GROUPS: { name: string; items: Variable[] }[] = [
  { name: 'Destination choices, one at a time', items: VARIABLES.filter((v) => v.id.startsWith('destinations_')) },
  { name: 'Housing attainability, in two parts', items: ['apartments', 'affordable_rent'].map(variable) },
  { name: 'People, homes and income', items: ['hhpop', 'households', 'residential_units', 'income'].map(variable) },
  { name: 'Jobs by type', items: ['total_jobs', 'industrial_jobs', 'retail_jobs', 'office_jobs'].map(variable) },
  { name: 'Jobs by sector', items: VARIABLES.filter((v) => /^jobs_/.test(v.id)) },
];

/** How far `value` is from `other`, as shown: the two rounded numbers always differ by this one. */
export function difference(v: Variable, value: number, other: number): string {
  const [a, b] = [v.format(value), v.format(other)];
  if (a === b) return 'Same';
  const number = (text: string) => Number(text.replace(/[$,%]/g, ''));
  const places = Math.max(...[a, b].map((t) => t.split('.')[1]?.length ?? 0));
  const gap = Math.abs(number(a) - number(b)).toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places });
  const [more, less] = v.reversed ? ['farther', 'closer'] : ['higher', 'lower'];
  // 60% to 90% is 30 points, not 30%
  return `${a.startsWith('$') ? '$' : ''}${gap}${a.endsWith('%') ? ' points' : v.unit === 'miles' ? ' miles' : ''} ${value > other ? more : less}`;
}

/** Map colors from low to high. */
export const RAMP = ['#f4f1cb', '#d8e3a0', '#a6d08c', '#67b586', '#2f9585', '#17707a', '#0f4a5c'];
export const NO_DATA = '#d9dedd';
/** Colors for change from the default: large fall, fall, about the same, rise, large rise. */
export const CHANGE = ['#a8501c', '#e3a56b', '#eceeed', '#7fa6cf', '#1f4f8c'];

export const classOf = (v: number, breaks: readonly number[]) => {
  let k = 0;
  while (k < breaks.length && v >= breaks[k]) k++;
  return k;
};
/** Where a value falls along seven equal color boxes, from 0 to 1. */
export function placeOnScale(v: number, s: Scale): number {
  const edges = [s.lo, ...s.breaks, s.hi];
  const k = classOf(v, s.breaks);
  const within = (v - edges[k]) / (edges[k + 1] - edges[k]);
  return (k + Math.min(1, Math.max(0, within))) / (edges.length - 1);
}
export const colorOf = (v: Variable, value: number, breaks: readonly number[]) => {
  if (Number.isNaN(value)) return NO_DATA;
  const k = classOf(value, breaks);
  return RAMP[v.reversed ? RAMP.length - 1 - k : k];
};

/** Sum of `weights` in each histogram bin. Values past either end go in the last bin. */
export function histogram(values: ArrayLike<number>, weights: ArrayLike<number>, s: Scale): Float64Array {
  const out = new Float64Array(s.bins);
  const step = (s.hi - s.lo) / s.bins;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isNaN(v) || !(weights[i] > 0)) continue;
    // The tiny nudge keeps values that sit on a bin edge out of the bin below
    out[Math.min(s.bins - 1, Math.max(0, Math.floor((v - s.lo) / step + 1e-9)))] += weights[i];
  }
  return out;
}

export function weightedMedian(values: ArrayLike<number>, weights: ArrayLike<number>): number {
  const order = Array.from(values, (_, i) => i).filter((i) => !Number.isNaN(values[i]) && weights[i] > 0);
  order.sort((a, b) => values[a] - values[b]);
  const half = order.reduce((s, i) => s + weights[i], 0) / 2;
  let sum = 0;
  for (const i of order) {
    sum += weights[i];
    if (sum >= half) return values[i];
  }
  return NaN;
}
