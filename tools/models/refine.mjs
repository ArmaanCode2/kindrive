// What a car's recipe (cars/<id>.mjs) needs beside bakeCar.mjs when its model is big or has signs, badges and thin polished parts:
// what nobody sees goes, each material is made simpler by itself, hollows of badges are pressed flat, writing becomes small
// sheets. Lists of triangles { v: 3 points, n: 3 normals, mat }, in the car's space (metres, y = 0 the road, +Z ahead, +X left).
import { writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { compact, openness, simplify, weld, WHEEL_DIRS } from './mesh.mjs';
import { around, seen } from './seen.mjs';

await MeshoptSimplifier.ready;
export { around, seen };

export const key = (p) => `${Math.round(p[0] * 5000)},${Math.round(p[1] * 5000)},${Math.round(p[2] * 5000)}`;
/** The name of the thing a triangle belongs to. (The last name on its path has its material in it.) */
export const nodeOf = (o) => o.split('/').at(-2);
export const sizeOf = (b) => Math.max(b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]);
/** Is this whole piece in the box (left and right alike)? x0 to x1 counts from the middle outwards. */
export const within = (b, x0, x1, y0, y1, z0, z1) => {
  if (!b) return false;
  const [lo, hi] = b.lo[0] > -0.001 ? [b.lo[0], b.hi[0]] : b.hi[0] < 0.001 ? [-b.hi[0], -b.lo[0]] : [0, Math.max(-b.lo[0], b.hi[0])];
  return lo >= x0 && hi <= x1 && b.lo[1] >= y0 && b.hi[1] <= y1 && b.lo[2] >= z0 && b.hi[2] <= z1;
};
/** The same triangle on the other side of the car. */
export const other = (t) => ({ mat: t.mat, v: t.v.map(([x, y, z]) => [-x, y, z]).reverse(), n: t.n.map(([x, y, z]) => [-x, y, z]).reverse() });
/** Turned round: seen from the other side. */
export const flipped = (t) => ({ mat: t.mat, v: [...t.v].reverse(), n: t.n.map((n) => n.map((x) => -x)).reverse() });
const cross = (a, b, c) => { const e = b.map((x, j) => x - a[j]), g = c.map((x, j) => x - a[j]); return [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]]; };
const unit = (n) => { const d = Math.hypot(...n) || 1; return n.map((x) => x / d); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// ------------------------------------------------------------------ shapes made by hand

/** A flat (or nearly flat) face with these corners, bulging everywhere, that looks along `n` (or along `normals`, one for each corner). */
export function face(points, n, mat, normals = null) {
  const out = [];
  for (let i = 1; i + 1 < points.length; i++) { const k = [0, i, i + 1]; let v = k.map((j) => points[j]), m = k.map((j) => (normals ? normals[j] : n)); if (dot(cross(...v), n) < 0) { v = v.reverse(); m = m.reverse(); } out.push({ v, n: m.map(unit), mat }); }
  return out;
}
/** The same on both sides of the car. */
export const faces = (points, n, mat) => { const l = face(points, n, mat); return [...l, ...l.map(other)]; };
/** A sheet nu x nv out of `at(u, v)`, seen from the side `n` is on; its normals follow its shape. */
export function sheet(nu, nv, at, n, mat) {
  const p = Array.from({ length: nu + 1 }, (_, i) => Array.from({ length: nv + 1 }, (_, k) => at(i / nu, k / nv))), far = (i, k) => p[Math.min(nu, Math.max(0, i))][Math.min(nv, Math.max(0, k))];
  const normal = (i, k) => { const a = far(i + 1, k).map((x, j) => x - far(i - 1, k)[j]), b = far(i, k + 1).map((x, j) => x - far(i, k - 1)[j]), r = unit([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]), to = typeof n === 'function' ? n(i / nu, k / nv) : n; return dot(r, to) < 0 ? r.map((x) => -x) : r; }, out = [];
  for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) for (const c of [[[i, k], [i + 1, k], [i + 1, k + 1]], [[i, k], [i + 1, k + 1], [i, k + 1]]]) { const m = c.map((q) => normal(...q)), v = c.map((q) => p[q[0]][q[1]]), s = cross(...v), sum = m[0].map((_, j) => m[0][j] + m[1][j] + m[2][j]); out.push(dot(s, sum) < 0 ? { v: v.reverse(), n: m.reverse(), mat } : { v, n: m, mat }); }
  return out;
}
/** A three.js shape as such a list. `to`: moves its points and normals (a three.js matrix). */
export function solid(g, mat, to = null) {
  if (to) g.applyMatrix4(to); const p = g.getAttribute('position'), n = g.getAttribute('normal'), at = g.index ? g.index.array : Array.from({ length: p.count }, (_, i) => i), out = [];
  for (let i = 0; i < at.length; i += 3) { const k = [at[i], at[i + 1], at[i + 2]], v = k.map((j) => [p.getX(j), p.getY(j), p.getZ(j)]); if (Math.hypot(...cross(...v)) < 1e-12) continue; out.push({ v, n: k.map((j) => [n.getX(j), n.getY(j), n.getZ(j)]), mat }); }
  return out;
}

