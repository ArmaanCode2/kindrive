// Which materials of a model have triangles in a box of the game (its recipe's `place` is counted in; x: absolute): node temp/tools/cars/inmodel.mjs <id> <x0,x1,y0,y1,z0,z1>
import { readModel } from '../../../tools/models/gltf.mjs';
const [id, box] = process.argv.slice(2), B = box.split(',').map(Number), P = (await import(`../../../tools/models/cars/${id}.mjs`)).default.place, { parts } = readModel(`car_models/raw/${id}`), all = new Map();
if (P.quarter || P.back) throw new Error('only for a model that looks ahead already');
for (const q of parts) for (let t = 0; t < q.i.length; t += 3) {
  const c = [0, 1, 2].map((j) => [0, 1, 2].reduce((s, k) => s + q.p[q.i[t + k] * 3 + j] / 3, 0) * P.scale + [P.x, P.y, P.z][j]);
  if (Math.abs(c[0]) < B[0] || Math.abs(c[0]) > B[1] || c[1] < B[2] || c[1] > B[3] || c[2] < B[4] || c[2] > B[5]) continue;
  const k = `${q.material}  ${q.path.split('/').at(-2)}`; all.set(k, (all.get(k) ?? 0) + 1);
}
for (const [k, n] of [...all].sort((a, b) => b[1] - a[1])) console.log(String(n).padStart(6), k);
