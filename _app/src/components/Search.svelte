<script lang="ts">
  import { latLngToCell } from 'h3-js';
  import { Hexagon, MapPin, Search, X } from '@lucide/svelte';
  import { searchAddress, searchLocal, type Found } from '../lib/search';
  import { app } from '../lib/state.svelte';

  let text = $state('');
  let open = $state(false);
  let expanded = $state(false);
  let remote = $state.raw<Found[] | null>(null);
  let message = $state('');
  let input = $state<HTMLInputElement>();
  let box = $state<HTMLElement>();

  const local = $derived(open && app.levels.l9 ? searchLocal(text, app.levels.l9.data) : []);
  const results = $derived(remote ?? local);
  const canAsk = $derived(text.trim().length > 2 && remote === null && !local.some((r) => r.hexagon));

  async function findAddress() {
    message = 'Searching';
    try {
      remote = await searchAddress(text);
      message = remote.length ? '' : 'Nothing found in this region. Try a street and city, such as 100 S Main St, Salt Lake City.';
    } catch (e) {
      remote = [];
      message = e instanceof TypeError ? 'Address search needs an internet connection. City names still work.' : (e as Error).message;
    }
  }

  function choose(r: Found) {
    close();
    app.page = 'map';
    if (!r.open) return app.goToPlace(r.name);
    app.flyTo = { center: r.center, zoom: r.zoom };
    const [lng, lat] = r.center;
    const id = r.hexagon ?? latLngToCell(lat, lng, app.size === 'large' ? 8 : 9);
    if (app.levels.l9?.data.index.has(id) || app.levels.l8?.data.index.has(id)) app.openHexagon(id, r.hexagon ? null : r.name);
  }

  function close() {
    open = false;
    expanded = false;
    remote = null;
    message = '';
    text = '';
    input?.blur();
  }

  function onsubmit(e: SubmitEvent) {
    e.preventDefault();
    if (results.length && (remote || !/\d/.test(text) || results[0].hexagon)) choose(results[0]);
    else if (canAsk) void findAddress();
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') return close();
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = [...(box?.querySelectorAll<HTMLElement>('input, li button') ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    rows[Math.min(rows.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
    e.preventDefault();
  }
</script>

<svelte:window onpointerdown={(e) => { if (open && !box?.contains(e.target as Node)) close(); }} />

<button class="opener" aria-label="Search" onclick={() => { expanded = true; setTimeout(() => input?.focus()); }}><Search size={20} /></button>
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class={['search', { expanded }]} bind:this={box} {onkeydown}>
  <form role="search" {onsubmit}>
    <Search size={19} />
    <label class="hidden-label" for="search">Search an address, city or hexagon</label>
    <input id="search" bind:this={input} bind:value={text} autocomplete="off" placeholder="Search an address, city or hexagon"
      onfocus={() => (open = true)} oninput={() => { open = true; remote = null; message = ''; }} />
    {#if text || expanded}<button type="button" aria-label="Clear search" onclick={close}><X size={18} /></button>{/if}
  </form>
  {#if open && text.trim()}
    <div class="results">
      <ul>
        {#each results as r (r.name + r.center)}
          <li><button onclick={() => choose(r)}>{#if r.hexagon}<Hexagon size={18} />{:else}<MapPin size={18} />{/if}<span><strong>{r.name}</strong><span class="muted small">{r.detail}</span></span></button></li>
        {/each}
        {#if canAsk}
          <li><button onclick={findAddress}><Search size={18} /><span><strong>Search addresses for “{text.trim()}”</strong><span class="muted small">Uses OpenStreetMap</span></span></button></li>
        {/if}
      </ul>
      <p class="muted small" role="status">{message}</p>
    </div>
  {/if}
</div>

<style>
  .opener { display: none; }
  .search { position: relative; flex: 1 1 0; max-width: 500px; margin: 0 auto; }
  form { display: flex; align-items: center; gap: 10px; height: 40px; background: var(--frame-field); border-radius: 10px; padding: 0 6px 0 14px; color: var(--frame-text); }
  form:focus-within { outline: 2px solid #fff; }
  input { flex: 1; min-width: 0; height: 100%; border: 0; background: none; color: #fff; outline: 0; }
  input::placeholder { color: var(--frame-text); opacity: 1; }
  form button { display: grid; place-items: center; width: 32px; height: 32px; border: 0; background: none; color: inherit; }
  .results { position: absolute; z-index: 30; top: 46px; left: 0; right: 0; background: var(--sheet); color: var(--text); border-radius: 14px; box-shadow: var(--shadow); padding: 6px; --accent: var(--text-2); }
  ul { list-style: none; margin: 0; padding: 0; }
  li button { display: flex; align-items: center; gap: 12px; width: 100%; border: 0; border-radius: 8px; background: none; padding: 8px 10px; text-align: left; }
  li button:hover, li button:focus-visible { background: var(--field); }
  li span { display: flex; flex-direction: column; line-height: 1.3; }
  .results p:not(:empty) { padding: 8px 10px; }
  @media (max-width: 760px) {
    .opener { display: grid; place-items: center; width: 44px; height: 44px; margin-left: auto; border: 0; background: none; color: #fff; }
    .search { display: none; }
    .search.expanded { display: block; position: absolute; z-index: 30; top: 8px; left: 8px; right: 8px; max-width: none; }
  }
</style>
