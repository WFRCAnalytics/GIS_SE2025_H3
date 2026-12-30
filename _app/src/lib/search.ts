import { isValidCell } from 'h3-js';
import type { LevelData } from './data.ts';

export interface Found {
  name: string;
  detail: string;
  kind: 'area' | 'hexagon' | 'spot' | 'zip';
  /** UGRC's keys for the places with this name. Their positions are looked up when one is chosen. */
  keys?: { text: string; magicKey: string }[];
  center?: [number, number];
}

/** Names of every city, town and county the app can zoom to. */
export const areaNames = (data: LevelData) => [...data.places, ...data.counties.map((c) => `${c} County`)];

/** Cities, towns, counties and hexagon ids, matched on the visitor's own device. */
export function searchLocal(text: string, data: LevelData): Found[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  if (isValidCell(q)) {
    return [{ name: q, detail: 'Hexagon', kind: 'hexagon' }];
  }
  return areaNames(data)
    .map((name, i) => ({ name, detail: i < data.places.length ? 'City or town' : 'County', at: name.toLowerCase().indexOf(q) }))
    .filter((p) => p.at === 0 || (p.at > 0 && p.name[p.at - 1] === ' '))
    .sort((a, b) => a.at - b.at || a.name.localeCompare(b.name))
    .slice(0, 6)
    .map(({ name, detail }) => ({ name, detail, kind: 'area' as const }));
}

// UGRC's own geocoder, through the public service they run for map apps.
// It needs no key. https://github.com/agrc/masquerade
const UGRC = 'https://masquerade.ugrc.utah.gov/arcgis/rest/services/UtahLocator/GeocodeServer';
/** West, south, east, north of the region. The geocoder covers all of Utah. */
const REGION = [-113.3, 39.7, -110.9, 42.1];

interface Suggestion { text: string; magicKey: string }
interface Candidate { address: string; location: { x: number; y: number }; attributes?: { county?: string; type?: string } }

async function ask<T>(method: string, query: Record<string, string>): Promise<T> {
  const response = await fetch(`${UGRC}/${method}?${new URLSearchParams({ ...query, f: 'json' })}`);
  const body = response.ok ? await response.json() : null;
  // The service can report a failure inside a normal response
  if (!body || body.error) throw new Error('Address search is not available right now. Try a city name, or move the map.');
  return body as T;
}

/** UGRC writes addresses in capitals. */
const calm = (text: string) => text.replace(/[A-Z]{2,}/g, (w, at: number) => (/\d/.test(text[at - 1] ?? '') ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase()));

const TYPES = { street: 'st', avenue: 'ave', drive: 'dr', road: 'rd', boulevard: 'blvd', lane: 'ln', circle: 'cir', court: 'ct', parkway: 'pkwy', highway: 'hwy', place: 'pl' };
/** Puts typed text and UGRC's text in one form, so "350 North State Street" is "350 n state st". */
export function plain(text: string): string {
  const flat = text.toLowerCase().replace(/[,.]/g, ' ').replace(/ city of /, ' ').replace(/\s+/g, ' ').trim();
  if (!/^\d+ /.test(flat)) return flat;
  return flat
    .replace(/^(\d+) (north|south|east|west)(?= |$)/, (_, n: string, way: string) => `${n} ${way[0]}`)
    .split(' ')
    // The type may be half typed, as in "350 n state stre"
    .map((w, i) => (i < 2 ? w : (Object.entries(TYPES).find(([long, short]) => w.length > short.length && long.startsWith(w) && w.startsWith(short))?.[1] ?? w)))
    .join(' ');
}

/**
 * The shortest text whose answer holds every match for what is typed. UGRC takes
 * most of a second however much it returns, so the app asks once, for example for
 * "350 n", and narrows that answer itself on each letter after that.
 */
export function keyFor(typed: string): string | null {
  const q = plain(typed);
  if (/^\d/.test(q)) {
    if (/^84\d{3}$/.test(q)) return q;
    return /^\d+ [nsew](?= |$)/.exec(q)?.[0] ?? /^\d+ \w{2}/.exec(q)?.[0] ?? null;
  }
  return q.length > 2 ? q.slice(0, 3) : null;
}

const LIMIT = 3000;
const answers = new Map<string, Suggestion[]>();
const waiting = new Map<string, Promise<Suggestion[]>>();
function list(key: string): Promise<Suggestion[]> {
  let job = waiting.get(key);
  if (!job) {
    job = ask<{ suggestions?: Suggestion[] }>('suggest', { text: key, maxSuggestions: `${LIMIT}` }).then(({ suggestions = [] }) => {
      answers.set(key, suggestions);
      return suggestions;
    });
    // A failure is not an answer worth keeping
    job.catch(() => waiting.delete(key));
    waiting.set(key, job);
  }
  return job;
}

