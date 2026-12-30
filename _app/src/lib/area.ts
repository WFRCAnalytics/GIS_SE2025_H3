// Cities and counties by the names used in links, such as `salt-lake-city` or
// `davis-county`. Counties always end in “county”, since some share a city's name.

import { cellToLatLng } from 'h3-js';
import type { LevelData } from './data.ts';

export type Bounds = [west: number, south: number, east: number, north: number];

export const slug = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * The full extent of each county, from UGRC's county boundaries. Hexagons cover
 * only the settled part, so they cannot show where a county ends.
 */
const COUNTIES: Record<string, Bounds> = {
  'Box Elder': [-114.043, 40.999, -111.873, 42.002],
  Cache: [-112.167, 41.368, -111.401, 42],
  Davis: [-112.494, 40.769, -111.738, 41.155],
  Juab: [-114.048, 39.314, -111.584, 40.012],
  Morgan: [-111.877, 40.78, -111.221, 41.374],
  'Salt Lake': [-112.261, 40.414, -111.553, 40.922],
  Summit: [-111.65, 40.548, -109.998, 41.252],
  Tooele: [-114.048, 39.903, -112.144, 41.077],
  Utah: [-112.215, 39.776, -110.857, 40.578],
  Wasatch: [-111.621, 39.899, -110.891, 40.691],
  Weber: [-112.494, 41.076, -111.42, 41.434],
};

/** The box around a whole county or a city's hexagons, or undefined when the name is not in the data. */
export function areaBounds(place: string, data: LevelData): Bounds | undefined {
  const wanted = slug(place);
  const county = data.counties.findIndex((c) => slug(`${c} County`) === wanted);
  const city = data.places.findIndex((p) => slug(p) === wanted);
  if (county < 0 && city < 0) return undefined;
  const whole = COUNTIES[data.counties[county]];
  if (whole) return whole;
  const [of, at] = county >= 0 ? [data.county, county] : [data.place, city];
  const box: Bounds = [180, 90, -180, -90];
  data.ids.forEach((id, i) => {
    if (of[i] !== at) return;
    const [lat, lng] = cellToLatLng(id);
    box[0] = Math.min(box[0], lng);
    box[1] = Math.min(box[1], lat);
    box[2] = Math.max(box[2], lng);
    box[3] = Math.max(box[3], lat);
  });
  return box[0] > box[2] ? undefined : box;
}