// ------------------------------------------------------------------ simpler

/**
 * `list` with about `count` triangles: only its shape counts, no point moves more than the first of `errors` that is enough. Each corner then gets the
 * normal of all faces round it that look nearly the same way (`edge`: cosine), so that edges stay edges.
 */
export function plain(list, count, errors, edge = 0.7, hold = null) {
  const m = weld(list.map((t) => ({ ...t, n: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] }))); let index = m.i, still = null;
  // `hold`: { where, count, error }: this place gets simpler by itself first, and then stays as it is while the rest does.
  const less = (to, e, lock) => (lock ? MeshoptSimplifier.simplifyWithAttributes(index, m.p, 3, Float32Array.from(m.n), 3, [0, 0, 0], lock, to, e, ['Prune', 'ErrorAbsolute']) : MeshoptSimplifier.simplify(index, m.p, 3, to, e, ['Prune', 'ErrorAbsolute']))[0];
  if (hold) {
    still = Uint8Array.from({ length: m.p.length / 3 }, (_, i) => (hold.where([m.p[i * 3], m.p[i * 3 + 1], m.p[i * 3 + 2]]) ? 1 : 0)); let mine = 0; for (let t = 0; t < index.length; t += 3) if (still[index[t]] || still[index[t + 1]] || still[index[t + 2]]) mine++;
    index = less(index.length - Math.max(0, mine - hold.count) * 3, hold.error, still.map((x) => 1 - x));
  }
  for (const e of errors) if (index.length > count * 3.4) { const l = less(Math.floor(count) * 3, e, still); if (l.length > count * 1.8) index = l; }
  const sides = [], round = new Map(), of = (i) => [m.p[i * 3], m.p[i * 3 + 1], m.p[i * 3 + 2]];
  for (let t = 0; t < index.length; t += 3) {
    const k = [index[t], index[t + 1], index[t + 2]], v = k.map(of), n = cross(...v), d = Math.hypot(...n); if (d < 1e-10) continue;
    const f = { k, v, n, unit: n.map((x) => x / d), mat: m.mat[k[0]] }; sides.push(f); for (const i of k) { let l = round.get(i); if (!l) round.set(i, (l = [])); l.push(f); }
  }
  return sides.map(({ k, v, unit: u, mat }) => ({ v, mat, n: k.map((i) => { const s = [0, 0, 0]; for (const o of round.get(i)) if (dot(o.unit, u) > edge) for (let j = 0; j < 3; j++) s[j] += o.n[j]; return unit(s); }) }));
}
/** `list` with about `share` of its triangles, no point more than `error` metres off; materials and sharp edges stay as they are. */
export function simpler(list, share, error, soft = 0.4) {
  if (list.length < 50) return list;
  const m = weld(list), [index] = MeshoptSimplifier.simplifyWithAttributes(m.i, m.p, 3, m.n, 3, [soft, soft, soft], null, Math.floor(m.i.length * share / 3) * 3, error, ['Prune', 'ErrorAbsolute']), out = [], of = (l, i) => [l[i * 3], l[i * 3 + 1], l[i * 3 + 2]];
  for (let t = 0; t < index.length; t += 3) { const k = [index[t], index[t + 1], index[t + 2]]; out.push({ v: k.map((i) => of(m.p, i)), n: k.map((i) => of(m.n, i)), mat: m.mat[k[0]] }); }
  return out;
}
/**
 * One normal for all corners of a material that meet in a point and face nearly the same way (within `cos`). A model has
 * thousands of points whose corners differ by a hair: each would count as a sharp edge, and those are not made simpler.
 */
