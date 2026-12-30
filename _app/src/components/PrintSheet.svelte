<script lang="ts">
  // One letter-size page about the chosen hexagon.
  import logo from '../assets/wfrc-white.png';
  import { HEX_AREA, ringOpacity } from '../lib/blend';
  import { SIZE_NAME } from '../lib/data';
  import { showDraft } from '../lib/release';
  import { piecesOf } from '../lib/pieces';
  import { printed } from '../lib/print.svelte';
  import { placeName, rankAmongHomes } from '../lib/ranking.svelte';
  import { app } from '../lib/state.svelte';
  import { MEASURES, NO_DATA, RAMP } from '../lib/variables';
  import { TILES } from './icons';
  import Rings from './Rings.svelte';

  /** For the two measures that are not made of pieces. */
  const ABOUT: Record<string, string> = {
    streets: 'Four-way crossings earn 1 point, three-way crossings half',
    transit: 'Straight line to frequent transit or commuter rail',
  };
  const i = $derived(app.panel === 'hexagon' && printed.hexagon === app.hexagon ? app.hexagonIndex : -1);
  const v = $derived(app.variable);
  const place = $derived(i >= 0 ? placeName(i) : '');
  const count = $derived((name: string) => Math.round(app.blender.data.columns.get(name)![i] || 0).toLocaleString('en-US'));
  const rows = $derived(
    i < 0 ? [] : MEASURES.map((m) => {
      const values = m.compute(app.blender, app.current);
      const value = values[i];
      const known = !Number.isNaN(value);
      return {
        m, known, value: known ? m.format(value) : 'No data',
        rank: known ? Math.floor(rankAmongHomes(m, values, value) * 100) : 0,
        detail: ABOUT[m.id] ?? (known ? piecesOf(m, app.blender, app.current).map((p, k) => `${k ? p.name.toLowerCase() : p.name} ${p.text(i)}`).join(', ').replace(/^Jobs for each household No homes.*/, 'Jobs, but no homes, in and around it') : 'Nothing to measure here'),
        Icon: TILES.find((t) => t.id === m.id)!.icon,
      };
    }),
  );
  const colors = $derived(v.reversed ? RAMP.toReversed() : RAMP);
  const percents = $derived(app.current.map((w) => `${+(w * 100).toFixed(1)}%`));
  const homes = $derived(app.blender.data.columns.get('residential_units')!.reduce((n, h) => n + (h > 0 ? 1 : 0), 0));
  const fades = $derived(ringOpacity(app.current));
  const list = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
  const site = `${location.host}${location.pathname}`.replace(/\/$/, '');
  const today = new Date().toLocaleDateString('en-US', { dateStyle: 'long' });
</script>

