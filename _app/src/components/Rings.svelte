<script lang="ts">
  // A small drawing of a hexagon and the rings around it
  let { fades, size = 110 }: { fades: number[]; size?: number } = $props();
  const cells = $derived.by(() => {
    const K = fades.length - 1;
    const out: { points: string; ring: number }[] = [];
    for (let i = -K; i <= K; i++) {
      for (let j = -K; j <= K; j++) {
        const ring = Math.max(Math.abs(i), Math.abs(j), Math.abs(i - j));
        if (ring > K) continue;
        const x = (i - j / 2) * Math.sqrt(3);
        const y = j * 1.5;
        const points = Array.from({ length: 6 }, (_, k) => {
          const a = (Math.PI / 3) * k + Math.PI / 6;
          return `${(x + 0.95 * Math.cos(a)).toFixed(2)},${(y + 0.95 * Math.sin(a)).toFixed(2)}`;
        }).join(' ');
        out.push({ points, ring });
      }
    }
    return out;
  });
  const r = $derived((fades.length - 1) * Math.sqrt(3) + 1.1);
</script>

<svg width={size} height={size} viewBox="{-r} {-r} {2 * r} {2 * r}" aria-hidden="true">
  {#each cells as c (c.points)}<polygon points={c.points} fill="var(--teal)" opacity={fades[c.ring]} />{/each}
</svg>