export function smooth(list, cos = 0.9) {
  const at = new Map(); for (const t of list) t.v.forEach((p, k) => { const a = `${key(p)} ${t.mat}`; let l = at.get(a); if (!l) at.set(a, (l = [])); l.push([t, k]); });
  for (const l of at.values()) { const sums = []; for (const [t, k] of l) { const n = t.n[k]; let s = sums.find((q) => dot(q.n, n) / (Math.hypot(...q.n) * Math.hypot(...n) || 1) > cos); if (!s) sums.push((s = { n: [0, 0, 0], of: [] })); for (let j = 0; j < 3; j++) s.n[j] += n[j]; s.of.push([t, k]); } for (const s of sums) { const n = unit(s.n); for (const [t, k] of s.of) t.n[k] = n; } }
}
/** Each material by itself, before anything is left out: what has holes where nobody sees it cannot be made simpler any more. Those in `dull` take a millimetre more or less (`error`), paint and lamps do not. */
export function thin(list, dull, { fine = 0.0004, coarse = 0.0008, keep = [] } = {}) {
  const by = new Map(), out = []; for (const t of list) { let l = by.get(t.mat); if (!l) by.set(t.mat, (l = [])); l.push(t); }
  for (const [mat, l] of by) for (const t of keep.includes(mat) ? l : dull.includes(mat) ? plain(l, l.length * 0.03, [coarse], 0.6) : simpler(l, 0.05, fine)) out.push(t);
  return out;
}
/** The size of the connected piece each triangle belongs to. */
function piecesOf(list) {
  const up = [], ids = new Map(), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, of = list.map((t) => t.v.map((p) => { const k = key(p); if (!ids.has(k)) { ids.set(k, up.length); up.push(up.length); } return ids.get(k); }));
  for (const [a, b, c] of of) { up[root(b)] = root(a); up[root(c)] = root(a); }
  const boxes = new Map(); list.forEach((t, i) => { const r = root(of[i][0]); let b = boxes.get(r); if (!b) boxes.set(r, (b = { lo: [9, 9, 9], hi: [-9, -9, -9] })); for (const p of t.v) for (let j = 0; j < 3; j++) { b.lo[j] = Math.min(b.lo[j], p[j]); b.hi[j] = Math.max(b.hi[j], p[j]); } });
  return (i) => boxes.get(root(of[i][0]));
}
/** `list` without its pieces that are smaller than `least` metres. */
export function large(list, least) { const box = piecesOf(list); return list.filter((_, i) => sizeOf(box(i)) >= least); }
/** A level the tool has made, with these triangles as they are: it would leave out such small things first. */
export function and(m, tris, light = 0.9) {
  const w = weld(tris), n = m.mat.length;
  return { p: Float32Array.from([...m.p, ...w.p]), n: Float32Array.from([...m.n, ...w.n]), mat: [...m.mat, ...w.mat], ao: [...m.ao, ...w.mat.map(() => light)], i: Uint32Array.from([...m.i, ...Array.from(w.i, (x) => x + n)]) };
}
/** A simple level with fewer points: those of one place and material that look nearly the same way (`edge`: cosine) are one, with one normal. Half of its weight on the way are points that stand there two or three times. */
export function fewer(m, edge, paint = 0) {
  const at = new Map(), now = [], out = { p: [], n: [], mat: [], ao: [], i: [] }, sums = [];
  for (let k = 0; k < m.mat.length; k++) {
    const p = [m.p[k * 3], m.p[k * 3 + 1], m.p[k * 3 + 2]], n = [m.n[k * 3], m.n[k * 3 + 1], m.n[k * 3 + 2]], id = `${key(p)} ${m.mat[k]}`; let l = at.get(id); if (!l) at.set(id, (l = []));
    let q = l.find((o) => dot(o.n, n) / (Math.hypot(...o.n) || 1) > (m.mat[k] === paint ? Math.max(edge, 0.6) : edge)); if (!q) { q = { n: [0, 0, 0], ao: 0, count: 0, id: sums.length, p, mat: m.mat[k] }; sums.push(q); l.push(q); }
    for (let j = 0; j < 3; j++) q.n[j] += n[j]; q.ao += m.ao[k]; q.count++; now.push(q.id);
  }
  for (const q of sums) { out.p.push(...q.p); out.n.push(...unit(q.n)); out.mat.push(q.mat); out.ao.push(q.ao / q.count); }
  for (let t = 0; t < m.i.length; t += 3) { const k = [now[m.i[t]], now[m.i[t + 1]], now[m.i[t + 2]]]; if (k[0] !== k[1] && k[1] !== k[2] && k[0] !== k[2]) out.i.push(...k); }
  return compact({ ...out, p: Float32Array.from(out.p), n: Float32Array.from(out.n), i: Uint32Array.from(out.i) });
}

