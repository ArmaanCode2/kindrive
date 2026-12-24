// Shapes for people, sculpted as fields: a field tells for a place (x, y, z) how far it is from the surface, m (inside: below 0).
// Fields melt into each other as clay does, which no list of boxes and balls can. `skinOf` turns a field into triangles.
import { simplify, weld } from '../mesh.mjs';

const { hypot, min, max, abs, sqrt, floor, ceil } = Math;
const clamp = (x, a = 0, b = 1) => min(b, max(a, x));

// ------------------------------------------------------------------ shapes
export const ball = (c, r) => (x, y, z) => hypot(x - c[0], y - c[1], z - c[2]) - r;
/** A ball of three radii, turned by `turn` (radians about x, then y, then z). */
export const egg = (c, r, turn = null) => {
  const m = turn ? back(turn) : null, [a, b, d] = r;
  return (x, y, z) => {
    x -= c[0]; y -= c[1]; z -= c[2];
    if (m) [x, y, z] = [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
    const k0 = hypot(x / a, y / b, z / d), k1 = hypot(x / (a * a), y / (b * b), z / (d * d));
    return k0 < 1e-6 ? -min(a, b, d) : (k0 * (k0 - 1)) / k1;
  };
};
/** From a to b, `ra` thick there and `rb` here. */
export const rod = (a, b, ra, rb = ra) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l2 = dx * dx + dy * dy + dz * dz || 1e-9;
  return (x, y, z) => { const px = x - a[0], py = y - a[1], pz = z - a[2], t = clamp((px * dx + py * dy + pz * dz) / l2); return hypot(px - dx * t, py - dy * t, pz - dz * t) - (ra + (rb - ra) * t); };
};
/** A box of half sizes `h` with rounded edges. */
export const box = (c, h, round = 0.004, turn = null) => {
  const m = turn ? back(turn) : null;
  return (x, y, z) => {
    x -= c[0]; y -= c[1]; z -= c[2];
    if (m) [x, y, z] = [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
    const qx = abs(x) - h[0] + round, qy = abs(y) - h[1] + round, qz = abs(z) - h[2] + round;
    return hypot(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, qy, qz), 0) - round;
  };
};
/** A ring round the axis `n` (unit length): radius R, `r` thick; `flat`: how much wider along the axis than across. */
export const ring = (c, n, R, r, flat = 1) => (x, y, z) => {
  x -= c[0]; y -= c[1]; z -= c[2];
  const h = x * n[0] + y * n[1] + z * n[2], q = sqrt(max(0, x * x + y * y + z * z - h * h)) - R;
  return hypot(q, h / flat) - r;
};
/** Everything on the side of a plane its normal points away from. */
export const under = (c, n) => { const l = hypot(...n), a = n[0] / l, b = n[1] / l, d = n[2] / l; return (x, y, z) => (x - c[0]) * a + (y - c[1]) * b + (z - c[2]) * d; };

function back([rx, ry, rz]) { // the inverse of turning by x, then y, then z
  const [a, b, c, d, e, f] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
  const m = [c * e, b * d * e - a * f, a * d * e + b * f, c * f, b * d * f + a * e, a * d * f - b * e, -d, b * c, a * c];
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

// ------------------------------------------------------------------ putting shapes together
export const join = (...f) => (x, y, z) => { let d = f[0](x, y, z); for (let i = 1; i < f.length; i++) d = min(d, f[i](x, y, z)); return d; };
const soft = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - (h * h * k) / 4; };
/** Together, melted over about `k` metres where they meet. */
export const melt = (k, ...f) => (x, y, z) => { let d = f[0](x, y, z); for (let i = 1; i < f.length; i++) d = soft(d, f[i](x, y, z), k); return d; };
/** `a` without `b`, the edge rounded over `k`. */
export const cut = (a, b, k = 0.0005) => (x, y, z) => -soft(-a(x, y, z), b(x, y, z), k);
/** Where both are. */
export const both = (a, b, k = 0.0005) => (x, y, z) => -soft(-a(x, y, z), -b(x, y, z), k);
export const grow = (f, by) => (x, y, z) => f(x, y, z) - by;
/** A skin of a field, `t` thick outward from `by` over it. */
export const cloth = (f, by, t) => (x, y, z) => { const d = f(x, y, z) - by; return max(d - t, -d); };
/** The same on both sides (x and -x). */
export const pair = (f) => (x, y, z) => f(abs(x), y, z);
export const moved = (f, [a, b, c]) => (x, y, z) => f(x - a, y - b, z - c);
/** The surface pushed out by what `h` says (small steps only). */
export const bumpy = (f, h) => (x, y, z) => { const d = f(x, y, z); return d > 0.03 || d < -0.03 ? d : d - h(x, y, z); };
/** Asked only near it: far from the ball (c, r) the way to the ball is answer enough. */
export const near = (c, r, f) => (x, y, z) => { const d = hypot(x - c[0], y - c[1], z - c[2]) - r; return d > 0.04 ? d + 0.02 : f(x, y, z); };

