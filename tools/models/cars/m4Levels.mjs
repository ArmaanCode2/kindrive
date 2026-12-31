// How the M4 gets simpler from level to level: signs, lights and tyres each by themselves, for in one pot with the bodywork they lose their shape first (a round badge
// became a hexagon, the red lines of the lamps were gone on Medium); and from far away each kind of material by itself, or the paint fades to grey.
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { openness, simplify, unwoven, weld, WHEEL_DIRS } from '../mesh.mjs';

await MeshoptSimplifier.ready;

/** The mesh in other materials: `to`: from one to another. */
const relooked = (m, to) => ({ ...m, mat: m.mat.map((x) => to[x] ?? x), isle: undefined });
/** Its triangles, without places on pictures. */
function trianglesOf(m) {
  const t = [], of = (l, j) => [l[j * 3], l[j * 3 + 1], l[j * 3 + 2]];
  for (let i = 0; i < m.i.length; i += 3) { const k = [m.i[i], m.i[i + 1], m.i[i + 2]]; t.push({ v: k.map((j) => of(m.p, j)), n: k.map((j) => of(m.n, j)), mat: m.mat[k[1]] === m.mat[k[2]] ? m.mat[k[1]] : m.mat[k[0]] }); }
  return t;
}
/** The same shape, each triangle all of one material: where the simplifier joined two, that of most of its corners. */
function unmixed(m) {
  const out = { ...m, p: [...m.p], n: [...m.n], mat: [...m.mat], s: m.s ? [...m.s] : undefined, i: [...m.i] }, made = new Map();
  for (let t = 0; t < m.i.length; t += 3) {
    const [a, b, c] = [m.i[t], m.i[t + 1], m.i[t + 2]], mat = m.mat[b] === m.mat[c] ? m.mat[b] : m.mat[a];
    for (let k = 0; k < 3; k++) {
      const j = m.i[t + k]; if (m.mat[j] === mat) continue;
      const key = `${j} ${mat}`; let at = made.get(key);
      if (at === undefined) { at = out.mat.length; made.set(key, at); for (let x = 0; x < 3; x++) { out.p.push(m.p[j * 3 + x]); out.n.push(m.n[j * 3 + x]); } if (m.s) out.s.push(m.s[j * 2], m.s[j * 2 + 1]); out.mat.push(mat); }
      out.i[t + k] = at;
    }
  }
  return out;
}
/** The points at the open edges of a mesh: the gaps between the panels of a body run along them. */
function borders(m, key) {
  const times = new Map(), out = new Set();
  for (let t = 0; t < m.i.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const p = key(m.p, m.i[t + a] * 3), q = key(m.p, m.i[t + b] * 3); if (p === q) continue; const k = p < q ? `${p}|${q}` : `${q}|${p}`; times.set(k, (times.get(k) ?? 0) + 1); }
  for (const [k, n] of times) if (n === 1) for (const p of k.split('|')) out.add(p);
  return out;
}
/** About `count` triangles of these: what counts is the shape. */
function far(list, count, error) {
  const q = weld(list); if (q.i.length <= count * 3) return q;
  const [i] = MeshoptSimplifier.simplifyWithAttributes(q.i, q.p, 3, q.n, 3, [0.12, 0.12, 0.12], null, count * 3, error, ['Prune', 'Permissive', 'ErrorAbsolute']);
  // (A triangle that reaches from one material to another is of one of them, not something between both.)
  return weld(trianglesOf({ ...q, i }));
}
/**
 * What bakeCar.mjs counts triangles with (`counts`): it asks a list for its levels and gets those made here. `groups`: [{ name, mats (null: all that is left), where (of a triangle), counts (0: none at that level), error, soft,
 * seams: at so many of the finest levels the open edges stay as they are, own (level, how much sky it sees): a mesh made by hand, or null }], each out of what the ones before left. `low`: other materials for Low, `away`: for far away, `last`: for its triangles once they are made (materials that became one before would let a triangle grow across all of them: one lay over the driver). `drawn`: see unwoven.
 */
