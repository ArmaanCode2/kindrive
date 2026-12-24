// How much of the scalp the hair covers at a level, for different ways to thin it out. node temp/tools/people/bald.mjs sage
import { simplify } from '../../../tools/models/mesh.mjs';
import { MeshoptSimplifier as M } from 'meshoptimizer';
import { skinOf } from '../../../tools/models/people/sculpt.mjs';
const id = process.argv[2], person = (await import(`../../../tools/models/people/${id}.mjs`)).default, layers = person.layers();
const hair = layers.find((l) => l.name === 'hair'), head = layers.find((l) => l.name === 'head');
const O = [0, 0.63, 0.09];
// Directions over the scalp: those where, on the full model, hair is the outermost thing.
const dirs = []; for (let i = 0; i < 900; i++) { const y = 1 - (i + 0.5) / 900 * 1.45, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996; dirs.push([r * Math.cos(a), y, r * Math.sin(a)]); }
const far = (m, front = true) => { const out = new Float32Array(dirs.length).fill(0), { p, i } = m; for (let t = 0; t < i.length; t += 3) { const A = [0, 1, 2].map((k) => p[i[t] * 3 + k] - O[k]), B = [0, 1, 2].map((k) => p[i[t + 1] * 3 + k] - O[k]), C = [0, 1, 2].map((k) => p[i[t + 2] * 3 + k] - O[k]), u = B.map((v, k) => v - A[k]), v = C.map((q, k) => q - A[k]);
  for (let d = 0; d < dirs.length; d++) { const D = dirs[d], h = [D[1] * v[2] - D[2] * v[1], D[2] * v[0] - D[0] * v[2], D[0] * v[1] - D[1] * v[0]], det = u[0] * h[0] + u[1] * h[1] + u[2] * h[2]; if (Math.abs(det) < 1e-14 || (front && -det < 0)) continue; const s = [-A[0], -A[1], -A[2]], b = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det; if (b < 0 || b > 1) continue; const q = [s[1] * u[2] - s[2] * u[1], s[2] * u[0] - s[0] * u[2], s[0] * u[1] - s[1] * u[0]], c = (D[0] * q[0] + D[1] * q[1] + D[2] * q[2]) / det; if (c < 0 || b + c > 1) continue; const w = (v[0] * q[0] + v[1] * q[1] + v[2] * q[2]) / det; if (w > out[d]) out[d] = w; } }
  return out; };

const as = (m) => ({ ...m, mat: new Array(m.p.length / 3).fill(0) });
function facing(m) { const { p, n, i } = m; let yes = 0, no = 0; const turn = []; for (let t = 0; t < i.length; t += 3) { const [a, b, c] = [i[t] * 3, i[t + 1] * 3, i[t + 2] * 3], u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]), g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const bad = g.reduce((q, x, k) => q + x * (n[a + k] + n[b + k] + n[c + k]), 0) < 0; if (bad) { no++; turn.push(t); } else yes++; }
  const all = process.env.EACH ? turn : no > yes ? Array.from({ length: i.length / 3 }, (_, k) => k * 3) : []; for (const t of all) [i[t + 1], i[t + 2]] = [i[t + 2], i[t + 1]]; m.votes = `${no} of ${yes + no} against`; return m; }
const skin = (l, k) => as(facing(skinOf(l.f, l.box[0], l.box[1], l.h * k)));
const chain = (l) => { const S = [0.35, 0.3, 0.25], a = simplify(skin(l, 1.6), l.tris[0], S[0], 1), b = simplify(a, l.tris[1], S[1], 1); return [a, b]; };
const [h0, h1] = chain(head), h2 = simplify(skin(head, 2.4), head.tris[2], 0.25, 1), [q0, q1] = chain(hair), F = [far(h0), far(h1), far(h2)];
const f0 = far(q0), want = dirs.map((_, d) => f0[d] > F[0][d] + 0.001), n = want.filter(Boolean).length;
const push = (m, by) => ({ ...m, p: m.p.map((v, k) => v + m.n[k] * by) });
const cover = (m, lev) => { const f = far(m); let bad = 0, deep = 0; want.forEach((w, d) => { if (w && f[d] <= F[lev][d]) { bad++; deep = Math.max(deep, F[lev][d] - f[d]); } }); return `${(100 - 100 * bad / n).toFixed(1)} % (worst ${(deep * 1000).toFixed(0)} mm)`; };
const both = (m, lev) => { const a = far(m), b = far(m, false); return (100 * want.filter((w, d) => w && b[d] > F[lev][d] && a[d] <= F[lev][d]).length / n).toFixed(1); };
console.log(id, 'High', cover(q0, 0), '| Medium', cover(q1, 1), 'pushed 1 mm', cover(push(q1, 0.001), 1), '2 mm', cover(push(q1, 0.002), 1), 'only from behind', both(q1, 1));


const r2 = skin(hair, 2.4), one = skin(hair, 1.6), a = simplify(one, hair.tris[0], 0.35, 1);
console.log(id, 'votes', one.votes, '|', r2.votes);
for (const soft of [0.3, 0.1]) { const b = simplify(a, hair.tris[1], soft, 1), c = simplify(r2, hair.tris[2], soft, 1); console.log(id, `soft ${soft} Medium ${b.i.length / 3}:`, cover(b, 1), 'pushed 1 mm', cover(push(b, 0.001), 1), `| Low ${c.i.length / 3}:`, cover(c, 2), 'pushed 2 mm', cover(push(c, 0.002), 2), '3 mm', cover(push(c, 0.003), 2)); }