/** Smooth noise, -1..1. */
export function noise(x, y, z) {
  const i = floor(x), j = floor(y), k = floor(z), u = x - i, v = y - j, w = z - k, s = (t) => t * t * (3 - 2 * t), a = s(u), b = s(v), c = s(w);
  const h = (p, q, r) => { let n = (p * 374761393 + q * 668265263 + r * 2147483647) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 2147483648 - 1; }, m = (p, q, t) => p + (q - p) * t;
  return m(m(m(h(i, j, k), h(i + 1, j, k), a), m(h(i, j + 1, k), h(i + 1, j + 1, k), a), b), m(m(h(i, j, k + 1), h(i + 1, j, k + 1), a), m(h(i, j + 1, k + 1), h(i + 1, j + 1, k + 1), a), b), c);
}

/** Points along a smooth curve through `q` (Catmull-Rom), `n` between each two. */
export function curve(q, n = 5) {
  const out = [];
  for (let i = 0; i + 1 < q.length; i++) {
    const a = q[max(0, i - 1)], b = q[i], c = q[i + 1], d = q[min(q.length - 1, i + 2)];
    for (let j = 0; j < n; j++) { const t = j / n; out.push([0, 1, 2].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t))); }
  }
  out.push(q[q.length - 1]);
  return out;
}

// ------------------------------------------------------------------ hair
/**
 * A lock of hair along points: `wide` at its thickest, `flat` times as wide as thick (its flat side looks along `out`, a direction or a
 * place it turns away from), running out to a point. For `hair`.
 */
