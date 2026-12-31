// What a baked car has in a box: connected pieces with their material, triangles and box. node temp/tools/cars/inbox.mjs <id> <level 0..3> <part> <x0,x1,y0,y1,z0,z1> [least triangles] (x: absolute; a triangle counts when its middle is inside)
import { unpackMesh } from '../../../src/render/models/pack.ts';
const [id, level, part, box, min = '1'] = process.argv.slice(2), B = box.split(',').map(Number), names = Object.keys((await import(`../../../tools/models/cars/${id}.mjs`)).default.looks);
const file = await import(`../../../src/render/models/${id}${['Fine', 'Mid', '', ''][level]}.ts`), set = level < 2 ? file.PARTS : level === '2' ? file.PACK.low : file.PACK.far, r = unpackMesh(set[part]);
const n = r.m.length, up = Int32Array.from({ length: n }, (_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, at = new Map();
for (let i = 0; i < n; i++) { const k = [0, 1, 2].map((j) => Math.round(r.p[i * 3 + j] * 2000)).join() + ',' + r.m[i], o = at.get(k); if (o === undefined) at.set(k, i); else up[root(i)] = root(o); }
for (let t = 0; t < r.t.length; t += 3) { up[root(r.t[t + 1])] = root(r.t[t]); up[root(r.t[t + 2])] = root(r.t[t]); }
const all = new Map();
for (let t = 0; t < r.t.length; t += 3) {
  const v = [0, 1, 2].map((k) => r.t[t + k]), c = [0, 1, 2].map((j) => v.reduce((s, i) => s + r.p[i * 3 + j] / 3, 0));
  if (Math.abs(c[0]) < B[0] || Math.abs(c[0]) > B[1] || c[1] < B[2] || c[1] > B[3] || c[2] < B[4] || c[2] > B[5]) continue;
  const k = root(v[0]); let o = all.get(k); if (!o) all.set(k, (o = { mat: r.m[v[0]], n: 0, lo: [9, 9, 9], hi: [-9, -9, -9] })); o.n++;
  for (const i of v) for (let j = 0; j < 3; j++) { o.lo[j] = Math.min(o.lo[j], r.p[i * 3 + j]); o.hi[j] = Math.max(o.hi[j], r.p[i * 3 + j]); }
}
for (const o of [...all.values()].sort((a, b) => b.n - a.n)) if (o.n >= Number(min)) console.log((names[o.mat - 32] ?? `mat ${o.mat}`).padEnd(10), String(o.n).padStart(6), o.lo.map((x) => x.toFixed(3)).join(' '), '|', o.hi.map((x) => x.toFixed(3)).join(' '));
