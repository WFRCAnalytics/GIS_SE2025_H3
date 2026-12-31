<script lang="ts">
  import { ArrowLeft } from '@lucide/svelte';
  import CodeBlock from '../components/CodeBlock.svelte';
  import GitHub from '../components/GitHub.svelte';
  import LanguageIcon from '../components/LanguageIcon.svelte';
  import Rings from '../components/Rings.svelte';
  import { DEFAULT_WEIGHTS, HEX_AREA, RING_MILES } from '../lib/blend';
  import { TILES } from '../components/icons';
  import { OVERLAYS } from '../lib/overlays';
  import { filePage, REPO } from '../lib/links';
  import { app } from '../lib/state.svelte';
  import { variable } from '../lib/variables';
  import { EXAMPLE, topics, type Topic } from './content';
  import { DUCKDB } from './duckdb';
  import { PYTHON } from './python';
  import Picture from './Picture.svelte';
  import Sources from './Sources.svelte';
  import { BOUNDARIES, MAP_LAYERS, MEASURES } from './sources';

  type Language = 'off' | 'r' | 'python' | 'sql';
  let language = $state<Language>('off');
  let article = $state<HTMLElement>();

  const list = $derived(app.levels.l9 ? topics(app.levels.l9) : []);
  const topic = $derived<Topic | undefined>(list.find((t) => t.id === app.topic) ?? list[0]);
  const next = $derived(topic && list[list.indexOf(topic) + 1]);
  const measures = $derived(list.filter((t) => t.variableId && variable(t.variableId).kind === 'measure'));
  const fades = [0.95, 0.79, 0.64, 0.48];
  const ringNames = ['This hexagon', '6 next door', '12 beyond', '18 at the edge'];

  $effect(() => {
    void app.topic;
    article?.scrollTo(0, 0);
  });

  function ringRows(columns: [string, string][]) {
    const b = app.levels.l9!;
    const at = b.data.index.get(EXAMPLE)!;
    const totals = columns.map(([c]) => b.ringsAt(c, at, 3));
    const digits = Math.max(...totals.flat()) < 100 ? 1 : 0;
    return ringNames.map((name, k) => ({
      name,
      cells: totals.map((t) => t[k].toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })),
      weight: `${((DEFAULT_WEIGHTS.l9[k] / (k ? 6 * k : 1)) * 100).toFixed(1).replace('.0', '')}%${k ? ' each' : ''}`,
    }));
  }
  function showOnMap(id: string) {
    app.pick(id);
    app.panel = 'explore';
    app.page = 'map';
  }
  function tryWeights(id: string) {
    app.pick(id);
    app.openHexagon(EXAMPLE, 'Sugar House');
    // The example is worked in small hexagons
    app.adjusting = 'l9';
    app.panel = 'weights';
    app.flyTo = { center: [-111.859, 40.7238], zoom: 12 };
  }

  const linkParts = [
    ['place', 'City or county to show. End counties with “county”.', 'provo, davis-county'],
    ['show', 'Variable on the map', TILES.map((t) => t.id).join(', ')],
    ['size', 'Hexagon size, or its H3 level from 9 to 6', 'small, medium, large, super'],
    ['opacity', 'Hexagon opacity, from 0 to 100', '60'],
    ['layers', 'Map layers to switch on', OVERLAYS.map((o) => o.id).join(', ')],
  ];
  const menu = $derived(Object.fromEntries(list.map((t) => [t.id, t.menu])));
</script>

