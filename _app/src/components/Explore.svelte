<script lang="ts">
  import { LayoutGrid } from '@lucide/svelte';
  import { HEX_AREA, RING_MILES } from '../lib/blend';
  import { LEVELS, RESOLUTION, SIZE_NAME } from '../lib/data';
  import { app, type Size } from '../lib/state.svelte';
  import { MORE_GROUPS, variable } from '../lib/variables';
  import Histogram from './Histogram.svelte';
  import Modes from './Modes.svelte';
  import ShareView from './ShareView.svelte';
  import WeightSummary from './WeightSummary.svelte';
  import { TILES } from './icons';

  let open = $state(false);
  const v = $derived(app.variable);
  const isTile = $derived(TILES.some((t) => t.id === v.id));
  const reach = $derived((app.current.length - 1) * RING_MILES[app.level]);
  const sizes: [Size, string][] = [['auto', 'Auto'], ...LEVELS.map((l): [Size, string] => [l, SIZE_NAME[l]])];
  const sizeNote = $derived((id: Size) =>
    id === 'auto'
      ? `Changes as you zoom. Now ${SIZE_NAME[app.level].toLowerCase()}, H3 level ${RESOLUTION[app.level]}`
      : `H3 level ${RESOLUTION[id]}, ${HEX_AREA[id].toFixed(2)} square miles each`,
  );
  const heading = $derived(
    v.kind !== 'count' ? 'Where residents live' : v.unit === 'jobs' ? 'Where these jobs are' : `Where ${v.unit} are`,
  );
  const people = $derived(v.kind !== 'count' ? 'residents' : v.unit === 'jobs' ? 'these jobs' : v.unit);
  const amount = $derived((x: number) => `${v.format(x)}${v.unit === 'miles' ? ' miles' : ''}`);

  function pick(id: string) {
    app.pick(id);
    open = false;
  }
</script>

