// The tyres of the detailed cars, made at load: nothing to download, and every car gets the size it needs. A profile
// turned round the axle, with blocks of rubber standing on it, ridges on the sidewall and dark grooves between. At speed
// the eye sees no blocks and no spokes any more: `fast` tyres have only the grooves that run round, and blurredRim is the
// rim as it looks then.
import { MAT, type Raw } from './heroCars';

/** Half a tyre in shares of its size, from the rim out: [across 0..1, up from the rim 0..1, light it gets, smoothness of the bend after it]. */
const SIDE: readonly (readonly [number, number, number])[] = [
  [0.8, -0.05, 0.3], [0.9, 0.0, 0.45], [0.955, 0.1, 0.7], [0.965, 0.16, 0.9], [0.95, 0.2, 0.7], [0.985, 0.36, 0.85], [1.0, 0.52, 0.95], [0.995, 0.66, 0.95], [0.965, 0.72, 0.7], [0.975, 0.78, 0.95], [0.94, 0.9, 0.95],
];
const SIDE_FEW: typeof SIDE = [[0.86, -0.02, 0.4], [0.965, 0.16, 0.85], [1.0, 0.52, 0.95], [0.94, 0.9, 0.95]];
/** The blocks across the tread, in shares of half the width, and how many go round for one on the shoulder (0: a rib without gaps). */
const RIBS: readonly (readonly [number, number, number])[] = [[0.62, 0.9, 1], [0.26, 0.53, 1], [-0.17, 0.17, 0], [-0.53, -0.26, 1], [-0.9, -0.62, 1]];
/** Depth of the grooves, and how much the tread falls off to its edges, metres. */
const DEPTH = 0.009, CROWN = 0.007;

/** Corners of a wheel at each level. */
const ROUND = [64, 36, 18, 8] as const;

export interface TyreSize { radius: number; width: number; /** Radius of the rim as a share of the tyre's. */ rim: number; /** How much light gets to the wall toward the car: less than 1 under a car that stands high, where one sees that wall and it is dark. */ inner?: number }

/** Points with normals, collected ring by ring. */
class Rubber {
  private readonly p: number[] = [];
  private readonly n: number[] = [];
  private readonly m: number[] = [];
  private readonly a: number[] = [];
  private readonly t: number[] = [];

  /** Across `x`, `r` from the axle, at `angle`; the normal the same way. */
  point(x: number, r: number, angle: number, nx: number, nr: number, na: number, light: number, mat: number): number {
    const c = Math.cos(angle), s = Math.sin(angle), l = 127 / (Math.hypot(nx, nr, na) || 1);
    this.p.push(x, r * c, r * s);
    this.n.push(Math.round(nx * l), Math.round((nr * c - na * s) * l), Math.round((nr * s + na * c) * l));
    this.m.push(mat); this.a.push(Math.round(light * 255));
    return this.m.length - 1;
  }

