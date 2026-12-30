// Everything the screens share. What a visitor chooses is also kept in the page
// address, so any view can be bookmarked or sent to someone else.

import { cellToCenterChild, cellToParent, getResolution, isValidCell } from 'h3-js';
import { areaBounds, slug, type Bounds } from './area.ts';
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
/**
 * The whole region, for the button under the zoom buttons. The few hexagons in the
 * far west desert are left out of the box, so phones do not zoom out for them.
 */
export const REGION: Bounds = [-112.45, 39.88, -111.2, 42.01];
/** Large hexagons give way to small ones from this zoom in. */
export const SMALL_FROM_ZOOM = 10.5;

/** Opacity of the hexagons, from 0 to 1. */
export const DEFAULT_OPACITY = 0.85;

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
  /** Whether the map is close enough for small hexagons. Unlike the camera, this follows the map as it moves. */
  close = $state(START.zoom >= SMALL_FROM_ZOOM);
  opacity = $state(DEFAULT_OPACITY);
  weights = $state<Record<LevelId, number[]>>({ l9: [...DEFAULT_WEIGHTS.l9], l8: [...DEFAULT_WEIGHTS.l8] });
  /** The size whose weights were opened or changed last. */
  adjusting = $state<LevelId>('l9');
  /** The hexagon that was chosen, in the size it was chosen in. */
  picked = $state<string | null>(null);
  /** Name to show for a hexagon that was reached through search. */
  hexagonLabel = $state<string | null>(null);
  /** Values picked by dragging across the chart. */
  range = $state<[number, number] | null>(null);
  conditions = $state<Condition[]>(START_CONDITIONS.map((c) => ({ ...c })));
  dark = $state(false);
  overlays = $state<Record<OverlayId, boolean>>({ ...DEFAULT_OVERLAYS });
  overlayStatus = $state<Partial<Record<OverlayId, 'loading' | 'failed'>>>({});
  /** Set to move the map. The map clears it. */
  flyTo = $state.raw<{ center: [number, number]; zoom: number } | { bounds: Bounds; now?: boolean } | null>(null);
  /** City or county the map was sent to, as named in links. Moving the map by hand clears it. */
  place = $state<string | null>(null);

  variable = $derived<Variable>(variable(this.variableId));

  /**
   * The size Auto stays on while it has custom weights. Each size has its own
   * weights, so zooming would otherwise silently swap one set for the other.
   */
  hold = $derived.by<LevelId | null>(() => {
    const other = this.adjusting === 'l9' ? 'l8' : 'l9';
    return this.isCustom(this.adjusting) ? this.adjusting : this.isCustom(other) ? other : null;
  });
  level = $derived.by<LevelId>(() => {
    const fit = this.close ? 'l9' : 'l8';
    if (this.panel === 'hexagon' && this.picked) {
      const own = getResolution(this.picked) === 9 ? 'l9' : 'l8';
      if (this.size !== 'auto' || this.isCustom('l9') || this.isCustom('l8')) return own;
      return this.levels[fit]?.data.index.has(sized(this.picked, fit)) ? fit : own;
    }
    if (this.size !== 'auto') return this.size === 'small' ? 'l9' : 'l8';
    if (this.panel === 'weights' || this.panel === 'changed') return this.adjusting;
    return this.hold ?? (this.panel === 'find' ? 'l9' : fit);
  });
  /** The chosen hexagon in the size on the map: the large one around it, or the small one at its center. */
  hexagon = $derived(this.picked && sized(this.picked, this.level));
  /** Auto would show the other size here, but the custom weights belong to this one. */
  held = $derived(this.size === 'auto' && this.hold !== null && this.hold !== (this.close ? 'l9' : 'l8'));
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
      if (this.picked && !l8.index.has(this.picked) && !l9.index.has(this.picked)) this.closeHexagon();
      if (this.place) this.goToPlace(this.place, true);
      this.status = 'ready';
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      this.status = 'error';
    }
  }

  /** Show a whole city or county. An unknown name leaves the map where it is. */
  goToPlace(name: string, now = false) {
    const bounds = this.levels.l9 && areaBounds(name, this.levels.l9.data);
    this.place = bounds ? slug(name) : null;
    if (bounds) this.flyTo = { bounds, now };
  }

  pick(id: string) {
    this.variableId = id;
    this.range = null;
  }

  openHexagon(id: string, label: string | null = null) {
    this.picked = id;
    this.hexagonLabel = label;
    this.panel = 'hexagon';
    this.page = 'map';
  }

  closeHexagon() {
    this.picked = null;
    this.hexagonLabel = null;
    if (this.panel === 'hexagon') this.panel = 'explore';
  }

  /** Opens the weights of the size on the map, and stays on that size. */
  adjust() {
    this.adjusting = this.level;
    this.panel = 'weights';
  }

  setWeights(weights: readonly number[]) {
    this.adjusting = this.level;
    this.weights[this.level] = [...weights];
  }

  resetWeights() {
    this.setWeights(DEFAULT_WEIGHTS[this.level]);
  }

  /** Whether a link with Auto could open these weights in the other size. */
  private sizeIsUnclear() {
    const [small, large] = [this.isCustom('l9'), this.isCustom('l8')];
    if (small !== large) return this.panel !== 'hexagon' && this.level !== (small ? 'l9' : 'l8');
    if (small) return this.panel !== 'hexagon';
    if (this.panel !== 'weights' && this.panel !== 'changed') return false;
    return this.place !== null || this.level !== (this.close ? 'l9' : 'l8');
  }

  toHash(): string {
    if (this.page === 'download') return '#download';
    if (this.page === 'methods') return `#methods/${this.topic}`;
    const q = new URLSearchParams();
    if (this.panel !== 'explore') q.set('panel', this.panel);
    if (this.variableId !== 'density') q.set('show', this.variableId);
    if (this.size !== 'auto') q.set('size', this.size);
    else if (this.sizeIsUnclear()) q.set('size', this.level === 'l9' ? 'small' : 'large');
    if (this.isCustom('l9')) q.set('small', this.weights.l9.map((w) => +(w * 100).toFixed(2)).join('-'));
    if (this.isCustom('l8')) q.set('large', this.weights.l8.map((w) => +(w * 100).toFixed(2)).join('-'));
    if (this.picked && this.panel === 'hexagon') q.set('hex', this.picked);
    if (this.opacity !== DEFAULT_OPACITY) q.set('opacity', String(Math.round(this.opacity * 100)));
    if (this.range) q.set('range', this.range.join('_'));
    if (this.panel === 'find') q.set('find', this.conditions.map((c) => `${c.id}.${c.atLeast ? 'min' : 'max'}.${c.value}`).join(','));
    if (OVERLAYS.some((o) => this.overlays[o.id] !== DEFAULT_OVERLAYS[o.id])) q.set('layers', OVERLAYS.filter((o) => this.overlays[o.id]).map((o) => o.id).join(','));
    const { lng, lat, zoom } = this.camera;
    if (this.place) q.set('place', this.place);
    else q.set('at', `${lng.toFixed(4)},${lat.toFixed(4)},${zoom.toFixed(2)}`);
    // Commas are safe in an address and easier to read
    return `#map?${q.toString().replaceAll('%2C', ',')}`;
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
    // H3 levels work too
    this.size = size === 'large' || size === '8' ? 'large' : size === 'small' || size === '9' ? 'small' : 'auto';
    this.weights = { l9: readWeights(q.get('small'), 'l9'), l8: readWeights(q.get('large'), 'l8') };
    const hexagon = q.get('hex');
    this.picked = hexagon && isValidCell(hexagon) && [8, 9].includes(getResolution(hexagon)) ? hexagon : null;
    this.hexagonLabel = null;
    const panel = q.get('panel') as Panel;
    this.panel = PANELS.includes(panel) && (panel !== 'hexagon' || this.picked) ? panel : 'explore';
    const opacity = Number(q.get('opacity') ?? NaN) / 100;
    this.opacity = opacity >= 0 && opacity <= 1 ? opacity : DEFAULT_OPACITY;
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
    this.place = q.get('place');
    const at = q.get('at')?.split(',').map(Number);
    if (at?.length === 3 && at.every(Number.isFinite)) {
      this.camera = { lng: at[0], lat: at[1], zoom: at[2] };
      this.close = at[2] >= SMALL_FROM_ZOOM;
    }
    this.adjusting = this.size !== 'auto' ? (this.size === 'small' ? 'l9' : 'l8') : (this.hold ?? (this.close ? 'l9' : 'l8'));
  }
}

const sized = (id: string, level: LevelId) =>
  level === 'l8' ? cellToParent(id, 8) : getResolution(id) === 9 ? id : cellToCenterChild(id, 9);

function readWeights(text: string | null, level: LevelId): number[] {
  const w = text?.split('-').map(Number) ?? [];
  const total = w.reduce((a, b) => a + b, 0);
  const valid = w.length > 0 && w.length <= MAX_RINGS[level] + 1 && w.every((v) => Number.isFinite(v) && v >= 0) && total > 0;
  return valid ? w.map((v) => v / total) : [...DEFAULT_WEIGHTS[level]];
}

export const app = new AppState();
