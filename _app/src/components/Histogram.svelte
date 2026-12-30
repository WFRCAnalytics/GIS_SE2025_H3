<script lang="ts">
  import { colorOf, type Scale, type Variable } from '../lib/variables';

  let {
    bins, over, scale, variable, height = 124, median, label, range = null, onrange,
  }: {
    bins: ArrayLike<number>;
    over?: ArrayLike<number>;
    scale: Scale;
    variable: Variable;
    /** Pixels, or any CSS height. */
    height?: number | string;
    median?: number;
    label: string;
    range?: [number, number] | null;
    onrange?: (range: [number, number] | null) => void;
  } = $props();

  let svg = $state<SVGSVGElement>();
  let from = $state<number | null>(null);
  let cursor = $state<number | null>(null);

  const step = $derived((scale.hi - scale.lo) / scale.bins);
  const heights = $derived(Array.from(bins));
  const line = $derived(over ? Array.from(over) : null);
  const top = $derived(Math.max(1e-9, ...heights, ...(line ?? [])) * 1.04);
  const y = $derived((v: number) => (1 - v / top) * 100);
  const at = $derived((v: number) => ((v - scale.lo) / (scale.hi - scale.lo)) * 100);
  const w = $derived(100 / scale.bins);
  const isIn = $derived((k: number) => !range || (scale.lo + (k + 0.5) * step >= range[0] && scale.lo + (k + 0.5) * step < range[1]));
  // Four labels at most, on bin edges, with a plus where the last bin is open
  const ticks = $derived(
    [0, 1, 2, 3].map((k) => Math.round((k * scale.bins) / 3)).map((bin) => {
      const v = scale.lo + bin * step;
      const open = bin === scale.bins && scale.hi !== 1 && scale.hi !== 100;
      return { left: (bin / scale.bins) * 100, text: short(v) + (open ? '+' : '') };
    }),
  );
  function short(v: number) {
    if (variable.id === 'income') return `$${Math.round(v / 1000)}k`;
    if (scale.hi === 1 || scale.hi === 0.5) return variable.format(v).replace(/\.00$/, '');
    return v % 1 ? v.toFixed(1) : v.toLocaleString('en-US');
  }

  const binAt = (e: PointerEvent) => {
    const box = svg!.getBoundingClientRect();
    return Math.min(scale.bins - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * scale.bins)));
  };
  const edges = (a: number, b: number): [number, number] =>
    [Math.min(a, b), Math.max(a, b) + 1].map((k) => +(scale.lo + k * step).toPrecision(8)) as [number, number];

  function down(e: PointerEvent) {
    if (!onrange) return;
    from = binAt(e);
    svg!.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    cursor = binAt(e);
    if (from !== null && cursor !== from) onrange!(edges(from, cursor));
  }
  function up(e: PointerEvent) {
    if (from === null) return;
    const to = binAt(e);
    // A click on a lone selected bar clears it, any other click picks one bar
    const next = edges(from, to);
    onrange!(from === to && range && range[0] === next[0] && range[1] === next[1] ? null : next);
    from = null;
  }
  function key(e: KeyboardEvent) {
    if (!onrange) return;
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (e.key === 'Escape') onrange(null);
    if (!d) return;
    e.preventDefault();
    const [a, b] = range ? range.map((v) => Math.round((v - scale.lo) / step)) : [d > 0 ? -1 : scale.bins, d > 0 ? 0 : scale.bins + 1];
    if (e.shiftKey && range) onrange(edges(a, Math.min(scale.bins - 1, Math.max(a, b - 1 + d))));
    else {
      const to = Math.min(scale.bins - 1, Math.max(0, a + d));
      onrange(edges(to, to));
    }
  }
</script>

<div class="chart" style:height={typeof height === 'number' ? `${height}px` : height}>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <svg bind:this={svg} viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={label} class={{ live: onrange }}
    tabindex={onrange ? 0 : undefined} onpointerdown={down} onpointermove={move} onpointerup={up} onpointerleave={() => (cursor = null)} onkeydown={key}>
    {#each heights as v, k (k)}
      <rect x={k * w + w * 0.06} y={y(v)} width={w * 0.88} height={100 - y(v)} fill={colorOf(variable, scale.lo + (k + 0.5) * step, scale.breaks)} opacity={isIn(k) ? 1 : 0.25} />
    {/each}
    {#if line}<path d={`M0 ${y(line[0])}` + line.map((v, k) => `H${k * w}V${y(v)}H${(k + 1) * w}`).join('')} fill="none" stroke="var(--text)" stroke-width="1.6" vector-effect="non-scaling-stroke" />{/if}
  </svg>
  {#if median !== undefined && at(median) >= 0 && at(median) <= 100}<span class="median" style:left="{at(median)}%"></span>{/if}
</div>
<div class="axis">
  {#each ticks as t, k (k)}<span style:left="{t.left}%" style:transform="translateX({k === 0 ? 0 : k === 3 ? -100 : -50}%)">{t.text}</span>{/each}
</div>

<style>
  .chart { position: relative; border-bottom: 1px solid var(--muted); }
  svg { display: block; width: 100%; height: 100%; overflow: visible; }
  svg.live { cursor: crosshair; touch-action: pan-y; }
  .median { position: absolute; top: 0; bottom: 0; border-left: 1.5px dashed var(--text); pointer-events: none; }
  .axis { position: relative; height: 18px; margin-top: 4px; font-size: 12.5px; color: var(--text-2); }
  .axis span { position: absolute; white-space: nowrap; }
</style>
