// Two folders with the same pictures: what is styled otherwise. node temp/tools/lobby/compare.mjs <built> <dev>
import { readdirSync, readFileSync, existsSync } from 'node:fs';
const [a, b] = process.argv.slice(2); let total = 0;
for (const f of readdirSync(a).filter((f) => f.endsWith('.json'))) {
  if (!existsSync(`${b}/${f}`)) { console.log(`${f}: not in ${b}`); continue; }
  const x = JSON.parse(readFileSync(`${a}/${f}`)), y = JSON.parse(readFileSync(`${b}/${f}`)), seen = new Map(); let boxes = 0;
  // (By name and count: a row more or less must not shift all the rest.)
  const by = (l) => { const m = new Map(), n = {}; for (const e of l) { const k = `${e.name}#${n[e.name] = (n[e.name] ?? 0) + 1}`; m.set(k, e); } return m; }, X = by(x), Y = by(y), only = [...X.keys()].filter((k) => !Y.has(k)).concat([...Y.keys()].filter((k) => !X.has(k)));
  for (const [k, e] of X) { const d = Y.get(k); if (!d) continue; if (Math.abs(e.box[3] - d.box[3]) > 1) { boxes++; seen.set(`${e.name} high`, `${e.box[3]} / ${d.box[3]}`); } for (const s of new Set([...Object.keys(e.o), ...Object.keys(d.o)])) if (!s.startsWith('--') && e.o[s] !== d.o[s]) seen.set(`${e.name} ${s}`, `${e.o[s]} / ${d.o[s]}`); }
  total += seen.size; console.log(`${f}: ${X.size} elements, ${seen.size} differences${only.length ? `, only in one: ${only.slice(0, 6).join(' ')}` : ''}`); for (const [k, v] of [...seen].slice(0, 12)) console.log(`   ${k}: ${v.slice(0, 160)}`);
}
console.log(`${total} differences`);
