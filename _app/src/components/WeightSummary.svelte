<script lang="ts">
  // The weights at a glance: a labeled bar for the hexagon and each ring in use.
  let { weights }: { weights: readonly number[] } = $props();

  const used = $derived(weights.slice(0, weights.findLastIndex((w) => w > 0) + 1));
  const top = $derived(Math.max(...used));
  const percent = (w: number) => (w > 0 && w < 0.005 ? '<1%' : `${Math.round(w * 100)}%`);
  const label = $derived(used.map((w, k) => `${k ? `ring ${k}` : 'this hexagon'} ${percent(w)}`).join(', '));
</script>

<div class="bars" role="img" aria-label="Weights: {label}">
  {#each used as w, k (k)}
    <div title="{k ? `Ring ${k}` : 'This hexagon'}, {percent(w)}">
      <span>{percent(w)}{k === 0 && used.length < 6 ? ' here' : ''}</span>
      <div class={['bar', { here: k === 0 }]} style:height="{Math.max(1, (w / top) * 32)}px"></div>
    </div>
  {/each}
</div>

<style>
  /* Bars keep one width until there are too many to fit */
  .bars { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 80px); gap: 6px; height: 50px; align-items: end; }
  span { display: block; margin-bottom: 3px; font-size: 12.5px; line-height: 15px; font-weight: 700; text-align: center; white-space: nowrap; }
  .bar { background: var(--accent-bar); border-radius: 4px; }
  .here { background: var(--accent); }
</style>
