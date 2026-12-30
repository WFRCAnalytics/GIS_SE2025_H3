<script lang="ts">
  // What the map says about the hexagon under the pointer.
  import { parentOf, piecesOf } from '../lib/pieces';
  import { placeName, rankAmongHomes } from '../lib/ranking.svelte';
  import { app } from '../lib/state.svelte';
  import { RAMP, difference, placeOnScale } from '../lib/variables';
  import { TILES } from './icons';

  let { index }: { index: number } = $props();

  const v = $derived(app.variable);
  const value = $derived(app.values[index]);
  const known = $derived(!Number.isNaN(value));
  const colors = $derived(v.reversed ? RAMP.toReversed() : RAMP);
  const rank = $derived(known && v.better ? Math.floor(rankAmongHomes(v, app.values, value) * 100) : null);
  const pieces = $derived(piecesOf(v, app.blender, app.current));
  const parent = $derived(parentOf(v));
  const whole = $derived(parent?.compute(app.blender, app.current));
  const Icon = $derived(TILES.find((t) => t.id === (parent ?? v).id)?.icon);
  /** The hexagon in focus, when the pointer is on another one. The box then compares the two. */
  const chosen = $derived(app.panel === 'hexagon' && app.hexagonIndex >= 0 && app.hexagonIndex !== index ? app.hexagonIndex : -1);
  const theirs = $derived(chosen < 0 ? NaN : app.values[chosen]);
  const gap = $derived(Number.isNaN(theirs) ? '' : difference(v, value, theirs));
  const change = $derived.by(() => {
    const [now, before] = [v.format(value), v.format(app.defaults[index])];
    if (now === before) return 'Same as with default weights';
    return `${value > app.defaults[index] ? 'Up' : 'Down'} from ${before} with default weights`;
  });
  const count = (name: string, one: string) => {
    const n = Math.round(app.blender.data.columns.get(name)![index] || 0);
    return `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;
  };
</script>

<div class="body">
  <div class="head">
    {#if Icon}<span class="icon"><Icon size={20} aria-hidden="true" /></span>{/if}
    <div>
      <p class="muted">{placeName(index)}</p>
      <p class="name">{v.name}</p>
    </div>
  </div>
  {#if known}
    <p class="value"><strong>{v.format(value)}</strong> {v.unit}</p>
    {#if app.panel === 'changed'}
      <p class="change">{change}</p>
    {:else}
      <div class="scale" aria-hidden="true">
        {#each colors as c (c)}<span style:background={c}></span>{/each}
        {#if gap}<u style:left="clamp(9px, {placeOnScale(theirs, app.scale) * 100}%, 100% - 9px)"></u>{/if}
        <b style:left="clamp(8px, {placeOnScale(value, app.scale) * 100}%, 100% - 8px)"></b>
      </div>
      {#if chosen >= 0}
        <div class="versus">
          <span><u></u>Chosen hexagon</span><strong>{gap ? v.format(theirs) : 'No data'}</strong>
          {#if gap}<span>Difference</span><strong>{gap}</strong>{/if}
        </div>
      {:else if rank !== null}<p>{v.better} {rank}% of hexagons with homes</p>{/if}
      {#if chosen < 0 && parent && whole && !Number.isNaN(whole[index])}<p>Part of {parent.name}, which scores {parent.format(whole[index])} here</p>{/if}
      {#if pieces.length}
        <div class="pieces">
          {#each pieces as p (p.name)}
            <span>{p.name}</span>
            <strong class={{ wide: !p.at }}>{p.text(index)}</strong>
            {#if p.at}<i>{#if !Number.isNaN(p.at(index))}<b style:left="{p.at(index) * 100}%"></b>{/if}{#if chosen >= 0 && !Number.isNaN(p.at(chosen))}<u style:left="{p.at(chosen) * 100}%"></u>{/if}</i>{/if}
          {/each}
        </div>
      {/if}
    {/if}
  {:else}
    <p class="change">Nothing to measure here</p>
  {/if}
  {#if v.kind !== 'count'}<p class="who muted">{count('hhpop', 'resident')}, {count('total_jobs', 'job')}</p>{/if}
</div>

<style>
  /* One width, so the box holds still as the pointer moves */
  .body { width: 242px; }
  .head { display: flex; align-items: center; gap: 10px; }
  .icon { flex: none; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 8px; background: var(--field); color: var(--teal); }
  .name { font-weight: 700; font-size: 14.5px; }
  .value { margin-top: 7px; color: var(--text-2); }
  .value strong { font-size: 25px; line-height: 1.1; font-weight: 800; letter-spacing: -0.01em; color: var(--text); }
  .scale { position: relative; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 2px; margin: 10px 0 11px; }
  .scale span { height: 8px; border-radius: 2px; }
  .scale b { top: -2px; width: 12px; height: 12px; margin-left: -6px; border: 2px solid var(--sheet); background: var(--text); box-shadow: 0 0 0 1px var(--text); }
  /* Wider than the solid dot, so it still shows when the two meet */
  .scale u { position: absolute; top: -5px; width: 18px; height: 18px; margin-left: -9px; border-width: 2.5px; background: var(--sheet); box-shadow: 0 0 0 1.5px var(--sheet); }
  .versus { display: grid; grid-template-columns: 1fr auto; gap: 3px 9px; }
  .versus span { display: flex; align-items: center; gap: 7px; }
  .versus strong { text-align: right; }
  .pieces { display: grid; grid-template-columns: 1fr auto 52px; align-items: center; column-gap: 9px; row-gap: 5px; margin-top: 10px; padding-top: 9px; border-top: 1px solid var(--line); }
  .pieces strong { text-align: right; }
  .pieces .wide { grid-column: 2 / -1; }
  /* A dot on a line. The line keeps half a dot free at each end, so 0 and 1 stay inside it */
  i { position: relative; height: 10px; margin: 0 5px; }
  i::before { content: ''; position: absolute; inset: 4px -5px; border-radius: 1px; background: var(--line-strong); }
  b { position: absolute; top: 0; width: 10px; height: 10px; margin-left: -5px; border-radius: 50%; background: var(--teal); }
  /* A hollow dot always stands for the chosen hexagon, in the blue of its outline on the map */
  u { width: 10px; height: 10px; border: 2px solid var(--accent); border-radius: 50%; }
  i u { position: absolute; top: 0; margin-left: -5px; }
  /* A hollow dot always stands for the chosen hexagon, in the blue of its outline on the map */
  u { width: 10px; height: 10px; border: 2px solid var(--accent); border-radius: 50%; }
  i u { position: absolute; top: 0; margin-left: -5px; }
  .change { margin-top: 5px; }
  .who { margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--line); }
</style>
