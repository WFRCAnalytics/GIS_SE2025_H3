// The map on the one-page PDF. It is drawn apart from the one on screen, so it is
// always light, sharp and centered on the hexagon.

import { cellToLatLng, cellsToMultiPolygon, gridDisk, gridDistance } from 'h3-js';
import { Map as MapLibreMap, type FilterSpecification } from 'maplibre-gl';
import { BEYOND, RING_MILES, ringOpacity } from './blend';
import { HexLayer } from './hexLayer';
import { addOverlays, OVERLAYS, showOverlay, showRoads } from './overlays';
import { app, DEFAULT_OPACITY } from './state.svelte';
import { colorOf } from './variables';

/** Slow map tiles should not hold up the page forever. */
const PATIENCE = 12000;

/** The picture, the hexagon it was made for, and whether it shows hexagons without data. */
export const printed = $state({ hexagon: '', map: '', gaps: false });

/** `width` and `height` are the size on the page, in CSS pixels. `rings` is how far the map should reach at least. */
export async function drawMap(width = 720, height = 330, rings = app.level === 'l9' ? 4 : 2): Promise<string> {
  const { data } = app.blender;
  const center = app.hexagon!;
  const reach = app.variable.blended ? app.current.length - 1 : 0;
  const box = document.createElement('div');
  box.style.cssText = `position: fixed; left: -9999px; top: 0; width: ${width}px; height: ${height}px;`;
  document.body.append(box);
  let m: MapLibreMap | undefined;
  try {
    const [lat, lng] = cellToLatLng(center);
    // Rows of hexagons above and below the middle one that should fit
    const rows = Math.max(reach, rings) + 1.5;
    const tall = rows * 2 * (RING_MILES[app.level] * 1609);
    const zoom = Math.log2((height * 78271.5 * Math.cos((lat * Math.PI) / 180)) / tall);
    m = new MapLibreMap({
      container: box, style: `${import.meta.env.BASE_URL}basemap/light.json`, center: [lng, lat], zoom,
      interactive: false, attributionControl: false, pixelRatio: 2.5, fadeDuration: 0,
    });
    const map = m;
    await within(new Promise((done) => map.once('style.load', done)));
    if (!map.isStyleLoaded() && !map.getStyle()) return '';

    // Only the hexagons in view, with a margin
    const near = gridDisk(center, Math.ceil(rows * 3.2)).flatMap((id) => data.index.get(id) ?? []);
    printed.gaps = near.some((i) => Number.isNaN(app.values[i]));
    const colors = new Uint8Array(near.length * 4);
    // As see-through as on screen, with the same fading from ring to ring
    const fades = ringOpacity(app.current);
    near.forEach((from, i) => {
      const hex = colorOf(app.variable, app.values[from], app.scale.breaks);
      colors.set([1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)), i * 4);
      const opacity = app.variable.blended ? (fades[gridDistance(center, data.ids[from])] ?? BEYOND) : Number.isNaN(app.values[from]) ? 0.5 : DEFAULT_OPACITY;
      colors[i * 4 + 3] = opacity * 255;
    });
    const layer = new HexLayer(false);
    const road = map.getStyle().layers.find((l) => (l.metadata as { group?: string } | undefined)?.group === 'roads')?.id;
    map.addLayer(layer, road);
    layer.setOpacity(app.opacity / DEFAULT_OPACITY);
    layer.paint({ ...data, n: near.length, ids: near.map((i) => data.ids[i]) }, colors);
    addOverlays(map, false);
    showRoads(map, app.overlays.roads);
    await within(Promise.all(OVERLAYS.map(({ id }) => (id !== 'roads' && app.overlays[id] ? showOverlay(map, id, true, false, () => true).catch(() => {}) : null))));

    const shape = (k: number) => ({ type: 'Feature' as const, properties: { chosen: k === 0 }, geometry: { type: 'MultiPolygon' as const, coordinates: cellsToMultiPolygon(gridDisk(center, k), true) } });
    map.addSource('outline', { type: 'geojson', data: { type: 'FeatureCollection', features: [...new Set([reach, 0])].map(shape) } });
    // Place names stay on top
    const names = map.getStyle().layers.find((l) => (l.metadata as { group?: string } | undefined)?.group === 'places')?.id;
    const line = (id: string, chosen: boolean, color: string, width: number) =>
      map.addLayer({ id, type: 'line', source: 'outline', filter: ['==', ['get', 'chosen'], chosen] as FilterSpecification, layout: { 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width } }, names);
    line('reach-back', false, '#fff', 3.5);
    line('reach', false, '#14232e', 1.5);
    line('chosen-back', true, '#fff', 6);
    line('chosen', true, '#1e5b8a', 3);

    await within(new Promise((done) => map.once('idle', done)));
    return await new Promise((resolve) => {
      map.once('render', () => resolve(map.getCanvas().toDataURL('image/jpeg', 0.9)));
      map.triggerRepaint();
    });
  } catch {
    // The page still has every number without its map
    return '';
  } finally {
    m?.remove();
    box.remove();
  }
}

const within = (work: Promise<unknown>) => Promise.race([work, new Promise((done) => setTimeout(done, PATIENCE))]);