export const levels = (of, groups, { sky, drawn, low = {}, away = {}, last = {} }) => ({ map() {
  let rest = of(); const block = sky.block?.(rest), one = [[], [], [], []], said = [], key = (p, o = 0) => `${Math.round(p[o] * 5000)},${Math.round(p[o + 1] * 5000)},${Math.round(p[o + 2] * 5000)}`;
  // Where one group goes on in another its points stay: each gets simpler by itself, and else one would look through the gap between them.
  const kind = new Map(); { let left = rest; groups.forEach((g, k) => { const mine = (t) => (!g.mats || g.mats.includes(t.mat)) && (!g.where || g.where(t)); for (const t of left) if (mine(t)) for (const p of t.v) { const at = key(p), was = kind.get(at); kind.set(at, was === undefined || was === k ? k : -1); } left = left.filter((t) => !mine(t)); }); }
  const held = (m, seams) => { const edge = seams ? borders(m, key) : null; return { ...m, lock: Uint8Array.from({ length: m.mat.length }, (_, i) => { const k = key(m.p, i * 3); return kind.get(k) === -1 || edge?.has(k) ? 1 : 0; }) }; };
  for (const g of groups) {
    const wanted = (t) => (!g.mats || g.mats.includes(t.mat)) && (!g.where || g.where(t)), mine = rest.filter(wanted); rest = rest.filter((t) => !wanted(t)); if (!mine.length) continue;
    let from = weld(mine); const row = [mine.length];
    for (let k = 0; k < 4; k++) {
      if (k === 2 && from.s) from = unwoven(relooked(from, low), drawn);
      const by = g.own?.(k); if (by) { one[k].push(weld(by)); row.push(`${by.length}*`); continue; }
      if (k === 3 && g.apart) { // (each kind of material by itself)
        let left = trianglesOf(relooked(from, away)); for (const [mats, n] of g.apart) { const l = left.filter((t) => !mats || mats.includes(t.mat)); left = left.filter((t) => mats && !mats.includes(t.mat)); if (l.length) { const s = far(l, n, g.error?.[3] ?? 0.2); one[k].push(s); row.push(s.i.length / 3); } }
        continue;
      }
      if (!g.counts[k]) { row.push(0); continue; }
      const s = k === 3 ? far(trianglesOf(relooked(from, away)), g.counts[3], g.error?.[3] ?? 0.2) : simplify(held(from, k < (g.seams ?? 0)), g.counts[k], (g.soft ?? [0.5, 0.5, 0.3])[k], (g.error ?? [0.004, 0.012, 0.03])[k]);
      if (k) from = s; row.push(s.i.length / 3); one[k].push(k === 3 ? relooked(s, last) : unmixed(s));
    }
    said.push(`${g.name} ${row.join(' ')}`);
  }
  console.log('   ', said.join(' | '));
  return one.map((parts, k) => {
    const m = { p: [], n: [], mat: [], s: [], i: [] };
    for (const q of parts) { const base = m.mat.length; for (const x of q.p) m.p.push(x); for (const x of q.n) m.n.push(x); for (const x of q.mat) m.mat.push(x); if (q.s) for (const x of q.s) m.s.push(x); else for (let i = 0; i < q.mat.length * 2; i++) m.s.push(0); for (const x of q.i) m.i.push(x + base); }
    const s = { p: Float32Array.from(m.p), n: Float32Array.from(m.n), mat: m.mat, s: k < 3 ? Float32Array.from(m.s) : undefined, i: Uint32Array.from(m.i) }; s.ao = sky.sky(s, block); return s;
  });
} });
/** How much sky the points of a part see. In the cabin never less than a part of it: the model has no dark corners at all, and its red leather and seams are to be seen down to the floor. */
export const SKY = {
  body: { block: (l) => simplify(weld(l), 16000), sky: (s, b) => openness(s, [b]) },
  cabin: { block: (l) => simplify(weld(l), 16000), sky: (s, b) => openness(s, [b], undefined, 0.02).map((x) => 0.4 + 0.6 * x) },
  wheel: { block: (l) => simplify(weld(l), 6000, 0.4), sky: (s, b) => openness(s, [b], WHEEL_DIRS).map((x) => 0.12 + 0.88 * x) },
  steering: { block: (l) => simplify(weld(l), 6000), sky: (s, b) => openness(s, [b], undefined, 0.05).map((x) => 0.4 + 0.6 * x) },
  plain: { sky: (s) => s.mat.map(() => 1) },
};

/** A ring round the axle, seen from outside (+X): from radius `a` at `xa` to radius `b` at `xb`; its normals lean `up` (1: straight out from the axle). */
function ring(a, xa, b, xb, up, mat, round) {
  const out = [], at = (r, x, i) => { const w = (i / round) * Math.PI * 2; return [x, r * Math.cos(w), r * Math.sin(w)]; }, n = (i) => { const w = (i / round) * Math.PI * 2; return [Math.sqrt(1 - up * up), up * Math.cos(w), up * Math.sin(w)]; };
  for (let i = 0; i < round; i++) for (const [v, m] of [[[at(a, xa, i), at(b, xb, i), at(b, xb, i + 1)], [n(i), n(i), n(i + 1)]], [[at(a, xa, i), at(b, xb, i + 1), at(a, xa, i + 1)], [n(i), n(i + 1), n(i + 1)]]]) {
    const e = v[1].map((x, k) => x - v[0][k]), f = v[2].map((x, k) => x - v[0][k]), c = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; if (Math.hypot(...c) < 1e-9) continue;
    if (c[0] * m[0][0] + c[1] * m[0][1] + c[2] * m[0][2] < 0) { v.reverse(); m.reverse(); } out.push({ v, n: m, mat });
  }
  return out;
}
/** The wheel from far away (radius 1, half its width 0.3): rings, for ten thin spokes are less than a point of the picture there. */
export const plainWheel = ({ tyre, rim, dark }) => [ring(0, 0.1, 0.24, 0.12, 0, rim, 10), ring(0.24, 0.06, 0.62, 0.1, 0.1, dark, 12), ring(0.62, 0.16, 0.81, 0.24, 0.3, rim, 14), ring(0.81, 0.27, 0.93, 0.28, 0.2, tyre, 14), ring(0.93, 0.28, 1, 0.2, 0.8, tyre, 14), ring(1, 0.2, 1, -0.28, 1, tyre, 14)].flat();
