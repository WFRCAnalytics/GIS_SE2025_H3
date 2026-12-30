import { Blend, BuildingComplex, House, MapPin, TramFront, Wallet, Waypoints } from '@lucide/svelte';

/** Icon and short tile label for each main measure. */
export const TILES = [
  { id: 'density', label: 'Activity density', icon: BuildingComplex },
  { id: 'mix', label: 'Land use diversity', icon: Blend },
  { id: 'streets', label: 'Street connectivity', icon: Waypoints },
  { id: 'destinations', label: 'Destination choices', icon: MapPin },
  { id: 'transit', label: 'Transit access', icon: TramFront },
  { id: 'income_mix', label: 'Income diversity', icon: Wallet },
  { id: 'rental', label: 'Housing attainability', icon: House },
];
