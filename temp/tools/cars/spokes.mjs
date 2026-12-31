// How a car's own wheel looks when it turns quickly (CarPack: spokes, tyre): how much of each ring its spokes cover as seen from outside, and how far out its tyre is at each radius. node temp/tools/cars/spokes.mjs <id> [rings]
import { unpackMesh } from '../../../src/render/models/pack.ts';
const [id, rings = '14'] = process.argv.slice(2), car = (await import(`../../../tools/models/cars/${id}.mjs`)).default, names = Object.keys(car.looks), r = unpackMesh((await import(`../../../src/render/models/${id}Fine.ts`)).PARTS.wheel), N = 900, top = new Float32Array(N * N).fill(-9), what = new Int16Array(N * N).fill(-1);
for (let t = 0; t < r.t.length; t += 3) {
  const [a, b, c] = [0, 1, 2].map((k) => { const i = r.t[t + k] * 3; return [(r.p[i + 2] + 1.02) / 2.04 * N, (r.p[i + 1] + 1.02) / 2.04 * N, r.p[i]]; }), d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(d) < 1e-9) continue;
  for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y <= Math.min(N - 1, Math.max(a[1], b[1], c[1])); y++) for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x <= Math.min(N - 1, Math.max(a[0], b[0], c[0])); x++) {
    const u = ((x + 0.5 - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y + 0.5 - a[1])) / d, v = ((b[0] - a[0]) * (y + 0.5 - a[1]) - (x + 0.5 - a[0]) * (b[1] - a[1])) / d; if (u < 0 || v < 0 || u + v > 1) continue;
    const h = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]); if (h > top[y * N + x]) { top[y * N + x] = h; what[y * N + x] = r.m[r.t[t]]; }
  }
}
const all = new Float64Array(+rings), metal = new Float64Array(+rings), deep = new Float64Array(+rings), out = new Map();
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  const far = Math.hypot((x + 0.5) / N * 2.04 - 1.02, (y + 0.5) / N * 2.04 - 1.02), i = y * N + x, k = Math.floor((far / car.rim) * +rings);
  if (k < +rings) { all[k]++; const n = names[what[i] - 32]; if (n === 'rim' || n === 'cap') { if (top[i] > 0) metal[k]++; else deep[k]++; } }
  else if (what[i] >= 0) { const q = Math.round(far * 50) / 50; out.set(q, Math.max(out.get(q) ?? -9, top[i])); }
}
console.log('spokes', JSON.stringify(Array.from(all, (n, k) => +((metal[k] + 0.3 * deep[k]) / n).toFixed(2))));
console.log('tyre, radius: how far out (half its width is 0.3)', [...out].sort((a, b) => a[0] - b[0]).map(([q, x]) => `${q}: ${x.toFixed(3)}`).join(', '));
