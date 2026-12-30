<script lang="ts">
  import { weightsText } from '../lib/export';
  import { mapImage } from '../lib/print.svelte';
  import { placeName, rankAmongHomes } from '../lib/ranking.svelte';
  import { app } from '../lib/state.svelte';
  import { MEASURES, variable } from '../lib/variables';

  const i = $derived(app.panel === 'hexagon' ? app.hexagonIndex : -1);
</script>

<div class="print-only sheet">
  {#if i >= 0 && mapImage.src}
    <p class="brand"><strong>WFRC</strong> Urban Form Explorer</p>
    <h1>{app.hexagonLabel ?? placeName(i)}</h1>
    <p>{app.level === 'l9' ? 'Small' : 'Large'} hexagon {app.hexagon}, {placeName(i)}</p>
    <img src={mapImage.src} alt="Map of {app.variable.name.toLowerCase()} around this hexagon" />
    <p>The map shows {app.variable.name.toLowerCase()}.</p>
    <table class="table">
      <thead><tr><th>Measure</th><th>Value</th><th>Among hexagons with homes</th></tr></thead>
      <tbody>
        {#each MEASURES as v (v.id)}
          {const values = $derived(v.compute(app.blender, app.current))}
          <tr><th>{v.name}{#each v.parts ?? [] as id (id)}{const p = $derived(variable(id))}<div class="part">{p.name} {Number.isNaN(p.compute(app.blender, app.current)[i]) ? 'No data' : p.format(p.compute(app.blender, app.current)[i])}</div>{/each}</th><td>{Number.isNaN(values[i]) ? 'No data' : `${v.format(values[i])} ${v.unit}`}</td><td>{Number.isNaN(values[i]) ? '' : `${v.better} ${Math.floor(rankAmongHomes(v, values, values[i]) * 100)}%`}</td></tr>
        {/each}
      </tbody>
    </table>
    <p class="small">Neighbor weights, from this hexagon outward: {weightsText(app.current)}{app.custom ? ' (custom)' : ' (default)'}. Most figures are modeled estimates for 2025. {location.href}</p>
    <p class="small">Map: UGRC{app.overlays.lines || app.overlays.stops ? ', transit from UTA' : ''}.</p>
  {:else}
    <p>Pick a hexagon on the map, then choose One-page PDF.</p>
  {/if}
</div>

<style>
  .sheet { color: #14232e; font-size: 12.5px; --muted: #56656e; --line: #dbe2e1; }
  .brand { color: #10313f; margin-bottom: 10px; }
  img { width: 100%; height: 90mm; object-fit: cover; margin: 10px 0 4px; }
  .table { margin: 10px 0; }
  .part { font-weight: 400; }
  .small { font-size: 10.5px; margin-top: 6px; overflow-wrap: anywhere; }
</style>
