<script lang="ts">
  import { Download } from '@lucide/svelte';
  import { buildColumns, FORMATS, makeFile, save, type FormatId } from '../lib/export';
  import { app } from '../lib/state.svelte';

  let { label, name, rows, disabled = false }: { label: string; name: string; rows: () => number[]; disabled?: boolean } = $props();
  let open = $state(false);
  let busy = $state('');
  let error = $state('');
  let box = $state<HTMLElement>();

  async function run(format: FormatId) {
    open = false;
    error = '';
    busy = 'Preparing';
    // Let the button repaint before the heavy work starts
    await new Promise((r) => setTimeout(r, 30));
    try {
      const columns = buildColumns(app.blender, rows(), app.current);
      save(await makeFile(format, name, columns, (step) => (busy = step === 'loading' ? 'Getting the file writer' : 'Writing the file')));
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    busy = '';
  }
</script>

<svelte:window onpointerdown={(e) => { if (open && !box?.contains(e.target as Node)) open = false; }} onkeydown={(e) => { if (e.key === 'Escape') open = false; }} />

<div class="export" bind:this={box}>
  <button class="btn" disabled={disabled || !!busy} aria-expanded={open} onclick={() => (open = !open)}><Download size={18} /><span aria-live="polite">{busy || label}</span></button>
  {#if open}
    <div class="menu">
      {#each FORMATS as f (f.id)}<button onclick={() => run(f.id)}><strong>{f.name}</strong><span class="small muted">{f.ending}</span></button>{/each}
      <p class="small muted">The first three load a file writer the first time, up to 20 MB.</p>
    </div>
  {/if}
  {#if error}<p class="small" role="alert">{error}</p>{/if}
</div>

<style>
  .export { position: relative; }
  .menu { position: absolute; z-index: 10; bottom: calc(100% + 6px); left: 0; width: 250px; background: var(--sheet); border-radius: 14px; box-shadow: var(--shadow); border: 1px solid var(--line); padding: 6px; }
  .menu button { display: flex; justify-content: space-between; align-items: baseline; width: 100%; min-height: 36px; padding: 6px 10px; border: 0; border-radius: 7px; background: none; text-align: left; }
  .menu button:hover, .menu button:focus-visible { background: var(--field); }
  .menu p { padding: 6px 10px 4px; border-top: 1px solid var(--line); margin-top: 4px; }
</style>
