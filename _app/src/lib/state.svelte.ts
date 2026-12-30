// Everything the screens share. What a visitor chooses is also kept in the page
// address, so any view can be bookmarked or sent to someone else.

import { getResolution, isValidCell } from 'h3-js';
import { Blender, DEFAULT_WEIGHTS, MAX_RINGS, sameWeights } from './blend.ts';
import { loadLevel, type LevelId } from './data.ts';
import { DEFAULT_OVERLAYS, OVERLAYS, type OverlayId } from './overlays.ts';
import { histogram, variable, weightedMedian, type Scale, type Variable } from './variables.ts';

export type Page = 'map' | 'methods' | 'download';
export type Panel = 'explore' | 'weights' | 'changed' | 'hexagon' | 'find';
export type Size = 'auto' | 'large' | 'small';
export interface Condition {
  id: string;
  atLeast: boolean;
  value: number;
}
export interface Camera {
  lng: number;
  lat: number;
  zoom: number;
}

export const START: Camera = { lng: -111.93, lat: 40.66, zoom: 9.1 };
/** Large hexagons give way to small ones from this zoom in. */
export const SMALL_FROM_ZOOM = 10.5;

const START_CONDITIONS: Condition[] = [
  { id: 'density', atLeast: true, value: 5000 },
  { id: 'mix', atLeast: true, value: 0.4 },
  { id: 'transit', atLeast: false, value: 0.5 },
  { id: 'rental', atLeast: true, value: 60 },
];
const PANELS: Panel[] = ['explore', 'weights', 'changed', 'hexagon', 'find'];

class AppState {
  status = $state<'loading' | 'ready' | 'error'>('loading');
  error = $state('');
  levels = $state.raw<Partial<Record<LevelId, Blender>>>({});

  page = $state<Page>('map');
  topic = $state('start');
  panel = $state<Panel>('explore');
  variableId = $state('density');
  size = $state<Size>('auto');
  camera = $state<Camera>({ ...START });
  weights = $state<Record<LevelId, number[]>>({ l9: [...DEFAULT_WEIGHTS.l9], l8: [...DEFAULT_WEIGHTS.l8] });
  hexagon = $state<string | null>(null);
  /** Name to show for a hexagon that was reached through search. */
  hexagonLabel = $state<string | null>(null);
  /** Values picked by dragging across the chart. */
  range = $state<[number, number] | null>(null);
  conditions = $state<Condition[]>(START_CONDITIONS.map((c) => ({ ...c })));
  dark = $state(false);
  overlays = $state<Record<OverlayId, boolean>>({ ...DEFAULT_OVERLAYS });
  overlayStatus = $state<Partial<Record<OverlayId, 'loading' | 'failed'>>>({});
  /** Set to move the map. The map clears it. */
  flyTo = $state.raw<{ center: [number, number]; zoom: number } | null>(null);

  variable = $derived<Variable>(variable(this.variableId));

  level = $derived.by<LevelId>(() => {
    if (this.panel === 'hexagon' && this.hexagon) return getResolution(this.hexagon) === 9 ? 'l9' : 'l8';
    if (this.size !== 'auto') return this.size === 'small' ? 'l9' : 'l8';
    // Zooming must not silently swap one set of weights for another, so Auto
    // stays on small hexagons while weights are being set or are custom.
    if (this.panel === 'weights' || this.panel === 'changed' || this.panel === 'find' || this.isCustom('l9')) return 'l9';
    return this.camera.zoom >= SMALL_FROM_ZOOM ? 'l9' : 'l8';
  });
  blender = $derived(this.levels[this.level]!);
  current = $derived(this.weights[this.level]);
  custom = $derived(this.isCustom(this.level));
  scale = $derived<Scale>(this.variable.scale(this.level, this.blender));
  values = $derived(this.variable.compute(this.blender, this.current));
  defaults = $derived(this.variable.compute(this.blender, DEFAULT_WEIGHTS[this.level]));
  /** Counts are charted by their own total, everything else by residents. */
  charted = $derived(this.blender.data.columns.get(this.variable.kind === 'count' ? this.variable.id : 'hhpop')!);
  histogram = $derived(histogram(this.values, this.charted, this.scale));
  defaultHistogram = $derived(histogram(this.defaults, this.charted, this.scale));
  median = $derived(weightedMedian(this.values, this.charted));
  defaultMedian = $derived(weightedMedian(this.defaults, this.charted));
  hexagonIndex = $derived(this.hexagon ? (this.blender?.data.index.get(this.hexagon) ?? -1) : -1);

  /** For each hexagon, how many conditions in a row it meets. */
  matches = $derived.by(() => {
    const b = this.blender;
    const passed = new Uint8Array(b.data.n);
    this.conditions.forEach((c, k) => {
      const values = variable(c.id).compute(b, this.current);
      for (let i = 0; i < passed.length; i++) {
        if (passed[i] === k && (c.atLeast ? values[i] >= c.value : values[i] <= c.value)) passed[i]++;
      }
    });
    return passed;
  });

