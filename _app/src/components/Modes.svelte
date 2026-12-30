<script lang="ts">
  import { ListFilter, Map } from '@lucide/svelte';
  import { app } from '../lib/state.svelte';
</script>

<div class="seg modes" role="group" aria-label="Map mode">
  <button aria-pressed={app.panel !== 'find'} onclick={() => (app.panel = 'explore')}><Map size={18} />Explore</button>
  <button aria-pressed={app.panel === 'find'} onclick={() => (app.panel = 'find')}><ListFilter size={18} />Find places</button>
</div>

<style>
  .modes button { flex: 1 1 0; min-height: 38px; font-size: 15px; }
  @media (max-width: 760px) { .modes { display: none; } }
</style>
