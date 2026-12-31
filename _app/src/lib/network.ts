// Lays out transit lines side by side, the way the Transit app does:
// https://blog.transitapp.com/how-we-built-the-worlds-prettiest-auto-generated-transit-maps-12d0c6fa502f/
// 1. Pull lines that share a street or track onto one path (corridors).
// 2. Order the lines on each path so that few of them cross.
// 3. Round the corners, and slide each line sideways where others join or leave.
// Everything is in meters, except the sideways slots. Those are in line widths, so the
// map can turn them into pixels at any zoom.

export type XY = [number, number];
/** One line to draw. `snap` is how far it may move, in meters, to share the path of a line before it. */
export interface Strand { key: string; parts: XY[][]; width: number; rail: boolean; group: string; snap?: number }
/** `px` is the line width and `radius` the corner radius in pixels. Loose ends shorter than `tiny` pixels are dropped. */
export interface Settings { snap: number; metersPerPixel: number; px: number; radius: number; gap: number; tiny: number }
/** A stretch of a line, `u` line widths to the right of its path. `routes` are all the lines side by side there. */
export interface Piece { key: string; u: number; line: XY[]; routes: string[] }
/** A stop on its lines: the middle of the bar, and how far apart its outer lines are. */
export interface Placed { at: XY; bearing: number; u: number; span: number; keys: string[] }

