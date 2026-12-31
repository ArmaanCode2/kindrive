// The roof where the bomb stands (src/render/bombScene.ts, ROOFS): its height there and how it slopes, from the baked levels. node temp/tools/cars/roof.mjs amg
import { readFileSync } from 'node:fs';
import { unpackMesh } from '../../../src/render/models/pack.ts';
const id = process.argv[2] ?? 'amg', read = (f) => { const t = readFileSync(`src/render/models/${id}${f}.ts`, 'utf8'); return JSON.parse(t.slice(t.indexOf('= {') + 2, t.lastIndexOf(';'))); }, pack = read(''), S = { x: -0.3, z: -0.2 };
for (const [l, body] of [[0, read('Fine').body], [1, read('Mid').body], [2, pack.low.body], [3, pack.far.body]]) {
  const m = unpackMesh(body), at = (x, z) => { let best = -9; for (let t = 0; t < m.t.length; t += 3) { const [A, B, C] = [0, 1, 2].map((k) => { const i = m.t[t + k] * 3; return [m.p[i], m.p[i + 1], m.p[i + 2]]; }), d = (B[2] - C[2]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[2] - C[2]); if (Math.abs(d) < 1e-12) continue; const u = ((B[2] - C[2]) * (x - C[0]) + (C[0] - B[0]) * (z - C[2])) / d, v = ((C[2] - A[2]) * (x - C[0]) + (A[0] - C[0]) * (z - C[2])) / d; if (u < 0 || v < 0 || u + v > 1) continue; best = Math.max(best, u * A[1] + v * B[1] + (1 - u - v) * C[1]); } return best; };
  console.log(`level ${l}: high ${at(S.x, S.z).toFixed(4)}, across ${((at(S.x + 0.06, S.z) - at(S.x - 0.06, S.z)) / 0.12).toFixed(3)}, along ${((at(S.x, S.z + 0.06) - at(S.x, S.z - 0.06)) / 0.12).toFixed(3)}; corners ${[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => at(S.x + a * 0.06, S.z + b * 0.06).toFixed(4))}`);
}
