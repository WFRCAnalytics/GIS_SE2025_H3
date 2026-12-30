<script lang="ts">
  import { cellToLatLng } from 'h3-js';
  import { X } from '@lucide/svelte';
  import { app } from '../lib/state.svelte';
  import { VARIABLES, variable } from '../lib/variables';
  import ShareView from './ShareView.svelte';
  import ExportButton from './ExportButton.svelte';
  import Modes from './Modes.svelte';

  const n = (x: number) => Math.round(x).toLocaleString('en-US');
  const data = $derived(app.blender.data);
  const left = $derived(app.conditions.map((_, k) => app.matches.reduce((s, m) => s + (m > k ? 1 : 0), 0)));
  const rows = $derived.by(() => {
    const out: number[] = [];
    app.matches.forEach((m, i) => { if (m === app.conditions.length) out.push(i); });
    return out;
  });
  const total = $derived((name: string) => {
    const values = data.columns.get(name)!;
    return rows.reduce((s, i) => s + (values[i] || 0), 0);
  });
  const cities = $derived.by(() => {
    const byPlace = new Map<number, number[]>();
    for (const i of rows) if (data.place[i] >= 0) byPlace.set(data.place[i], [...(byPlace.get(data.place[i]) ?? []), i]);
    return [...byPlace].map(([p, list]) => ({ name: data.places[p], list })).sort((a, b) => b.list.length - a.list.length).slice(0, 5);
  });
  const unused = $derived(VARIABLES.filter((v) => !app.conditions.some((c) => c.id === v.id)));
  const setting = $derived((id: string) => {
    const v = variable(id);
    const s = v.scale(app.level, app.blender);
    return { v, s, step: (s.hi - s.lo) / 100 };
  });

  function add(id: string) {
    if (!id) return;
    const { v, s } = setting(id);
    app.conditions.push({ id, atLeast: !v.reversed, value: s.breaks[2] });
  }
  function goTo(list: number[]) {
    const points = list.map((i) => cellToLatLng(data.ids[i]));
    const mean = (k: 0 | 1) => points.reduce((s, p) => s + p[k], 0) / points.length;
    app.flyTo = { center: [mean(1), mean(0)], zoom: 12 };
  }
</script>

<div class="panel">
  <Modes />
  <div>
    <h1>Find places that fit</h1>
    <p class="muted lead">The map keeps only hexagons that meet every condition.</p>
  </div>
  {#each app.conditions as c, k (c.id)}
    {const { v, s, step } = $derived(setting(c.id))}
    {const fill = $derived(Math.min(100, Math.max(0, ((c.value - s.lo) / (s.hi - s.lo)) * 100)))}
    <div class="condition">
      <div class="row base">
        <label class="grow" for="c-{c.id}"><strong>{v.name}</strong></label>
        <span class="small muted">{n(left[k])} left</span>
        <button class="remove" aria-label="Remove {v.name.toLowerCase()}" onclick={() => app.conditions.splice(k, 1)}><X size={16} /></button>
      </div>
      <button class="side small" title="Switch between at least and at most" onclick={() => (c.atLeast = !c.atLeast)}>{c.atLeast ? 'At least' : 'At most'}</button>
      <span class="small muted">{v.format(c.value)} {v.unit}</span>
      <input id="c-{c.id}" type="range" min={s.lo} max={s.hi} {step} value={c.value} aria-valuetext="{c.atLeast ? 'At least' : 'At most'} {v.format(c.value)} {v.unit}"
        style:--fill="{fill}%" style:--before={c.atLeast ? 'var(--line-strong)' : 'var(--teal)'} style:--after={c.atLeast ? 'var(--teal)' : 'var(--line-strong)'}
        oninput={(e) => (c.value = +(+e.currentTarget.value).toPrecision(6))} />
    </div>
  {/each}
  <div>
    <label class="hidden-label" for="add">Add a condition</label>
    <select id="add" class="field add" onchange={(e) => { add(e.currentTarget.value); e.currentTarget.value = ''; }}>
      <option value="">Add a condition</option>
      {#each unused as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
    </select>
  </div>
  <div class="rule" aria-live="polite">
    <p class="count"><strong>{n(rows.length)}</strong> <b>hexagon{rows.length === 1 ? ' matches' : 's match'}</b></p>
    {#if rows.length}
      <p>{n(total('hhpop'))} residents and {n(total('total_jobs'))} jobs</p>
    {:else}
      <p class="muted">Loosen a condition or remove one to see places again.</p>
    {/if}
  </div>
  {#if cities.length}
    <div class="cities">
      {#each cities as c (c.name)}
        <button onclick={() => goTo(c.list)}><span>{c.name}</span><span class="bar"><span style:width="{(c.list.length / cities[0].list.length) * 100}%"></span></span><strong>{n(c.list.length)}</strong></button>
      {/each}
    </div>
  {/if}
  <div class="actions">
    <ExportButton label="Export matches" name="urban_form_matches" rows={() => rows} disabled={!rows.length} />
    <ShareView />
  </div>
</div>

<style>
  h1 { font-size: 25px; }
  .lead { margin-top: 4px; }
  .condition { border-top: 1px solid var(--line); padding-top: 9px; margin-bottom: -6px; }
  .remove { display: grid; place-items: center; width: 26px; height: 26px; margin-right: -7px; align-self: center; border: 0; border-radius: 6px; background: none; color: var(--text-2); }
  .remove:hover { background: var(--field); }
  .side { border: 0; background: none; padding: 0; color: var(--accent); font-weight: 600; text-decoration: underline; text-underline-offset: 3px; }
  input { --accent: var(--teal); }
  .add { width: auto; font-weight: 600; }
  .count strong { font-size: 30px; line-height: 1; font-weight: 800; }
  .cities button { display: grid; grid-template-columns: 120px 1fr 34px; align-items: center; gap: 8px; width: 100%; border: 0; background: none; padding: 3px 0; text-align: left; font-size: 14px; }
  .cities button:hover span:first-child { text-decoration: underline; }
  .cities strong { text-align: right; }
  .bar span { display: block; height: 8px; background: var(--teal); }
</style>
