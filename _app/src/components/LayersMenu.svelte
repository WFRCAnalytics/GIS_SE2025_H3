<script lang="ts">
  import { Layers } from '@lucide/svelte';
  import { KINDS, OVERLAYS } from '../lib/overlays';
  import { app } from '../lib/state.svelte';

  let open = $state(false);
  let box = $state<HTMLElement>();
  const key = Object.values(KINDS);
</script>

<svelte:window onpointerdown={(e) => { if (open && !box?.contains(e.target as Node)) open = false; }} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="layers" bind:this={box} onkeydown={(e) => { if (e.key === 'Escape') open = false; }}>
  <button class="open" aria-expanded={open} aria-label="Map layers" title="Layers" onclick={() => (open = !open)}><Layers size={20} /></button>
  {#if open}
    <div class="menu">
      <h2>Layers</h2>
      {#each OVERLAYS as o (o.id)}
        <label>
          <input type="checkbox" role="switch" bind:checked={app.overlays[o.id]} />
          <span class="grow">{o.name}</span>
          {#if app.overlayStatus[o.id] === 'loading'}<span class="small muted">Loading</span>{/if}
        </label>
        {#if app.overlayStatus[o.id] === 'failed'}<p class="small" role="alert">This did not load. Switch it on again to retry.</p>{/if}
        {#if o.id === 'lines' && app.overlays.lines}
          <ul>{#each key as k (k.name)}<li><span class="line" style:background={app.dark ? k.dark : k.light} style:height="{Math.max(3, k.width * 7)}px"></span>{k.name}</li>{/each}</ul>
        {/if}
      {/each}
      <p class="small muted source">Boundaries and basemap from UGRC. Transit from UTA, with average weekday riders.</p>
    </div>
  {/if}
</div>

<style>
  .layers { position: absolute; z-index: 6; top: 106px; right: 10px; }
  .open { display: grid; place-items: center; width: 42px; height: 42px; border: 0; border-radius: 11px; background: var(--sheet); color: var(--text); box-shadow: var(--shadow); }
  .open:hover, .open[aria-expanded='true'] { background: var(--accent-soft); }
  .menu { position: absolute; top: 0; right: 52px; width: 250px; max-height: calc(100dvh - 200px); overflow-y: auto; background: var(--sheet); border-radius: 14px; box-shadow: var(--shadow); padding: 14px 16px; }
  h2 { font-size: 16px; margin-bottom: 4px; }
  label { display: flex; align-items: center; gap: 11px; min-height: 38px; cursor: pointer; }
  input { appearance: none; flex: none; width: 34px; height: 20px; margin: 0; border-radius: 10px; background: var(--line-strong); position: relative; cursor: pointer; }
  input::before { content: ''; position: absolute; top: 3px; left: 3px; width: 14px; height: 14px; border-radius: 50%; background: #fff; transition: transform 0.15s; }
  input:checked { background: var(--teal); }
  input:checked::before { transform: translateX(14px); }
  ul { list-style: none; margin: 0 0 6px; padding: 0 0 0 45px; font-size: 13.5px; line-height: 1.65; }
  li { display: flex; align-items: center; gap: 9px; }
  .line { width: 22px; border-radius: 4px; }
  .source { border-top: 1px solid var(--line); margin-top: 6px; padding-top: 8px; }
  @media (max-width: 760px) { .menu { max-height: 250px; } label { min-height: 40px; } }
</style>