<div class="print-only sheet">
  {#if i >= 0}
    <header>
      <img src={logo} alt="Wasatch Front Regional Council" width="58" height="28" />
      <span class="app">Urban Form Explorer</span>
      {#if showDraft}<span class="draft">Draft</span>{/if}
      <span class="date">{today}</span>
    </header>
    <section class="title">
      <div>
        <h1>{app.hexagonLabel ?? place}</h1>
        <p class="muted">{app.hexagonLabel ? `${place}. ` : ''}{SIZE_NAME[app.level]} hexagon {app.hexagon}, {HEX_AREA[app.level].toFixed(2)} square miles</p>
      </div>
      <dl>
        <div><dd>{count('hhpop')}</dd><dt>Residents</dt></div>
        <div><dd>{count('households')}</dd><dt>Households</dt></div>
        <div><dd>{count('total_jobs')}</dd><dt>Jobs</dt></div>
      </dl>
    </section>
    {#if printed.map}<div class="map"><img src={printed.map} alt="Map of {v.name.toLowerCase()} around this hexagon" /></div>{/if}
    {#if printed.map}
      <section class="key">
        <div class="grow">
          <p><strong>{v.name}</strong>, {v.unit}</p>
          <p class="muted">{v.blended && app.current.length > 1 ? 'Fainter hexagons count less' : 'The blue outline marks this hexagon'}</p>
        </div>
        {#if printed.gaps}<div class="none"><span style:background={NO_DATA}></span>No data</div>{/if}
        <div class="ramp">
          {#each colors as c, k (c)}<span><i style:background={c}></i>{#if k < 6}<b>{v.format(app.scale.breaks[k])}</b>{/if}</span>{/each}
        </div>
      </section>
    {/if}
    <table>
      <thead><tr><th colspan="2">Seven measures</th><th class="num">Value</th><th class="rank" colspan="2">Among the region’s hexagons with homes</th></tr></thead>
      <tbody>
        {#each rows as { m, known, value, rank, detail, Icon } (m.id)}
          <tr>
            <td class="icon"><Icon size={18} aria-hidden="true" /></td>
            <td><strong>{m.name}</strong><span class="muted">{detail}</span></td>
            <td class="num"><strong>{value}</strong>{#if known}<span class="muted">{m.unit}</span>{/if}</td>
            <td class="track">{#if known}<span><i style:left="{rank}%"></i></span>{/if}</td>
            <td class="words">{known ? `${m.better} ${rank}%` : ''}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    <section class="notes">
      <Rings {fades} size={64} />
      <div>
        <h2>{app.custom ? 'Custom smoothing weights' : 'Default smoothing weights'}</h2>
        <p>{percents[0]} for this hexagon{percents.length > 1 ? `, then ${list(percents.slice(1))} for ${percents.length === 2 ? 'the ring around it' : 'each ring outward'}` : ''}. Transit access uses this hexagon only.</p>
      </div>
      <div>
        <h2>About these numbers</h2>
        <p>Estimates for 2025, mostly modeled. They describe a place and do not grade it. Ranks compare {homes.toLocaleString('en-US')} hexagons.</p>
      </div>
    </section>
    <footer>
      <span>See it live at <a href={location.href}>{site}</a>. Search for {app.hexagon}.</span>
      <span>Map from UGRC{app.overlays.lines || app.overlays.stops ? ', transit from UTA' : ''}</span>
    </footer>
  {:else}
    <p class="empty">Pick a hexagon on the map, then choose One-page PDF.</p>
  {/if}
</div>

<style>
  /* Paper is always light, whatever the theme on screen */
  .sheet {
    --text: #14232e; --text-2: #44535c; --muted: #56656e; --line: #dbe2e1; --line-strong: #b9c6c4; --accent: #1e5b8a; --teal: #17707a;
    color-scheme: light; color: var(--text); font-size: 11.5px; line-height: 1.35;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  @media print {
    /* A hair under the page, so rounding never starts a second one */
    .sheet { display: flex; flex-direction: column; width: 8.5in; height: 10.98in; overflow: hidden; padding: 0 0.5in 0.36in; }
  }
  .muted { color: var(--muted); }
  header { flex: none; display: flex; align-items: center; height: 58px; margin: 0 -0.5in; padding: 0 0.5in; background: #10313f; color: #fff; }
  .app { margin-left: 14px; padding: 3px 0 2px 14px; border-left: 1px solid #46616c; font-size: 16px; font-weight: 800; }
  .draft { margin-left: 11px; padding: 4px 8px; border-radius: 99px; background: #febc46; color: #1a1a1a; font-size: 11px; font-weight: 600; line-height: 1; }
  .date { margin-left: auto; color: #c9d6db; }
  .title { flex: none; display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; padding: 18px 0 14px; }
  h1 { font-size: 27px; }
  .title p { margin-top: 4px; }
  dl { display: flex; gap: 26px; margin: 0; text-align: right; }
  dd { margin: 0; font-size: 20px; font-weight: 800; line-height: 1.1; }
  dt { margin-top: 3px; color: var(--muted); }
  /* The map takes whatever height the words leave */
  .map { flex: 1 1 0; min-height: 0; border-radius: 10px; overflow: hidden; border: 1px solid var(--line-strong); }
  .map img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .key { flex: none; display: flex; align-items: flex-start; gap: 18px; padding: 9px 0 14px; }
  .ramp { display: grid; grid-template-columns: repeat(7, 46px); gap: 1px; }
  .ramp span { position: relative; height: 26px; }
  .ramp i { display: block; height: 10px; box-shadow: inset 0 0 0 0.5px rgb(20 35 46 / 0.2); }
  .ramp span:first-child i { border-radius: 3px 0 0 3px; }
  .ramp span:last-child i { border-radius: 0 3px 3px 0; }
  .ramp b { position: absolute; top: 13px; right: 0; transform: translateX(50%); font-size: 10px; font-weight: 400; color: var(--text-2); }
  .none { display: flex; align-items: center; gap: 5px; height: 10px; font-size: 10px; color: var(--text-2); }
  .none span { width: 14px; height: 10px; border-radius: 2px; box-shadow: inset 0 0 0 0.5px rgb(20 35 46 / 0.2); }
  table { flex: none; width: 100%; border-collapse: collapse; }
  th { padding: 0 0 5px; border-bottom: 1.5px solid var(--text); text-align: left; font-weight: 700; }
  td { padding: 6.5px 0; border-bottom: 1px solid var(--line); vertical-align: middle; }
  td strong { display: block; font-size: 13px; line-height: 1.25; }
  td .muted { display: block; font-size: 10.5px; text-wrap: pretty; }
  .icon { width: 30px; color: var(--teal); }
  .icon :global(svg) { display: block; }
  .num { width: 88px; text-align: right; }
  th.rank { padding-left: 28px; }
  .track { width: 140px; padding-left: 28px; padding-right: 12px; }
  .track span { position: relative; display: block; height: 11px; margin: 0 5.5px; }
  .track span::before { content: ''; position: absolute; inset: 4.5px -5.5px; border-radius: 1px; background: var(--line-strong); }
  .track span::after { content: ''; position: absolute; left: 50%; top: 1px; width: 1px; height: 9px; background: var(--muted); }
  .track i { position: absolute; z-index: 1; top: 0; width: 11px; height: 11px; margin-left: -5.5px; border-radius: 50%; background: var(--accent); }
  .words { width: 148px; }
  .notes { flex: none; display: grid; grid-template-columns: 64px 1fr 1fr; align-items: center; gap: 18px; padding: 14px 0 12px; }
  h2 { font-size: 12.5px; margin-bottom: 2px; }
  footer { flex: none; display: flex; justify-content: space-between; gap: 20px; padding-top: 9px; border-top: 1px solid var(--line-strong); font-size: 10.5px; color: var(--text-2); }
  footer a { color: var(--accent); font-weight: 600; text-decoration: none; }
  .empty { padding: 0.5in 0; }
</style>