/**
 * The tool has no entry for a level made in a way of its own, so such are handed in where the levels are counted: `own(k, s, before)` gets the
 * tool's level k and the one before, and gives another one or null.
 */
export const withOwn = (counts, own) => Object.assign([...counts], { map(f) { let before = null; return [...counts].map((n, k) => { const s = f(n, k), mine = own(k, s, before); before = s; return mine ?? s; }); } });

/**
 * A level out of `list`, each kind of material by itself (in one pot the many small edges of black plastic take all triangles, and the paint gets
 * dents; from far away it would fade to grey). `shares`, each takes its part of what the ones before left: { mats (null: all), where (a place on the car: there only), counts, errors (m), small (pieces under this size go, m), dull: only the shape
 * counts, soft: how much bending counts, edge, hold: { where, counts, errors } (small things on a big face, like the handle on a door: see plain) }, by level; no count at a level: none of it there. `keep`: materials that stay as they are. `extra`: triangles beside them.
 */
export function made(list, shares, level, { keep = [], extra = [], what = '' } = {}) {
  const out = { p: [], n: [], mat: [], i: [] }, said = []; let rest = list.filter((t) => !keep.includes(t.mat));
  const put = (c) => { const base = out.mat.length; for (const x of c.p) out.p.push(x); for (const x of c.n) out.n.push(x); for (const x of c.mat) out.mat.push(x); for (const x of c.i) out.i.push(x + base); said.push(c.i.length / 3); };
  for (const s of shares) {
    const aim = s.counts[level], error = s.errors[level], mine = (t) => (!s.mats || s.mats.includes(t.mat)) && (!s.where || s.where(t.v[0])); let l = rest.filter(mine); rest = rest.filter((t) => !mine(t));
    if (!aim) { said.push(0); continue; } if (s.small?.[level]) l = large(l, s.small[level]); if (!l.length) { said.push(0); continue; }
    // On High paint and lamps keep the normals of the model; on the simpler levels all is taken by its shape, which holds together much longer.
    if (level || s.dull) { put(weld(plain(l, aim, [1, 1.7, 2.5, 4, 6, 9, 14].map((x) => x * error), s.edge ?? [0.7, 0.7, 0.55, 0.4][level], s.hold?.counts[level] ? { where: s.hold.where, count: s.hold.counts[level], error: s.hold.errors[level] } : null))); continue; }
    const m = weld(l), soft = s.soft ?? 0.3; let index = m.i;
    for (const [share, times, how] of [[1, 1, ['Prune']], [0.3, 1, ['Prune', 'Permissive']], [0.1, 5, ['Permissive']]]) if (index.length > aim * 3.4) [index] = MeshoptSimplifier.simplifyWithAttributes(index, m.p, 3, m.n, 3, [soft * share, soft * share, soft * share], null, aim * 3, error * times, ['ErrorAbsolute', ...how]);
    put(compact({ ...m, i: index }));
  }
  const same = list.filter((t) => keep.includes(t.mat)); if (same.length) put(weld(same)); if (extra.length) put(weld(extra));
  console.log(what, level, said.join(' + '), '=', out.i.length / 3); return { p: Float32Array.from(out.p), n: Float32Array.from(out.n), mat: out.mat, i: Uint32Array.from(out.i) };
}
/** How nearly alike normals have to be to become one, on each level; 1: they stay. */
export const EDGE = [1, 0.8, 0.35, 0.2];
/** The same with the sky each point sees past `list` (`slack`: m). `block`: kept from call to call. */
export function madeLit(list, shares, level, o, block, slack) {
  block.of ??= simplify(weld(list), 16000); const m = made(list, shares, level, o), s = { ...m, ao: openness(m, [block.of], undefined, slack) };
  return level ? fewer(s, EDGE[level]) : s;
}
/**
 * A wheel's level in the space of a packed wheel (bakeCar.mjs: 1 = radius of the tyre, half its width 0.3) out of `rims` in the car's space. `at`: { at, radius, width }.
 * `shares`: [materials, count, how far it has to look outward (-3..3)]. `extra`: more, in that space.
 */
