// Cities and counties by the names used in links, such as `salt-lake-city` or
// `davis-county`. Counties always end in “county”, since some share a city's name.

import { cellToLatLng } from 'h3-js';
import type { LevelData } from './data.ts';
import { EXTENTS } from './extents.ts';

export type Bounds = [west: number, south: number, east: number, north: number];

export const slug = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The box around a whole city or county, or undefined when the name is not in the data. */
export function areaBounds(place: string, data: LevelData): Bounds | undefined {
  const wanted = slug(place);
  const county = data.counties.findIndex((c) => slug(`${c} County`) === wanted);
  const city = data.places.findIndex((p) => slug(p) === wanted);
  if (county < 0 && city < 0) return undefined;
  const [of, at] = county >= 0 ? [data.county, county] : [data.place, city];
  // Hexagons cover only the settled part, and can reach a little past the boundary
  const box: Bounds = [...(EXTENTS[county >= 0 ? `${data.counties[county]} County` : data.places[city]] ?? [180, 90, -180, -90])];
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
