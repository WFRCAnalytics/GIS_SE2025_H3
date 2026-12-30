// The documentation pages. Every worked number is computed from the same data the map
// uses, for one real hexagon, so the text cannot drift from the results.

import { DEFAULT_WEIGHTS, HEX_AREA, JOBS_PER_HOUSEHOLD, type Blender } from '../lib/blend';
import { variable } from '../lib/variables';

/** In Sugar House, near 2100 South and 1100 East in Salt Lake City. */
export const EXAMPLE = '892696a865bffff';
const W = DEFAULT_WEIGHTS.l9;

export interface Step {
  title: string;
  text: string;
  /** Columns to list ring by ring, as [column, heading]. */
  rings?: [string, string][];
  /** One line of arithmetic and its result. */
  sum?: [string, string];
  r?: string;
  sql?: string;
}
export interface Topic {
  id: string;
  menu: string;
  title: string;
  lead: string;
  variableId?: string;
  steps?: Step[];
  care?: string;
}

const n = (v: number, digits = 0) => v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const NEAR_SQL = `CREATE TABLE near AS
SELECT h.hex_id AS center,
  unnest(h3_grid_ring(h.hex_id,
         k::INTEGER)) AS hex_id,
  CASE k WHEN 0 THEN 0.4
         WHEN 1 THEN 0.3 / 6
         WHEN 2 THEN 0.2 / 12
         ELSE 0.1 / 18 END AS weight
FROM hex h, range(4) r(k);`;
const LOAD_SQL = `INSTALL spatial; LOAD spatial;
INSTALL h3 FROM community; LOAD h3;
CREATE TABLE hex AS
SELECT * EXCLUDE geom
FROM ST_Read('wfrc_se_2025_rtp23.gpkg',
  layer = 'wfrc_se_2025_rtp23_l9');`;
const measureSql = (formula: string) => `SELECT center,
  ${formula}
FROM near JOIN hex USING (hex_id)
GROUP BY center;`;

