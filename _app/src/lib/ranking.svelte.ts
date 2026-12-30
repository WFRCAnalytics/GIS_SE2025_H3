import { app } from './state.svelte';
import type { Variable } from './variables';

/** Share of hexagons with homes that a value beats, from 0 to 1. */
export function rankAmongHomes(v: Variable, values: ArrayLike<number>, value: number): number {
  const homes = app.blender.data.columns.get('residential_units')!;
  let below = 0;
  let all = 0;
  for (let i = 0; i < values.length; i++) {
    if (Number.isNaN(values[i]) || !(homes[i] > 0)) continue;
    all++;
    if (v.reversed ? values[i] > value : values[i] < value) below++;
  }
  return all ? below / all : 0;
}

export function placeName(index: number): string {
  const { places, place, counties, county } = app.blender.data;
  return places[place[index]] ?? (counties[county[index]] ? `${counties[county[index]]} County` : 'Outside the counties');
}