export function lock(points, wide, { flat = 1.8, out = [0, 0.62, 0.09], root = 0.75, tip = 0.06, steps = 4 } = {}) {
  const c = curve(points, steps), n = c.length - 1, thick = (t) => wide * (t < 0.35 ? root + (1 - root) * Math.sin((t / 0.35) * Math.PI / 2) : tip + (1 - tip) * Math.cos(((t - 0.35) / 0.65) * Math.PI / 2) ** 0.8);
  const parts = [], mid = c.reduce((s, q) => s.map((v, k) => v + q[k] / (n + 1)), [0, 0, 0]), reach = max(...c.map((q) => hypot(q[0] - mid[0], q[1] - mid[1], q[2] - mid[2]))) + wide;
  for (let i = 0; i < n; i++) {
    const a = c[i], b = c[i + 1], d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = hypot(...d) || 1e-6, o = [a[0] - out[0], a[1] - out[1], a[2] - out[2]], h = (o[0] * d[0] + o[1] * d[1] + o[2] * d[2]) / l;
    let w = o.map((v, k) => v - (d[k] / l) * h); const lw = hypot(...w) || 1e-6; w = w.map((v) => v / lw); // across the flat side: away from the head
    parts.push({ a, d, l2: l * l, w, ra: thick(i / n), rb: thick((i + 1) / n), i });
  }
  /** How far from piece `p`, and where along the lock. */
  const from = (p, x, y, z) => {
    const px = x - p.a[0], py = y - p.a[1], pz = z - p.a[2], s0 = clamp((px * p.d[0] + py * p.d[1] + pz * p.d[2]) / p.l2), qx = px - p.d[0] * s0, qy = py - p.d[1] * s0, qz = pz - p.d[2] * s0;
    const u = qx * p.w[0] + qy * p.w[1] + qz * p.w[2], s = u * (flat - 1), r = p.ra + (p.rb - p.ra) * s0, l = hypot(qx, qy, qz) + 1e-9;
    p.t = (p.i + s0) / n;
    return (hypot(qx + p.w[0] * s, qy + p.w[1] * s, qz + p.w[2] * s) - r) / (1 + (flat - 1) * min(1, abs(u) / l));
  };
  return { parts, from, mid, reach };
}
/** Many locks as one: melted a little where they lie on each other. `paint(shade)`: a colour for how light (-1..1) and how far along (0..1). */
export function hair(locks, k = 0.004) {
  // Space in cells: each knows the pieces that can matter in it, or how far all of them are.
  const C = 0.014, cells = new Map(), reach = C * 0.87 + 0.016;
  const cell = (x, y, z) => {
    const i = floor(x / C), j = floor(y / C), m = floor(z / C), key = (i + 512) + 1024 * ((j + 512) + 1024 * (m + 512)); let c = cells.get(key);
    if (c === undefined) {
      const q = [(i + 0.5) * C, (j + 0.5) * C, (m + 0.5) * C], list = []; let far = 1e9;
      for (const l of locks) { const o = hypot(q[0] - l.mid[0], q[1] - l.mid[1], q[2] - l.mid[2]) - l.reach; if (o > 0.1) { far = min(far, o); continue; } const mine = l.parts.filter((p) => { const d = l.from(p, ...q); far = min(far, d); return d < reach; }); if (mine.length) list.push([l, mine]); }
      cells.set(key, (c = list.length ? list : far - C * 0.87));
    }
    return c;
  };
  const f = (x, y, z) => {
    const c = cell(x, y, z); if (typeof c === 'number') return c;
    let d = 1e9; for (const [l, parts] of c) { let e = 1e9; for (const p of parts) e = min(e, l.from(p, x, y, z)); d = d > 1e8 ? e : soft(d, e, k); }
    return d;
  };
  /** The lock a place belongs to: how far along it (0 root to 1 tip), its number, and a shade of its own (-1..1). */
  const at = (x, y, z) => { let best = 1e9, t = 0, id = 0; locks.forEach((l, i) => { for (const p of l.parts) { const d = l.from(p, x, y, z); if (d < best) { best = d; t = p.t; id = i; } } }); return { t, id, shade: Math.sin(id * 12.9898) }; };
  return { f, at };
}

// ------------------------------------------------------------------ from a field to triangles
/**
 * The surface of `f` inside the box lo..hi, in cells of `h` metres: { p, n, i }. Points lie on the surface and look the way it does.
 */
