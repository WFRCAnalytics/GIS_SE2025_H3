<script lang="ts">
  import { cellToBoundary, cellsToMultiPolygon, gridDisk, latLngToCell } from 'h3-js';
  import { Map as MapLibreMap, NavigationControl, ScaleControl, setWorkerUrl, type FilterSpecification, type GeoJSONSource } from 'maplibre-gl';
  // MapLibre looks for its worker beside its own file, which bundling moves
  import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
  import { untrack } from 'svelte';
  import { BEYOND, DEFAULT_WEIGHTS, ringOpacity } from '../lib/blend';
  import { LEVELS, RESOLUTION } from '../lib/data';
  import { HexLayer } from '../lib/hexLayer';
  import { app, DEFAULT_OPACITY, REGION, sizeAt } from '../lib/state.svelte';
  import { CHANGE, NO_DATA, RAMP, classOf } from '../lib/variables';
  import { addOverlays, HOVER_LAYERS, OVERLAYS, showOverlay, showRoads } from '../lib/overlays';
  import LayersMenu from './LayersMenu.svelte';
  import HexTip from './HexTip.svelte';
  import MapKey from './MapKey.svelte';
  import Tip from './Tip.svelte';

  setWorkerUrl(workerUrl);
  const STYLES = { light: `${import.meta.env.BASE_URL}basemap/light.json`, dark: `${import.meta.env.BASE_URL}basemap/dark.json` };
  const rgb = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  const ramp = RAMP.map(rgb);
  const change = CHANGE.map(rgb);
  const none = rgb(NO_DATA);
  const teal = rgb('#17707a');
  const EMPTY = { type: 'FeatureCollection' as const, features: [] };

  let container = $state<HTMLDivElement>();
  let width = $state(0);
  let height = $state(0);
  let map: MapLibreMap | undefined;
  let layer: HexLayer | undefined;
  let styled = $state(false);
  let hover = $state.raw<{ x: number; y: number; index: number; outline: string } | null>(null);
  let transit = $state.raw<{ x: number; y: number; title: string; rows: string[] } | null>(null);
  let failed = $state('');

  const rings = $derived(app.panel === 'hexagon' && app.hexagon && app.variable.blended ? app.current.length - 1 : 0);

  const fades = $derived(ringOpacity(app.current));

  const colors = $derived.by(() => {
    if (app.status !== 'ready') return null;
    const { data } = app.blender;
    const out = new Uint8Array(data.n * 4);
    const put = (i: number, c: number[], opacity: number) => out.set([c[0], c[1], c[2], opacity * 255], i * 4);
    if (app.panel === 'find') {
      const all = app.conditions.length;
      for (let i = 0; i < data.n; i++) {
        if (app.matches[i] === all) put(i, teal, 0.95);
        else put(i, app.dark ? [70, 92, 102] : [223, 229, 227], 0.5);
      }
      return { data, out };
    }
    const { values, scale, variable, range, defaults } = app;
    if (app.panel === 'changed') {
      const step = (scale.hi - scale.lo) / scale.bins;
      const steps = [-2 * step, -step / 2, step / 2, 2 * step];
      for (let i = 0; i < data.n; i++) {
        const d = values[i] - defaults[i];
        const k = Number.isNaN(d) ? 2 : classOf(d, steps);
        put(i, change[k], k === 2 ? (app.dark ? 0.12 : 0.6) : 0.9);
      }
      return { data, out };
    }
    for (let i = 0; i < data.n; i++) {
      const v = values[i];
      const known = !Number.isNaN(v);
      const k = known ? classOf(v, scale.breaks) : 0;
      // The first and last bars also hold the values past either end of the chart
      const inRange = !range || ((v >= range[0] || range[0] <= scale.lo) && (v < range[1] || range[1] >= scale.hi));
      put(i, known ? ramp[variable.reversed ? 6 - k : k] : none, inRange ? (known ? DEFAULT_OPACITY : 0.5) : 0.1);
    }
    if (rings || (app.panel === 'hexagon' && app.hexagon && variable.blended)) {
      for (let i = 0; i < data.n; i++) out[i * 4 + 3] = BEYOND * 255;
      // Outer rings first, so each inner ring overwrites the disk around it
      for (let k = rings; k >= 0; k--) {
        for (const id of gridDisk(app.hexagon!, k)) {
          const i = data.index.get(id);
          if (i !== undefined) out[i * 4 + 3] = fades[k] * 255;
        }
      }
    }
    return { data, out };
  });

  const outlines = $derived.by(() => {
    if (app.panel !== 'hexagon' || !app.hexagon) return EMPTY;
    return {
      type: 'FeatureCollection' as const,
      features: [...new Set([rings, 0])].map((k) => ({
        type: 'Feature' as const,
        properties: { chosen: k === 0 },
        geometry: { type: 'MultiPolygon' as const, coordinates: cellsToMultiPolygon(gridDisk(app.hexagon!, k), true) },
      })),
    };
  });

  /** Add our layers to a basemap that has just loaded, under its roads and labels. */
  function dress(m: MapLibreMap) {
    const road = m.getStyle().layers.find((l) => (l.metadata as { group?: string } | undefined)?.group === 'roads')?.id;
    layer = new HexLayer(app.dark);
    m.addLayer(layer, road);
    addOverlays(m, app.dark);
    m.addSource('outline', { type: 'geojson', data: EMPTY });
    // Only the chosen hexagon and the edge of its reach get a line. Fading shows the rings between.
    const line = (id: string, chosen: boolean, paint: object) =>
      m.addLayer({ id, type: 'line', source: 'outline', filter: ['==', ['get', 'chosen'], chosen] as FilterSpecification, layout: { 'line-join': 'round' }, paint });
    line('reach', false, { 'line-color': app.dark ? '#e8eff1' : '#14232e', 'line-width': 1.5, 'line-opacity': 0.55 });
    line('chosen-back', true, { 'line-color': '#fff', 'line-width': 6 });
    line('chosen', true, { 'line-color': '#1e5b8a', 'line-width': 3 });
    styled = true;
  }

  $effect(() => {
    let m: MapLibreMap;
    const start = untrack(() => app.camera);
    try {
      m = new MapLibreMap({
        container: container!,
        style: untrack(() => STYLES[app.dark ? 'dark' : 'light']),
        center: [start.lng, start.lat],
        zoom: start.zoom,
        minZoom: 7,
        maxZoom: 16,
        maxBounds: [[-115.4, 38.6], [-108.6, 43.2]],
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
      });
    } catch {
      failed = 'This browser could not start the map. Try an up-to-date version of Chrome, Edge, Firefox or Safari.';
      return;
    }
    map = m;
    m.touchZoomRotate.disableRotation();
    m.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    // Joins the zoom buttons, so it takes MapLibre's own button style
    const whole = document.createElement('button');
    whole.type = 'button';
    whole.className = 'whole-region';
    whole.title = 'Show the whole region';
    whole.setAttribute('aria-label', whole.title);
    whole.innerHTML = '<span class="maplibregl-ctrl-icon" aria-hidden="true"></span>';
    whole.onclick = () => {
      app.place = null;
      app.flyTo = { bounds: REGION };
    };
    container!.querySelector('.maplibregl-ctrl-top-right .maplibregl-ctrl-group')!.append(whole);
    m.addControl(new ScaleControl({ unit: 'imperial' }), 'bottom-left');
    m.on('style.load', () => dress(m));
    m.on('zoom', () => (app.fit = sizeAt(m.getZoom())));
    // A person's own move carries the event that caused it, except a scroll, which starts late
    m.on('movestart', (e) => {
      if ('originalEvent' in e && e.originalEvent) app.place = null;
    });
    m.on('wheel', () => (app.place = null));
    m.on('moveend', () => {
      const { lng, lat } = m.getCenter();
      app.camera = { lng, lat, zoom: m.getZoom() };
    });
    const under = (e: { lngLat: { lat: number; lng: number } }) => {
      if (app.status !== 'ready') return undefined;
      const id = latLngToCell(e.lngLat.lat, e.lngLat.lng, RESOLUTION[app.level]);
      const index = app.blender.data.index.get(id);
      return index === undefined ? undefined : { id, index };
    };
    const outlineOf = (id: string) => cellToBoundary(id, true).map((c) => m.project(c as [number, number])).map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    /** The stop or routes under the pointer, which matter more than the hexagon behind them. */
    const transitUnder = (x: number, y: number) => {
      const on = HOVER_LAYERS.filter((id) => (/^(st|commuter)/.test(id) ? app.overlays.stops : app.overlays.lines) && m.getLayer(id));
      if (!on.length || !styled) return null;
      const found = m.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: on }).map((f) => f.properties);
      const riders = (n: unknown) => (typeof n === 'number' ? `${n.toLocaleString('en-US')} riders on an average weekday` : '');
      const stop = found.find((p) => 'kind' in p);
      if (stop) return { x, y, title: stop.title, rows: [stop.kind !== 'stop' ? stop.routes : stop.routes && `${stop.routes.includes(',') ? 'Routes' : 'Route'} ${stop.routes}`, typeof stop.riders === 'number' && `${stop.riders.toLocaleString('en-US')} board on an average weekday`].filter(Boolean) as string[] };
      const routes = [...new Map(found.map((p) => [p.title as string, p])).values()];
      if (!routes.length) return null;
      if (routes.length === 1) return { x, y, title: routes[0].title, rows: [routes[0].detail, riders(routes[0].riders)].filter(Boolean) };
      return { x, y, title: `${routes.length} routes`, rows: [...routes.slice(0, 6).map((r) => r.title), ...(routes.length > 6 ? [`and ${routes.length - 6} more`] : [])] };
    };
    m.on('mousemove', (e) => {
      transit = transitUnder(e.point.x, e.point.y);
      const at = under(e);
      m.getCanvas().style.cursor = at ? 'pointer' : '';
      hover = at ? { x: e.point.x, y: e.point.y, index: at.index, outline: hover?.index === at.index ? hover.outline : outlineOf(at.id) } : null;
    });
    const clear = () => {
      hover = null;
      transit = null;
    };
    m.on('mouseout', clear);
    m.on('movestart', clear);
    m.on('click', (e) => {
      const at = under(e);
      if (at) app.openHexagon(at.id);
    });
    return () => m.remove();
  });

  let dark = untrack(() => app.dark);
  $effect(() => {
    if (app.dark === dark) return;
    dark = app.dark;
    styled = false;
    map?.setStyle(STYLES[dark ? 'dark' : 'light'], { diff: false });
  });
  $effect(() => {
    if (styled && colors) layer?.paint(colors.data, colors.out);
  });
  $effect(() => {
    if (styled) layer?.setOpacity(app.opacity / DEFAULT_OPACITY);
  });
  $effect(() => {
    if (styled && app.status === 'ready') layer?.prepare(LEVELS.filter((l) => l !== app.level).map((l) => app.levels[l]!.data));
  });
  $effect(() => {
    if (styled) (map?.getSource('outline') as GeoJSONSource | undefined)?.setData(outlines);
  });
  $effect(() => {
    if (styled && map) showRoads(map, app.overlays.roads);
  });
  for (const { id } of OVERLAYS) {
    if (id === 'roads') continue;
    $effect(() => {
      const on = app.overlays[id];
      if (!styled || !map) return;
      const theme = app.dark;
      let current = true;
      if (on) app.overlayStatus[id] = 'loading';
      else if (untrack(() => app.overlayStatus[id]) === 'loading') delete app.overlayStatus[id];
      showOverlay(map, id, on, theme, () => current).then(
        () => current && on && delete app.overlayStatus[id],
        () => {
          if (!current) return;
          app.overlays[id] = false;
          app.overlayStatus[id] = 'failed';
        },
      );
      return () => (current = false);
    });
  }
  $effect(() => {
    if (!app.flyTo || !map) return;
    const to = app.flyTo;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if ('bounds' in to) {
      map.fitBounds(to.bounds, { padding: 36, maxZoom: 13.5, duration: still || to.now ? 0 : 1400 });
    } else {
      app.place = null;
      map.flyTo({ ...to, duration: still ? 0 : 1400 });
    }
    app.flyTo = null;
  });
