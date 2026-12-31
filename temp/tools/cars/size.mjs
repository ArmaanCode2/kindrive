// Length, height and width of the AMG GT's model, and of each of its materials: node temp/tools/cars/size.mjs
import { parts, P, S } from './pieces.mjs';
const all = [9, -9, 9, -9, 9, -9], by = {};
for (const q of parts) { const n = S(q.material); by[n] ??= [9, -9, 9, -9, 9, -9]; for (let i = 0; i < q.p.length / 3; i++) { const p = P(q, i); for (const b of [all, by[n]]) for (let k = 0; k < 3; k++) { b[k * 2] = Math.min(b[k * 2], p[k]); b[k * 2 + 1] = Math.max(b[k * 2 + 1], p[k]); } } }
const f = (b) => b.map((x) => x.toFixed(4)).join(' '); console.log('all (x, y, z)', f(all), 'long', (all[5] - all[4]).toFixed(4)); for (const [k, b] of Object.entries(by)) console.log(k, f(b));