export function skinOf(f, lo, hi, h) {
  const N = [0, 1, 2].map((k) => ceil((hi[k] - lo[k]) / h) + 1), [nx, ny, nz] = N, v = new Float32Array(nx * ny * nz).fill(NaN), id = (i, j, k) => i + nx * (j + ny * k), B = 6, at = (i, j, k) => { const q = id(i, j, k); let d = v[q]; if (d !== d) v[q] = d = f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h); return d; };
  const of = new Int32Array(nx * ny * nz).fill(-1), p = [], cells = [], C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], d = new Float64Array(8);
  for (let bk = 0; bk < nz - 1; bk += B) for (let bj = 0; bj < ny - 1; bj += B) for (let bi = 0; bi < nx - 1; bi += B) {
    if (abs(f(lo[0] + (bi + B / 2) * h, lo[1] + (bj + B / 2) * h, lo[2] + (bk + B / 2) * h)) > B * h * 1.15) continue; // nothing near
    for (let k = bk; k < min(bk + B, nz - 1); k++) for (let j = bj; j < min(bj + B, ny - 1); j++) for (let i = bi; i < min(bi + B, nx - 1); i++) {
      let s = 0; for (let c = 0; c < 8; c++) if ((d[c] = at(i + C[c][0], j + C[c][1], k + C[c][2])) < 0) s++;
      if (s === 0 || s === 8) continue;
      let x = 0, y = 0, z = 0, n = 0;
      for (const [a, b] of E) if (d[a] < 0 !== d[b] < 0) { const t = d[a] / (d[a] - d[b]); x += C[a][0] + (C[b][0] - C[a][0]) * t; y += C[a][1] + (C[b][1] - C[a][1]) * t; z += C[a][2] + (C[b][2] - C[a][2]) * t; n++; }
      of[id(i, j, k)] = p.length / 3; p.push(lo[0] + (i + x / n) * h, lo[1] + (j + y / n) * h, lo[2] + (k + z / n) * h); cells.push([i, j, k]);
    }
  }
  const n = new Float32Array(p.length), e = h * 0.35, t = [];
  for (let q = 0; q < p.length; q += 3) for (let round = 0; round < 3; round++) {
    const [x, y, z] = [p[q], p[q + 1], p[q + 2]], gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e), l = hypot(gx, gy, gz) || 1;
    n[q] = gx / l; n[q + 1] = gy / l; n[q + 2] = gz / l;
    if (round < 2) { const s = clamp(f(x, y, z) / (l / (2 * e)), -h * 0.6, h * 0.6); p[q] -= (gx / l) * s; p[q + 1] -= (gy / l) * s; p[q + 2] -= (gz / l) * s; }
  }
  for (const [i, j, k] of cells) {
    const quad = (a, b, c, e, turn) => { const q = [a, b, c, e].map(([x, y, z]) => (x < 0 || y < 0 || z < 0 ? -1 : of[id(x, y, z)])); if (q.some((x) => x < 0)) return; t.push(...(turn ? [q[0], q[1], q[2], q[0], q[2], q[3]] : [q[0], q[2], q[1], q[0], q[3], q[2]])); };
    const s = at(i, j, k) < 0;
    if (s !== at(i + 1, j, k) < 0) quad([i, j - 1, k - 1], [i, j, k - 1], [i, j, k], [i, j - 1, k], s);
    if (s !== at(i, j + 1, k) < 0) quad([i - 1, j, k - 1], [i - 1, j, k], [i, j, k], [i, j, k - 1], s);
    if (s !== at(i, j, k + 1) < 0) quad([i - 1, j - 1, k], [i, j - 1, k], [i, j, k], [i - 1, j, k], s);
  }
  return { p: Float32Array.from(p), n, i: Uint32Array.from(t) };
}