/** Picks what matches the typed text: this region first, each name once. */
export function match(suggestions: readonly Suggestion[], typed: string, places: readonly string[]): Found[] {
  const q = plain(typed);
  const known = new Set(places.map((p) => p.toLowerCase()));
  // Without a direction, "100 main" matches 100 S Main and 100 N Main
  const street = /^(\d+) (?![nsew](?: |$))(.+)/.exec(q);
  const found = new Map<string, Found & { rank: number }>();
  for (const s of suggestions) {
    const t = plain(s.text);
    const at = street ? (t.replace(/^(\d+) [nsew] /, '$1 ').startsWith(q) || t.startsWith(q) ? 0 : -1) : t.startsWith(q) ? 0 : /^\d/.test(q) ? -1 : t.indexOf(` ${q}`);
    if (at < 0) continue;
    const table = s.magicKey.split('.').at(-1);
    const comma = s.text.lastIndexOf(', ');
    const landmark = table === 'gnis_place_names' || comma < 0;
    // Cities and counties are already listed from the app's own data
    if ((landmark || table === 'municipal_boundaries') && known.has(s.text.replace(/^city of /i, '').toLowerCase())) continue;
    const city = landmark ? '' : s.text.slice(comma + 2).replace(/^city of /i, '');
    const name = landmark ? s.text : calm(s.text.slice(0, comma));
    const zip = table === 'zip_code_areas';
    const detail = landmark ? 'Place' : zip ? `ZIP code, ${calm(city)}` : calm(city);
    const id = `${name}|${detail}`.toLowerCase();
    const same = found.get(id);
    if (same) same.keys!.push(s);
    else {
      const unit = !landmark && /( unit | apt | ste | bldg |#)/i.test(name);
      const rank = (at ? 4 : 0) + (landmark || known.has(city.toLowerCase()) ? 0 : 2) + (unit ? 1 : 0);
      found.set(id, { name, detail, kind: zip ? 'zip' : 'spot', keys: [s], rank });
    }
  }
  return [...found.values()]
    .sort((a, b) => a.rank - b.rank || (a.detail === 'Place' ? a.name.length - b.name.length : 0) || a.name.localeCompare(b.name, 'en', { numeric: true }) || a.detail.localeCompare(b.detail))
    .slice(0, 5)
    .map(({ rank: _, ...f }) => (f.detail === 'Place' && f.keys!.length > 1 ? { ...f, detail: `${f.keys!.length} places` } : f));
}

/** Words like "canyon" have more matches than UGRC sends at once, so those take a longer key. */
const keysFor = (typed: string) => {
  const key = keyFor(typed);
  const q = plain(typed);
  return key ? [...new Set([key, ...(/^\d/.test(q) ? [] : [q.slice(0, 5)]), q])] : [];
};

/** What the app can show at once from earlier answers, and whether that is everything. */
export function ready(typed: string, places: readonly string[]): { found: Found[]; done: boolean } {
  let held: Suggestion[] | undefined;
  for (const key of keysFor(typed)) {
    const answer = answers.get(key);
    if (!answer) break;
    held = answer;
    if (answer.length < LIMIT) return { found: match(answer, typed, places), done: true };
  }
  return { found: held ? match(held, typed, places) : [], done: false };
}

/** Addresses, landmarks and ZIP codes, from UGRC. */
export async function searchUtah(typed: string, places: readonly string[]): Promise<Found[]> {
  let all: Suggestion[] = [];
  for (const key of keysFor(typed)) {
    all = await list(key);
    if (all.length < LIMIT) break;
  }
  return match(all, typed, places);
}

/** A full address can match when no suggestion does, such as one ending in a ZIP code. */
export async function searchExact(typed: string, places: readonly string[]): Promise<Found[]> {
  if (!/^\d+ .*[a-z]/i.test(typed) || !typed.includes(',')) return [];
  const { candidates = [] } = await ask<{ candidates?: Candidate[] }>('findAddressCandidates', { SingleLine: typed, outSR: '4326' });
  return candidates.slice(0, 1).flatMap((c) => match([{ text: c.address, magicKey: '' }], c.address, places));
}

/** Every match for a result that lies in the region. */
async function lookUp(found: Found): Promise<Candidate[]> {
  const [west, south, east, north] = REGION;
  const replies = await Promise.all(
    found.keys!.slice(0, 5).map(({ text, magicKey }) =>
      ask<{ candidates?: Candidate[] }>('findAddressCandidates', { SingleLine: text, outSR: '4326', ...(magicKey && { magicKey }) })),
  );
  return replies
    .flatMap((a) => a.candidates?.slice(0, 1) ?? [])
    .filter(({ location: { x, y } }) => x >= west && x <= east && y >= south && y <= north);
}

/** Splits places that share a name, such as the region's three Liberty Parks, by county. */
export async function tellApart(found: Found): Promise<Found[]> {
  const matches = await lookUp(found);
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