export function wheelLevel(rims, { at, radius, width }, shares, extra = []) {
  const packed = rims.map((t) => ({ mat: t.mat, v: t.v.map((p) => [(p[0] - at[0]) / width * 0.6, (p[1] - at[1]) / radius, (p[2] - at[2]) / radius]), n: t.n })), out = [...extra];
  for (const [mats, count, turned = -3] of shares) if (count) out.push(...plain(packed.filter((t) => mats.includes(t.mat) && t.n[0][0] + t.n[1][0] + t.n[2][0] > turned), count, [0.008, 0.02, 0.04, 0.08, 0.15], 0.5));
  const m = weld(out); return { ...m, ao: openness(m, [simplify(weld([...packed, ...extra]), 6000, 0.4)], WHEEL_DIRS).map((x) => 0.12 + 0.88 * x) };
}
/** From far away the tyre of the game is a little too small, the more so the higher its side is: a plain band brings it down to the road. */
export const farBand = (mat) => Array.from({ length: 8 }, (_, i) => { const [a, b] = [i, i + 1].map((k) => [Math.sin(k * Math.PI / 4), Math.cos(k * Math.PI / 4)]), c = [[-0.24, ...a], [0.24, ...a], [0.24, ...b], [-0.24, ...b]], n = [[0, ...a], [0, ...a], [0, ...b], [0, ...b]]; return [[0, 1, 2], [0, 2, 3]].map((k) => ({ v: k.map((j) => c[j]), n: k.map((j) => n[j]), mat })); }).flat();

// ------------------------------------------------------------------ badges and signs

/**
 * Presses a hollow (or a bump) flat: every point of `near` with |x| < `wide` and y from `low` to `high`, as `to` sees it (looking along +Z), moves onto the
 * sheet between what is left and right of it. No triangle is lost, so there is no hole. `from`: the way back. `cover`: { list, mat }: a sheet of its own over the place, too.
 */
export function flatten(near, to, from, wide, low, high, cover = null) {
  const turn = (f, n) => { const a = f(n), b = f([0, 0, 0]); return a.map((x, k) => x - b[k]); }, was = near.map((t) => ({ v: t.v.map(to), n: t.n.map((n) => turn(to, n)) })).filter((t) => t.n.every((n) => n[2] < -0.3) && t.v.some((p) => Math.abs(p[0]) < wide * 2 && p[1] > low - 0.03 && p[1] < high + 0.03));
  /** The outermost place at x, y. */
  const at = (x, y) => { let best = null; for (const { v: [a, b, c], n } of was) { const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(d) < 1e-12) continue; const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d, w = 1 - u - v; if (u < -0.001 || v < -0.001 || w < -0.001) continue; const z = u * a[2] + v * b[2] + w * c[2]; if (!best || z < best.z) best = { z, n: [0, 1, 2].map((k) => u * n[0][k] + v * n[1][k] + w * n[2][k]) }; } return best; };
  const rows = new Map(), row = (y) => { const k = Math.round(y * 1e5); if (!rows.has(k)) rows.set(k, [at(wide, y), at(-wide, y)]); return rows.get(k); }; let moved = 0;
  for (const t of near) t.v.forEach((q, k) => {
    const p = to(q); if (Math.abs(p[0]) >= wide || p[1] <= low || p[1] >= high) return;
    const [a, b] = row(p[1]); if (!a || !b || p[2] > Math.min(a.z, b.z) + 0.03) return; const s = (p[0] + wide) / (2 * wide);
    t.v[k] = from([p[0], p[1], b.z + (a.z - b.z) * s]); t.n[k] = turn(from, a.n.map((x, j) => b.n[j] + (x - b.n[j]) * s)); moved++;
  });
  if (cover) for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
    const p = (a, b) => { const y = low + (high - low) * b / 6, [l, r] = row(y), s = a / 6; return l && r ? { v: from([wide * (2 * s - 1), y, r.z + (l.z - r.z) * s - 0.0003]), n: turn(from, l.n.map((x, k) => r.n[k] + (x - r.n[k]) * s)) } : null; }, c = [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)];
    if (c.every(Boolean)) for (const k of [[0, 2, 1], [0, 3, 2]]) cover.list.push({ v: k.map((q) => c[q].v), n: k.map((q) => c[q].n), mat: cover.mat });
  }
  console.log('flat:', moved, 'points'); return moved;
}

