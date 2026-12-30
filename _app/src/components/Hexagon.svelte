<script lang="ts">
  import { ArrowLeft, FileText } from '@lucide/svelte';
  import { cellToChildren } from 'h3-js';
  import { tick } from 'svelte';
  import { SIZE_NAME } from '../lib/data';
  import { drawMap, printed } from '../lib/print.svelte';
  import { placeName, rankAmongHomes } from '../lib/ranking.svelte';
  import { app } from '../lib/state.svelte';
  import { MEASURES, MORE_GROUPS, variable } from '../lib/variables';
  import ShareView from './ShareView.svelte';

  let all = $state(false);
  const i = $derived(app.hexagonIndex);
  const col = $derived((name: string) => Math.round(app.blender.data.columns.get(name)![i] || 0).toLocaleString('en-US'));
  const place = $derived(i >= 0 ? placeName(i) : '');
  const rows = $derived(
    i < 0 ? [] : MEASURES.map((v) => {
      const values = v.compute(app.blender, app.current);
      const value = values[i];
      const rank = Number.isNaN(value) ? null : Math.floor(rankAmongHomes(v, values, value) * 100);
      return { v, value, rank };
    }),
  );
  const text = $derived((v: (typeof MEASURES)[number], value: number) =>
    Number.isNaN(value) ? 'No data' : `${v.format(value)}${v.unit === 'miles' ? ' mi' : ''}`);

  /** Share of a larger hexagon that has data. Density divides by the whole hexagon, so it runs low at the edge. */
  const covered = $derived.by(() => {
    if (i < 0 || app.level === 'l9') return 1;
    const inside = cellToChildren(app.hexagon!, 9);
    return inside.filter((id) => app.levels.l9!.data.index.has(id)).length / inside.length;
  });

  let preparing = $state(false);
  async function print() {
    preparing = true;
    const hexagon = app.hexagon;
    const map = await drawMap();
    preparing = false;
    // Another hexagon was chosen while the map was drawn
    if (hexagon !== app.hexagon) return;
    Object.assign(printed, { hexagon, map });
    await tick();
    // Pictures have to be decoded before the print view is drawn
    await Promise.all([...document.querySelectorAll<HTMLImageElement>('.print-only img')].map((p) => p.decode().catch(() => {})));
    // Browsers suggest the title as the file name
    const title = document.title;
    document.title = `${app.hexagonLabel ?? place}, hexagon ${hexagon}`;
    window.print();
    document.title = title;
  }
</script>

<div class="panel">
  <button class="link-btn back" onclick={() => app.closeHexagon()}><ArrowLeft size={18} />Back to the map</button>
  {#if i < 0}
    <p>This hexagon is outside the area we cover. Pick another one on the map.</p>
  {:else}
    <div>
      <h1>{app.hexagonLabel ?? place}</h1>
      <p class="small muted sub">{app.hexagonLabel ? `${place}. ` : ''}{SIZE_NAME[app.level]} hexagon <span class="id">{app.hexagon}</span></p>
    </div>
    <p><strong>{col('hhpop')} residents</strong>, <strong>{col('households')} households</strong> and <strong>{col('total_jobs')} jobs</strong> in this hexagon.</p>
    {#if covered < 0.95}<p class="small muted">Our data covers {Math.max(1, Math.round(covered * 100))}% of this hexagon. Density counts all of its area, so it can run low.</p>{/if}
    <div class="rows">
      {#each rows as { v, value, rank } (v.id)}
        <button aria-pressed={app.variableId === v.id} onclick={() => app.pick(v.id)} title="Show {v.name.toLowerCase()} on the map">
          <span class="grow"><strong>{v.name}</strong><span class="small muted">{rank === null ? 'Nothing to measure here' : `${v.better} ${rank}%`}</span>
            {#each v.parts ?? [] as id (id)}{const p = $derived(variable(id))}<span class="small muted">{p.name} {text(p, p.compute(app.blender, app.current)[i])}</span>{/each}</span>
          <span class="right"><strong class="value">{text(v, value)}</strong>
            {#if rank !== null}<span class="strip" aria-hidden="true"><span style:left="{rank}%"></span></span>{/if}
          </span>
        </button>
      {/each}
    </div>
    <p class="small muted">Ranked among hexagons with homes. {app.current.length > 1 ? 'Transit access uses this hexagon only. The rest include neighbors.' : 'Every measure uses this hexagon only.'}</p>
    <button class="link-btn back" aria-expanded={all} onclick={() => (all = !all)}>{all ? 'Show the main seven' : 'See all 32 values'}</button>
    {#if all}
      {#each MORE_GROUPS as g (g.name)}
        <div>
          <h2 class="group">{g.name}</h2>
          <table class="table"><tbody>
            {#each g.items as v (v.id)}<tr><td>{v.name}</td><td class="num"><strong>{text(v, v.compute(app.blender, app.current)[i])}</strong></td></tr>{/each}
          </tbody></table>
        </div>
      {/each}
    {/if}
    <div class="actions">
      <ShareView primary />
      <button class="btn2" onclick={print} disabled={preparing}><FileText size={18} />{preparing ? 'Drawing map' : 'One-page PDF'}</button>
    </div>
  {/if}
</div>

<style>
  .sub { margin-top: 3px; }
  .id { font-family: var(--mono); font-size: 12.5px; font-variant-ligatures: none; }
  .rows { border-top: 1px solid var(--line); }
  .rows button { display: flex; align-items: center; gap: 10px; width: 100%; padding: 7px 0; border: 0; border-bottom: 1px solid var(--line); background: none; text-align: left; }
  .rows button:hover { background: var(--field); }
  .rows button[aria-pressed='true'] strong:first-child { color: var(--accent); }
  .rows .grow, .right { display: flex; flex-direction: column; line-height: 1.35; }
  .right { align-items: flex-end; }
  .value { font-size: 17px; }
  .strip { position: relative; width: 122px; height: 14px; margin-right: 7px; }
  .strip::before { content: ''; position: absolute; inset: 6px -7px auto; height: 2px; border-radius: 1px; background: var(--line-strong); }
  .strip::after { content: ''; position: absolute; left: 50%; top: 2px; width: 1px; height: 10px; background: var(--muted); }
  .strip span { position: absolute; z-index: 1; top: 0; width: 14px; height: 14px; margin-left: -7px; border-radius: 50%; background: var(--accent); }
  .group { font-size: 15px; margin-bottom: 4px; }
</style>
