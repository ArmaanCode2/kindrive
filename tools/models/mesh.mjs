// What is done to every car model on its way into the game: join equal points, take triangles away where it shows least, work
// out how much sky each point sees, and pack it all small.
import { pathToFileURL } from 'node:url';
const three = new URL('../../node_modules/three/examples/jsm/libs/meshopt_simplifier.module.js', import.meta.url);
const { MeshoptSimplifier: M } = await import(process.env.MESHOPT ? pathToFileURL(process.env.MESHOPT).href : three.href);
await M.ready;

/** Triangles { v: 3 points, n: 3 normals, mat, s: 3 places on the car's pictures (or none) } as { p, n, mat, s, i }: points with the same place, normal, material and place on the picture once. */
export function weld(tris) {
  const ids = new Map(), p = [], n = [], mat = [], i = [], s = tris.some((t) => t.s) ? [] : undefined;
  for (const t of tris) {
    const at = t.v.map((q, k) => {
      const key = `${Math.round(q[0] * 5000)},${Math.round(q[1] * 5000)},${Math.round(q[2] * 5000)},${Math.round(t.n[k][0] * 40)},${Math.round(t.n[k][1] * 40)},${Math.round(t.n[k][2] * 40)},${t.mat}${t.s ? `,${Math.round(t.s[k][0] * 8192)},${Math.round(t.s[k][1] * 8192)}` : ''}`;
      let id = ids.get(key);
      if (id === undefined) { ids.set(key, (id = mat.length)); p.push(...q); n.push(...t.n[k]); mat.push(t.mat); s?.push(...(t.s ? t.s[k] : [0, 0])); }
      return id;
    });
    if (at[0] !== at[1] && at[1] !== at[2] && at[0] !== at[2]) i.push(...at);
  }
  return { p: Float32Array.from(p), n: Float32Array.from(n), mat, s: s && Float32Array.from(s), i: Uint32Array.from(i) };
}

/** Only the points that are used, in the order of their use. */
export function compact(m) {
  const map = new Int32Array(m.mat.length).fill(-1), out = { p: [], n: [], mat: [], ao: m.ao ? [] : undefined, tag: m.tag ? [] : undefined, s: m.s ? [] : undefined, isle: m.isle ? [] : undefined, i: [] };
  for (const k of m.i) {
    if (map[k] < 0) { map[k] = out.mat.length; for (let j = 0; j < 3; j++) { out.p.push(m.p[k * 3 + j]); out.n.push(m.n[k * 3 + j]); } out.mat.push(m.mat[k]); if (m.s) out.s.push(m.s[k * 2], m.s[k * 2 + 1]); if (m.isle) out.isle.push(m.isle[k]); if (m.ao) out.ao.push(m.ao[k]); if (m.tag) out.tag.push(m.tag[k]); }
    out.i.push(map[k]);
  }
  return { p: Float32Array.from(out.p), n: Float32Array.from(out.n), mat: out.mat, ao: out.ao, tag: out.tag, s: out.s && Float32Array.from(out.s), isle: out.isle, i: Uint32Array.from(out.i) };
}

/** The mesh with about `count` triangles. `soft`: how much bending the normals counts; `error`: how far a surface may move, m. `m.lock` (1 for each point that is to stay where it is, if any): where another mesh goes on. */
export function simplify(m, count, soft = 0.5, error = 0.05) {
  if (m.s) return pictured(m, count, soft, error);
  let index = m.i;
  if (count * 3 < m.i.length) [index] = M.simplifyWithAttributes(m.i, m.p, 3, m.n, 3, [soft, soft, soft], m.lock ?? null, count * 3, error, ['Prune', 'ErrorAbsolute']);
  if (index.length > count * 3.4) [index] = M.simplifyWithAttributes(index, m.p, 3, m.n, 3, [soft * 0.2, soft * 0.2, soft * 0.2], m.lock ?? null, count * 3, 1, ['Prune', 'Permissive']);
  // (Pruning small pieces may take all of something that is nothing but small pieces: then it keeps them.)
  if (index.length < count * 0.9 && index.length < m.i.length) { const [all] = M.simplifyWithAttributes(m.i, m.p, 3, m.n, 3, [soft * 0.2, soft * 0.2, soft * 0.2], m.lock ?? null, count * 3, 1, ['Permissive']); if (all.length > index.length) index = all; }
  return compact({ ...m, i: index });
}