const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lerp = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
function foot(p: XY, a: XY, b: XY): { t: number; d: number; at: XY } {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  const at = lerp(a, b, t);
  return { t, d: dist(p, at), at };
}
export function simplify(line: XY[], tol: number): XY[] {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack = [[0, line.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let far = -1, max = tol;
    for (let k = i + 1; k < j; k++) {
      const { d } = foot(line[k], line[i], line[j]);
      if (d > max) (max = d), (far = k);
    }
    if (far > 0) (keep[far] = 1), stack.push([i, far], [far, j]);
  }
  return line.filter((_, i) => keep[i]);
}

class Grid<T> {
  cells = new Map<string, T[]>();
  size: number;
  constructor(size: number) { this.size = size; }
  add(box: [number, number, number, number], item: T) {
    const s = this.size;
    for (let i = Math.floor(box[0] / s); i <= Math.floor(box[2] / s); i++)
      for (let j = Math.floor(box[1] / s); j <= Math.floor(box[3] / s); j++) {
        const k = `${i},${j}`, c = this.cells.get(k);
        if (c) c.push(item); else this.cells.set(k, [item]);
      }
  }
  near(box: [number, number, number, number]): Set<T> {
    const out = new Set<T>(), s = this.size;
    for (let i = Math.floor(box[0] / s); i <= Math.floor(box[2] / s); i++)
      for (let j = Math.floor(box[1] / s); j <= Math.floor(box[3] / s); j++) for (const x of this.cells.get(`${i},${j}`) ?? []) out.add(x);
    return out;
  }
}
const boxOf = (a: XY, b: XY, pad: number): [number, number, number, number] => [Math.min(a[0], b[0]) - pad, Math.min(a[1], b[1]) - pad, Math.max(a[0], b[0]) + pad, Math.max(a[1], b[1]) + pad];

interface Corridor { a: number; b: number; line: XY[]; len: number; strands: string[] }

/** Pull lines that share a street or track onto one path, and note who uses each stretch. */
function corridors(strands: Strand[], { snap, metersPerPixel }: Settings): { list: Corridor[]; at: Map<number, number[]> } {
  const nodes: XY[] = [], rank: number[] = [];
  let turn = 0;
  const points = new Grid<number>(snap * 4), segments = new Grid<[XY, XY]>(snap * 8);
  const nodeAt = (p: XY, snap: number): number => {
    let best = -1, d = snap;
    for (const n of points.near(boxOf(p, p, snap))) { const e = dist(nodes[n], p); if (e < d) (d = e), (best = n); }
    if (best >= 0) return best;
    let at = p; d = snap;
    for (const [a, b] of segments.near(boxOf(p, p, snap))) { const f = foot(p, a, b); if (f.d < d) (d = f.d), (at = f.at); }
    nodes.push(at); rank.push(turn);
    points.add(boxOf(at, at, 0), nodes.length - 1);
    return nodes.length - 1;
  };
  const walks: { key: string; walk: number[]; snap: number; turn: number }[] = [];
  for (const s of strands) {
    turn++;
    const fresh: [XY, XY][] = [];
    for (const part of s.parts) {
      const walk: number[] = [];
      for (const p of simplify(part, Math.max(1, snap * 0.12))) { const n = nodeAt(p, s.snap ?? snap); if (walk.at(-1) !== n) walk.push(n); }
      if (walk.length < 2) continue;
      walks.push({ key: s.key, walk, snap: s.snap ?? snap, turn });
      for (let i = 1; i < walk.length; i++) fresh.push([nodes[walk[i - 1]], nodes[walk[i]]]);
    }
    for (const g of fresh) segments.add(boxOf(g[0], g[1], 0), g);
  }
  // A line that runs along another also passes through its corners
  for (let round = 0; round < 3; round++) {
    const angles: number[][] = nodes.map(() => []);
    for (const { walk } of walks) for (let i = 1; i < walk.length; i++) {
      const a = nodes[walk[i - 1]], b = nodes[walk[i]], t = Math.atan2(b[1] - a[1], b[0] - a[0]);
      angles[walk[i - 1]].push(t); angles[walk[i]].push(t);
    }
    for (const w of walks) {
      const { snap } = w;
      const out = [w.walk[0]];
      for (let i = 1; i < w.walk.length; i++) {
        const a = nodes[w.walk[i - 1]], b = nodes[w.walk[i]], t = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const found: { n: number; t: number }[] = [];
        for (const n of points.near(boxOf(a, b, snap))) {
          if (n === w.walk[i - 1] || n === w.walk[i]) continue;
          const f = foot(nodes[n], a, b);
          if (f.t <= 0 || f.t >= 1 || f.d > snap * 0.75) continue;
          // Lines bend toward the ones laid before them, never the reverse, so rail stays put
          if (f.d > 1 && rank[n] >= w.turn) continue;
          if (f.d > 1 && !angles[n].some((x) => Math.abs(Math.sin(x - t)) < 0.45)) continue;
          found.push({ n, t: f.t });
        }
        found.sort((x, y) => x.t - y.t);
        for (const f of found) if (out.at(-1) !== f.n) out.push(f.n);
        if (out.at(-1) !== w.walk[i]) out.push(w.walk[i]);
      }
      w.walk = out;
    }
  }
  const edges = new Map<string, Set<string>>();
  for (const { key, walk } of walks) for (let i = 1; i < walk.length; i++) {
    const a = Math.min(walk[i - 1], walk[i]), b = Math.max(walk[i - 1], walk[i]);
    if (a === b) continue;
    const k = `${a},${b}`;
    (edges.get(k) ?? edges.set(k, new Set()).get(k)!).add(key);
  }
  const next = new Map<number, { to: number; users: string }[]>();
  for (const [k, set] of edges) {
    const [a, b] = k.split(',').map(Number), users = [...set].sort().join('|');
    for (const [x, y] of [[a, b], [b, a]]) (next.get(x) ?? next.set(x, []).get(x)!).push({ to: y, users });
  }
  const joint = (n: number) => { const e = next.get(n)!; return e.length !== 2 || e[0].users !== e[1].users; };
  const list: Corridor[] = [], done = new Set<string>();
  const follow = (n: number, first: { to: number; users: string }) => {
    const path = [n]; let from = n, e = first;
    for (;;) {
      const k = `${Math.min(from, e.to)},${Math.max(from, e.to)}`;
      if (done.has(k)) return;
      done.add(k); path.push(e.to);
      if (e.to === n || joint(e.to)) break;
      const go = next.get(e.to)!.find((x) => x.to !== from)!; from = e.to; e = go;
    }
    const raw = path.map((p) => nodes[p]);
    const mid = raw.length >> 1;
    const line = path[0] === path.at(-1) && raw.length > 3
      ? [...simplify(raw.slice(0, mid + 1), metersPerPixel * 1.1), ...simplify(raw.slice(mid), metersPerPixel * 1.1).slice(1)]
      : simplify(raw, metersPerPixel * 1.1);
    let len = 0; for (let i = 1; i < line.length; i++) len += dist(line[i - 1], line[i]);
    list.push({ a: n, b: path.at(-1)!, line, len, strands: first.users.split('|') });
  };
  for (const [n, es] of next) if (joint(n)) for (const e of es) follow(n, e);
  for (const [n, es] of next) for (const e of es) follow(n, e);
  const at = new Map<number, number[]>();
  list.forEach((c, i) => { for (const n of new Set([c.a, c.b])) (at.get(n) ?? at.set(n, []).get(n)!).push(i); });
  return { list, at };
}

/** Direction a corridor leaves a joint, looking a little way along it. */
function heading(c: Corridor, end: 0 | 1, reach: number): number {
  const line = end ? [...c.line].reverse() : c.line;
  let left = reach, p = line[0];
  for (let i = 1; i < line.length; i++) {
    const d = dist(line[i - 1], line[i]);
    if (d >= left) { p = lerp(line[i - 1], line[i], left / d); break; }
    left -= d; p = line[i];
  }
  return Math.atan2(p[1] - line[0][1], p[0] - line[0][0]);
}

export function layout(strands: Strand[], set: Settings) {
  const info = new Map(strands.map((s) => [s.key, s]));
  const { list, at } = corridors(strands, set);
  const reach = set.metersPerPixel * 8;
  const head = list.map((c) => [heading(c, 0, reach), heading(c, 1, reach)] as const);

  // Where each line goes next at each joint: the straightest way on
  type End = { c: number; end: 0 | 1 };
  const link = new Map<string, End>();
  const id = (key: string, c: number, end: number) => `${key}/${c}/${end}`;
  for (const [n, cs] of at) {
    const by = new Map<string, End[]>();
    for (const c of cs) for (const end of [0, 1] as const) if ((end ? list[c].b : list[c].a) === n) for (const k of list[c].strands) (by.get(k) ?? by.set(k, []).get(k)!).push({ c, end });
    for (const [k, ends] of by) {
      const pairs: { x: End; y: End; turn: number }[] = [];
      for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
        const d = Math.cos(head[ends[i].c][ends[i].end] - head[ends[j].c][ends[j].end]);
        if (d < 0.6 && ends[i].c !== ends[j].c) pairs.push({ x: ends[i], y: ends[j], turn: d });
      }
      pairs.sort((p, q) => p.turn - q.turn);
      const used = new Set<End>();
      for (const { x, y } of pairs) if (!used.has(x) && !used.has(y)) { used.add(x); used.add(y); link.set(id(k, x.c, x.end), y); link.set(id(k, y.c, y.end), x); }
    }
  }

  // Order of the lines in each corridor, left to right from a to b, with few crossings
  const order: string[][] = list.map(() => []);
  const placed = list.map(() => false);
  const cost = (c: number, o: string[]) => {
    let sum = 0;
    for (let i = 1; i < o.length; i++) {
      const p = info.get(o[i - 1])!, q = info.get(o[i])!;
      if (p.rail !== q.rail) sum += 1.4; else if (p.group !== q.group) sum += 0.3;
    }
    const pos = new Map(o.map((k, i) => [k, i]));
    for (const end of [0, 1] as const) for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) {
      const x = link.get(id(o[i], c, end)), y = link.get(id(o[j], c, end));
      if (!x || !y) continue;
      // Looking out of this end, whether line i is on the left
      const left = end === 1 ? pos.get(o[i])! < pos.get(o[j])! : pos.get(o[i])! > pos.get(o[j])!;
      if (x.c === y.c && x.end === y.end) {
        if (!placed[x.c]) continue;
        const n = order[x.c], a = n.indexOf(o[i]), b = n.indexOf(o[j]);
        if ((x.end === 0 ? a < b : a > b) !== left) sum += 1;
      } else {
        const base = head[c][end], turn = (e: End) => { let t = head[e.c][e.end] - base; while (t < 0) t += 2 * Math.PI; return t; };
        // Angles grow counterclockwise from the way we came, so the leftmost exit has the largest
        // Where they must cross, a sharp turn hides it best
        const sharp = Math.max(Math.abs(turn(x) - Math.PI), Math.abs(turn(y) - Math.PI)) / Math.PI;
        if ((turn(x) > turn(y)) !== left) sum += 1 - 0.2 * sharp;
      }
    }
    return sum;
  };
  const improve = (c: number) => {
    let o = order[c], best = cost(c, o), changed = false;
    for (let again = true; again; ) {
      again = false;
      for (let i = 0; i < o.length; i++) for (let j = 0; j < o.length; j++) {
        if (i === j) continue;
        const t = [...o]; t.splice(j, 0, ...t.splice(i, 1));
        const s = cost(c, t);
        if (s < best - 1e-9) { o = t; best = s; again = changed = true; }
      }
    }
    order[c] = o;
    return changed;
  };
  const first = list.map((_, i) => i).sort((x, y) => list[y].strands.length - list[x].strands.length || list[y].len - list[x].len);
  const queue: number[] = [], seen = new Set<number>();
  for (const f of first) {
    if (seen.has(f)) continue;
    seen.add(f); queue.push(f);
    while (queue.length) {
      const c = queue.shift()!;
      order[c] = [...list[c].strands].sort((p, q) => +info.get(q)!.rail - +info.get(p)!.rail || info.get(p)!.group.localeCompare(info.get(q)!.group) || p.localeCompare(q));
      improve(c); placed[c] = true;
      const n = new Set([...(at.get(list[c].a) ?? []), ...(at.get(list[c].b) ?? [])]);
      for (const x of [...n].sort((x, y) => list[y].strands.length - list[x].strands.length)) if (!seen.has(x)) { seen.add(x); queue.push(x); }
    }
  }
  for (let round = 0; round < 12; round++) { let any = false; for (const c of first) if (list[c].strands.length > 1 && improve(c)) any = true; if (!any) break; }

  const known: (number | undefined)[] = [];
  const costOf = (c: number) => (known[c] ??= cost(c, order[c]));
  // Two lines that swap sides for no reason: try swapping them along their whole shared run
  const swap = (o: string[], p: string, q: string) => o.map((k) => (k === p ? q : k === q ? p : k));
  for (let round = 0; round < 2; round++) {
    let any = false;
    known.length = 0;
    const tried = new Set<string>();
    for (const c of first) for (let i = 0; i < order[c].length; i++) for (let j = i + 1; j < order[c].length; j++) {
      const p = order[c][i], q = order[c][j], pair = p < q ? `${p}|${q}` : `${q}|${p}`;
      if (tried.has(`${pair}/${c}`)) continue;
      const run = new Set([c]), todo = [c];
      while (todo.length) {
        const x = todo.pop()!;
        tried.add(`${pair}/${x}`);
        for (const end of [0, 1]) { const a = link.get(id(p, x, end)), b = link.get(id(q, x, end)); if (a && b && a.c === b.c && a.end === b.end && !run.has(a.c)) { run.add(a.c); todo.push(a.c); } }
      }
      if (run.size < 2) continue;
      const around = new Set([...run].flatMap((x) => [...(at.get(list[x].a) ?? []), ...(at.get(list[x].b) ?? [])]));
      const sum = () => { let t = 0; for (const x of around) t += cost(x, order[x]); return t; };
      let before = 0; for (const x of around) before += costOf(x);
      // Nothing crosses here, so there is nothing to gain
      if (before < 0.8) continue;
      const kept = [...run].map((x) => [x, order[x]] as const);
      // Put both in the same order all along the run, in either direction
      let best = before, choice: (readonly [number, string[]])[] | null = null;
      for (const flip of [false, true]) {
        const seen2 = new Map<number, boolean>([[c, true]]), go = [c];
        while (go.length) { const x = go.pop()!; for (const end of [0, 1]) { const a = link.get(id(p, x, end)); if (a && run.has(a.c) && !seen2.has(a.c)) { seen2.set(a.c, seen2.get(x)! === (a.end !== end)); go.push(a.c); } } }
        for (const [x, same] of seen2) { const o = kept.find((k) => k[0] === x)![1], pq = o.indexOf(p) < o.indexOf(q); if (pq !== (same !== flip)) order[x] = swap(o, p, q); else order[x] = o; }
        const now = sum();
        if (now < best - 1e-9) { best = now; choice = [...run].map((x) => [x, order[x]] as const); }
      }
      for (const [x, o] of choice ?? kept) order[x] = o;
      if (choice) { any = true; for (const x of around) known[x] = undefined; }
    }
    for (const c of first) if (list[c].strands.length > 1) improve(c);
    if (!any) break;
  }

  const half: number[] = [];
  const slot = order.map((o, c) => {
    const total = o.reduce((s, k) => s + info.get(k)!.width, 0) + set.gap * (o.length - 1);
    half[c] = total / 2;
    // Rail stays in the middle and buses run beside it, so a bus that joins never moves the rail
    let x = -total / 2;
    const rail = o.map((k) => info.get(k)!.rail);
    if (rail.includes(true) && rail.includes(false)) {
      const w = o.map((k) => info.get(k)!.width + set.gap), a = rail.indexOf(true), b = rail.lastIndexOf(true);
      const before = w.slice(0, a).reduce((p, q) => p + q, 0), inside = w.slice(a, b + 1).reduce((p, q) => p + q, 0) - set.gap;
      x = -before - inside / 2;
      half[c] = Math.max(-x, x + total);
    }
    return new Map(o.map((k) => { const w = info.get(k)!.width, u = x + w / 2; x += w + set.gap; return [k, u]; }));
  });

  // Walk each line from end to end, round its corners and slide it between slots
  const pieces: Piece[] = [];
  const tracks: { key: string; m: number[]; from: number[]; bends: [number, number][]; line: XY[]; c: number[]; flip: boolean[] }[] = [];
  const visited = new Set<string>();
  for (const s of strands) {
    const mine = list.map((_, i) => i).filter((i) => list[i].strands.includes(s.key));
    // Nor do buses need their turnarounds there
    if (!s.rail && mine.length > 1) for (const c of mine) if (list[c].a === list[c].b && list[c].len < 3 * set.tiny * set.metersPerPixel) visited.add(`${s.key}/${c}`);
    const starts: End[] = [];
    for (const c of mine) for (const end of [0, 1] as const) if (!link.has(id(s.key, c, end))) starts.push({ c, end });
    for (const c of mine) starts.push({ c, end: 0 });
    for (const start of starts) {
      if (visited.has(`${s.key}/${start.c}`)) continue;
      const run: { c: number; flip: boolean }[] = [];
      let e: End | undefined = start;
      while (e && !visited.has(`${s.key}/${e.c}`)) {
        visited.add(`${s.key}/${e.c}`);
        run.push({ c: e.c, flip: e.end === 1 });
        e = link.get(id(s.key, e.c, e.end === 1 ? 0 : 1));
      }
      // Loops through bus bays only blur the map from afar
      if (run.reduce((t, r) => t + list[r.c].len, 0) < set.tiny * set.metersPerPixel && mine.length > run.length && !s.rail) continue;
      // One path, measured along its length
      const path: XY[] = [], along: number[] = [], from: number[] = [];
      const wide: number[] = [];
      let total = 0;
      for (const r of run) {
        const l = r.flip ? [...list[r.c].line].reverse() : list[r.c].line;
        from.push(total);
        for (let i = 0; i < l.length; i++) {
          if (i) total += dist(l[i - 1], l[i]);
          if (i === 0 && path.length) { wide[wide.length - 1] = Math.max(wide.at(-1)!, half[r.c]); continue; }
          path.push(l[i]); along.push(total); wide.push(half[r.c]);
        }
      }
      from.push(total);
      const us = run.map((r) => slot[r.c].get(s.key)! * (r.flip ? -1 : 1));
      const line: XY[] = [path[0]], m: number[] = [0];
      // Where the rounding of each corner starts and ends, so that slides and stops can avoid it
      const bends: [number, number][] = [];
      for (let i = 1; i < path.length - 1; i++) {
        const a = path[i - 1], p = path[i], b = path[i + 1], la = dist(a, p), lb = dist(p, b);
        const ux: XY = [(p[0] - a[0]) / la, (p[1] - a[1]) / la], vx: XY = [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb];
        const cos = Math.max(-1, Math.min(1, ux[0] * vx[0] + ux[1] * vx[1])), th = Math.acos(cos);
        if (th < 0.03 || th > 2.9) { line.push(p); m.push(along[i]); continue; }
        const want = (set.radius + wide[i] * set.px) * set.metersPerPixel * Math.tan(th / 2);
        const T = Math.min(want, 0.48 * la, 0.48 * lb), r = T / Math.tan(th / 2);
        const side = Math.sign(ux[0] * vx[1] - ux[1] * vx[0]);
        const A: XY = [p[0] - ux[0] * T, p[1] - ux[1] * T], o: XY = [A[0] - ux[1] * r * side, A[1] + ux[0] * r * side];
        const n = Math.max(2, Math.ceil(th / 0.12)), a0 = Math.atan2(A[1] - o[1], A[0] - o[0]);
        for (let k = 0; k <= n; k++) { const t = a0 + side * th * (k / n); line.push([o[0] + r * Math.cos(t), o[1] + r * Math.sin(t)]); m.push(along[i] - T + (2 * T * k) / n); }
        if (th > 0.15) bends.push([along[i] - T, along[i] + T]);
      }
      line.push(path.at(-1)!); m.push(total);
      const cut = (x: number, y: number): XY[] => {
        const out: XY[] = [];
        const point = (v: number) => { let lo = 0, hi = m.length - 1; while (hi - lo > 1) { const k = (lo + hi) >> 1; if (m[k] <= v) lo = k; else hi = k; } const d = m[hi] - m[lo]; return lerp(line[lo], line[hi], d ? Math.max(0, Math.min(1, (v - m[lo]) / d)) : 0); };
        out.push(point(x));
        for (let i = 0; i < m.length; i++) if (m[i] > x + 1e-6 && m[i] < y - 1e-6) out.push(line[i]);
        out.push(point(y));
        return out;
      };
      const want = 9 * set.metersPerPixel;
      let at0 = 0;
      for (let i = 0; i < run.length; i++) {
        const end = from[i + 1];
        const routes = run[i].flip ? [...order[run[i].c]].reverse() : order[run[i].c];
        if (i === run.length - 1) { pieces.push({ key: s.key, u: us[i], line: cut(at0, end), routes }); break; }
        const du = us[i + 1] - us[i];
        if (Math.abs(du) < 1e-3) { pieces.push({ key: s.key, u: us[i], line: cut(at0, end), routes }); at0 = end; continue; }
        const h = Math.min(want * Math.max(1, Math.abs(du)), 0.45 * (end - from[i]), 0.45 * (from[i + 2] - end));
        // Slide on the straight after the corner, or before it, but not inside it
        const bend = bends.find((b) => b[0] < end + h && b[1] > end - h && b[1] - b[0] > 2 * set.metersPerPixel);
        let mid = end;
        if (bend) { if (bend[1] + 2 * h < from[i + 2] - h * 0.2) mid = bend[1] + h; else if (bend[0] - 2 * h > at0) mid = bend[0] - h; }
        if (mid - h < at0) mid = Math.max(end, at0 + h);
        if (mid + h > from[i + 2]) mid = end;
        if (mid - h > at0) pieces.push({ key: s.key, u: us[i], line: cut(at0, mid - h), routes });
        const steps = Math.max(3, Math.ceil((Math.abs(du) * set.px * 1.5) / 0.5));
        for (let k = 0; k < steps; k++) { const t = (k + 0.5) / steps; pieces.push({ key: s.key, u: us[i] + du * t * t * (3 - 2 * t), line: cut(mid - h + (2 * h * k) / steps, mid - h + (2 * h * (k + 1)) / steps), routes: [] }); }
        at0 = mid + h;
      }
      const c = m.map((v) => { let i = 0; while (i < run.length - 1 && v >= from[i + 1]) i++; return i; });
      tracks.push({ key: s.key, m, from, bends, line, c: c.map((i) => run[i].c), flip: c.map((i) => run[i].flip) });
    }
  }

  const reachOf = new Grid<{ t: number; i: number }>(800);
  tracks.forEach((t, n) => { for (let i = 1; i < t.line.length; i++) reachOf.add(boxOf(t.line[i - 1], t.line[i], 0), { t: n, i }); });
  /** Put a stop on the lines that serve it, as a bar from the first line to the last. */
  const place = (p: XY, keys: string[], far: number): Placed | null => {
    let best: { d: number; at: XY; t: number; i: number } | null = null, most = 0;
    for (const { t, i } of reachOf.near(boxOf(p, p, far))) {
      const tr = tracks[t];
      if (!keys.includes(tr.key)) continue;
      const f = foot(p, tr.line[i - 1], tr.line[i]);
      if (f.d > far) continue;
      const served = order[tr.c[i - 1]].filter((k) => keys.includes(k)).length;
      if (!best || served > most || (served === most && f.d < best.d)) { best = { d: f.d, at: f.at, t, i }; most = served; }
    }
    if (!best) return null;
    const tr = tracks[best.t], c = tr.c[best.i - 1], flip = tr.flip[best.i - 1] ? -1 : 1;
    // Nudge it off corners and off the places where lines slide sideways, so that it sits square
    const j0 = best.i - 1, seg = dist(tr.line[j0], tr.line[best.i]) || 1;
    let v = tr.m[j0] + ((tr.m[best.i] - tr.m[j0]) * dist(tr.line[j0], best.at)) / seg;
    const true_ = v;
    const r0 = Math.max(0, tr.from.findLastIndex((x, k) => k < tr.from.length - 1 && x <= v)), pad = 12 * set.metersPerPixel;
    const lo0 = tr.from[r0] + (r0 ? pad : 0), hi0 = tr.from[r0 + 1] - (r0 < tr.from.length - 2 ? pad : 0);
    if (hi0 > lo0) v = Math.max(lo0, Math.min(hi0, v));
    for (const [x, y] of tr.bends) if (v > x && v < y && y - x < 60 * set.metersPerPixel) { const go = v - x < y - v ? x - set.metersPerPixel : y + set.metersPerPixel; if (go > tr.from[r0] && go < tr.from[r0 + 1]) v = go; }
    // Never more than a few pixels: where a stop is matters more than how it sits
    if (Math.abs(v - true_) > 9 * set.metersPerPixel) v = true_;
    let q = 1; while (q < tr.m.length - 1 && tr.m[q] < v) q++;
    const a = tr.line[q - 1], b = tr.line[q];
    best.at = lerp(a, b, tr.m[q] === tr.m[q - 1] ? 0 : Math.max(0, Math.min(1, (v - tr.m[q - 1]) / (tr.m[q] - tr.m[q - 1]))));
    const on = order[c].filter((k) => keys.includes(k));
    const edges = on.map((k) => slot[c].get(k)! * flip);
    const lo = Math.min(...edges), hi = Math.max(...edges);
    return { at: best.at, bearing: (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI, u: (lo + hi) / 2, span: hi - lo, keys: on };
  };
  return { pieces, place };
}