</script>

<div class="map">
  <div class="canvas" bind:this={container} bind:clientWidth={width} bind:clientHeight={height} role="application" aria-label="Map of {app.variable.name.toLowerCase()} by hexagon"></div>
  {#if failed}<p class="failed">{failed}</p>{/if}
  {#if transit}
    <Tip x={transit.x} y={transit.y} within={[width, height]}>
      <strong>{transit.title}</strong>
      {#each transit.rows as row (row)}<p>{row}</p>{/each}
    </Tip>
  {:else if hover && app.status === 'ready' && hover.index < app.blender.data.n}
    <svg class="hover" aria-hidden="true"><polygon points={hover.outline} /><polygon points={hover.outline} /></svg>
    <Tip x={hover.x} y={hover.y} within={[width, height]}><HexTip index={hover.index} /></Tip>
  {/if}
  <LayersMenu />
  {#if app.status === 'ready'}<MapKey {fades} defaults={DEFAULT_WEIGHTS[app.level]} />{/if}
</div>

<style>
  .map { flex: 1; min-width: 0; min-height: 0; position: relative; background: var(--field); }
  .canvas { position: absolute; inset: 0; }
  .failed { position: absolute; inset: 30% 20px auto; text-align: center; }
  /* The outline of the hexagon under the pointer, dark over light so it shows on every color */
  .hover { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .hover polygon { fill: none; stroke: #fff; stroke-width: 4.5; stroke-linejoin: round; }
  .hover polygon + polygon { stroke: #14232e; stroke-width: 2; }
  @media (hover: none) { .hover { display: none; } }
</style>
