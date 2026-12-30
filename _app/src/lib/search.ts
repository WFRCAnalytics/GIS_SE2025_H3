import { isValidCell } from 'h3-js';
import type { LevelData } from './data.ts';

export interface Found {
  name: string;
  detail: string;
  kind: 'city' | 'hexagon' | 'spot' | 'zip';
  /** UGRC's keys for the places with this name. Their positions are looked up when one is chosen. */
  keys?: { text: string; magicKey: string }[];
  center?: [number, number];
}

/** Cities, towns and hexagon ids, matched on the visitor's own device. */
export function searchLocal(text: string, data: LevelData): Found[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  if (isValidCell(q)) {
    return [{ name: q, detail: 'Hexagon', kind: 'hexagon' }];
  }
  return data.places
    .map((name, i) => ({ name, i, at: name.toLowerCase().indexOf(q) }))
    .filter((p) => p.at === 0 || (p.at > 0 && p.name[p.at - 1] === ' '))
    .sort((a, b) => a.at - b.at || a.name.localeCompare(b.name))
    .slice(0, 6)
    .map(({ name }) => ({ name, detail: 'City or town', kind: 'city' as const }));
}

// UGRC's own geocoder, through the public service they run for map apps.
// It needs no key. https://github.com/agrc/masquerade
const UGRC = 'https://masquerade.ugrc.utah.gov/arcgis/rest/services/UtahLocator/GeocodeServer';
/** West, south, east, north of the region. The geocoder covers all of Utah. */
const REGION = [-113.3, 39.7, -110.9, 42.1];

interface Suggestion { text: string; magicKey: string }
interface Candidate { address: string; location: { x: number; y: number }; attributes?: { county?: string; type?: string } }

async function ask<T>(method: string, query: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${UGRC}/${method}?${new URLSearchParams({ ...query, f: 'json' })}`, { signal });
  const body = response.ok ? await response.json() : null;
  // The service can report a failure inside a normal response
  if (!body || body.error) throw new Error('Address search is not available right now. Try a city name, or move the map.');
  return body as T;
}

/** UGRC writes addresses in capitals. */
const calm = (text: string) => text.replace(/[A-Z]{2,}/g, (w, at: number) => (/\d/.test(text[at - 1] ?? '') ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase()));
/** "CITY OF NORTH SALT LAKE" and "North Salt Lake" are one place. */
const cityOf = (text: string) => text.replace(/^city of /i, '').trim();

/** Turns UGRC's suggestions into a short list: this region first, each name once. */
export function arrange(suggestions: Suggestion[], places: string[], typedCity = ''): Found[] {
  const known = new Set(places.map((p) => p.toLowerCase()));
  const found = new Map<string, Found & { rank: number }>();
  for (const s of suggestions) {
    const table = s.magicKey.split('.').at(-1);
    // Cities are already listed from the app's own data
    if (table === 'municipal_boundaries' && known.has(cityOf(s.text).toLowerCase())) continue;
    const comma = s.text.lastIndexOf(', ');
    const landmark = table === 'gnis_place_names' || comma < 0;
    const city = landmark ? '' : cityOf(s.text.slice(comma + 2));
    if (typedCity && !city.toLowerCase().startsWith(typedCity.toLowerCase())) continue;
    const name = landmark ? s.text : calm(s.text.slice(0, comma));
    const zip = table === 'zip_code_areas';
    const detail = landmark ? 'Place' : zip ? `ZIP code, ${calm(city)}` : calm(city);
    const id = `${name}|${detail}`.toLowerCase();
    const same = found.get(id);
    if (same) same.keys!.push(s);
    else found.set(id, { name, detail, kind: zip ? 'zip' : 'spot', keys: [s], rank: landmark || known.has(city.toLowerCase()) ? 0 : 1 });
  }
  return [...found.values()].sort((a, b) => a.rank - b.rank).slice(0, 5).map(({ rank: _, ...f }) => f);
}

/** Addresses, landmarks and ZIP codes, from UGRC. */
export async function searchUtah(text: string, places: string[], signal: AbortSignal): Promise<Found[]> {
  // Suggestions match the street alone, so a city typed after a comma narrows them here
  const [street, city = ''] = text.split(',').map((t) => t.trim());
  const { suggestions = [] } = await ask<{ suggestions?: Suggestion[] }>('suggest', { text: street, maxSuggestions: '20' }, signal);
  const found = arrange(suggestions, places, cityOf(city));
  if (found.length) return (await Promise.all(found.map((f) => (f.keys!.length > 1 ? tellApart(f, signal) : [f])))).flat().slice(0, 6);
  if (!/\d/.test(street) || !/[a-z]/i.test(street)) return found;
  // A full address can still match when no suggestion does, such as one ending in a ZIP code
  const { candidates = [] } = await ask<{ candidates?: Candidate[] }>('findAddressCandidates', { SingleLine: text, outSR: '4326' }, signal);
  return arrange(candidates.slice(0, 1).map((c) => ({ text: c.address, magicKey: '' })), places);
}

/** Every match for a result that lies in the region. */
async function lookUp(found: Found, signal?: AbortSignal): Promise<Candidate[]> {
  const [west, south, east, north] = REGION;
  const answers = await Promise.all(
    found.keys!.slice(0, 5).map(({ text, magicKey }) =>
      ask<{ candidates?: Candidate[] }>('findAddressCandidates', { SingleLine: text, outSR: '4326', ...(magicKey && { magicKey }) }, signal)),
  );
  return answers
    .flatMap((a) => a.candidates?.slice(0, 1) ?? [])
    .filter(({ location: { x, y } }) => x >= west && x <= east && y >= south && y <= north);
}

/** Splits places that share a name, such as the region's three Liberty Parks, by county. */
async function tellApart(found: Found, signal: AbortSignal): Promise<Found[]> {
  const matches = await lookUp(found, signal);
  const each = matches.map(({ location, attributes }): Found => ({
    name: found.name,
    detail: attributes?.county ? `${attributes.type || 'Place'}, ${attributes.county} County` : found.detail,
    kind: found.kind,
    center: [location.x, location.y],
  }));
  return each.filter((f, i) => each.findIndex((g) => g.detail === f.detail) === i);
}

/** Where a result from UGRC is, or null when it is outside the region. */
export async function locate(found: Found): Promise<[number, number] | null> {
  if (found.center) return found.center;
  const [first] = await lookUp(found);
  return first ? [first.location.x, first.location.y] : null;
}
