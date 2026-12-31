// What each part of a baked car weighs on the way, kB: node temp/tools/cars/weights.mjs amg
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const id = process.argv[2] ?? 'amg', kb = (x) => (gzipSync(JSON.stringify(x)).length / 1000).toFixed(0);
for (const [f, name] of [['', 'PACK'], ['Mid', 'PARTS'], ['Fine', 'PARTS']]) { const t = readFileSync(`src/render/models/${id}${f}.ts`, 'utf8'), o = JSON.parse(t.slice(t.indexOf('= {') + 2, t.lastIndexOf(';'))); for (const [k, l] of f ? [[f, o]] : [['low', o.low], ['far', o.far]]) console.log(k.padEnd(5), Object.entries(l).map(([p, q]) => (q ? `${p} ${kb(q)} kB (${q.c / 3} tri, ${q.v} pts: p ${kb(q.p)} n ${kb(q.n)} s ${kb(q.s ?? '')} t ${kb(q.t)} a ${kb(q.a)})` : `${p} -`)).join(' | ')); void name; }
