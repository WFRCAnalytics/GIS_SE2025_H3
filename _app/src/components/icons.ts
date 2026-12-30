import { Blend, BuildingComplex, KeyRound, MapPin, Scale, TramFront, Wallet, Waypoints } from '@lucide/svelte';

/** Icon and short tile label for each main measure. */
export const TILES = [
  { id: 'density', label: 'Density', icon: BuildingComplex },
  { id: 'mix', label: 'Mix', icon: Scale },
  { id: 'streets', label: 'Streets', icon: Waypoints },
  { id: 'destinations', label: 'Places', icon: MapPin },
  { id: 'transit', label: 'Transit', icon: TramFront },
  { id: 'income', label: 'Income', icon: Wallet },
  { id: 'income_mix', label: 'Income mix', icon: Blend },
  { id: 'rental', label: 'Rentals', icon: KeyRound },
];
