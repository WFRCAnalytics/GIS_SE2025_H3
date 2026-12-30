<script lang="ts">
  import { ArrowLeft, RotateCcw } from '@lucide/svelte';
  import { DEFAULT_WEIGHTS, MAX_RINGS, RING_MILES, sameWeights, setWeight, taper } from '../lib/blend';
  import { SIZE_NAME } from '../lib/data';
  import { app } from '../lib/state.svelte';
  import ShareView from './ShareView.svelte';
  import Histogram from './Histogram.svelte';
  import WeightBars from './WeightBars.svelte';

  // The counts and single-spot measures ignore weights, so show one that does
  if (!app.variable.blended) app.pick('density');

  const w = $derived(app.current);
  const rings = $derived(w.length - 1);
  const max = $derived(MAX_RINGS[app.level]);
  const usual = $derived(DEFAULT_WEIGHTS[app.level]);
  const even = $derived(w.map(() => 1 / w.length));
  const mode = $derived(
    !app.custom ? 'default' : rings === 0 ? 'only' : sameWeights(w, even) ? 'even' : 'custom',
  );
  const v = $derived(app.variable);
  const spot = $derived(app.hexagonIndex);

  function choose(next: 'only' | 'default' | 'even' | 'custom') {
    if (next === 'only') app.setWeights([1]);
    else if (next === 'default') app.resetWeights();
    else if (next === 'even') {
      const n = Math.max(rings, 1) + 1;
      app.setWeights(Array<number>(n).fill(1 / n));
    } else app.setWeights(taper(Math.min(max, usual.length)));
  }
</script>

<div class="panel">
  <button class="link-btn back" onclick={() => (app.panel = 'explore')}><ArrowLeft size={18} />{v.name}</button>
  <div>
    <h1>Hexagon Smoothing</h1>
    <h2>How should neighboring hexagons be weighted?</h2>
    <p class="small muted lead">Select the number of neighboring rings to include in the smoothing and adjust the weights for the central hexagon and each surrounding ring.</p>
  </div>
  <div class="row presets">
    <div class="seg grow" role="group" aria-label="Hexagon smoothing">
      {#if usual.length > 1}<button aria-pressed={mode === 'only'} onclick={() => choose('only')}>No Smoothing</button>{/if}
      <button aria-pressed={mode === 'default'} onclick={() => choose('default')}>{usual.length > 1 ? 'Default' : 'No Smoothing'}</button>
      <button aria-pressed={mode === 'even'} onclick={() => choose('even')}>Equal Weights</button>
      <button aria-pressed={mode === 'custom'} onclick={() => mode !== 'custom' && choose('custom')}>Custom</button>
    </div>
    <button class="btn2 icon-btn" disabled={!app.custom} onclick={() => app.resetWeights()} aria-label="Reset to the default weights" title="Reset to default"><RotateCcw size={18} /></button>
  </div>
  <div>
    <div class="row"><label for="reach" class="grow"><strong>Number of neighboring rings</strong></label><span><strong>{rings}</strong>{rings ? `, about ${(rings * RING_MILES[app.level]).toFixed(1)} miles` : ''}</span></div>
    <input id="reach" type="range" min="0" {max} step="1" value={rings} style:--fill="{(rings / max) * 100}%" oninput={(e) => app.setWeights(taper(+e.currentTarget.value))} />
  </div>
  <div>
    <div class="row base caption"><strong class="grow">Smoothing weights</strong><span class="small muted">Dashes show the default</span></div>
    <WeightBars weights={w} slots={max + 1} height={104} defaults={usual} onchange={(k, value) => app.setWeights(setWeight(w, k, value))} />
  </div>
  <div class="rule">
    <div class="row base caption"><strong class="grow">Residents by {v.name.toLowerCase()}</strong><span class="small muted">Line shows the default</span></div>
    <Histogram bins={app.histogram} over={app.defaultHistogram} scale={app.scale} variable={v} height={80} label="Residents by {v.name.toLowerCase()} with these weights, with the default as a line" />
  </div>
  <p class="rule now">
    <strong>{spot >= 0 ? (app.hexagonLabel ?? 'Chosen hexagon') : 'Median resident'}</strong>
    <span class="muted">{v.format(spot >= 0 ? app.defaults[spot] : app.defaultMedian)} by default,</span>
    <strong class="value">{v.format(spot >= 0 ? app.values[spot] : app.median)} now</strong>
  </p>
  {#if app.level !== 'l9'}<p class="small muted">These weights are for {SIZE_NAME[app.level].toLowerCase()} hexagons. Each size keeps its own.</p>{/if}
  <div class="actions">
    <button class="btn" disabled={!app.custom} onclick={() => (app.panel = 'changed')}>See what changed</button>
    <ShareView />
  </div>
</div>

<style>
  h1 { font-size: 25px; }
  h2 { margin-top: 4px; font-size: 14.5px; }
  .lead { margin-top: 5px; }
  .presets { gap: 6px; }
  .presets .seg { gap: 0; }
  .presets .icon-btn { width: 36px; padding: 0; }
  .presets .seg button { flex: 1 1 auto; min-width: 0; padding: 0 3px; font-size: 12.5px; white-space: nowrap; }
  .caption { margin-bottom: 6px; }
  .now { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 5px; }
  .now strong:first-child { flex: 1; }
  .value { font-size: 17px; color: var(--accent); }
</style>
