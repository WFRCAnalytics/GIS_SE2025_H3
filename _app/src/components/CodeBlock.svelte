<script lang="ts">
  import { Check, Copy } from '@lucide/svelte';
  import { highlight, type CodeLanguage } from '../lib/highlight';
  let { code, language }: { code: string; language: CodeLanguage } = $props();
  let copied = $state(false);
  async function copy() {
    await navigator.clipboard.writeText(code).then(() => (copied = true), () => {});
    setTimeout(() => (copied = false), 2000);
  }
</script>

<div class="code">
  <pre class={{ single: !code.includes('\n') }}><code>{@html highlight(code, language)}</code></pre>
  <button onclick={copy} aria-label={copied ? 'Copied' : 'Copy this code'} title="Copy">{#if copied}<Check size={16} />{:else}<Copy size={16} />{/if}</button>
</div>

<style>
  /* The side padding keeps the scrollbar clear of the rounded corners */
  .code { position: relative; align-self: start; min-width: 0; padding: 0 10px 5px; background: #10313f; color: #eaf1f3; border-radius: 14px; --scroll: #5d7d8a; }
  pre { margin: 0; padding: 13px 38px 8px 8px; overflow-x: auto; font: 400 13.5px/1.6 var(--mono); font-variant-ligatures: none; }
  /* One line scrolls beside the button, never under it */
  pre.single { margin-right: 38px; padding-right: 0; }
  code { font: inherit; }
  code :global(.hljs-comment) { color: #93abb5; font-style: italic; }
  code :global(:is(.hljs-keyword, .hljs-operator, .hljs-meta)) { color: #ff9fb2; }
  code :global(:is(.hljs-title, .hljs-built_in)) { color: #86c5ff; }
  code :global(:is(.hljs-string, .hljs-regexp)) { color: #b5e08f; }
  code :global(:is(.hljs-number, .hljs-literal, .hljs-constant)) { color: #ffc978; }
  code :global(:is(.hljs-type, .hljs-variable)) { color: #6fdccb; }
  code :global(.hljs-attr) { color: #d3bdff; }
  code :global(.hljs-subst) { color: inherit; }
  button { position: absolute; top: 8px; right: 8px; display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 6px; background: #18414f; color: inherit; }
  button:hover { background: #215061; }
</style>
