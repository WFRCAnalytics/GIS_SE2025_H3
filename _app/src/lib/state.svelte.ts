// Everything the screens share. What a visitor chooses is also kept in the page
// address, so any view can be bookmarked or sent to someone else.

import { cellToCenterChild, cellToParent, getResolution, isValidCell } from 'h3-js';
import { areaBounds, slug, type Bounds } from './area.ts';
import { Blender, DEFAULT_WEIGHTS, MAX_RINGS, sameWeights } from './blend.ts';
import { LEVELS, RESOLUTION, SIZE_NAME, loadLevel, type LevelId } from './data.ts';
import { DEFAULT_OVERLAYS, OVERLAYS, overlaysIn, type OverlayId } from './overlays.ts';
import { histogram, variable, weightedMedian, type Scale, type Variable } from './variables.ts';

export type Page = 'map' | 'methods' | 'download';
export type Panel = 'explore' | 'weights' | 'changed' | 'hexagon' | 'find';
export type Size = 'auto' | LevelId;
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
/**
 * The zoom each size starts from on Auto. Hexagons shrink by 1.4 zoom levels from
 * one size to the next, so each is 8 to 11 pixels wide when it appears. Wide screens
 * cannot zoom out past about 7.8, so the last switch has to come before that.
 */
const FROM_ZOOM = { l9: 10.5, l8: 9, l7: 8, l6: 0 } as const;
export const sizeAt = (zoom: number): LevelId => LEVELS.find((l) => zoom >= FROM_ZOOM[l])!;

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
  /** The size that suits the zoom. Unlike the camera, this follows the map as it moves. */
  fit = $state<LevelId>(sizeAt(START.zoom));
  opacity = $state(DEFAULT_OPACITY);
  weights = $state<Record<LevelId, number[]>>(defaultWeights());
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
    return [this.adjusting, ...LEVELS].find((l) => this.isCustom(l)) ?? null;
  });
  level = $derived.by<LevelId>(() => {
    const { fit } = this;
    if (this.panel === 'hexagon' && this.picked) {
      const own = levelOf(this.picked);
      if (this.size !== 'auto' || LEVELS.some((l) => this.isCustom(l))) return own;
      return this.levels[fit]?.data.index.has(sized(this.picked, fit)) ? fit : own;
    }
    if (this.size !== 'auto') return this.size;
    if (this.panel === 'weights' || this.panel === 'changed') return this.adjusting;
    return this.hold ?? (this.panel === 'find' ? 'l9' : fit);
  });
  /** The chosen hexagon in the size on the map: a larger one around it, or a smaller one at its center. */
  hexagon = $derived(this.picked && sized(this.picked, this.level));
  /** Auto would show another size here, but the custom weights belong to this one. */
  held = $derived(this.size === 'auto' && this.hold !== null && this.hold !== this.fit);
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
      const loaded = await Promise.all(LEVELS.map((l) => loadLevel(l, base)));
      this.levels = Object.fromEntries(loaded.map((data) => [data.id, new Blender(data)]));
      if (this.picked && !this.has(this.picked)) this.closeHexagon();
      if (this.place) this.goToPlace(this.place, true);
      this.status = 'ready';
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      this.status = 'error';
    }
  }

  /** Whether a hexagon, of any size, is in the data. */
  has(id: string) {
    return LEVELS.some((l) => this.levels[l]?.data.index.has(id));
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

  /** Whether a link with Auto could open these weights in another size. */
  private sizeIsUnclear() {
    const own = LEVELS.filter((l) => this.isCustom(l));
    if (own.length) return this.panel !== 'hexagon' && (own.length > 1 || this.level !== own[0]);
    if (this.panel !== 'weights' && this.panel !== 'changed') return false;
    return this.place !== null || this.level !== this.fit;
  }

  toHash(): string {
    if (this.page === 'download') return '#download';
    if (this.page === 'methods') return `#methods/${this.topic}`;
    const q = new URLSearchParams();
    if (this.panel !== 'explore') q.set('panel', this.panel);
    if (this.variableId !== 'density') q.set('show', this.variableId);
    if (this.size !== 'auto' || this.sizeIsUnclear()) q.set('size', sizeWord(this.size === 'auto' ? this.level : this.size));
    for (const l of LEVELS) if (this.isCustom(l)) q.set(sizeWord(l), this.weights[l].map((w) => +(w * 100).toFixed(2)).join('-'));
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
    this.size = LEVELS.find((l) => size === sizeWord(l) || size === String(RESOLUTION[l])) ?? 'auto';
    this.weights = defaultWeights();
    for (const l of LEVELS) this.weights[l] = readWeights(q.get(sizeWord(l)), l);
    const hexagon = q.get('hex');
    this.picked = hexagon && isValidCell(hexagon) && LEVELS.some((l) => RESOLUTION[l] === getResolution(hexagon)) ? hexagon : null;
    this.hexagonLabel = null;
    const panel = q.get('panel') as Panel;
    this.panel = PANELS.includes(panel) && (panel !== 'hexagon' || this.picked) ? panel : 'explore';
    const opacity = Number(q.get('opacity') ?? NaN) / 100;
    this.opacity = opacity >= 0 && opacity <= 1 ? opacity : DEFAULT_OPACITY;
    const range = q.get('range')?.split('_').map(Number);
    this.range = range?.length === 2 && range.every(Number.isFinite) ? [range[0], range[1]] : null;
    const find = q.get('find');
    if (find !== null) {
      const found = find.split(',').flatMap((text) => {
        const [id, side, ...rest] = text.split('.');
        const value = Number(rest.join('.'));
        return variable(id).id === id && Number.isFinite(value) ? [{ id, atLeast: side !== 'max', value }] : [];
      });
      // One condition per variable, as in the panel. The first one counts.
      this.conditions = found.filter((c, k) => found.findIndex((o) => o.id === c.id) === k);
    }
    const layers = q.has('layers') ? overlaysIn(q.get('layers')!) : null;
    for (const o of OVERLAYS) this.overlays[o.id] = layers ? layers.has(o.id) : DEFAULT_OVERLAYS[o.id];
    this.place = q.get('place');
    const at = q.get('at')?.split(',').map(Number);
    // The map cannot start from a latitude past the poles or a zoom below 0
    if (at?.length === 3 && at.every(Number.isFinite) && Math.abs(at[1]) <= 90 && at[2] >= 0) {
      this.camera = { lng: at[0], lat: at[1], zoom: at[2] };
      this.fit = sizeAt(at[2]);
    }
    this.adjusting = this.size !== 'auto' ? this.size : (this.hold ?? this.fit);
  }
}

/** A size as written in links. */
const sizeWord = (level: LevelId) => SIZE_NAME[level].toLowerCase();
const defaultWeights = () => Object.fromEntries(LEVELS.map((l) => [l, [...DEFAULT_WEIGHTS[l]]])) as Record<LevelId, number[]>;
export const levelOf = (id: string): LevelId => LEVELS.find((l) => RESOLUTION[l] === getResolution(id)) ?? 'l9';
const sized = (id: string, level: LevelId) => (RESOLUTION[level] < getResolution(id) ? cellToParent : cellToCenterChild)(id, RESOLUTION[level]);

function readWeights(text: string | null, level: LevelId): number[] {
  const w = text?.split('-').map(Number) ?? [];
  const total = w.reduce((a, b) => a + b, 0);
  const valid = w.length > 0 && w.length <= MAX_RINGS[level] + 1 && w.every((v) => Number.isFinite(v) && v >= 0) && total > 0;
  return valid ? w.map((v) => v / total) : [...DEFAULT_WEIGHTS[level]];
}

export const app = new AppState();