/** What a shift on the picture counts against a bent normal: a tenth of a sheet is as bad as `soft` whole ones. */
const DRAWN = 10;
/**
 * The same for a mesh with pictures on it. Where two pieces of a picture or two materials meet, points lie on each other, and the simplifier takes any of
 * them: a triangle would reach from one piece of the picture to another, and all between them would be smeared over it. So afterwards every corner is put
 * back on the piece its triangle belongs to (`settled`).
 */
function pictured(m, count, soft, error) {
  const n = m.mat.length, a = new Float32Array(n * 5), w = [soft, soft, soft, soft * DRAWN, soft * DRAWN]; m = m.isle ? m : { ...m, isle: isles(m) };
  for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) a[i * 5 + k] = m.n[i * 3 + k]; a[i * 5 + 3] = m.s[i * 2]; a[i * 5 + 4] = m.s[i * 2 + 1]; }
  let index = m.i;
  if (count * 3 < index.length) for (const [more, far] of [[1, error], [0.6, error * 2], [0.3, error * 4], [0.12, error * 8], [0.05, 1]]) {
    if (index.length <= count * 3.15) break;
    [index] = M.simplifyWithAttributes(index, m.p, 3, a, 5, w.map((x) => x * more), m.lock ?? null, count * 3, far, more === 1 ? ['Prune', 'ErrorAbsolute'] : ['Prune', 'Permissive', 'ErrorAbsolute']);
  }
  // (Pruning small pieces may take all of something that is nothing but small pieces.)
  if (index.length < count * 1.5 && index.length < m.i.length) [index] = M.simplifyWithAttributes(m.i, m.p, 3, a, 5, w.map((x) => x * 0.05), m.lock ?? null, count * 3, 1, ['Permissive']);
  return compact(settled(m, index));
}
/** The mesh without places on relief, for Low, which shows none: points that differ in nothing else become one. `drawn(mat)`: true for a picture with colours, else the one place all points of that material get. */
export function unwoven(m, drawn) {
  const t = [], of = (l, k) => [l[k * 3], l[k * 3 + 1], l[k * 3 + 2]];
  for (let i = 0; i < m.i.length; i += 3) { const k = [m.i[i], m.i[i + 1], m.i[i + 2]], mat = m.mat[k[0]], one = drawn(mat); t.push({ v: k.map((j) => of(m.p, j)), n: k.map((j) => of(m.n, j)), mat, s: k.map((j) => (one === true ? [m.s[j * 2], m.s[j * 2 + 1]] : one)) }); }
  return weld(t);
}
/** Which piece of a picture (and which material) each point belongs to: those that triangles join, over creases too. */
function isles(m) {
  const n = m.mat.length, up = Int32Array.from({ length: n }, (_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, same = new Map();
  for (let i = 0; i < n; i++) { const k = `${spot(m, i)},${m.mat[i]},${Math.round(m.s[i * 2] * 4096)},${Math.round(m.s[i * 2 + 1] * 4096)}`, o = same.get(k); if (o === undefined) same.set(k, i); else up[root(i)] = root(o); }
  for (let t = 0; t < m.i.length; t += 3) { up[root(m.i[t + 1])] = root(m.i[t]); up[root(m.i[t + 2])] = root(m.i[t]); }
  return Array.from({ length: n }, (_, i) => root(i));
}
const spot = (m, i) => `${Math.round(m.p[i * 3] * 5000)},${Math.round(m.p[i * 3 + 1] * 5000)},${Math.round(m.p[i * 3 + 2] * 5000)}`;
function settled(m, index) {
  const here = new Map(), of = new Map(), mixed = []; let points = m.mat.length;
  for (let t = 0; t < index.length; t += 3) if (m.isle[index[t]] !== m.isle[index[t + 1]] || m.isle[index[t]] !== m.isle[index[t + 2]]) mixed.push(t);
  if (!mixed.length) return { ...m, i: index };
  for (let i = 0; i < points; i++) { const k = spot(m, i), l = here.get(k); if (l) l.push(i); else here.set(k, [i]); const q = of.get(m.isle[i]); if (q) q.push(i); else of.set(m.isle[i], [i]); }
  const out = Uint32Array.from(index), p = Array.from(m.p), nor = Array.from(m.n), s = Array.from(m.s), mat = [...m.mat], isle = [...m.isle], made = new Map();
  const at = (i, k) => Math.hypot(m.p[i * 3] - m.p[k * 3], m.p[i * 3 + 1] - m.p[k * 3 + 1], m.p[i * 3 + 2] - m.p[k * 3 + 2]);
  /** The point of piece `to` that lies where `i` does, or the nearest one there is. */
  const on = (i, to) => { if (m.isle[i] === to) return [i, 0]; const l = here.get(spot(m, i)).find((k) => m.isle[k] === to); if (l !== undefined) return [l, 0]; let best = -1, far = 1e9; for (const k of of.get(to)) { const d = at(i, k); if (d < far) { far = d; best = k; } } return [best, far]; };
  for (const t of mixed) {
    const v = [index[t], index[t + 1], index[t + 2]]; let best = null, least = 1e9;
    for (const to of new Set(v.map((i) => m.isle[i]))) { const on_ = v.map((i) => on(i, to)), far = on_.reduce((q, [, d]) => q + d, 0); if (far < least) { least = far; best = on_; } }
    best.forEach(([k, far], c) => {
      if (far < 1e-4) { out[t + c] = k; return; }
      const key = `${v[c]} ${k}`; let q = made.get(key); // (its own place, with what the picture shows beside it)
      if (q === undefined) { q = points++; made.set(key, q); for (let d = 0; d < 3; d++) { p.push(m.p[v[c] * 3 + d]); nor.push(m.n[v[c] * 3 + d]); } s.push(m.s[k * 2], m.s[k * 2 + 1]); mat.push(m.mat[k]); isle.push(m.isle[k]); }
      out[t + c] = q;
    });
  }
  return { ...m, p: Float32Array.from(p), n: Float32Array.from(nor), s: Float32Array.from(s), mat, isle, i: out };
}

/** Directions spread evenly over the sphere's upper part (down to a little below the horizon: light comes off the road too). */
export const DIRS = Array.from({ length: 72 }, (_, i) => { const y = 1 - (i + 0.5) / 72 * 1.35, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [r * Math.cos(a), y, r * Math.sin(a)]; });
/** A wheel turns: its shading must not know an up. Evenly from all around, but not from behind it. */
export const WHEEL_DIRS = Array.from({ length: 110 }, (_, i) => { const x = 1 - (i + 0.5) / 110 * 1.25, r = Math.sqrt(1 - x * x), a = i * 2.399963; return [x, r * Math.cos(a), r * Math.sin(a)]; });
const RES = 420;
/** How much of the sky each point of `m` sees past the triangles of `blockers` (0..1), as if lit evenly. */
export function openness(m, blockers, dirs = DIRS, slack = 0.03) {
  const count = m.mat.length, seen = new Float64Array(count), whole = new Float64Array(count), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const b of [...blockers, m]) for (let i = 0; i < b.p.length; i++) { lo[i % 3] = Math.min(lo[i % 3], b.p[i]); hi[i % 3] = Math.max(hi[i % 3], b.p[i]); }
  const mid = lo.map((x, k) => (x + hi[k]) / 2), radius = Math.hypot(...hi.map((x, k) => (x - lo[k]) / 2)), px = RES / (2 * radius);
  for (const d of dirs) {
    const up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]; let u = [up[1] * d[2] - up[2] * d[1], up[2] * d[0] - up[0] * d[2], up[0] * d[1] - up[1] * d[0]]; const l = Math.hypot(...u); u = u.map((x) => x / l);
    const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], depth = new Float32Array(RES * RES).fill(-1e9);
    const flat = (p) => { const n = p.length / 3, out = new Float32Array(p.length); for (let i = 0; i < n; i++) { const x = p[i * 3] - mid[0], y = p[i * 3 + 1] - mid[1], z = p[i * 3 + 2] - mid[2]; out[i * 3] = (x * u[0] + y * u[1] + z * u[2] + radius) * px; out[i * 3 + 1] = (x * v[0] + y * v[1] + z * v[2] + radius) * px; out[i * 3 + 2] = x * d[0] + y * d[1] + z * d[2]; } return out; };
    for (const b of blockers) {
      const q = flat(b.p);
      for (let t = 0; t < b.i.length; t += 3) {
        const a = b.i[t] * 3, c = b.i[t + 1] * 3, e = b.i[t + 2] * 3, ax = q[a], ay = q[a + 1], bx = q[c] - ax, by = q[c + 1] - ay, cx = q[e] - ax, cy = q[e + 1] - ay, area = bx * cy - by * cx; if (Math.abs(area) < 1e-9) continue;
        const x0 = Math.max(0, Math.floor(Math.min(ax, q[c], q[e]))), x1 = Math.min(RES - 1, Math.ceil(Math.max(ax, q[c], q[e]))), y0 = Math.max(0, Math.floor(Math.min(ay, q[c + 1], q[e + 1]))), y1 = Math.min(RES - 1, Math.ceil(Math.max(ay, q[c + 1], q[e + 1])));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const gx = x + 0.5 - ax, gy = y + 0.5 - ay, w1 = (gx * cy - gy * cx) / area, w2 = (bx * gy - by * gx) / area; if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
          const z = q[a + 2] + w1 * (q[c + 2] - q[a + 2]) + w2 * (q[e + 2] - q[a + 2]); if (z > depth[y * RES + x]) depth[y * RES + x] = z;
        }
      }
    }
    const weight = dirs === DIRS && d[1] < 0.05 ? 0.35 : 1, at = flat(m.p); // what comes off the road is darker
    for (let k = 0; k < count; k++) {
      const c = m.n[k * 3] * d[0] + m.n[k * 3 + 1] * d[1] + m.n[k * 3 + 2] * d[2]; if (c <= 0) continue;
      const x = Math.min(RES - 1, Math.max(0, Math.floor(at[k * 3]))), y = Math.min(RES - 1, Math.max(0, Math.floor(at[k * 3 + 1])));
      whole[k] += c; if (at[k * 3 + 2] + slack >= depth[y * RES + x]) seen[k] += c * weight;
    }
  }
  return Array.from(seen, (s, k) => (whole[k] > 0 ? Math.min(1, (s / whole[k]) * 1.12) : 0.4));
}

