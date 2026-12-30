<script lang="ts">
  import { Check, Share2 } from '@lucide/svelte';
  let { primary = false }: { primary?: boolean } = $props();
  let state = $state<'idle' | 'copied' | 'failed'>('idle');
  async function share() {
    // Phones have their own share sheet. Elsewhere a copied link is quicker.
    if (matchMedia('(pointer: coarse)').matches && 'share' in navigator) {
      // Closing the sheet without choosing anything is not a failure
      await navigator.share({ title: document.title, url: location.href }).catch(() => {});
      return;
    }
    try {
      await navigator.clipboard.writeText(location.href);
      state = 'copied';
    } catch {
      state = 'failed';
    }
    setTimeout(() => (state = 'idle'), 2500);
  }
</script>

<button class={primary ? 'btn' : 'btn2'} onclick={share}>
  {#if state === 'copied'}<Check size={18} />{:else}<Share2 size={18} />{/if}
  <span aria-live="polite">{state === 'copied' ? 'Link copied' : state === 'failed' ? 'Copy it from the address bar' : 'Share your view'}</span>
</button>
