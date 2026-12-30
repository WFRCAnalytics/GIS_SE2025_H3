<script lang="ts">
  import { ArrowLeft, Search } from '@lucide/svelte';
  import { FILE, rawFile, filePage } from '../lib/links';
  import { buildColumns, FORMATS, makeFile, save, weightsText, type FormatId } from '../lib/export';
  import { DEFAULT_WEIGHTS } from '../lib/blend';
  import { app } from '../lib/state.svelte';
  import { HEX_AREA } from '../lib/blend';
  import { LEVELS, RESOLUTION, SIZE_NAME, type LevelId } from '../lib/data';
  import CodeBlock from './CodeBlock.svelte';
  import GitHub from './GitHub.svelte';
  import LanguageIcon from './LanguageIcon.svelte';
  import { DICTIONARY } from '../methods/dictionary';

  const files = [
    { name: 'GeoPackage', about: 'One file for QGIS, ArcGIS Pro, R and Python.', file: `${FILE}.gpkg`, button: 'Download .gpkg', size: __GPKG_SIZE__ },
    { name: 'File geodatabase', about: 'For ArcGIS Pro. Unzip it before you open it.', file: `${FILE}.gdb.zip`, button: 'Download .gdb.zip', size: __GDB_SIZE__ },
  ];

  let area = $state('');
  let level = $state<LevelId>('l9');
  let format = $state<FormatId>('gpkg');
  let custom = $state(true);
  let busy = $state('');
  let error = $state('');
  let query = $state('');
  let everything = $state(false);
  let language = $state<'r' | 'python'>('r');

  const data = $derived(app.levels[level]?.data);
  const places = $derived.by(() => {
    if (!data) return [];
    const used = new Set(data.place);
    return data.places.filter((_, i) => used.has(i));
  });
  /** A small town can hold the center of no large hexagon. */
  function keepArea() {
    if (area.startsWith('p:') && !places.includes(area.slice(2))) area = '';
  }
  const rows = $derived.by(() => {
    if (!data) return [];
    const all = Array.from({ length: data.n }, (_, i) => i);
    const [kind, name] = [area.slice(0, 2), area.slice(2)];
    if (kind === 'c:') return all.filter((i) => data.county[i] === data.counties.indexOf(name));
    if (kind === 'p:') return all.filter((i) => data.place[i] === data.places.indexOf(name));
    return all;
  });
  const hasCustom = $derived(app.isCustom(level));
  const fields = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (q) return DICTIONARY.filter((d) => `${d.field} ${d.meaning} ${d.unit}`.toLowerCase().includes(q));
    return everything ? DICTIONARY : DICTIONARY.filter((d) => d.main);
  });

  async function build() {
    if (!app.levels[level]) return;
    error = '';
    busy = 'Preparing';
    await new Promise((r) => setTimeout(r, 30));
    try {
      const weights = hasCustom && custom ? app.weights[level] : DEFAULT_WEIGHTS[level];
      const name = `urban_form_${(area.slice(2) || 'region').toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${level}`;
      save(await makeFile(format, name, buildColumns(app.levels[level]!, rows, weights), (step) => (busy = step === 'loading' ? 'Getting the file writer' : 'Writing the file')));
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    busy = '';
  }

  const code = $derived(
    language === 'r'
      ? `hex <- sf::read_sf(\n  paste0("/vsicurl/https://github.com/WFRCAnalytics/",\n    "GIS_SE2025_H3/raw/main/_output/${FILE}.gpkg"),\n  layer = "${FILE}_l9")`
      : `import geopandas as gpd\n\nhex = gpd.read_file(\n    "https://github.com/WFRCAnalytics/GIS_SE2025_H3/"\n    "raw/main/_output/${FILE}.gpkg",\n    layer="${FILE}_l9")`,
  );
</script>

<div class="page">
  <section class="files">
    <button class="link-btn" onclick={() => (app.page = 'map')}><ArrowLeft size={18} />Back to the map</button>
    <h1>Download the data</h1>
    <p>Both files hold the same data and come straight from GitHub.</p>
    {#each files as f (f.file)}
      <div class="rule">
        <div class="row base"><h2 class="grow">{f.name}</h2><strong>{f.size}</strong></div>
        <p>{f.about}</p>
        <div class="row buttons">
          <a class="btn" href={rawFile(f.file)}>{f.button}</a>
          <a class="btn2" href={filePage(`_output/${f.file}`)} target="_blank" rel="noopener"><GitHub />GitHub</a>
        </div>
      </div>
    {/each}
    <form class="rule" onsubmit={(e) => { e.preventDefault(); void build(); }}>
      <h2>Only need one place, or another format?</h2>
      <p class="small muted">Your browser builds this file. Nothing is sent anywhere.</p>
      <label>Area
        <select class="field" bind:value={area}>
          <option value="">Whole region</option>
          <optgroup label="Counties">{#each data?.counties ?? [] as c (c)}<option value="c:{c}">{c} County</option>{/each}</optgroup>
          <optgroup label="Cities and towns">{#each places as p (p)}<option value="p:{p}">{p}</option>{/each}</optgroup>
        </select>
      </label>
      <div class="pair">
        <label>Hexagon size
          <select class="field" bind:value={level} onchange={keepArea}>{#each LEVELS as l (l)}<option value={l}>{SIZE_NAME[l]}</option>{/each}</select>
        </label>
        <label>Format
          <select class="field" bind:value={format}>{#each FORMATS as f (f.id)}<option value={f.id}>{f.name}</option>{/each}</select>
        </label>
      </div>
      {#if hasCustom}
        <label class="check"><input type="checkbox" bind:checked={custom} />Use my weights ({weightsText(app.weights[level])})</label>
      {/if}
      <button class="btn2" disabled={!!busy || !rows.length}><span aria-live="polite">{busy || `Build file with ${rows.length.toLocaleString('en-US')} hexagons`}</span></button>
      {#if ['gpkg', 'gdb', 'shp'].includes(format)}<p class="small muted">The first time, this loads a file writer of up to 20 MB.</p>{/if}
      {#if error}<p role="alert">{error}</p>{/if}
    </form>
    <p class="small muted cite">Cite as: Wasatch Front Regional Council, Urban Form Explorer, 2025 estimates.</p>
  </section>

  <section class="about">
    <div class="row title">
      <h2 class="grow">What each column means</h2>
      <label class="find"><Search size={17} /><span class="hidden-label">Search the columns</span><input placeholder="Search the columns" bind:value={query} /></label>
    </div>
    <div class="scroll">
      <table class="table">
        <thead><tr><th>Column</th><th>Meaning</th><th>Unit</th><th>Blank when</th></tr></thead>
        <tbody>
          {#each fields as d (d.field)}<tr><td><code>{d.field}</code></td><td>{d.meaning}</td><td>{d.unit}</td><td>{d.blank}</td></tr>{/each}
        </tbody>
      </table>
    </div>
    {#if !fields.length}<p class="muted">No column matches that. Try a shorter word.</p>{/if}
    {#if !query}<button class="btn2" onclick={() => (everything = !everything)}>{everything ? 'Show the main columns' : `Show all ${DICTIONARY.length} columns`}</button>{/if}
    <div class="lower rule">
      <div>
        <h2>Four layers inside</h2>
        <table class="table">
          <thead><tr><th>Layer</th><th class="num">Hexagons</th><th class="num">Each covers</th></tr></thead>
          <tbody>
            {#each LEVELS as l (l)}<tr><th>{SIZE_NAME[l]}, H3 level {RESOLUTION[l]}</th><td class="num">{app.levels[l]?.data.n.toLocaleString('en-US')}</td><td class="num">{HEX_AREA[l].toFixed(2)} sq mi</td></tr>{/each}
          </tbody>
        </table>
        <p class="small muted">The small layer also keeps <code>Shape_Length</code> and <code>Shape_Area</code> from its source file. In the large and super layers, smoothed columns equal the raw ones, because neighbors do not count there by default.</p>
      </div>
      <div class="read">
        <div class="row"><h2 class="grow">Read it without downloading</h2>
          <div class="seg" role="group" aria-label="Language"><button aria-pressed={language === 'r'} aria-label="R" title="R" onclick={() => (language = 'r')}><LanguageIcon id="r" /></button><button aria-pressed={language === 'python'} aria-label="Python" title="Python" onclick={() => (language = 'python')}><LanguageIcon id="python" /></button></div>
        </div>
        <CodeBlock {code} {language} />
      </div>
    </div>
  </section>
</div>

<style>
  .page { position: absolute; inset: 0; display: flex; background: var(--sheet); overflow: hidden; }
  .files { width: 380px; flex: none; overflow-y: auto; padding: 20px; border-right: 1px solid var(--line); display: flex; flex-direction: column; gap: 14px; }
  .files .link-btn { align-self: flex-start; }
  .buttons { margin-top: 10px; }
  form { display: flex; flex-direction: column; gap: 10px; }
  form label:not(.check) { font-size: 13.5px; font-weight: 600; display: flex; flex-direction: column; gap: 4px; }
  form .field { font-size: 15px; font-weight: 400; }
  .pair { display: grid; grid-template-columns: 1fr 1.4fr; gap: 10px; }
  .check { display: flex; align-items: baseline; gap: 8px; font-size: 14px; }
  .cite { margin-top: auto; }
  .about { flex: 1; min-width: 0; overflow-y: auto; padding: 24px 34px 30px; }
  .about > * { max-width: 1100px; }
  .title { margin-bottom: 14px; }
  .find { display: flex; align-items: center; gap: 8px; height: 42px; width: 250px; border: 1px solid var(--line-strong); border-radius: 10px; padding: 0 12px; color: var(--muted); }
  .find:focus-within { outline: 3px solid var(--accent); }
  .find input { border: 0; background: none; outline: 0; flex: 1; min-width: 0; color: var(--text); }
  code { font-family: var(--mono); font-size: 13px; }
  .scroll { overflow-x: auto; }
  .about > .btn2 { margin-top: 12px; }
  .lower { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 36px; margin-top: 24px; padding-top: 20px; }
  .lower h2 { margin-bottom: 8px; }
  .read .row { margin-bottom: 10px; }
  .read h2 { margin: 0; }
  @media (max-width: 1100px) { .lower { grid-template-columns: minmax(0, 1fr); } }
  @media (max-width: 760px) {
    .page { display: block; overflow-y: auto; }
    .files { width: auto; border: 0; overflow: visible; }
    .about { overflow: visible; padding: 10px 20px 30px; }
    .title { flex-wrap: wrap; }
    .find { width: 100%; }
  }
</style>