/**
 * What is written on switches and dash, as small sheets. Signs come as sheets with a picture that is clear round the writing: each is cut into rows of `high` metres, and
 * what is not clear in a row becomes a strip. `list`: { q (part of the model), tris: [[a, b, c] indices], at(i): place in the car, normal([a, b, c]): where it looks, mirror: the piece moves to the other
 * side as it is, since nobody can read mirror writing }. `look(rgb)`: its material, or null.
 */
export function written(list, colorAt, look, high) {
  const out = [];
  for (const { q, tris, at, normal, mirror } of list) {
    const xs = tris.flat().map((i) => at(i)[0]), shift = mirror ? -(Math.min(...xs) + Math.max(...xs)) : 0;
    for (const k of tris) {
      const v = k.map((i) => { const p = at(i); return [p[0] + shift, p[1], p[2]]; }), w = k.map((i) => [q.uv[i * 2], q.uv[i * 2 + 1]]), n = unit(normal(k));
      const d = (w[1][1] - w[2][1]) * (w[0][0] - w[2][0]) + (w[2][0] - w[1][0]) * (w[0][1] - w[2][1]); if (Math.abs(d) < 1e-9) continue;
      const place = (a, b) => { const x = ((w[1][1] - w[2][1]) * (a - w[2][0]) + (w[2][0] - w[1][0]) * (b - w[2][1])) / d, y = ((w[2][1] - w[0][1]) * (a - w[2][0]) + (w[0][0] - w[2][0]) * (b - w[2][1])) / d; return [0, 1, 2].map((j) => x * v[0][j] + y * v[1][j] + (1 - x - y) * v[2][j] + n[j] * 0.0003); };
      const o = place(w[0][0], w[0][1]), far = (a, b) => Math.hypot(...place(w[0][0] + a, w[0][1] + b).map((x, j) => x - o[j])) / 0.01, along = high * 0.4 / far(0.01, 0), step = high / far(0, 0.01), low = Math.min(...w.map((x) => x[1])), rows = Math.max(1, Math.round((Math.max(...w.map((x) => x[1])) - low) / step));
      for (let r = 0; r < rows; r++) {
        const b = low + (r + 0.5) * step, hits = []; for (let i = 0; i < 3; i++) { const [p, e] = [w[i], w[(i + 1) % 3]]; if ((p[1] < b) !== (e[1] < b)) hits.push(p[0] + (e[0] - p[0]) * (b - p[1]) / (e[1] - p[1])); }
        if (hits.length < 2) continue; const from = Math.min(...hits), to = Math.max(...hits), steps = Math.max(1, Math.round((to - from) / along)); let start = -1, sum = [0, 0, 0], count = 0;
        for (let i = 0; i <= steps; i++) {
          const c = i < steps ? colorAt(q, from + (to - from) * (i + 0.5) / steps, b) : null, on = c && c[3] > 0.5;
          if (on) { if (start < 0) { start = i; sum = [0, 0, 0]; count = 0; } for (let j = 0; j < 3; j++) sum[j] += c[j]; count++; }
          else if (start >= 0) {
            const mat = look(sum.map((x) => x / count)), a0 = from + (to - from) * start / steps, a1 = from + (to - from) * i / steps, c4 = [place(a0, b - step / 2), place(a1, b - step / 2), place(a1, b + step / 2), place(a0, b + step / 2)]; start = -1; if (mat === null) continue;
            for (const m of dot(cross(c4[0], c4[1], c4[2]), n) < 0 ? [[0, 2, 1], [0, 3, 2]] : [[0, 1, 2], [0, 2, 3]]) out.push({ v: m.map((j) => c4[j]), n: m.map(() => n), mat });
          }
        }
      }
    }
  }
  return out;
}
/** The connected pieces of a part of the model: [{ tris, lo, hi (in the car), uv: [u0, v0, u1, v1] }]. `at(i)`: place of a point in the car. */
export function piecesIn(q, at) {
  const up = [], root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, ids = new Map(), of = Array.from({ length: q.p.length / 3 }, (_, i) => { const k = key(at(i)); if (!ids.has(k)) { ids.set(k, up.length); up.push(up.length); } return ids.get(k); });
  for (let t = 0; t < q.i.length; t += 3) { up[root(of[q.i[t + 1]])] = root(of[q.i[t]]); up[root(of[q.i[t + 2]])] = root(of[q.i[t]]); }
  const all = new Map(); for (let t = 0; t < q.i.length; t += 3) { const r = root(of[q.i[t]]); if (!all.has(r)) all.set(r, []); all.get(r).push([q.i[t], q.i[t + 1], q.i[t + 2]]); }
  return [...all.values()].map((tris) => { const l = tris.flat(), p = l.map(at), least = (f) => Math.min(...l.map(f)), most = (f) => Math.max(...l.map(f)); return { tris, lo: [0, 1, 2].map((j) => Math.min(...p.map((x) => x[j]))), hi: [0, 1, 2].map((j) => Math.max(...p.map((x) => x[j]))), uv: q.uv ? [least((i) => q.uv[i * 2]), least((i) => q.uv[i * 2 + 1]), most((i) => q.uv[i * 2]), most((i) => q.uv[i * 2 + 1])] : null }; });
}