  isCustom(level: LevelId) {
    return !sameWeights(this.weights[level], DEFAULT_WEIGHTS[level]);
  }

  async load() {
    try {
      const base = import.meta.env.BASE_URL;
      const [l8, l9] = await Promise.all([loadLevel('l8', base), loadLevel('l9', base)]);
      this.levels = { l8: new Blender(l8), l9: new Blender(l9) };
      if (this.hexagon && !l8.index.has(this.hexagon) && !l9.index.has(this.hexagon)) this.closeHexagon();
      this.status = 'ready';
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      this.status = 'error';
    }
  }

  pick(id: string) {
    this.variableId = id;
    this.range = null;
  }

  openHexagon(id: string, label: string | null = null) {
    this.hexagon = id;
    this.hexagonLabel = label;
    this.panel = 'hexagon';
    this.page = 'map';
  }

  closeHexagon() {
    this.hexagon = null;
    this.hexagonLabel = null;
    if (this.panel === 'hexagon') this.panel = 'explore';
  }

  setWeights(weights: readonly number[]) {
    this.weights[this.level] = [...weights];
  }

  resetWeights() {
    this.setWeights(DEFAULT_WEIGHTS[this.level]);
  }

  toHash(): string {
    if (this.page === 'download') return '#download';
    if (this.page === 'methods') return `#methods/${this.topic}`;
    const q = new URLSearchParams();
    if (this.panel !== 'explore') q.set('panel', this.panel);
    if (this.variableId !== 'density') q.set('show', this.variableId);
    if (this.size !== 'auto') q.set('size', this.size);
    if (this.isCustom('l9')) q.set('small', this.weights.l9.map((w) => +(w * 100).toFixed(2)).join('-'));
    if (this.isCustom('l8')) q.set('large', this.weights.l8.map((w) => +(w * 100).toFixed(2)).join('-'));
    if (this.hexagon && this.panel === 'hexagon') q.set('hex', this.hexagon);
    if (this.range) q.set('range', this.range.join('_'));
    if (this.panel === 'find') q.set('find', this.conditions.map((c) => `${c.id}.${c.atLeast ? 'min' : 'max'}.${c.value}`).join(','));
    if (OVERLAYS.some((o) => this.overlays[o.id] !== DEFAULT_OVERLAYS[o.id])) q.set('layers', OVERLAYS.filter((o) => this.overlays[o.id]).map((o) => o.id).join(','));
    const { lng, lat, zoom } = this.camera;
    q.set('at', `${lng.toFixed(4)},${lat.toFixed(4)},${zoom.toFixed(2)}`);
    return `#map?${q}`;
  }

  fromHash(hash: string) {
    const [path, query = ''] = hash.replace(/^#/, '').split('?');
    if (path === 'download') {
      this.page = 'download';
      return;
    }
    if (path.startsWith('methods')) {
      this.page = 'methods';
      this.topic = path.split('/')[1] || 'start';
      return;
    }
    this.page = 'map';
    const q = new URLSearchParams(query);
    this.variableId = variable(q.get('show') ?? '').id;
    const size = q.get('size');
    this.size = size === 'large' || size === 'small' ? size : 'auto';
    this.weights = { l9: readWeights(q.get('small'), 'l9'), l8: readWeights(q.get('large'), 'l8') };
    const hexagon = q.get('hex');
    this.hexagon = hexagon && isValidCell(hexagon) && [8, 9].includes(getResolution(hexagon)) ? hexagon : null;
    this.hexagonLabel = null;
    const panel = q.get('panel') as Panel;
    this.panel = PANELS.includes(panel) && (panel !== 'hexagon' || this.hexagon) ? panel : 'explore';
    const range = q.get('range')?.split('_').map(Number);
    this.range = range?.length === 2 && range.every(Number.isFinite) ? [range[0], range[1]] : null;
    const find = q.get('find');
    if (find !== null) {
      this.conditions = find.split(',').flatMap((text) => {
        const [id, side, ...rest] = text.split('.');
        const value = Number(rest.join('.'));
        return variable(id).id === id && Number.isFinite(value) ? [{ id, atLeast: side !== 'max', value }] : [];
      });
    }
    const layers = q.get('layers')?.split(',');
    for (const o of OVERLAYS) this.overlays[o.id] = layers ? layers.includes(o.id) : DEFAULT_OVERLAYS[o.id];
    const at = q.get('at')?.split(',').map(Number);
    if (at?.length === 3 && at.every(Number.isFinite)) this.camera = { lng: at[0], lat: at[1], zoom: at[2] };
  }
}

function readWeights(text: string | null, level: LevelId): number[] {
  const w = text?.split('-').map(Number) ?? [];
  const total = w.reduce((a, b) => a + b, 0);
  const valid = w.length > 0 && w.length <= MAX_RINGS[level] + 1 && w.every((v) => Number.isFinite(v) && v >= 0) && total > 0;
  return valid ? w.map((v) => v / total) : [...DEFAULT_WEIGHTS[level]];
}

export const app = new AppState();
