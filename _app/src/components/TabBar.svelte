<script lang="ts">
  import { BookOpen, Download, ListFilter, Map } from '@lucide/svelte';
  import { app, type Page } from '../lib/state.svelte';

  const tabs = [
    { name: 'Explore', icon: Map, page: 'map' as Page, find: false },
    { name: 'Find', icon: ListFilter, page: 'map' as Page, find: true },
    { name: 'Methods', icon: BookOpen, page: 'methods' as Page, find: false },
    { name: 'Download', icon: Download, page: 'download' as Page, find: false },
  ];
  const isOn = (t: (typeof tabs)[number]) => app.page === t.page && (t.page !== 'map' || t.find === (app.panel === 'find'));
  function go(t: (typeof tabs)[number]) {
    app.page = t.page;
    if (t.page === 'map') app.panel = t.find ? 'find' : 'explore';
  }
</script>

<nav aria-label="Main">
  {#each tabs as t (t.name)}
    <button aria-current={isOn(t) ? 'page' : undefined} onclick={() => go(t)}><t.icon size={20} />{t.name}</button>
  {/each}
</nav>

<style>
  nav { display: none; }
  @media (max-width: 760px) {
    nav { flex: none; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 4px 6px calc(4px + env(safe-area-inset-bottom)); background: var(--frame); position: relative; z-index: 3; }
    button { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-height: 54px; border: 0; border-radius: 12px; background: none; color: var(--frame-text); font-size: 12px; font-weight: 600; }
    button[aria-current] { background: var(--frame-on); color: #fff; }
  }
</style>