<div class={['panel', { noted: app.held }]}>
  <Modes />
  <div class="tiles">
    {#each TILES as t (t.id)}
      <button aria-pressed={v.id === t.id} onclick={() => pick(t.id)}><t.icon size={20} /><span>{t.label}</span></button>
    {/each}
    <button class={{ chosen: !isTile, open }} aria-expanded={open} onclick={() => (open = !open)}><LayoutGrid size={20} /><span>More variables</span></button>
  </div>

  {#if open}
    {#each MORE_GROUPS as g (g.name)}
      <div class="group">
        <h2>{g.name}</h2>
        <div>{#each g.items as item (item.id)}<button aria-pressed={v.id === item.id} onclick={() => pick(item.id)}>{item.name}</button>{/each}</div>
      </div>
    {/each}
    <p class="small muted">Counts of people, homes and jobs are not smoothed.</p>
  {:else}
    <div class="intro">
      <h1>{v.name}</h1>
      {#if v.parts}
        <p class="muted">How attainable renting is, from 0 to 100. Averages {#each v.parts as id, k (id)}{k ? ' and ' : ''}<button onclick={() => pick(id)}>{variable(id).name.toLowerCase()}</button>{/each}.</p>
      {:else}<p class="muted">{v.about}</p>{/if}
    </div>
    <div class="rule">
      <div class="row head">
        <h2 class="grow">{heading}</h2>
        {#if app.range}<button class="link-btn small" onclick={() => (app.range = null)}>Show all</button>{/if}
      </div>
      <Histogram bins={app.histogram} scale={app.scale} variable={v} median={app.median} height="var(--chart)" range={app.range} onrange={(r) => (app.range = r)}
        label="Chart of {people} by {v.name.toLowerCase()}. Half are {v.reversed ? 'within' : 'above'} {amount(app.median)}." />
      <p class="small note">
        {#if app.range}
          {#if app.scale.lo > 0 && app.range[0] <= app.scale.lo}
            Showing {app.range[1] >= app.scale.hi ? 'every value' : `up to ${v.format(app.range[1])}`}.
          {:else}
            Showing {v.format(app.range[0])} {app.range[1] >= app.scale.hi && v.unit !== 'of 1.00' ? 'or more' : `to ${v.format(app.range[1])}`}.
          {/if}
        {:else if v.kind === 'count'}
          Half of {people} are in hexagons with more than <strong>{amount(app.median)}</strong>.
        {:else}
          Half of residents live {v.reversed ? 'within' : 'above'} <strong>{amount(app.median)}</strong>.
        {/if}
        <span class="hint">Drag across the chart to show only those places.</span>
      </p>
    </div>
    <div class="rule">
      {#if v.blended}
        <div class="row weights">
          <div class="grow">
            <h2>Hexagon Smoothing</h2>
            <span class="small muted">{app.custom ? 'Custom' : 'Default'}, {reach ? `reaching about ${reach.toFixed(1)} mile${reach >= 1.05 ? 's' : ''}` : 'no smoothing'}</span>
          </div>
          <button class="btn2" onclick={() => app.adjust()}>Adjust</button>
        </div>
        <WeightSummary weights={app.current} />
      {:else}
        <h2>Each hexagon on its own</h2>
        <p class="small muted">{v.kind === 'count' ? 'This is a plain count' : 'This measure describes one spot'}, so it is not smoothed.</p>
      {/if}
    </div>
    <div class="foot">
      <div class="rule size">
        <h2>Hexagon size</h2>
        <div class="seg" role="group" aria-label="Hexagon size">
          {#each sizes as [id, name] (id)}<button aria-pressed={app.size === id} title={sizeNote(id)} onclick={() => (app.size = id)}>{name}</button>{/each}
        </div>
      </div>
      {#if app.held}<p class="small muted held">Auto stays on {SIZE_NAME[app.hold!].toLowerCase()} while your own weights are in use.</p>{/if}
      <div class="share"><ShareView primary /></div>
    </div>
  {/if}
</div>

<style>
  .tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
  .tiles button { height: 74px; border: 0; border-radius: 10px; padding: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; font-size: 12.5px; line-height: 1.2; text-align: center; font-weight: 600; color: var(--text-2); background: var(--field); }
  .tiles button:hover { background: color-mix(in srgb, var(--field), var(--text) 7%); }
  .tiles .open { box-shadow: inset 0 0 0 2px var(--accent); }
  .tiles button[aria-pressed='true'], .tiles button.chosen { background: var(--accent); color: var(--on-accent); }
  .tiles span { max-width: 80px; }
  .intro button { display: inline; border: 0; background: none; padding: 0; font: inherit; color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
  .group { border-top: 1px solid var(--line); padding-top: 9px; margin-top: -5px; }
  .group h2 { font-size: 15px; margin-bottom: 2px; }
  .group div { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 10px; }
  .group button { min-height: 24px; border: 0; background: none; padding: 0; font-size: 14.5px; color: var(--accent); text-align: left; }
  .group button:hover { text-decoration: underline; text-underline-offset: 3px; }
  .group button[aria-pressed='true'] { font-weight: 800; color: var(--text); }
  .intro h1 { font-size: 30px; margin-bottom: 4px; }
  .head { margin-bottom: 10px; min-height: 27px; }
  .note { margin-top: 8px; }
  .weights { margin-bottom: 6px; line-height: 1.3; }
  .size h2 { margin-bottom: 6px; }
  .size button { padding: 0 4px; }
  .held { margin-top: -6px; }
  .btn2 { min-height: 38px; }
  @media (max-width: 760px) { .group button { min-height: 40px; } }
  .foot { display: flex; flex-direction: column; gap: 10px; margin-top: auto; }
  .share > :global(.btn) { width: 100%; }
  /* The chart takes up the slack, so everything fits the window and nothing overlaps.
     --rest is the height of all else, header included. */
  .panel { --rest: 846px; --chart: clamp(52px, 100dvh - var(--rest), 124px); }
  .noted { --chart: clamp(52px, 100dvh - var(--rest) - 26px, 124px); }
  @media (min-width: 761px) and (max-height: 899px) {
    .panel { --rest: 775px; gap: 10px; padding-block: 14px; }
    .tiles button { height: 62px; gap: 3px; }
    .hint { display: none; }
  }
  @media (min-width: 761px) and (max-height: 827px) {
    .panel { --rest: 710px; }
    .intro p { display: none; }
    .size h2 { margin-bottom: 1px; }
  }
  @media (min-width: 761px) and (max-height: 739px) { .size h2 { display: none; } }
  /* A phone has room to pin only the button */
  @media (max-width: 760px) {
    .panel { --chart: 110px; }
    .foot { display: contents; }
    .share { position: sticky; bottom: 0; z-index: 1; margin: 0 -20px -20px; padding: 10px 20px; background: var(--sheet); border-top: 1px solid var(--line); }
  }
</style>
