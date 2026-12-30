<script lang="ts">
  // A box beside the pointer that turns away from the edges of the map.
  import type { Snippet } from 'svelte';

  let { x, y, within, children }: { x: number; y: number; within: [number, number]; children: Snippet } = $props();
  const GAP = 16;
  let w = $state(0);
  let h = $state(0);
  const left = $derived(x + GAP + w > within[0] - 8 ? Math.max(8, x - GAP - w) : x + GAP);
  const top = $derived(Math.max(8, Math.min(y + GAP, within[1] - h - 8)));
</script>

<div class="tip" role="presentation" bind:offsetWidth={w} bind:offsetHeight={h} style:transform="translate({left}px, {top}px)">{@render children()}</div>

<style>
  .tip { position: absolute; z-index: 5; top: 0; left: 0; pointer-events: none; max-width: 280px; background: var(--sheet); border-radius: 12px; box-shadow: var(--shadow); padding: 11px 14px 12px; font-size: 13.5px; line-height: 1.35; }
  @media (hover: none) { .tip { display: none; } }
</style>
