// Lays out the transit network away from the page, one zoom band per request.

import { transitBands, type Band, type Route, type Stop } from './transit.ts';

export type Ask = { routes: Route[]; stops: Stop[] } | { zoom: number };
export type Answer = { zoom: number; band: Band };

let make: ReturnType<typeof transitBands>;
addEventListener('message', ({ data }: MessageEvent<Ask>) => {
  if ('routes' in data) make = transitBands(data.routes, data.stops);
  else postMessage({ zoom: data.zoom, band: make(data.zoom) } satisfies Answer);
});