// ------------------------------------------------------------------ what nobody sees

/** Marks the neighbours of what is marked, too: the head moves a little. */
export function next(list, marked) { const at = new Set(); list.forEach((t, i) => { if (marked[i]) t.v.forEach((p) => at.add(key(p))); }); list.forEach((t, i) => { if (t.v.some((p) => at.has(key(p)))) marked[i] = 1; }); }

/**
 * Leaves out what cannot be seen from anywhere, and makes simple what is only seen from below or from the back seats. `wheels`: { at: [x, y, z], radius, half: half its
 * width }, on both sides, they fill their arches; `eyes`: places of the heads in front, `others`: of those in the back; `frames(t)`: what of the body the driver sees too (the
 * game cuts it off just ahead of them: playerModels.ts, hood), it goes to the cabin as well.
 */
export function hidden(bins, { wheels, eyes, others, frames }) {
  const discs = []; for (const { at: [x, y, z], radius, half } of wheels) for (const s of [1, -1]) for (const w of [x - half * 0.75, x + half * 0.7]) for (let i = 0; i < 20; i++) { const p = (k) => [s * w, y + radius * 0.97 * Math.sin(k * Math.PI / 10), z + radius * 0.97 * Math.cos(k * Math.PI / 10)]; discs.push({ v: [[s * w, y, z], p(i), p(i + 1)] }); }
  const inside = [...bins.cabin, ...bins.shell, ...bins.steering], top = seen(bins.body, [...inside, ...discs], around(44, -0.12), []), below = seen(bins.body, [...inside, ...discs], around(20, -1).filter((d) => d[1] < -0.12), []);
  const body = simpler(bins.body.filter((_, i) => top[i]), 0.04, 0.008), said = Object.fromEntries(['body', 'cabin', 'shell', 'steering'].map((k) => [k, [bins[k].length]])); next(bins.body, top);
  for (const part of ['cabin', 'shell']) {
    if (!bins[part].length) continue;
    const rest = [...body, ...(part === 'cabin' ? bins.shell : bins.cabin)], front = seen(bins[part], [...rest, ...bins.steering], [], eyes, 0.003), back = seen(bins[part], [...rest, ...bins.steering], [], others, 0.003), out = seen(bins[part], rest, around(16, 0), [], 0.003);
    next(bins[part], front);
    const first = bins[part].filter((_, i) => front[i]), second = bins[part].filter((_, i) => !front[i] && (back[i] || out[i])); said[part].push(first.length, second.length);
    bins[part] = [...first, ...simpler(second, 0.3, 0.006)];
  }
  if (bins.steering.length) { const wheel = seen(bins.steering, [], around(60, -0.6).filter((d) => d[2] < 0.35), [], 0.002); bins.steering = bins.steering.filter((_, i) => wheel[i]); said.steering.push(bins.steering.length); }
  const up = bins.body.filter((_, i) => top[i]), under = bins.body.filter((_, i) => !top[i] && below[i]); said.body.push(up.length, under.length);
  bins.body = [...up, ...simpler(under, 0.15, 0.03)];
  const seenToo = bins.body.filter(frames), near = seen(seenToo, [...bins.cabin, ...bins.shell], [], eyes, 0.002); next(seenToo, near);
  bins.cabin.push(...simpler(seenToo.filter((_, i) => near[i]), 0.3, 0.001, 0.15)); said.cabin.push(bins.cabin.length);
  console.log('seen', JSON.stringify(said));
}