const b64 = (bytes) => Buffer.from(bytes).toString('base64');
/** Whole numbers, small ones in few bits: first all lowest bytes, then the next ones. That packs to half the size on the way. */
function planes(values, bytes = 2) {
  const n = values.length, out = new Uint8Array(n * bytes);
  for (let i = 0; i < n; i++) for (let b = 0; b < bytes; b++) out[b * n + i] = (values[i] >> (8 * b)) & 255;
  return b64(out);
}
/** Each number of the `of` per point as the step from the point before, all first ones together, then all second ones; no signs (0, -1, 1, -2, …). */
function steps(values, of) {
  const n = values.length / of, out = new Int32Array(values.length);
  for (let k = 0; k < of; k++) for (let i = 0; i < n; i++) { const d = values[i * of + k] - (i ? values[(i - 1) * of + k] : 0); if (d > 32767 || d < -32768) throw new Error('a step too wide for the file'); out[k * n + i] = (d << 1) ^ (d >> 31); }
  return planes(out);
}
/** A direction as a place on a square (the sphere as an octahedron, unfolded): two numbers for three. */
function folded(n, most) {
  const out = [];
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.abs(n[i]) + Math.abs(n[i + 1]) + Math.abs(n[i + 2]) || 1; let x = n[i] / l, y = n[i + 1] / l;
    if (n[i + 2] < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
    out.push(Math.round(x * most), Math.round(y * most));
  }
  return out;
}
/** Triangles next to each other in the list next to each other on the car: small steps, and quick to draw. */
export function ordered(m) {
  const n = m.i.length / 3, of = Array.from({ length: m.mat.length }, () => []), done = new Uint8Array(n), out = []; let next = 0;
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) of[m.i[t * 3 + k]].push(t);
  const queue = [];
  while (out.length < n * 3) {
    let t = queue.shift(); while (t !== undefined && done[t]) t = queue.shift();
    if (t === undefined) { while (done[next]) next++; t = next; }
    done[t] = 1; for (let k = 0; k < 3; k++) { const v = m.i[t * 3 + k]; out.push(v); for (const o of of[v]) if (!done[o]) queue.push(o); if (queue.length > 4000) queue.length = 0; }
  }
  return compact({ ...m, i: Uint32Array.from(out) });
}
/** `unit`: how fine the places are, in tenths of a millimetre; `turn`: steps of a normal from the middle of the square to its edge. `inOrder`: its triangles are in a good order already. */
export function pack(mesh, unit = 1, turn = 127, inOrder = false) {
  const m = inOrder ? mesh : ordered(mesh), wide = m.mat.length > 65535, q = Int32Array.from(m.p, (x) => Math.round((x * 10000) / unit));
  for (const x of q) if (x > 32767 || x < -32768) throw new Error('too far from the middle');
  // A corner is the next new point (0), or one seen this many points ago.
  let next = 0; const back = Int32Array.from(m.i, (x) => { const d = next - x; if (d === 0) next++; return d; });
  return { v: m.mat.length, c: m.i.length, u: unit, r: turn, p: steps(q, 3), n: steps(folded(m.n, turn), 2), ...(m.s ? { s: steps(Array.from(m.s, (x) => Math.round(x * 16384)), 2) } : {}), m: b64(Uint8Array.from(m.mat)), a: steps(Array.from(m.ao ?? m.mat.map(() => 1), (x) => Math.round(x * 31)), 1), t: planes(back, wide ? 3 : 2), ...(wide ? { w: 1 } : {}) };
}
