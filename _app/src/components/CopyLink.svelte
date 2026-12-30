<script lang="ts">
  import { Check, Link } from '@lucide/svelte';
  let { primary = false }: { primary?: boolean } = $props();
  let state = $state<'idle' | 'copied' | 'failed'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href);
      state = 'copied';
    } catch {
      state = 'failed';
    }
    setTimeout(() => (state = 'idle'), 2500);
  }
</script>

<button class={primary ? 'btn' : 'btn2'} onclick={copy}>
  {#if state === 'copied'}<Check size={18} />{:else}<Link size={18} />{/if}
  <span aria-live="polite">{state === 'copied' ? 'Link copied' : state === 'failed' ? 'Copy it from the address bar' : 'Copy link'}</span>
</button>
