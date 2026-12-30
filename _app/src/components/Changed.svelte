<script lang="ts">
  import { ArrowLeft } from '@lucide/svelte';
  import { DEFAULT_WEIGHTS } from '../lib/blend';
  import { SIZE_NAME } from '../lib/data';
  import { app } from '../lib/state.svelte';
  import { classOf, colorOf } from '../lib/variables';
  import ShareView from './ShareView.svelte';
  import ExportButton from './ExportButton.svelte';

  const v = $derived(app.variable);
  const step = $derived((app.scale.hi - app.scale.lo) / app.scale.bins);
  const outward = $derived(app.current[0] - DEFAULT_WEIGHTS[app.level][0]);

  const result = $derived.by(() => {
    const { breaks } = app.scale;
    const before = new Array<number>(breaks.length + 1).fill(0);
    const after = [...before];
    let [up, down, moved, known] = [0, 0, 0, 0];
    for (let i = 0; i < app.values.length; i++) {
      const [a, b] = [app.defaults[i], app.values[i]];
      if (!Number.isNaN(a)) before[classOf(a, breaks)]++;
      if (!Number.isNaN(b)) after[classOf(b, breaks)]++;
      if (Number.isNaN(a) || Number.isNaN(b)) continue;
      known++;
      if (b - a >= step / 2) up++;
      if (a - b >= step / 2) down++;
      if (classOf(a, breaks) !== classOf(b, breaks)) moved++;
    }
    return { before, after, up, down, moved, known };
  });
  const label = (k: number) => {
    const b = app.scale.breaks;
    if (k === 0) return `Under ${v.format(b[0])}`;
    if (k === b.length) return `${v.format(b[k - 1])} or more`;
    return `${v.format(b[k - 1])} to ${v.format(b[k])}`;
  };
  const n = (x: number) => x.toLocaleString('en-US');
</script>

<div class="panel">
  <button class="link-btn back" onclick={() => (app.panel = 'weights')}><ArrowLeft size={18} />Hexagon Smoothing</button>
  <div>
    <h1>What your weights change</h1>
    <p class="muted lead">
      {#if !app.custom}
        These are the default weights, so nothing has changed yet.
      {:else if outward < -0.005}
        Your weights lean more on the neighbors, so {v.name.toLowerCase()} is spread over a wider area.
      {:else if outward > 0.005}
        Your weights lean more on each hexagon itself, so nearby places blend less.
      {:else}
        Your weights treat the hexagon itself the same, and share the rest differently among its neighbors.
      {/if}
    </p>
  </div>
  <div class="rule counts">
    <div><strong style:color="var(--rise)">{n(result.up)}</strong><span class="small muted">hexagons rise by {v.format(step / 2)} or more</span></div>
    <div><strong style:color="var(--fall)">{n(result.down)}</strong><span class="small muted">hexagons fall by {v.format(step / 2)} or more</span></div>
  </div>
  <table class="table">
    <thead><tr><th>{v.name}</th><th class="num">Default</th><th class="num">Yours</th></tr></thead>
    <tbody>
      {#each result.before as b, k (k)}
        <tr>
          <td><span class="swatch" style:background={colorOf(v, k === 0 ? -1e9 : app.scale.breaks[k - 1], app.scale.breaks)}></span>{label(k)}</td>
          <td class="num">{n(b)}</td><td class="num"><strong>{n(result.after[k])}</strong></td>
        </tr>
      {/each}
    </tbody>
  </table>
  <p class="small muted">Counts are {SIZE_NAME[app.level].toLowerCase()} hexagons. In all, {n(result.moved)} of {n(result.known)} move to a different color on the map.</p>
  <div class="actions">
    <ExportButton label="Export" name="urban_form_custom_weights" rows={() => Array.from({ length: app.blender.data.n }, (_, i) => i)} />
    <ShareView />
  </div>
</div>

<style>
  h1 { font-size: 25px; }
  .lead { margin-top: 5px; }
  .counts { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .counts .small { display: block; }
  .counts strong { display: block; font-size: 26px; line-height: 1.1; }
</style>