<div class="page">
  <nav aria-label="Documentation">
    <button class="link-btn" onclick={() => (app.page = 'map')}><ArrowLeft size={18} />Back to the map</button>
    <label class="jump"><span class="hidden-label">Choose a page</span>
      <select class="field" value={topic?.id} onchange={(e) => (app.topic = e.currentTarget.value)}>{#each list as t (t.id)}<option value={t.id}>{t.menu}</option>{/each}</select>
    </label>
    <ul>{#each list as t (t.id)}<li><a href="#methods/{t.id}" aria-current={t === topic ? 'page' : undefined}>{t.menu}</a></li>{/each}</ul>
  </nav>

  <article bind:this={article}>
    {#if !topic}
      <p class="muted" role="status">Loading the worked examples</p>
    {:else}
      <header>
        <div class="grow">
          <h1>{topic.title}</h1>
          <p class="lead">{topic.lead}</p>
        </div>
        {#if topic.steps}
          <div class="row show"><strong class="small">Show code</strong>
            <div class="seg" role="group" aria-label="Show code">
              <button aria-pressed={language === 'off'} onclick={() => (language = 'off')}>Off</button>
              <button aria-pressed={language === 'r'} aria-label="R" title="R" onclick={() => (language = 'r')}><LanguageIcon id="r" /></button>
              <button aria-pressed={language === 'python'} aria-label="Python" title="Python" onclick={() => (language = 'python')}><LanguageIcon id="python" /></button>
              <button aria-pressed={language === 'sql'} aria-label="DuckDB" title="DuckDB" onclick={() => (language = 'sql')}><LanguageIcon id="sql" /></button>
            </div>
          </div>
        {:else if topic.id === 'start'}
          <Rings {fades} size={104} />
        {/if}
      </header>

      {#if topic.steps}
        <ol class="steps">
          {#each topic.steps as s, k (s.title)}
            {const code = $derived(language === 'r' ? s.r : language === 'sql' ? DUCKDB[topic!.id]?.[k] : language === 'python' ? PYTHON[topic!.id]?.[k] : undefined)}
            <li class={{ coded: language !== 'off' }}>
              <span class="number">{k + 1}</span>
              <div>
                <h2>{s.title}</h2>
                <p>{s.text}</p>
                {#if s.rings}
                  <div class="rings">
                    <Rings {fades} size={112} />
                    <div class="scroll"><table class="table">
                      <thead><tr><th>Ring</th>{#each s.rings as [c, h] (c)}<th class="num">{h}</th>{/each}<th class="num">Weight</th></tr></thead>
                      <tbody>{#each ringRows(s.rings) as r, j (r.name)}<tr><th><span class="swatch" style:background="var(--teal)" style:opacity={fades[j]}></span>{r.name}</th>{#each r.cells as c, m (m)}<td class="num">{c}</td>{/each}<td class="num">{r.weight}</td></tr>{/each}</tbody>
                    </table></div>
                  </div>
                  {#if topic.variableId}<button class="link-btn small" onclick={() => tryWeights(topic.variableId!)}>Try other weights on the map</button>{/if}
                {/if}
                {#if s.sum}<p class="sum">{s.sum[0]} = <strong>{s.sum[1]}</strong></p>{/if}
              </div>
              {#if typeof code === 'string' && language !== 'off'}<CodeBlock {code} {language} />{:else if code}<p class="small muted no-code">{(code as { note: string }).note}</p>{/if}
            </li>
          {/each}
        </ol>
        <section class="sources"><h2>Data sources</h2><Sources sources={MEASURES.filter((s) => s.topics?.includes(topic.id))} /></section>
      {:else if topic.id === 'start'}
        <div class="overview">
          {#each measures as t (t.id)}
            {const v = $derived(variable(t.variableId!))}
            <a href="#methods/{t.id}"><Picture id={t.id} /><h2>{v.name}</h2><p>{v.about}</p></a>
          {/each}
        </div>
      {:else if topic.id === 'hexagons'}
        <div class="columns">
          <section><h2>One grid, four sizes</h2><p>We use H3, a public hexagon grid that covers the whole planet. Small hexagons cover about {HEX_AREA.l9.toFixed(2)} square mile, a few city blocks. Medium ones cover {HEX_AREA.l8.toFixed(2)}, large ones {HEX_AREA.l7.toFixed(0)} and super ones {HEX_AREA.l6.toFixed(0)}. Each holds about seven of the next size down.</p><p>The map moves through the sizes as you zoom. You can also fix the size. Every larger size is built from the small hexagons inside it. Large and super hexagons suit regional patterns, not single neighborhoods.</p></section>
          <section><h2>Why count the neighbors</h2><p>A home on the edge of one hexagon is steps from the next. Counting only what is inside would make neighbors look unrelated.</p><p>So most measures blend in the rings around each hexagon, with less weight farther out.</p></section>
          <section>
            <h2>The default weights</h2>
            <table class="table"><thead><tr><th>Ring</th><th class="num">Small</th><th class="num">Medium</th><th class="num">Large, super</th></tr></thead>
              <tbody>{#each DEFAULT_WEIGHTS.l9 as w, k (k)}<tr><th>{ringNames[k]}</th><td class="num">{Math.round(w * 100)}%</td><td class="num">{DEFAULT_WEIGHTS.l8[k] ? `${DEFAULT_WEIGHTS.l8[k] * 100}%` : 'Not used'}</td><td class="num">{k ? 'Not used' : '100%'}</td></tr>{/each}</tbody></table>
            <p>Small hexagons reach about {(3 * RING_MILES.l9).toFixed(1)} mile, medium ones {RING_MILES.l8.toFixed(1)}. Large and super hexagons already span whole neighborhoods, so they start without neighbors. These are a starting point, not a standard, and you can change them on the map.</p>
          </section>
          <section><h2>Blend first, then divide</h2><p>Shares and ratios are blended as counts, then divided once. Averaging finished percentages would let a hexagon with two homes count as much as one with two hundred.</p></section>
        </div>
      {:else if topic.id === 'limits'}
        <div class="columns">
          <section><h2>Most figures are modeled</h2><p>Homes and jobs are 2025 estimates from a regional model, not a count at each door. They are sound for comparing areas, and less so for a single block.</p></section>
          <section><h2>Census figures have margins of error</h2><p>Income and rent come from a survey over 2019 to 2023. The values here do not show their margins, which are wide in small places.</p></section>
          <section><h2>Some values run low at the edge</h2><p>For density, streets and destinations, neighbors outside the map count as zero, and more so as you widen the reach. Ratios such as land use diversity and income diversity use only the neighbors that exist.</p><p>Medium, large and super hexagons at the edge can reach past our data. Density still divides by their full area, so it runs low there. Select a hexagon to see how much of it is covered.</p></section>
          <section><h2>Six counties use coarser data</h2><p>Cities and towns in Box Elder, Cache, Morgan, Summit, Tooele and Wasatch counties are filled in from travel model zones, which are spread evenly within each zone.</p></section>
          <section><h2>Some places have no value</h2><p>Gray hexagons have nothing to measure, such as income where nobody lives nearby. The housing inventory does not cover Cache County, so housing attainability is blank there.</p></section>
          <section><h2>Distances are straight lines</h2><p>Freeways, rivers and rail lines can make the real trip much longer.</p></section>
        </div>
      {:else if topic.id === 'sources'}
        <section class="sources"><h2>Behind the measures</h2><Sources sources={MEASURES} {menu} /></section>
        <section class="sources"><h2>Behind the hexagon grid and place names</h2><Sources sources={BOUNDARIES} /></section>
        <section class="sources"><h2>Used by the map only</h2><p>These load live and do not affect any number.</p><Sources sources={MAP_LAYERS} /></section>
      {:else if topic.id === 'help'}
        <div class="columns">
          <section><h2>Pick a variable</h2><p>Seven main measures sit at the top of the panel. “More variables” opens the rest, including income, each service, housing and jobs by sector.</p></section>
          <section><h2>Read the chart</h2><p>Bars show how many residents live at each level, in the same colors as the map. Drag across them to show only those places. Press Escape on the chart to clear it.</p></section>
          <section><h2>Select a hexagon</h2><p>You see its values, how it ranks, and which neighbors count toward them. Fainter neighbors count less.</p></section>
          <section><h2>Change the weights</h2><p>Choose “Adjust” under Hexagon Smoothing to choose how many neighboring rings count, and how much. The map updates as you drag, and “See what changed” compares it with the default.</p></section>
          <section><h2>Find places</h2><p>Set several conditions at once, then export the hexagons that meet them all.</p></section>
          <section><h2>Add map layers</h2><p>The Layers button at the top left of the map switches roads, county lines, city limits and transit. Zoom in to see local buses and their stops. Point at a route or stop to see its riders. The slider there fades the hexagons to show the map beneath.</p></section>
          <section><h2>Share your view</h2><p>The page address keeps your variable, weights, hexagon, layers and view. “Share your view” gives you the link.</p></section>
          <section><h2>Take the data with you</h2><p>The Download page has the full files, and can build one for a single city or county in six formats.</p></section>
          <section class="wide">
            <h2>Write your own link</h2>
            <p>Add any of these to the address, in any order. Leave out what you do not need.</p>
            <CodeBlock code="{new URL(import.meta.env.BASE_URL, location.href.split('#')[0]).href}?place=provo&show=rental&size=small&opacity=60" language="bash" />
            <table class="table"><tbody>
              {#each linkParts as [name, meaning, example] (name)}<tr><th><code>{name}</code></th><td>{meaning}</td><td><code>{example}</code></td></tr>{/each}
            </tbody></table>
          </section>
        </div>
      {:else}
        <div class="rebuild">
          <section>
            <h2>Run it in three steps</h2><p class="muted small">You need Git and R 4.6. Package versions are locked for you.</p>
            <h3>1. Get the code and saved inputs</h3><CodeBlock code="git clone {REPO}" language="bash" />
            <h3>2. Open the project in R and install the same packages</h3><CodeBlock code="renv::restore()" language="r" />
            <h3>3. Run the script</h3><CodeBlock code={'source("index.R")'} language="r" />
            <p class="small muted">Source downloads are saved in the repository. You only need a free Census key to refresh the Census tables.</p>
            <h2>Change an assumption</h2><p>Ring weights, the 1.8 jobs per household, center scores and income groups all sit at the top of the script.</p>
            <div class="row links"><a class="btn2" href={filePage('index.R')} target="_blank" rel="noopener"><GitHub />See the script</a><a class="btn2" href={filePage('D_VARIABLE_CALCULATIONS.md')} target="_blank" rel="noopener">Technical reference</a></div>
          </section>
          <section>
            <h2>What goes in</h2><p>Every source has its own address, filter and field listed. The script downloads each one once and keeps the copy in the repository.</p>
            <div class="row links"><a class="btn2" href="#methods/sources">See all data sources</a></div>
            <h2 class="gap">How we check the map</h2><p>This site blends the neighbors in your browser. A test compares all 32 variables at all four hexagon sizes with the published files, and they match.</p>
          </section>
        </div>
      {/if}

      <footer>
        <p class="grow">{#if topic.care}<strong>Read with care.</strong> {topic.care}{:else if topic.id === 'start'}<strong>These describe, they do not grade.</strong> A low value is not a bad neighborhood, and most figures are modeled estimates.{/if}</p>
        {#if topic.variableId}<button class="btn2" onclick={() => showOnMap(topic.variableId!)}>Show on the map</button>{/if}
        {#if next}<a class="btn" href="#methods/{next.id}">Next: {next.menu}</a>{:else}<button class="btn" onclick={() => (app.page = 'map')}>Open the map</button>{/if}
      </footer>
    {/if}
  </article>
</div>

<style>
  .page { position: absolute; inset: 0; display: flex; background: var(--sheet); }
  nav { width: 232px; flex: none; overflow-y: auto; border-right: 1px solid var(--line); padding: 20px 12px; }
  nav .link-btn { margin: 0 12px 10px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li a { display: block; padding: 10px 12px; border-radius: 9px; color: var(--text); text-decoration: none; }
  nav a:hover { background: var(--field); }
  nav a[aria-current] { background: var(--accent-soft); font-weight: 700; }
  .jump { display: none; }
  article { flex: 1; min-width: 0; overflow-y: auto; padding: 32px 36px 0; display: flex; flex-direction: column; }
  article > * { width: 100%; max-width: 1140px; }
  header { display: flex; align-items: flex-start; gap: 24px; padding-bottom: 22px; }
  .show { align-self: flex-end; }
  h1 { font-size: 34px; }
  .lead { font-size: 17px; margin-top: 8px; max-width: 62ch; }
  .steps { list-style: none; margin: 0; padding: 0; }
  .steps li { display: grid; grid-template-columns: 34px minmax(0, 1fr); gap: 16px; border-top: 1px solid var(--line); padding: 18px 0 22px; }
  .steps li.coded { grid-template-columns: 34px minmax(0, 1fr) minmax(0, 420px); }
  .no-code { border-left: 3px solid var(--line-strong); padding-left: 14px; align-self: start; }
  .number { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; background: var(--frame); color: #fff; font-weight: 700; }
  .steps h2 { font-size: 20px; margin: 3px 0 4px; }
  .steps p { max-width: 66ch; }
  .rings { display: flex; align-items: center; gap: 22px; margin: 14px 0 4px; }
  .rings .scroll { flex: 1; max-width: 520px; }
  .scroll { overflow-x: auto; }
  .steps .sum { font-size: 18px; margin-top: 8px; font-weight: 600; }
  .sum strong { color: var(--accent); }
  .sources { padding: 6px 0 26px; }
  .sources > h2 { font-size: 20px; margin-bottom: 10px; }
  .sources > p { margin: -4px 0 10px; }
  .overview { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0 30px; }
  .overview a { border-top: 1px solid var(--line); padding: 20px 0 24px; color: var(--text); text-decoration: none; }
  .overview h2 { margin: 12px 0 4px; }
  .overview a:hover h2 { text-decoration: underline; text-underline-offset: 3px; }
  .overview p { font-size: 14.5px; color: var(--text-2); }
  .columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 44px; }
  .columns section { border-top: 1px solid var(--line); padding: 18px 0 24px; }
  .columns .wide { grid-column: 1 / -1; }
  .wide .table { margin-top: 12px; }
  .wide p { margin-bottom: 10px; }
  .columns h2 { margin-bottom: 6px; }
  .columns p { max-width: 60ch; }
  .columns p + p, .columns table + p { margin-top: 10px; }
  .rebuild { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 44px; border-top: 1px solid var(--line); padding: 20px 0 30px; }
  .rebuild h3 { margin: 16px 0 8px; }
  .rebuild h2:not(:first-child) { margin: 24px 0 4px; }
  .rebuild .small { margin-top: 6px; }
  .links { margin-top: 14px; flex-wrap: wrap; }
  footer { margin-top: auto; border-top: 1px solid var(--line); padding: 16px 0 20px; display: flex; align-items: center; gap: 14px; }
  footer p { max-width: 70ch; margin-right: auto; }
  @media (max-width: 1100px) {
    .steps li.coded { grid-template-columns: 34px minmax(0, 1fr); }
    .steps li.coded > :global(.code) { grid-column: 2; }
    .overview { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .rebuild { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  }
  @media (max-width: 760px) {
    .page { flex-direction: column; }
    nav { width: auto; border: 0; padding: 10px 20px 0; overflow: visible; }
    nav ul { display: none; }
    nav .link-btn { margin: 0 0 6px; }
    .jump { display: block; }
    article { padding: 20px 20px 0; }
    header { flex-direction: column; align-items: flex-start; gap: 14px; }
    header > .grow { flex: none; }
    .show { align-self: auto; }
    header > :global(svg) { display: none; }
    h1 { font-size: 27px; }
    .steps li, .steps li.coded { grid-template-columns: minmax(0, 1fr); gap: 10px; }
    .steps li.coded > :global(.code) { grid-column: 1; }
    .rings > :global(svg) { display: none; }
    .overview, .columns { grid-template-columns: minmax(0, 1fr); }
    footer { flex-wrap: wrap; }
    footer p { flex-basis: 100%; }
  }
</style>
