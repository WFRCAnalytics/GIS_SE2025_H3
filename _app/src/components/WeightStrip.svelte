<script lang="ts">
  // How the total splits between a hexagon and each ring around it, to read at a glance.
  let { weights }: { weights: readonly number[] } = $props();

  const percent = (w: number) => `${+(w * 100).toFixed(w < 0.01 ? 1 : 0)}%`;
  const label = $derived(weights.map((w, k) => `${k ? `ring ${k}` : 'this hexagon'} ${percent(w)}`).join(', '));
</script>

<div class="strip" role="img" aria-label="Weights: {label}">
  {#each weights as w, k (k)}
    {#if w > 0}
      <span class={{ here: k === 0 }} style:flex-grow={w} title="{k ? `Ring ${k}` : 'This hexagon'}, {percent(w)}">{w >= 0.09 ? percent(w) : ''}{k === 0 && w >= 0.22 ? ' here' : ''}</span>
    {/if}
  {/each}
</div>

<style>
  .strip { display: flex; gap: 2px; height: 24px; border-radius: 6px; overflow: hidden; }
  span { flex: 0 1 0; min-width: 0; display: grid; place-items: center; overflow: hidden; white-space: nowrap; font-size: 12.5px; line-height: 1; font-weight: 700; background: var(--accent-bar); color: #0c2230; }
  .here { background: var(--accent); color: var(--on-accent); }
</style>
