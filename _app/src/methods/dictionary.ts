// The columns of the published GeoPackage and geodatabase.

import { INCOME_RANGES } from '../lib/income.ts';

export interface Field {
  field: string;
  meaning: string;
  unit: string;
  blank: string;
  /** Shown before someone asks for every column. */
  main?: boolean;
}

/** A blended column and the same measure for the hexagon alone. */
const pair = (base: string, blendedName: string, meaning: string, unit: string, blank: string, main?: 'blended' | 'raw'): Field[] => [
  { field: blendedName, meaning: `${meaning}, with neighbors`, unit, blank, main: main === 'blended' },
  { field: `${base}_raw`, meaning: `${meaning}, this hexagon only`, unit, blank, main: main === 'raw' },
];
const amenity = (key: string, meaning: string) => pair(`destinations_${key}`, `destinations_${key}`, meaning, '0 to 1', 'Never');
/** The counts behind the shares, so they can be blended again with other weights. */
const count = (field: string, meaning: string, unit: string, blank = 'Never'): Field => ({ field, meaning: `${meaning}, this hexagon only`, unit, blank });
const jobs = (field: string, meaning: string): Field => ({ field, meaning, unit: 'jobs', blank: 'No zone data' });

export const DICTIONARY: Field[] = [
  { field: 'hex_id', meaning: 'H3 index of the hexagon', unit: 'text', blank: 'Never', main: true },
  { field: 'hhpop', meaning: 'Residents living in households', unit: 'people', blank: 'No zone data', main: true },
  { field: 'households', meaning: 'Occupied homes', unit: 'households', blank: 'No zone data' },
  { field: 'residential_units', meaning: 'All homes, occupied or not', unit: 'homes', blank: 'No zone data' },
  { field: 'total_jobs', meaning: 'All jobs', unit: 'jobs', blank: 'No zone data', main: true },
  ...pair('density', 'density_smoothed', 'Homes plus jobs', 'per sq mi', 'No zone data', 'blended'),
  ...pair('diversity', 'diversity_smoothed', 'Balance of homes and jobs', '0 to 1', 'No homes or jobs', 'blended'),
  ...pair('design', 'design_smoothed', 'Street intersection points', 'points', 'Never', 'blended'),
  ...pair('destinations', 'destinations_smoothed', 'Nearby centers and services', '0 to 1', 'Never', 'blended'),
  ...pair('transit_dist', 'transit_dist_smoothed', 'Distance to the nearest frequent stop', 'miles', 'Never', 'raw'),
  { field: 'demographics_smoothed', meaning: 'Median household income, with neighbors that have a figure', unit: 'dollars', blank: 'No figure within reach', main: true },
  { field: 'demographics_raw', meaning: 'Median household income, this hexagon only', unit: 'dollars', blank: 'No homes or no Census figure' },
  ...pair('income_diversity', 'income_diversity_smoothed', 'Mix of three income groups', '0 to 1', 'No households', 'blended'),
  ...pair('attainability_index', 'attainability_index_smoothed', 'Housing attainability', '0 to 100', 'No housing or rent data', 'blended'),
  ...pair('attain_mf_share', 'attain_mf_share_smoothed', 'Apartments among all homes', '0 to 1', 'No housing data'),
  ...pair('attain_renter_afford', 'attain_renter_afford_smoothed', 'Renters paying under 30% of income', '0 to 1', 'No renters'),
  ...amenity('center', 'Overlap with a Wasatch Choice center'),
  ...amenity('health', 'Has a health care facility'),
  ...amenity('school', 'Has a high school'),
  ...amenity('grocery', 'Has a grocery store'),
  ...amenity('cityhall', 'Has a city hall or county office'),
  ...amenity('park', 'Touches a park'),
  ...amenity('ems', 'Has an ambulance station'),
  count('income_low', `Households with lower income, ${INCOME_RANGES.low}`, 'households'),
  count('income_mid', `Households with middle income, ${INCOME_RANGES.mid}`, 'households'),
  count('income_high', `Households with higher income, ${INCOME_RANGES.high}`, 'households'),
  count('mf_units', 'Apartments in the housing inventory', 'homes'),
  count('total_units', 'All homes in the housing inventory', 'homes'),
  count('renter_under30', 'Renters paying under 30% of income', 'households', 'No Census figure'),
  count('renter_total', 'All renters whose rent share is known', 'households', 'No Census figure'),
  jobs('industrial_jobs', 'Industrial jobs, broad type'),
  jobs('retail_jobs', 'Retail jobs, broad type'),
  jobs('office_jobs', 'Office jobs, broad type'),
  jobs('jobs_accom_food', 'Hotel and food service jobs'),
  jobs('jobs_gov_edu', 'Government and education jobs'),
  jobs('jobs_health', 'Health care jobs'),
  jobs('jobs_manuf', 'Manufacturing jobs'),
  jobs('jobs_office', 'Office sector jobs'),
  jobs('jobs_retail', 'Retail sector jobs'),
  jobs('jobs_wholesale', 'Wholesale jobs'),
  jobs('jobs_other', 'Jobs in other sectors'),
  { field: 'hh_weight', meaning: 'Households used to spread Census figures', unit: 'households', blank: 'Never' },
];