// ------------------------------------------------------------------ shapes made of triangles at once: crisp, thin things
/** A round disc on a ball (middle c, radius R) in the direction `dir`, `a` radians wide: an iris, a pupil. */
export function disc(c, R, dir, a, steps = 20, stretch = 1) {
  const l = hypot(...dir), z = dir.map((v) => v / l), u0 = [1, 0, 0].map((v, k) => v - z[k] * z[0]), lu = hypot(...u0), u = u0.map((v) => v / lu), w = [z[1] * u[2] - z[2] * u[1], z[2] * u[0] - z[0] * u[2], z[0] * u[1] - z[1] * u[0]], p = [], n = [], t = [];
  const put = (r, b) => { const x = Math.sin(r) * Math.cos(b), y = Math.sin(r) * Math.sin(b) * stretch, q = sqrt(max(0, 1 - x * x - y * y)); for (let k = 0; k < 3; k++) { const m = u[k] * x + w[k] * y + z[k] * q; n.push(m); p.push(c[k] + R * m); } };
  put(0, 0); for (const r of [a / 2, a]) for (let i = 0; i < steps; i++) put(r, (i / steps) * 2 * Math.PI);
  for (let i = 0; i < steps; i++) { const a1 = 1 + i, b1 = 1 + ((i + 1) % steps); t.push(0, a1, b1, a1, a1 + steps, b1 + steps, a1, b1 + steps, b1); }
  return { p: Float32Array.from(p), n: Float32Array.from(n), i: Uint32Array.from(t) };
}
/** A flat band or a cord along points: at each `w` half wide along `side` and `h` half thick across. Ends closed. */
export function band(points, w, h, side, sides = 8) {
  const p = [], n = [], t = [], N = points.length;
  points.forEach((q, i) => {
    const a = points[max(0, i - 1)], b = points[min(N - 1, i + 1)], d = [0, 1, 2].map((k) => b[k] - a[k]), l = hypot(...d) || 1, z = d.map((v) => v / l), s = typeof side === 'function' ? side(q, i / (N - 1)) : side, h0 = s[0] * z[0] + s[1] * z[1] + s[2] * z[2], x0 = s.map((v, k) => v - z[k] * h0), lx = hypot(...x0) || 1, x = x0.map((v) => v / lx), y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const W = typeof w === 'function' ? w(i / (N - 1)) : w, H = typeof h === 'function' ? h(i / (N - 1)) : h;
    for (let j = 0; j < sides; j++) { const b1 = (j / sides) * 2 * Math.PI, c = Math.cos(b1), e = Math.sin(b1), m = [0, 1, 2].map((k) => x[k] * c * H + y[k] * e * W), lm = hypot(...m) || 1; for (let k = 0; k < 3; k++) { p.push(q[k] + x[k] * c * W + y[k] * e * H); n.push(m[k] / lm); } }
  });
  for (let i = 0; i + 1 < N; i++) for (let j = 0; j < sides; j++) { const a = i * sides + j, b = i * sides + ((j + 1) % sides); t.push(a, b, b + sides, a, b + sides, a + sides); }
  for (const i of [0, N - 1]) { const m = p.length / 3, b = i * sides, a = points[i ? N - 2 : 1], q = points[i], d = q.map((v, k) => v - a[k]), l = hypot(...d) || 1; p.push(...q); n.push(...d.map((v) => v / l)); for (let j = 0; j < sides; j++) t.push(...(i ? [b + j, b + ((j + 1) % sides), m] : [b + ((j + 1) % sides), b + j, m])); }
  return { p: Float32Array.from(p), n: Float32Array.from(n), i: Uint32Array.from(t) };
}
/** Put a point on the surface of a field, `over` it. */
export function onto(f, q, over = 0) {
  let [x, y, z] = q; const e = 0.0008;
  for (let r = 0; r < 6; r++) { const d = f(x, y, z) - over, gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e), l = hypot(gx, gy, gz) || 1, s = d * 0.9; x -= (gx / l) * s; y -= (gy / l) * s; z -= (gz / l) * s; }
  return [x, y, z];
}
/** Which way a field looks at a place. */
export function facing(f, [x, y, z], e = 0.001) { const g = [f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)], l = hypot(...g) || 1; return g.map((v) => v / l); }
export const flip = (m) => { const p = m.p.slice(), n = m.n.slice(), i = m.i.slice(); for (let k = 0; k < p.length; k += 3) { p[k] *= -1; n[k] *= -1; } for (let k = 0; k < i.length; k += 3) [i[k + 1], i[k + 2]] = [i[k + 2], i[k + 1]]; return { p, n, i }; };

/** Colours in between: a and b as 0xrrggbb. */
export const mix = (a, b, t) => { const k = clamp(t); return [16, 8, 0].reduce((s, q) => s | (Math.round(((a >> q) & 255) + (((b >> q) & 255) - ((a >> q) & 255)) * k) << q), 0); };
/** Lighter (above 1) or darker. */
export const tone = (a, k) => [16, 8, 0].reduce((s, q) => s | (min(255, Math.round(((a >> q) & 255) * k)) << q), 0);
export { clamp, simplify, weld };
