<script lang="ts">
  // One bar per ring. With `onchange` the bars can be dragged or moved by keyboard.
  let { weights, slots, height, defaults, onchange }: {
    weights: readonly number[];
    slots: number;
    height: number;
    defaults?: readonly number[];
    onchange?: (ring: number, value: number) => void;
  } = $props();

  const top = $derived(Math.max(0.45, ...weights) * (onchange ? 1.04 : 1));
  // Hold the scale still during a drag, or the bar would slide away from the pointer
  let held = $state<number | null>(null);
  const scale = $derived(held ?? top);
  const name = (k: number) => (k === 0 ? 'This hexagon' : `Ring ${k}`);

  function drag(e: PointerEvent, ring: number) {
    const bar = e.currentTarget as HTMLElement;
    if (e.type === 'pointerdown') {
      bar.setPointerCapture(e.pointerId);
      held = Math.max(0.6, top);
    } else if (held === null || !bar.hasPointerCapture(e.pointerId)) return;
    const box = bar.getBoundingClientRect();
    onchange!(ring, Math.min(1, Math.max(0, ((box.bottom - e.clientY) / box.height) * held!)));
  }
  function key(e: KeyboardEvent, ring: number) {
    const d = { ArrowUp: 0.01, ArrowRight: 0.01, ArrowDown: -0.01, ArrowLeft: -0.01, PageUp: 0.05, PageDown: -0.05 }[e.key];
    if (!d) return;
    e.preventDefault();
    onchange!(ring, weights[ring] + d);
  }
</script>

<div class="bars" style:grid-template-columns="repeat({slots}, minmax(0, 1fr))">
  {#each { length: slots }, k}
    {const w = $derived(weights[k])}
    <div class="slot">
      {#if onchange}<span class="value">{w === undefined ? '' : `${Math.round(w * 100)}%`}</span>{/if}
      {#if onchange && w !== undefined}
        <div class="track" style:height="{height}px" role="slider" tabindex="0" aria-orientation="vertical" aria-label="Weight of {name(k)}"
          aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(w * 100)} aria-valuetext="{Math.round(w * 100)}%"
          onpointerdown={(e) => drag(e, k)} onpointermove={(e) => drag(e, k)} onpointerup={() => (held = null)} onpointercancel={() => (held = null)} onkeydown={(e) => key(e, k)}>
          <div class={['fill', { center: k === 0 }]} style:height="{(w / scale) * 100}%"><span class="grip"></span></div>
          {#if defaults?.[k]}<span class="default" style:bottom="{(defaults[k] / scale) * 100}%"></span>{/if}
        </div>
        <span class="name">{k === 0 ? 'Here' : k}</span>
      {:else}
        <div class="track" style:height="{height}px">{#if w}<div class={['fill', { center: k === 0 }]} style:height="{(w / scale) * 100}%"></div>{/if}</div>
        {#if onchange}<span class="name muted">{k}</span>{/if}
      {/if}
    </div>
  {/each}
</div>

<style>
  .bars { display: grid; gap: 6px; }
  .slot { display: flex; flex-direction: column; align-items: center; gap: 4px; }
  .value { font-size: 12.5px; font-weight: 700; height: 18px; }
  .name { font-size: 12.5px; }
  .track { position: relative; width: 100%; background: var(--field); border-radius: 4px; }
  .track[role='slider'] { cursor: ns-resize; touch-action: none; }
  .fill { position: absolute; left: 0; right: 0; bottom: 0; background: var(--accent-bar); border-radius: 4px; }
  .fill.center { background: var(--accent); }
  .grip { position: absolute; z-index: 1; top: -4px; left: 50%; width: 18px; height: 8px; margin-left: -9px; border-radius: 4px; background: var(--sheet); border: 2.5px solid var(--accent); }
  .default { position: absolute; left: 0; right: 0; margin-bottom: -0.8px; border-top: 1.6px dashed var(--text); pointer-events: none; }
</style>
