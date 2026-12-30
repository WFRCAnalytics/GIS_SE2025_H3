<script lang="ts">
  // One small drawing per measure, for the opening page
  let { id }: { id: string } = $props();
  const hexagon = 'M0-26 22.500-13V13L0 26-22.500 13V-13z';
</script>

<svg width="168" height="62" viewBox="0 0 168 62" aria-hidden="true">
  {#if id === 'density'}
    <path d={hexagon} transform="translate(30 31)" class="line" />
    {#each [[22, 20], [34, 17], [24, 33], [38, 30], [30, 43]] as [x, y] (x)}<rect {x} {y} width="6" height="6" class="a" />{/each}
    {#each [[19, 29], [33, 26], [42, 40], [24, 46]] as [x, y] (x)}<circle cx={x} cy={y} r="3" class="b" />{/each}
    <rect x="72" y="18" width="9" height="9" class="a" /><text x="88" y="27">Homes</text>
    <circle cx="76.500" cy="42" r="4.500" class="b" /><text x="88" y="46">Jobs</text>
  {:else if id === 'mix'}
    <rect x="0" y="10" width="68" height="17" class="a" /><rect x="68" y="10" width="68" height="17" class="b" /><text x="142" y="23">1</text>
    <rect x="0" y="36" width="124" height="17" class="a" /><rect x="124" y="36" width="12" height="17" class="b" /><text x="142" y="49">0.1</text>
  {:else if id === 'streets'}
    <path d="M4 28H54M29 6V50" class="road" /><text x="42" y="18">1 point</text>
    <path d="M92 28H142M117 28V50" class="road" /><text x="106" y="18">Half</text>
  {:else if id === 'destinations'}
    <rect x="0" y="14" width="96" height="20" class="a" /><rect x="96" y="14" width="64" height="20" class="b" />
    <text x="0" y="52">Centers 60%</text><text x="96" y="52">Services 40%</text>
  {:else if id === 'transit'}
    <path d={hexagon} transform="translate(26 30) scale(.8)" class="line" /><circle cx="26" cy="30" r="3" />
    <path d="M30 30H132" class="dash" /><circle cx="140" cy="30" r="8" class="a" /><text x="70" y="22">miles</text><text x="126" y="56">Stop</text>
  {:else if id === 'income'}
    <path d="M0 6H72L44 56H0z" class="b" /><path d="M75 6H150V56H47z" class="a" /><path d={hexagon} transform="translate(62 30) scale(.62)" class="glass" />
  {:else if id === 'income_mix'}
    <rect x="0" y="8" width="46" height="28" fill="#d8e3a0" /><rect x="54" y="8" width="46" height="28" fill="#67b586" /><rect x="108" y="8" width="46" height="28" class="a" />
    <text x="0" y="52">Lower</text><text x="54" y="52">Middle</text><text x="108" y="52">Higher</text>
  {:else}
    <rect x="0" y="14" width="78" height="20" class="a" /><rect x="82" y="14" width="78" height="20" class="b" />
    <text x="0" y="52">Apartments</text><text x="82" y="52">Rent under 30%</text>
  {/if}
</svg>

<style>
  svg { overflow: visible; }
  text { font: 600 12.500px var(--sans); fill: var(--text); }
  .a { fill: var(--teal); }
  .b { fill: var(--leaf); }
  circle:not([class]) { fill: var(--text); }
  .line { fill: var(--field); stroke: var(--text); stroke-width: 1.400; }
  .glass { fill: rgb(255 255 255 / 0.85); stroke: #14232e; stroke-width: 2; }
  .road { fill: none; stroke: var(--teal); stroke-width: 8; }
  .dash { stroke: var(--text); stroke-width: 1.800; stroke-dasharray: 4 3; }
</style>
