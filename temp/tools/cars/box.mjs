// Every piece of a model with its material, triangles and box, in the file's own metres. node temp/tools/cars/box.mjs car_models/raw/<id>
import { readFileSync } from 'node:fs';
const dir = process.argv[2], g = JSON.parse(readFileSync(`${dir}/scene.gltf`)), I = [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
const mul = (a, b) => { const o = Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c*4+r] += a[k*4+r] * b[c*4+k]; return o; };
const trs = (n) => { if (n.matrix) return n.matrix; const [x,y,z,w] = n.rotation ?? [0,0,0,1], [a,b,c] = n.scale ?? [1,1,1], [p,q,r] = n.translation ?? [0,0,0]; return [(1-2*(y*y+z*z))*a,2*(x*y+z*w)*a,2*(x*z-y*w)*a,0,2*(x*y-z*w)*b,(1-2*(x*x+z*z))*b,2*(y*z+x*w)*b,0,2*(x*z+y*w)*c,2*(y*z-x*w)*c,(1-2*(x*x+y*y))*c,0,p,q,r,1]; };
const all = [[1e9,1e9,1e9],[-1e9,-1e9,-1e9]], rows = [];
const go = (i, m, path) => { const n = g.nodes[i], w = mul(m, trs(n)); if (n.mesh !== undefined) for (const p of g.meshes[n.mesh].primitives) { const a = g.accessors[p.attributes.POSITION], b = [[1e9,1e9,1e9],[-1e9,-1e9,-1e9]]; for (let k = 0; k < 8; k++) { const v = [0,1,2].map((d) => (k >> d & 1 ? a.max : a.min)[d]); for (let d = 0; d < 3; d++) { const x = w[d]*v[0]+w[4+d]*v[1]+w[8+d]*v[2]+w[12+d]; b[0][d] = Math.min(b[0][d], x); b[1][d] = Math.max(b[1][d], x); all[0][d] = Math.min(all[0][d], x); all[1][d] = Math.max(all[1][d], x); } } rows.push([path.slice(-2).join('/') + '/' + (n.name ?? ''), g.materials[p.material].name, g.accessors[p.indices].count / 3, b]); } for (const c of n.children ?? []) go(c, w, [...path, n.name ?? '']); };
for (const r of g.scenes[g.scene ?? 0].nodes) go(r, I, []);
console.log(dir, 'ALL', JSON.stringify(all.map((v) => v.map((x) => +x.toFixed(3)))));
for (const [n, m, t, b] of rows) console.log(n.slice(0, 70), '|', m.slice(0, 46), t, b.map((v) => v.map((x) => x.toFixed(2)).join(',')).join(' .. '));