export function topics(b: Blender): Topic[] {
  const at = b.data.index.get(EXAMPLE) ?? 0;
  const own = (c: string) => b.data.columns.get(c)![at] || 0;
  const near = (c: string) => b.blend(c, W)[at];
  const result = (id: string, w: readonly number[] = W) => variable(id).compute(b, w)[at];
  const jobs = near('total_jobs');
  const expected = near('households') * JOBS_PER_HOUSEHOLD;
  const tiers = ['income_low', 'income_mid', 'income_high'].map(near);
  const amenities = ['health', 'school', 'grocery', 'cityhall', 'park', 'ems'].reduce((s, a) => s + near(`destinations_${a}_raw`), 0);
  const apartments = result('apartments');
  const renters = result('affordable_rent');

  return [
    { id: 'start', menu: 'Start here', title: 'Seven ways to describe a place', lead: 'We divide the region into equal hexagons and ask the same seven questions of each one. Most answers include the neighbors, because daily life crosses the lines.' },
    { id: 'help', menu: 'Using the map', title: 'Using the map', lead: 'A few things worth knowing before you start.' },
    { id: 'hexagons', menu: 'Why hexagons', title: 'Why hexagons, and why count the neighbors?', lead: 'Hexagons are all the same size, so places can be compared fairly. City limits and Census tracts are not.' },
    {
      id: 'density', menu: 'Activity density', variableId: 'density', title: 'How many homes and jobs are nearby?',
      lead: 'Activity density counts homes and jobs together, because both bring people and trips. Here is the full sum for one real hexagon in Sugar House.',
      steps: [
        { title: 'Count what is in the hexagon', text: `It has ${n(own('residential_units'))} homes and ${n(own('total_jobs'))} jobs. One small hexagon covers about 0.04 square mile.`, r: 'se_hex$residential_units\nse_hex$total_jobs', sql: LOAD_SQL },
        { title: 'Blend in the neighbors', text: `Nearby hexagons count too, less with distance. The blend is ${n(near('residential_units'), 1)} homes and ${n(jobs, 1)} jobs.`, rings: [['residential_units', 'Homes'], ['total_jobs', 'Jobs']], r: 'L9_WEIGHTS <- c(center = 0.4, ring1 = 0.3,\n                ring2  = 0.2, ring3 = 0.1)\n\nres_s  <- smooth_by_neighbors(\n  hex_ids, se_hex$residential_units,\n  neighbor_index)\njobs_s <- smooth_by_neighbors(\n  hex_ids, se_hex$total_jobs,\n  neighbor_index)', sql: NEAR_SQL },
        { title: 'Put jobs on the same scale, then divide by area', text: 'The regional model has 1.8 jobs per household, so 1.8 jobs count as one home.', sum: [`(${n(near('residential_units'), 1)} + ${n(jobs, 1)} ÷ 1.8) ÷ ${HEX_AREA.l9}`, `${n(result('density'))} per square mile`], r: 'density <- (res_s + jobs_s / J2H) /\n  L9_HEX_AREA_SQMI', sql: measureSql('sum(weight * (residential_units\n    + total_jobs / 1.8)) / 0.0406\n    AS density') },
      ],
      care: 'At the edge of the map, missing neighbors count as zero, so density there runs low.',
    },
    {
      id: 'mix', menu: 'Land use diversity', variableId: 'mix', title: 'Are homes and jobs in balance?',
      lead: 'Where homes and jobs sit close together, more daily trips can be short. This score runs from 0, only one of the two, to 1, a perfect balance.',
      steps: [
        { title: 'Blend households and jobs with the neighbors', text: `Around our hexagon that gives ${n(near('households'), 1)} households and ${n(jobs, 1)} jobs.`, rings: [['households', 'Households'], ['total_jobs', 'Jobs']], r: 'hh_s  <- smooth_by_neighbors(\n  hex_ids, se_hex$households, neighbor_index)\nemp_s <- smooth_by_neighbors(\n  hex_ids, se_hex$total_jobs, neighbor_index)', sql: NEAR_SQL },
        { title: 'Work out how many jobs would balance the homes', text: `Balance means 1.8 jobs for each household, the regional average, so these households would need ${n(expected)} jobs.`, r: 'hw <- hh_s * J2H   # J2H is 1.8' },
        { title: 'Divide the smaller by the larger', text: 'Too many jobs lowers the score just as too few does.', sum: [`${n(Math.min(expected, jobs))} ÷ ${n(Math.max(expected, jobs))}`, n(result('mix'), 2)], r: 'diversity <- pmin(hw, emp_s) / pmax(hw, emp_s)', sql: measureSql('least(sum(weight * households) * 1.8,\n        sum(weight * total_jobs))\n  / greatest(sum(weight * households) * 1.8,\n        sum(weight * total_jobs)) AS mix') },
      ],
      care: 'It compares homes and jobs only, not parks, shops or other uses. A low score is not a fault. A quiet residential street and an airport both score near zero.',
    },
    {
      id: 'streets', menu: 'Street connectivity', variableId: 'streets', title: 'How many ways through are there?',
      lead: 'More crossings mean shorter, more direct walks and more route choices.',
      steps: [
        { title: 'Score each crossing', text: 'A four-way crossing earns 1 point. A three-way crossing earns half, because it adds fewer choices.', r: '# IntScore comes from the WFRC\n# Street Intersection Density 2025 layer' },
        { title: 'Give each small hexagon its share', text: `The source layer has one score per large hexagon. Each of the seven small hexagons inside gets one seventh. Ours gets ${n(own('design_raw'), 2)} points.`, r: 'int_l9 <- transmute(children, hex_id,\n                    IntScore = IntScore / 7)' },
        { title: 'Blend in the neighbors', text: `The result is ${n(result('streets'), 2)} points.`, rings: [['design_raw', 'Points']], r: 'design <- smooth_by_neighbors(\n  hex_ids, design_raw, neighbor_index)', sql: `${NEAR_SQL}\n\n${measureSql('sum(weight * design_raw) AS streets')}` },
      ],
      care: 'Scores are points per hexagon, so large hexagons score about seven times higher. Compare places at one size only.',
    },
    {
      id: 'destinations', menu: 'Destination choices', variableId: 'destinations', title: 'What can you reach nearby?',
      lead: 'This score combines regional centers with six everyday services. It runs from 0 to 1.',
      steps: [
        { title: 'Measure overlap with a regional center', text: `The Wasatch Choice Vision maps the centers. Metropolitan centers count fully, urban centers 0.8, city centers 0.6, neighborhood centers 0.4, and employment, retail and education districts 0.2. After blending, our hexagon has ${n(near('destinations_center_raw'), 2)}.`, r: 'WC_CENTER_WEIGHTS <- c(\n  "Metropolitan Center" = 1.0,\n  "Urban Center"        = 0.8,\n  "City Center"         = 0.6,\n  "Neighborhood Center" = 0.4,\n  "Employment District" = 0.2, ...)' },
        { title: 'Check for six services', text: `Health care, a high school, a grocery store, a city hall or county office, a park and an ambulance station. Each is present or not. The blended average here is ${n(amenities / 6, 2)}.`, r: 'amenity_score <- (healthcare_flag +\n  highschool_flag + grocery_flag +\n  cityhall_flag + park_flag + ems_flag) / 6' },
        { title: 'Combine them', text: 'Centers count for 60% and services for 40%.', sum: [`0.6 × ${n(near('destinations_center_raw'), 3)} + 0.4 × ${n(amenities / 6, 3)}`, n(result('destinations'), 2)], r: 'raw_destinations <- 0.6 * wc_score +\n  0.4 * amenity_score\ndestinations <- pmax(0, smooth_by_neighbors(\n  hex_ids, raw_destinations, neighbor_index))', sql: `${NEAR_SQL}\n\n${measureSql('sum(weight * destinations_raw) AS destinations')}` },
      ],
      care: 'This shows whether something is there, not how good it is, how many there are or whether you can walk to it.',
    },
    {
      id: 'transit', menu: 'Transit access', variableId: 'transit', title: 'How far is the nearest frequent stop?',
      lead: 'Transit is most useful when you do not need a timetable, so only frequent service counts.',
      steps: [
        { title: 'Find the frequent stops', text: 'We use the UTA schedule. A stop counts if the typical wait between weekday arrivals is 15 minutes or less, or if commuter rail stops there.', r: 'filter(headway <= 15 |\n         route_type %in% c(1L, 2L))' },
        { title: 'Measure to the closest one', text: 'The distance is a straight line from the center of the hexagon, measured in a map projection made for Utah. The web map projection would stretch it by about 32%.', sum: ['From our hexagon', `${n(result('transit'), 2)} miles`], r: 'centroids <- st_transform(\n  st_centroid(st_geometry(se_hex)), 26912)\ndist_mat <- st_distance(\n  centroids, frequent_stops)\nnearest_col <- apply(dist_mat, 1, which.min)\ntransit_dist_raw <-\n  dist_mat[cbind(seq_len(nrow(se_hex)),\n                 nearest_col)] / 1609.34' },
      ],
      care: 'It covers frequent transit only, not walking, biking or driving. Real walks are longer than straight lines, especially across freeways, rivers and rail lines.',
    },
    {
      id: 'income_mix', menu: 'Income diversity', variableId: 'income_mix', title: 'Do all income groups live here?',
      lead: 'A median hides the spread. This score asks whether lower, middle and higher income households live near each other.',
      steps: [
        { title: 'Split the region into three groups', text: 'The lines are under $60,000, $60,000 to $125,000, and $125,000 or more. They come from the data, so each group holds roughly a third of the region’s households.', r: 'INCOME_TIER_MODE <- "regional_tertiles"' },
        { title: 'Count each group in and around the hexagon', text: `After blending: ${n(tiers[0], 1)} lower, ${n(tiers[1], 1)} middle and ${n(tiers[2], 1)} higher income households.`, rings: [['income_low', 'Lower'], ['income_mid', 'Middle'], ['income_high', 'Higher']], r: 'bin_smoothed <- vapply(\n  seq_len(ncol(bin_matrix)),\n  \\(i) smooth_by_neighbors(\n    hex_ids, bin_matrix[, i], neighbor_index),\n  numeric(length(hex_ids)))' },
        { title: 'Divide the smallest by the largest', text: 'A score of 1 means the three groups are equal. A score of 0 means one is missing.', sum: [`${n(Math.min(...tiers), 1)} ÷ ${n(Math.max(...tiers), 1)}`, n(result('income_mix'), 2)], r: 'min(low, mid, high) / max(low, mid, high)' },
      ],
      care: 'These counts come from a survey, so small places carry wide margins of error.',
    },
    {
      id: 'rental', menu: 'Housing attainability', variableId: 'rental', title: 'Can renters find and afford a home here?',
      lead: 'This index averages two shares and runs from 0 to 100. Cascadia Partners developed the approach with WFRC and UTA.',
      steps: [
        { title: 'Find the share of homes that are apartments', text: `Multifamily homes are ${n(apartments * 100)}% of all homes around our hexagon. This comes from the WFRC Housing Unit Inventory, a separate source from the model behind density, so the home counts differ.`, rings: [['mf_units', 'Apartments'], ['total_units', 'All homes']], r: 'attain_mf_share <-\n  mf_units_smoothed / total_units_smoothed' },
        { title: 'Find the share of renters who can afford their rent', text: `The Census asks what share of income goes to rent. Here ${n(renters * 100)}% of renters pay less than 30%.`, rings: [['renter_under30', 'Under 30%'], ['renter_total', 'All renters']], r: 'attain_renter_afford <-\n  renter_num_smoothed / renter_den_smoothed' },
        { title: 'Average the two', text: 'Each share counts equally.', sum: [`(${n(apartments * 100, 1)} + ${n(renters * 100, 1)}) ÷ 2`, `${n(result('rental'))} of 100`], r: 'attainability_index <-\n  (attain_mf_share + attain_renter_afford) /\n  2 * 100' },
      ],
      care: 'It covers renting, not the cost of buying a home, and describes people who already rent here. It does not show vacancies or what a new tenant would pay.',
    },
    {
      id: 'income', menu: 'Household income', variableId: 'income', title: 'What is the typical household income?',
      lead: 'This is the median, so half of households earn more and half earn less.',
      steps: [
        { title: 'Start from the Census', text: 'The American Community Survey, 2019 to 2023, gives the median for each block group. Block groups have uneven shapes, and most are larger than our hexagons.', r: 'tidycensus::get_acs(\n  geography = "block group",\n  variables = "B19013_001", year = 2023)' },
        { title: 'Carry it over to the hexagons', text: 'Each hexagon with homes takes the figure of the block group around its center, so nearby hexagons often share one value.', sum: ['Our hexagon', variable('income').format(result('income', [1]))], r: 'demographics_interp <- interpolate_pw(\n  from = bg_income, to = se_hex,\n  extensive     = FALSE,\n  weights       = se_hex,\n  weight_column = "hh_weight")' },
        { title: 'Average with the neighbors that have a figure', text: 'A park or a lake has no income, which is not the same as an income of zero, so places without a figure are left out. A hexagon without its own takes the average of its neighbors.', sum: ['With its neighbors', variable('income').format(result('income'))], r: 'income_weight <- smooth_by_neighbors(\n  hex_ids,\n  as.numeric(!is.na(demographics_raw)),\n  neighbor_index)\ndemographics <- if_else(income_weight > 0,\n  smooth_by_neighbors(hex_ids,\n    demographics_raw, neighbor_index) /\n    income_weight, NA_real_)', sql: `${LOAD_SQL}\n\n${NEAR_SQL}\n\n${measureSql('sum(weight * demographics_raw)\n    / sum(weight) FILTER (\n      demographics_raw IS NOT NULL)\n    AS income')}` },
      ],
      care: 'Averaging medians is an approximation. Some hexagons without homes show an income taken from the homes around them.',
    },
    { id: 'limits', menu: 'Limits to know', title: 'What these numbers cannot tell you', lead: 'The measures describe places. They do not grade them, and a low value is not a bad neighborhood.' },
    { id: 'rebuild', menu: 'Rebuild it yourself', title: 'Rebuild it yourself', lead: 'Every input, setting and line of code is public. One R script takes the source data to the finished map and files.' },
  ];
}