  /** Four points as two triangles, seen from where their normals point. */
  quad(a: number, b: number, c: number, d: number): void {
    const { p, n } = this, u = [0, 1, 2].map((k) => p[b * 3 + k] - p[a * 3 + k]), v = [0, 1, 2].map((k) => p[c * 3 + k] - p[a * 3 + k]);
    const out = (u[1] * v[2] - u[2] * v[1]) * n[a * 3] + (u[2] * v[0] - u[0] * v[2]) * n[a * 3 + 1] + (u[0] * v[1] - u[1] * v[0]) * n[a * 3 + 2] > 0;
    this.t.push(...(out ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
  }

  /** A band all round between two edges, each [x, r, normal x, normal r, light]. */
  band(steps: number, from: readonly number[], to: readonly number[], mat: number): void {
    let before: [number, number] | null = null;
    for (let i = 0; i <= steps; i++) {
      const w = (i / steps) * 2 * Math.PI, now: [number, number] = [from, to].map(([x, r, nx, nr, light]) => this.point(x, r, w, nx, nr, 0, light, mat)) as [number, number];
      if (before) this.quad(before[0], before[1], now[1], now[0]);
      before = now;
    }
  }

  raw(): Raw {
    return { p: Float32Array.from(this.p), n: Int8Array.from(this.n), m: Uint8Array.from(this.m), a: Uint8Array.from(this.a), t: Uint16Array.from(this.t) };
  }
}

/** One tyre round the origin, its outside toward +X, in metres. `level` 0..3 as for the cars; `fast`: as seen when it turns quickly. */
export function tyre({ radius, width, rim, inner = 1 }: TyreSize, level: number, fast = false, steps: number = ROUND[level]): Raw {
  const g = new Rubber(), half = width / 2, bead = rim * radius, high = radius - bead;
  const side = level > 1 ? SIDE_FEW : SIDE, crown = (x: number) => radius - CROWN * (x / half) ** 2;
  // ---- the sidewalls: smooth, so each point has the mean direction of what is before and after it.
  // The wall toward the car is hardly seen.
  for (const s of level < 2 ? [1, -1] : [1]) {
    const line = (s > 0 ? side : SIDE_FEW).map(([x, r, light]) => [s * x * half, bead + r * high, s > 0 ? light : inner * light]), dir = line.map((_, i) => {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
      return [s * Math.abs(b[1] - a[1]), -(b[0] - a[0]) * s * Math.sign(b[1] - a[1])];
    });
    for (let i = 0; i + 1 < line.length; i++) g.band(steps, [line[i][0], line[i][1], ...dir[i], line[i][2]], [line[i + 1][0], line[i + 1][1], ...dir[i + 1], line[i + 1][2]], MAT.rubber);
  }
  const edge = [side[side.length - 1][0] * half, bead + side[side.length - 1][1] * high] as const, low = (x: number) => crown(x) - DEPTH;
  if (level > 1) {
    // Far away: a plain tread, a little rounded, as dark as blocks and grooves are together.
    const xs = level === 2 ? [-edge[0], -0.55 * half, 0.55 * half, edge[0]] : [-edge[0], edge[0]];
    for (let i = 0; i + 1 < xs.length; i++) g.band(steps, [xs[i], i ? crown(xs[i]) : edge[1], xs[i] < -0.8 * half ? -0.5 : 0, 1, 0.45], [xs[i + 1], i + 2 < xs.length ? crown(xs[i + 1]) : edge[1], xs[i + 1] > 0.8 * half ? 0.5 : 0, 1, 0.45], MAT.tread);
    // Its inner side, dark and in one piece: under a car that stands high one sees the far wheels from behind. (Players' cars: they have more corners.)
    if (level === 2 && steps > ROUND[2]) g.band(steps, [-0.7 * half, 0.2 * radius, -1, 0, 0.1], [-edge[0], edge[1], -1, 0.25, 0.3], MAT.rubber);
    return g.raw();
  }
  // ---- the ground between the blocks, dark.
  const ground = [-0.62, 0, 0.62].map((x) => x * half);
  g.band(steps, [-edge[0], edge[1] - 0.004, -0.6, 1, 0.3], [-0.9 * half, low(0.9 * half), 0, 1, 0.22], MAT.tread);
  g.band(steps, [0.9 * half, low(0.9 * half), 0, 1, 0.22], [edge[0], edge[1] - 0.004, 0.6, 1, 0.3], MAT.tread);
  g.band(steps, [-0.9 * half, low(0.9 * half), 0, 1, 0.16], [ground[0], low(ground[0]), 0, 1, 0.16], MAT.tread);
  for (let i = 0; i + 1 < ground.length; i++) g.band(steps, [ground[i], low(ground[i]), 0, 1, 0.14], [ground[i + 1], low(ground[i + 1]), 0, 1, 0.14], MAT.tread);
  g.band(steps, [ground[2], low(ground[2]), 0, 1, 0.16], [0.9 * half, low(0.9 * half), 0, 1, 0.16], MAT.tread);
  // ---- the blocks. Those further out lie further back, so the tread points forward like an arrow.
  const round = [44, 30][level], turn = (2 * Math.PI) / round;
  for (const [x0, x1, cut] of RIBS) {
    const a = x0 * half, b = x1 * half, outer = Math.abs(x0) > 0.8 || Math.abs(x1) > 0.8, whole = fast || !cut;
    if (whole) {
      g.band(steps, [a, crown(a), 0, 1, 0.9], [b, crown(b), 0, 1, 0.9], MAT.tread);
      g.band(steps, [a, crown(a), -1, 0, 0.5], [a, low(a), -1, 0, 0.18], MAT.tread);
      g.band(steps, [b, crown(b), 1, 0, 0.5], [b, low(b), 1, 0, 0.18], MAT.tread);
      if (outer) { const s = Math.sign(a), e = s > 0 ? b : a; g.band(steps, [e, crown(e), 0.3 * s, 1, 0.9], [s * edge[0] * 1.004, edge[1] + 0.002, 0.8 * s, 0.6, 0.85], MAT.tread); }
      continue;
    }
    const lean = (x: number) => (0.5 * turn * Math.abs(x)) / (0.35 * half), parts = level === 0 ? 2 : 1, solid = outer ? 0.84 : 0.88;
    for (let k = 0; k < round; k++) {
      const start = (k + (x0 < 0 ? 0.5 : 0)) * turn, at = (x: number, i: number) => start + lean(x) + (i / parts) * turn * solid;
      const row = (nx: number, nr: number, light: number, points: readonly (readonly [number, number])[]) => {
        for (let i = 0; i < parts; i++) { const [[xa, ra], [xb, rb]] = points; const q = [[xa, ra, i], [xa, ra, i + 1], [xb, rb, i + 1], [xb, rb, i]].map(([x, r, j]) => g.point(x, r, at(x, j), nx, nr, 0, light, MAT.tread)); g.quad(q[0], q[1], q[2], q[3]); }
      };
      row(0, 1, 0.92, [[a, crown(a)], [b, crown(b)]]);
      if (!outer || a < 0) row(1, 0.15, 0.42, [[b, crown(b)], [b, low(b)]]);
      if (!outer || a > 0) row(-1, 0.15, 0.42, [[a, crown(a)], [a, low(a)]]);
      if (outer) { const s = Math.sign(a), e = s > 0 ? b : a; row(0.55 * s, 0.85, 0.9, [[e, crown(e)], [s * edge[0] * 1.004, edge[1] + 0.002]]); }
      for (const i of [0, parts]) { const way = i ? 1 : -1, q = [[a, crown(a)], [b, crown(b)], [b, low(b)], [a, low(a)]].map(([x, r], j) => g.point(x, r, at(x, i), 0, 0, way, j < 2 ? 0.5 : 0.2, MAT.tread)); g.quad(q[0], q[1], q[2], q[3]); }
    }
  }
  return g.raw();
}

/** The well of the rim, seen between the spokes, and its bright lip where the tyre begins. */
export function well({ radius, width, rim }: TyreSize, level: number, steps: number = ROUND[level]): Raw {
  const g = new Rubber(), half = width / 2, r = rim * radius;
  g.band(steps, [0.93 * half, r * 0.955, -0.3, -1, 0.8], [-0.1 * half, r * 0.925, 0, -1, 0.45], MAT.darkRim);
  if (level > 1) return g.raw();
  g.band(steps, [-0.1 * half, r * 0.925, 0, -1, 0.45], [-0.85 * half, r * 0.95, 0, -1, 0.3], MAT.darkRim);
  g.band(steps, [0.93 * half, r * 0.955, 0.6, -0.8, 1], [0.965 * half, r * 0.975, 1, -0.2, 1], MAT.rim);
  g.band(steps, [0.965 * half, r * 0.975, 1, 0.2, 1], [0.93 * half, r * 1.005, 0.7, 0.7, 0.9], MAT.rim);
  return g.raw();
}

/**
 * A rim that turns too fast for the eye: for each ring round the axle, how much of it is metal, how far out that stands and
 * how bright it is. `r`: the rim standing still (as packed: 1 = radius of the tyre, half its width 0.3); the same measures come back.
 * `bright` 0..1 for each material.
 */
export function blurredRim(r: Raw, rim: number, level: number, bright: (mat: number) => number): { raw: Raw; share: Float32Array } {
  const rings = [14, 9][level], full = new Float64Array(rings), out = new Float64Array(rings), shine = new Float64Array(rings);
  const v = (i: number, k: number) => r.p[r.t[i] * 3 + k];
  for (let i = 0; i < r.t.length; i += 3) {
    if (r.m[r.t[i]] === MAT.caliper) continue;
    const area = ((v(i + 1, 1) - v(i, 1)) * (v(i + 2, 2) - v(i, 2)) - (v(i + 1, 2) - v(i, 2)) * (v(i + 2, 1) - v(i, 1))) / 2; // as seen from outside
    if (area <= 0) continue;
    const y = (v(i, 1) + v(i + 1, 1) + v(i + 2, 1)) / 3, z = (v(i, 2) + v(i + 1, 2) + v(i + 2, 2)) / 3, k = Math.min(rings - 1, Math.floor((Math.hypot(y, z) / rim) * rings));
    const x = (v(i, 0) + v(i + 1, 0) + v(i + 2, 0)) / 3, w = area * (x > 0.02 ? 1 : 0.35); // what lies deep in the rim counts less
    full[k] += w; out[k] += w * x; shine[k] += w * bright(r.m[r.t[i]]) * (r.a[r.t[i]] / 255);
  }
  const g = new Rubber(), share = new Float32Array(rings + 1), depth: number[] = [];
  for (let k = 0; k < rings; k++) {
    const ring = Math.PI * ((((k + 1) / rings) * rim) ** 2 - ((k / rings) * rim) ** 2), some = Math.min(1, full[k] / ring);
    share[k] = full[k] > 0 ? some * (shine[k] / full[k]) : 0; depth[k] = full[k] > 0 ? (out[k] / full[k]) * some + 0.04 * (1 - some) : 0;
  }
  share[rings] = share[rings - 1]; depth[rings] = depth[rings - 1];
  // Spokes seen as a blur make a soft dish, not one ridge for each ring.
  for (let pass = 0; pass < 4; pass++) for (const l of [depth, share]) {
    let before = l[0];
    for (let k = 0; k <= rings; k++) { const own = l[k]; l[k] = (before + 2 * own + l[Math.min(rings, k + 1)]) / 4; before = own; }
  }
  const edge = (k: number): number[] => { const a = depth[Math.max(0, k - 1)], b = depth[Math.min(rings, k + 1)]; return [depth[k], Math.max(0.004, (k / rings) * rim * 1.002), 1, -((b - a) / ((2 * rim) / rings)) * 0.35, 1]; };
  for (let k = 0; k < rings; k++) g.band([48, 30][level], edge(k), edge(k + 1), MAT.rim);
  return { raw: g.raw(), share };
}