/**
 * The inside as it shows through the windows is a simple one (playerModels.ts, inside), and its points move some millimetres: near the outer skin it would come through thin
 * pillars. So the simple levels lie `by` metres further in, beside `side` and over `top`.
 */
export function inward(m, side, top, by = 0.012) {
  for (let i = 0; i < m.p.length; i += 3) { const x = Math.abs(m.p[i]), y = m.p[i + 1]; if (x > side && y > 0.45) m.p[i] -= Math.sign(m.p[i]) * by * Math.min(1, (x - side) / 0.06); if (y > top) m.p[i + 1] -= by * Math.min(1, (y - top) / 0.06); }
  return m;
}

/** The outermost place of `list` at (x, y), seen along the car: from ahead (`way` 1) or from behind (-1); null: nothing there. */
export function outermost(list, way) {
  const cells = new Map(), S = 0.04; for (const t of list) { const xs = t.v.map((p) => p[0]), ys = t.v.map((p) => p[1]); for (let i = Math.floor(Math.min(...xs) / S); i <= Math.floor(Math.max(...xs) / S); i++) for (let j = Math.floor(Math.min(...ys) / S); j <= Math.floor(Math.max(...ys) / S); j++) { const k = i * 1000 + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t.v); } }
  return (x, y) => { let best = null; for (const [a, b, c] of cells.get(Math.floor(x / S) * 1000 + Math.floor(y / S)) ?? []) { const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(d) < 1e-12) continue; const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d; if (u < -0.001 || v < -0.001 || u + v > 1.001) continue; const z = u * a[2] + v * b[2] + (1 - u - v) * c[2]; if (best === null || z * way > best * way) best = z; } return best; };
}

/** For finding a hole: what of `list` a line along `axis` (0: from the side, 1: from above, 2: along the car) meets at each of `spots` ([the two other places]), said on the console. */
export function probe(name, list, axis, spots) {
  const [i, j] = [[1, 2], [0, 2], [0, 1]][axis];
  for (const s of spots) { const l = []; for (const t of list) { const [a, b, c] = t.v, d = (b[j] - c[j]) * (a[i] - c[i]) + (c[i] - b[i]) * (a[j] - c[j]); if (Math.abs(d) < 1e-12) continue; const u = ((b[j] - c[j]) * (s[0] - c[i]) + (c[i] - b[i]) * (s[1] - c[j])) / d, v = ((c[j] - a[j]) * (s[0] - c[i]) + (a[i] - c[i]) * (s[1] - c[j])) / d; if (u >= 0 && v >= 0 && u + v <= 1) l.push([u * a[axis] + v * b[axis] + (1 - u - v) * c[axis], t.mat, Math.sign(cross(...t.v)[axis])]); } console.log(name, s.join(), l.sort((p, q) => q[0] - p[0]).map(([x, m, w]) => `${x.toFixed(3)} (${m}${w < 0 ? ' away' : ''})`).join(', ')); }
}

/** STAGE=<file>: what goes to the last step is written there, so that its numbers can be tried without reading the model again. */
export function stage(lists) { if (process.env.STAGE) writeFileSync(process.env.STAGE, JSON.stringify(lists)); }
