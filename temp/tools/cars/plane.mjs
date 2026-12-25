// How a flat piece of a model lies (a mirror's glass, a screen): middle, size along and across, and which way it looks, as inside.ts wants it (lean, turn). node temp/tools/cars/plane.mjs <id> <pattern> [x0,x1,y0,y1,z0,z1]
// MIRROR=1: as the recipe turns the inside round.
import { pathToFileURL } from 'node:url';
import { readModel } from '../../../tools/models/gltf.mjs';
const [id, pattern, box] = process.argv.slice(2), P = (await import(pathToFileURL(`${process.cwd()}/tools/models/cars/${id}.mjs`).href)).default.place, re = new RegExp(pattern), { parts } = readModel(`car_models/raw/${id}`), [x0, x1, y0, y1, z0, z1] = box ? box.split(',').map(Number) : [-9, 9, -9, 9, -9, 9];
const turned = P.quarter ? (x, z) => [z, -x] : P.back ? (x, z) => [-x, -z] : (x, z) => [x, z], flip = process.env.MIRROR ? -1 : 1;
for (const q of parts) {
  if (!re.test(`${q.path} ${q.material}`)) continue; const tri = [], sum = [0, 0, 0];
  for (let t = 0; t < q.i.length; t += 3) {
    const v = [0, 1, 2].map((k) => { const i = q.i[t + k] * 3, [x, z] = turned(q.p[i], q.p[i + 2]); return [flip * (x * P.scale * (P.wide ?? 1) + P.x), q.p[i + 1] * P.scale + P.y, z * P.scale + P.z]; });
    if (!v.every(([x, y, z]) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1)) continue; const a = v[1].map((x, j) => x - v[0][j]), b = v[2].map((x, j) => x - v[0][j]); let n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; if (n[2] > 0) n = n.map((x) => -x); tri.push(v); n.forEach((x, j) => { sum[j] += x; });
  }
  if (!tri.length) continue; const l = Math.hypot(...sum), n = sum.map((x) => x / l), pts = tri.flat(), lo = [0, 1, 2].map((j) => Math.min(...pts.map((p) => p[j]))), hi = [0, 1, 2].map((j) => Math.max(...pts.map((p) => p[j])));
  // Its own axes: across (level) and up.
  const across = [n[2], 0, -n[0]].map((x) => -x / Math.hypot(n[0], n[2])), up = [across[1] * n[2] - across[2] * n[1], across[2] * n[0] - across[0] * n[2], across[0] * n[1] - across[1] * n[0]].map((x, _, a) => (a[1] < 0 ? -x : x)), at = (p, e) => p[0] * e[0] + p[1] * e[1] + p[2] * e[2];
  const w = pts.map((p) => at(p, across)), h = pts.map((p) => at(p, up)), d = pts.map((p) => at(p, n)), mid = [0, 1, 2].map((j) => across[j] * (Math.min(...w) + Math.max(...w)) / 2 + up[j] * (Math.min(...h) + Math.max(...h)) / 2 + n[j] * Math.max(...d));
  console.log(q.path.split('/').slice(-2).join('/'), '\n  middle', mid.map((x) => x.toFixed(4)).join(' '), 'wide', (Math.max(...w) - Math.min(...w)).toFixed(4), 'high', (Math.max(...h) - Math.min(...h)).toFixed(4), 'thick', (Math.max(...d) - Math.min(...d)).toFixed(4), '| looks', n.map((x) => x.toFixed(3)).join(' '), '| lean', Math.asin(n[1]).toFixed(3), 'turn', Math.atan2(n[0], -n[2]).toFixed(3), '| box', lo.map((x) => x.toFixed(3)).join(' '), '..', hi.map((x) => x.toFixed(3)).join(' '));
}
