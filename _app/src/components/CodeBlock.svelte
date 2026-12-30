<script lang="ts">
  import { Check, Copy } from '@lucide/svelte';
  let { code }: { code: string } = $props();
  let copied = $state(false);
  async function copy() {
    await navigator.clipboard.writeText(code).then(() => (copied = true), () => {});
    setTimeout(() => (copied = false), 2000);
  }
</script>

<div class="code">
  <pre class={{ single: !code.includes('\n') }}><code>{code}</code></pre>
  <button onclick={copy} aria-label={copied ? 'Copied' : 'Copy this code'} title="Copy">{#if copied}<Check size={16} />{:else}<Copy size={16} />{/if}</button>
</div>

<style>
  .code { position: relative; align-self: start; min-width: 0; background: #10313f; color: #eaf1f3; border-radius: 14px; }
  pre { margin: 0; padding: 13px 48px 13px 18px; overflow-x: auto; font: 400 13.5px/1.6 var(--mono); font-variant-ligatures: none; }
  /* One line scrolls beside the button, never under it */
  pre.single { margin-right: 48px; padding-right: 0; }
  code { font: inherit; }
  button { position: absolute; top: 8px; right: 8px; display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 6px; background: #18414f; color: inherit; }
  button:hover { background: #215061; }
</style>
