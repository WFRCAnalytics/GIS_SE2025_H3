import { cellToLatLng, isValidCell } from 'h3-js';
import type { LevelData } from './data.ts';

export interface Found {
  name: string;
  detail: string;
  center: [number, number];
  zoom: number;
  /** Open the hexagon at this spot, or only move the map. */
  open: boolean;
  hexagon?: string;
}

/** Cities, towns and hexagon ids, matched on the visitor's own device. */
export function searchLocal(text: string, data: LevelData): Found[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  if (isValidCell(q)) {
    const [lat, lng] = cellToLatLng(q);
    return [{ name: q, detail: 'Hexagon', center: [lng, lat], zoom: 13, open: true, hexagon: q }];
  }
  return data.places
    .map((name, i) => ({ name, i, at: name.toLowerCase().indexOf(q) }))
    .filter((p) => p.at === 0 || (p.at > 0 && p.name[p.at - 1] === ' '))
    .sort((a, b) => a.at - b.at || a.name.localeCompare(b.name))
    .slice(0, 6)
    .map(({ name, i }) => {
      const inside = data.ids.filter((_, q2) => data.place[q2] === i).map((id) => cellToLatLng(id));
      const mean = (k: 0 | 1) => inside.reduce((s, c) => s + c[k], 0) / inside.length;
      const zoom = Math.min(13, Math.max(10.6, 15 - Math.log2(Math.sqrt(inside.length))));
      return { name, detail: 'City or town', center: [mean(1), mean(0)] as [number, number], zoom, open: false };
    });
}

/**
 * Addresses come from OpenStreetMap's public search. Its rules ask apps not to
 * search on every key press, so this runs only when someone asks for it.
 */
export async function searchAddress(text: string): Promise<Found[]> {
  const q = new URLSearchParams({ q: text, format: 'jsonv2', limit: '5', countrycodes: 'us', viewbox: '-113.3,42.1,-110.9,39.7', bounded: '1' });
  const response = await fetch(`https://nominatim.openstreetmap.org/search?${q}`);
  if (!response.ok) throw new Error('Address search is not available right now. Try a city name, or move the map.');
  const rows = (await response.json()) as { display_name: string; name: string; lat: string; lon: string }[];
  return rows.map((r) => {
    const parts = r.display_name.split(', ');
    // OpenStreetMap lists the house number and the street as separate parts
    const name = r.name || (/^\d/.test(parts[0]) && parts[1] ? `${parts[0]} ${parts[1]}` : parts[0]);
    return {
      name,
      detail: parts.filter((p) => !name.includes(p) && !/^(United States|Utah|\d{5})$/.test(p) && !/ County$/.test(p)).slice(0, 2).join(', '),
      center: [Number(r.lon), Number(r.lat)],
      zoom: 13,
      open: true,
    };
  });
}
