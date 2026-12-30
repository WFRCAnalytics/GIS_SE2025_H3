<script lang="ts">
  import { tick } from 'svelte';
  import { cellToLatLng, latLngToCell } from 'h3-js';
  import { Hexagon, MapPin, Search, X } from '@lucide/svelte';
  import { areaNames, keyFor, locate, ready, searchExact, searchLocal, searchUtah, tellApart, type Found } from '../lib/search';
  import { RESOLUTION } from '../lib/data';
  import { app, levelOf } from '../lib/state.svelte';

  /** How close to go for a place, and for a hexagon found by its id, so that either fits on the map. */
  const PLACE_ZOOM = { l9: 13, l8: 13, l7: 11.5, l6: 10 };
  const HEXAGON_ZOOM = { l9: 13, l8: 10, l7: 8.8, l6: 7.7 };

  let text = $state('');
  let open = $state(false);
  let expanded = $state(false);
  let utah = $state.raw<Found[]>([]);
  /** Enter was pressed before the answer came, so take the first result when it does. */
  let eager = false;
  let timer = 0;
  /** Counts what was asked, so a late answer to an old question is dropped. */
  let turn = 0;
  let message = $state('');
  let input = $state<HTMLInputElement>();
  let box = $state<HTMLElement>();

  const local = $derived(open && app.levels.l9 ? searchLocal(text, app.levels.l9.data) : []);
  const results = $derived([...local, ...utah].slice(0, 8));

  function stop() {
    clearTimeout(timer);
    turn++;
    eager = false;
  }

  function oninput() {
    stop();
    open = true;
    message = '';
    const query = text.trim();
    const places = app.levels.l9 ? areaNames(app.levels.l9.data) : [];
    const now = ready(query, places);
    utah = now.found;
    if (now.done && now.found.length) return settle();
    if (!keyFor(query) || local.some((r) => r.kind === 'hexagon')) {
      if (/^\d+( \w?)?$/.test(query)) message = 'Add the street name';
      return;
    }
    message = 'Searching';
    void find(query, places);
  }

  async function find(query: string, places: string[]) {
    const mine = turn;
    try {
      utah = await searchUtah(query, places).then((found) => (mine === turn ? found : utah));
      if (mine !== turn) return;
      if (!utah.length) {
        // Wait for a pause in the typing before asking about a whole address
        await new Promise((done) => (timer = window.setTimeout(done, 350)));
        const exact = await searchExact(query, places);
        if (mine !== turn) return;
        utah = exact;
      }
      message = results.length ? '' : 'Nothing found. Try a street and city, such as 350 N State St, Salt Lake City.';
      if (eager && results.length) return void take();
      settle();
    } catch (e) {
      if (mine === turn) fail(e);
    }
  }

  /** Once the typing pauses, splits places that share a name so each can be chosen. */
  function settle() {
    const mine = turn;
    if (!utah.some((r) => (r.keys?.length ?? 0) > 1)) return;
    timer = window.setTimeout(async () => {
      const split = await Promise.all(utah.map((r) => (r.keys && r.keys.length > 1 ? tellApart(r) : [r]))).catch(() => null);
      if (split && mine === turn) utah = split.flat();
    }, 250);
  }

  function fail(e: unknown) {
    stop();
    message = e instanceof TypeError ? 'Address search needs an internet connection. City and county names still work.' : (e as Error).message;
  }

  /** Enter takes the first result, unless another has the same name. Then the visitor picks. */
  async function take() {
    if (results[0].kind === 'area' || results[1]?.name !== results[0].name) return choose(results[0]);
    await tick();
    box?.querySelector<HTMLElement>('li button')?.focus();
  }

  async function choose(r: Found) {
    stop();
    if (r.kind === 'area') {
      close();
      app.page = 'map';
      return app.goToPlace(r.name);
    }
    let center: [number, number] | null;
    if (r.kind === 'hexagon') center = cellToLatLng(r.name).reverse() as [number, number];
    else {
      message = `Finding ${r.name}`;
      const mine = turn;
      try {
        if (r.keys && r.keys.length > 1) {
          const split = await tellApart(r);
          if (mine !== turn) return;
          if (split.length > 1) {
            utah = split;
            message = '';
            return;
          }
          r = split[0] ?? r;
        }
        center = await locate(r);
      } catch (e) {
        if (mine === turn) fail(e);
        return;
      }
      // Typing again, or closing the search, calls this off
      if (mine !== turn) return;
      if (!center) {
        message = `${r.name} is outside the area this map covers.`;
        return;
      }
    }
    close();
    app.page = 'map';
    if (r.kind === 'zip') {
      app.flyTo = { center, zoom: 12 };
      return;
    }
    const level = r.kind === 'hexagon' ? levelOf(r.name) : app.size !== 'auto' ? app.size : (app.hold ?? 'l9');
    app.flyTo = { center, zoom: (r.kind === 'hexagon' ? HEXAGON_ZOOM : PLACE_ZOOM)[level] };
    const id = r.kind === 'hexagon' ? r.name : latLngToCell(center[1], center[0], RESOLUTION[level]);
    if (app.has(id)) app.openHexagon(id, r.kind === 'hexagon' ? null : r.name);
  }

  function close() {
    stop();
    open = false;
    expanded = false;
    utah = [];
    message = '';
    text = '';
    input?.blur();
  }

  function onsubmit(e: SubmitEvent) {
    e.preventDefault();
    // A city, county or hexagon is certain already. An address waits for UGRC's answer.
    if (results.length && (message !== 'Searching' || !/\d/.test(text))) void take();
    else eager = message === 'Searching';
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
      onfocus={() => (open = true)} {oninput} />
    {#if text || expanded}<button type="button" aria-label="Clear search" onclick={close}><X size={18} /></button>{/if}
  </form>
  {#if open && text.trim()}
    <div class="results">
      <ul>
        {#each results as r (r.kind + r.name + r.detail)}
          <li><button onclick={() => choose(r)}>{#if r.kind === 'hexagon'}<Hexagon size={18} />{:else}<MapPin size={18} />{/if}<span><strong>{r.name}</strong><span class="muted small">{r.detail}</span></span></button></li>
        {/each}
      </ul>
      <p class="muted small" role="status">{message || (utah.length ? 'Addresses and places from UGRC' : '')}</p>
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
