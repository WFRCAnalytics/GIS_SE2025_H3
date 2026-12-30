<script lang="ts">
  import type { Source } from './sources';
  let { sources, menu }: { sources: Source[]; menu?: Record<string, string> } = $props();
</script>

<ul>
  {#each sources as s (s.name)}
    <li>
      <div><h3>{s.name}</h3><p class="small muted">{s.owner}</p></div>
      <div>
        <a class="url" href={s.url} target="_blank" rel="noopener">{s.url}</a>
        {#if s.uses}<p class="small"><strong>Uses</strong> {s.uses}</p>{/if}
        {#if s.filter}<p class="small"><strong>Filter</strong> <code>{s.filter}</code></p>{/if}
        {#if s.note}<p class="small muted">{s.note}</p>{/if}
        {#if menu && s.topics}<p class="small"><strong>Used for</strong> {#each s.topics as t, i (t)}{i ? ', ' : ''}<a href="#methods/{t}">{menu[t]}</a>{/each}</p>{/if}
      </div>
    </li>
  {/each}
</ul>

<style>
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: 6px 24px; border-top: 1px solid var(--line); padding: 12px 0; }
  h3 { font-size: 15.5px; margin: 0; }
  p { margin: 3px 0 0; }
  .url, code { font-family: var(--mono); font-size: 13px; overflow-wrap: anywhere; }
  a { color: var(--accent); text-underline-offset: 3px; }
  @media (max-width: 760px) { li { grid-template-columns: minmax(0, 1fr); } }
</style>
