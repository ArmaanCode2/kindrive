// ROOFS (render/bombScene.ts) of a baked car: how high the roof is at the bomb's place, and how it slopes. node temp/tools/cars/roofat.mjs <id>
import { unpackMesh } from '../../../src/render/models/pack.ts';
const id = process.argv[2], { PACK } = await import(`../../../src/render/models/${id}.ts`), fine = (await import(`../../../src/render/models/${id}Fine.ts`)).PARTS, mid = (await import(`../../../src/render/models/${id}Mid.ts`)).PARTS;
for (const [name, q] of [['high', fine.body], ['medium', mid.body], ['low', PACK.low.body], ['far', PACK.far.body]]) {
  const r = unpackMesh(q), at = (x, z) => { let top = -9; for (let t = 0; t < r.t.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((j) => r.p[r.t[t + k] * 3 + j])), d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]); if (Math.abs(d) < 1e-9) continue; const u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / d, v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / d; if (u < 0 || v < 0 || u + v > 1) continue; top = Math.max(top, a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1])); } return top; };
  const x = -0.3, z = -0.2; console.log(name, 'high', at(x, z).toFixed(3), 'across', ((at(x + 0.06, z) - at(x - 0.06, z)) / 0.12).toFixed(3), 'along', ((at(x, z + 0.06) - at(x, z - 0.06)) / 0.12).toFixed(3));
}
