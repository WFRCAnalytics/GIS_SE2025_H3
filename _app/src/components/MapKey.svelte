<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { CHANGE } from '../lib/variables';
  import Rings from './Rings.svelte';

  let { fades }: { fades: number[]; defaults: readonly number[] } = $props();

  const name = (k: number) => (k === 0 ? 'This hexagon' : k === 1 ? '6 next door' : `Ring ${k}, ${6 * k} hexagons`);
  const step = $derived((app.scale.hi - app.scale.lo) / app.scale.bins);
  const f = $derived((v: number) => app.variable.format(v));
</script>

{#if app.panel === 'hexagon' && app.hexagon && app.variable.blended}
  <aside class="rings">
    <Rings {fades} size={104} />
    <div class="grow">
      <h2>{app.current.length > 1 ? 'Fainter hexagons count less' : 'Neighbors do not count here'}</h2>
      <table>
        <tbody>
          {#each app.current as w, k (k)}
            <tr><th><span class="swatch" style:background="var(--teal)" style:opacity={fades[k]}></span>{name(k)}</th><td>{Math.round(w * 100)}%</td></tr>
          {/each}
        </tbody>
      </table>
      <button class="link-btn small" onclick={() => app.adjust()}>Change these weights</button>
    </div>
  </aside>
{:else if app.panel === 'changed'}
  <aside class="change">
    <h2>Change from default</h2>
    <ul>
      <li><span class="swatch" style:background={CHANGE[4]}></span>Up over {f(2 * step)}</li>
      <li><span class="swatch" style:background={CHANGE[3]}></span>Up {f(step / 2)} to {f(2 * step)}</li>
      <li><span class="swatch" style:background={CHANGE[2]}></span>About the same</li>
      <li><span class="swatch" style:background={CHANGE[1]}></span>Down {f(step / 2)} to {f(2 * step)}</li>
      <li><span class="swatch" style:background={CHANGE[0]}></span>Down over {f(2 * step)}</li>
    </ul>
  </aside>
{/if}

<style>
  aside { position: absolute; left: 10px; bottom: 42px; z-index: 4; background: var(--sheet); border-radius: 14px; box-shadow: var(--shadow); padding: 14px 18px; }
  .rings { display: flex; align-items: center; gap: 20px; width: 410px; max-width: calc(100% - 32px); }
  h2 { font-size: 16px; margin-bottom: 6px; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; line-height: 1.6; }
  th { text-align: left; font-weight: 400; }
  td { text-align: right; font-weight: 700; }
  ul { list-style: none; margin: 0; padding: 0; font-size: 14px; line-height: 1.7; }
  @media (max-width: 760px) {
    .rings { display: none; }
    .change { bottom: 62px; padding: 8px 12px; }
    .change ul { font-size: 12.5px; line-height: 1.45; }
    .change h2 { font-size: 13.5px; margin-bottom: 2px; }
  }
</style>
