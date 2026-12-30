<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from './lib/state.svelte';
  import Changed from './components/Changed.svelte';
  import Download from './components/Download.svelte';
  import Explore from './components/Explore.svelte';
  import FindPlaces from './components/FindPlaces.svelte';
  import Hexagon from './components/Hexagon.svelte';
  import MapView from './components/MapView.svelte';
  import PrintSheet from './components/PrintSheet.svelte';
  import TabBar from './components/TabBar.svelte';
  import TopBar from './components/TopBar.svelte';
  import Weights from './components/Weights.svelte';
  import Methods from './methods/Methods.svelte';

  const panels = { explore: Explore, weights: Weights, changed: Changed, hexagon: Hexagon, find: FindPlaces };
  const Panel = $derived(panels[app.panel]);
  let side = $state<HTMLElement>();

  // Links can use ? as well as #. The address then settles on #.
  app.fromHash(location.hash || (location.search && `#map${location.search}`));
  // Follow the device until someone picks a theme with the button
  let stored: string | null = null;
  try {
    stored = localStorage.getItem('theme');
  } catch {
    // Some browsers block site storage. The map works without it.
  }
  app.dark = stored ? stored === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;

  onMount(() => {
    void app.load();
    const follow = () => {
      if (location.hash === app.toHash()) return;
      app.fromHash(location.hash);
      const { lng, lat, zoom } = app.camera;
      if (app.page !== 'map') return;
      if (app.place) app.goToPlace(app.place);
      else app.flyTo = { center: [lng, lat], zoom };
    };
    addEventListener('hashchange', follow);
    return () => removeEventListener('hashchange', follow);
  });

  let lastPage = app.page;
  let lastTopic = app.topic;
  $effect(() => {
    const hash = app.toHash();
    // Pages get their own step in the browser history; map moves do not
    const newPage = app.page !== lastPage || app.topic !== lastTopic;
    lastPage = app.page;
    lastTopic = app.topic;
    if (location.hash === hash) return;
    history[newPage ? 'pushState' : 'replaceState'](null, '', location.pathname + hash);
  });
  // Some variables use another chart scale for the other hexagon size, where a
  // range picked on the first one would mean something else
  let charted = { id: '', top: 0 };
  $effect(() => {
    if (app.status !== 'ready') return;
    const now = { id: app.variableId, top: app.scale.hi };
    if (now.id === charted.id && now.top !== charted.top) app.range = null;
    charted = now;
  });
  $effect(() => {
    document.documentElement.dataset.theme = app.dark ? 'dark' : 'light';
  });
  $effect(() => {
    void app.panel;
    side?.scrollTo(0, 0);
  });
</script>

<div class="app screen-only">
  <TopBar />
  <main>
    {#if app.status === 'error'}
      <div class="notice">
        <h1>The map data did not load</h1>
        <p class="muted">{app.error} Check your connection, then try again.</p>
        <button class="btn" onclick={() => location.reload()}>Try again</button>
      </div>
    {:else}
      <!-- The map stays in place behind the other pages so it does not reload -->
      <div class={['map-page', { away: app.page !== 'map' }]} inert={app.page !== 'map'}>
        <section class="side" aria-label="Map controls" bind:this={side}>
          {#if app.status === 'ready'}
            <Panel />
          {:else}
            <p class="loading muted" role="status">Loading 48,000 hexagons</p>
          {/if}
        </section>
        <MapView />
      </div>
      {#if app.page === 'methods'}
        <Methods />
      {:else if app.page === 'download'}
        <Download />
      {/if}
    {/if}
  </main>
  <TabBar />
</div>
{#if app.status === 'ready'}<PrintSheet />{/if}

<style>
  .app { height: 100dvh; display: flex; flex-direction: column; overflow: hidden; }
  main { flex: 1; min-height: 0; position: relative; background: var(--sheet); border-radius: 22px 22px 0 0; overflow: hidden; }
  .map-page { position: absolute; inset: 0; display: flex; }
  .away { visibility: hidden; }
  .side { width: 380px; flex: none; overflow-y: auto; border-right: 1px solid var(--line); }
  .loading { padding: 24px 20px; }
  .notice { max-width: 460px; margin: 18vh auto; padding: 0 20px; display: flex; flex-direction: column; align-items: flex-start; gap: 14px; }
  @media (max-width: 760px) {
    .map-page { flex-direction: column-reverse; }
    .side { width: auto; height: 56%; border-right: 0; border-radius: 22px 22px 0 0; margin-top: -22px; background: var(--sheet); position: relative; z-index: 2; box-shadow: 0 -6px 24px rgb(8 25 33 / 0.16); }
  }
</style>
