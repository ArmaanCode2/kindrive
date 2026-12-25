// What a model is made of: every node and material with its triangles, size and place in the game's space, and the colour of the material. node temp/tools/cars/nodes.mjs <id> [pattern]
// SCALE, BACK, QUARTER, X, Y, Z: where it is placed when it has no recipe yet. PIECES=1: every connected piece of what fits the pattern by itself.
import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { readModel } from '../../../tools/models/gltf.mjs';
const [id, pattern = '.'] = process.argv.slice(2), file = `tools/models/cars/${id}.mjs`, e = process.env, re = new RegExp(pattern);
const P = existsSync(file) && !e.SCALE ? (await import(pathToFileURL(`${process.cwd()}/${file}`).href)).default.place : { scale: Number(e.SCALE ?? 1), back: e.BACK === '1', quarter: e.QUARTER === '1', wide: Number(e.WIDE ?? 1), x: Number(e.X ?? 0), y: Number(e.Y ?? 0), z: Number(e.Z ?? 0) };
const turned = P.quarter ? (x, z) => [z, -x] : P.back ? (x, z) => [-x, -z] : (x, z) => [x, z], { parts } = readModel(`car_models/raw/${id}`), f = (x) => x.toFixed(3).padStart(7);
const at = (p, i) => { const [x, z] = turned(p[i * 3], p[i * 3 + 2]); return [x * P.scale * (P.wide ?? 1) + P.x, p[i * 3 + 1] * P.scale + P.y, z * P.scale + P.z]; };
const line = (name, m, look, n, lo, hi) => console.log(`${String(n).padStart(8)}  ${lo.map((x, k) => `${f(x)}..${f(hi[k])}`).join(' ')}  ${name} | ${m} | ${look.color.slice(0, 3).map((c) => c.toFixed(2)).join(' ')}${look.color[3] < 1 ? ` a${look.color[3].toFixed(2)}` : ''} m${look.metal} r${look.rough}${look.texture === undefined ? '' : ' tex'}${look.alpha === 'OPAQUE' ? '' : ` ${look.alpha}`}${Math.max(...look.glow) > 0 ? ' glow' : ''}`);
for (const q of parts) {
  if (!re.test(`${q.path} ${q.material}`)) continue; const short = q.path.split('/').slice(-3).join('/');
  if (!e.PIECES) { const lo = [9, 9, 9], hi = [-9, -9, -9]; for (let i = 0; i < q.p.length / 3; i++) at(q.p, i).forEach((v, k) => { lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); }); line(short, q.material, q.look, q.i.length / 3, lo, hi); continue; }
  const up = [], ids = new Map(), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, of = Array.from({ length: q.p.length / 3 }, (_, i) => { const k = at(q.p, i).map((x) => Math.round(x * 4000)).join(); if (!ids.has(k)) { ids.set(k, up.length); up.push(up.length); } return ids.get(k); });
  for (let t = 0; t < q.i.length; t += 3) { up[root(of[q.i[t + 1]])] = root(of[q.i[t]]); up[root(of[q.i[t + 2]])] = root(of[q.i[t]]); }
  const boxes = new Map(); for (let t = 0; t < q.i.length; t += 3) { const r = root(of[q.i[t]]); let b = boxes.get(r); if (!b) boxes.set(r, (b = { n: 0, lo: [9, 9, 9], hi: [-9, -9, -9] })); b.n++; for (let j = 0; j < 3; j++) at(q.p, q.i[t + j]).forEach((v, k) => { b.lo[k] = Math.min(b.lo[k], v); b.hi[k] = Math.max(b.hi[k], v); }); }
  for (const b of [...boxes.values()].sort((a, c) => c.n - a.n).slice(0, Number(e.MOST ?? 40))) line(short, q.material, q.look, b.n, b.lo, b.hi);
}
