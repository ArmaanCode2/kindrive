// What the scripts of the built game are made of: node tools/whatIsBig.mjs [folder of the build] [name of the file, main] after
// `npx vite build --sourcemap hidden --outDir <folder>`. The source map says which character of the packed file comes from which
// source file; the kilobytes behind it are that file's share of the gzipped size (all files pack about equally well).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const [folder = 'dist', name = 'main', lines = '60'] = process.argv.slice(2);
const B64 = new Map([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((c, i) => [c, i]));
for (const file of readdirSync(join(folder, 'assets')).filter((f) => f.startsWith(`${name}-`) && f.endsWith('.js'))) {
  const path = join(folder, 'assets', file), code = readFileSync(path, 'utf8'), map = JSON.parse(readFileSync(`${path}.map`, 'utf8')), rows = code.split('\n');
  const chars = new Map();
  let source = 0;
  map.mappings.split(';').forEach((row, line) => {
    let column = 0, last = -1, from = 0;
    const upTo = (end) => { if (last >= 0) { const s = map.sources[last]; chars.set(s, (chars.get(s) ?? 0) + Math.max(0, end - from)); } };
    for (const seg of row ? row.split(',') : []) {
      const n = [];
      for (let i = 0, shift = 0, v = 0; i < seg.length; i++) { const d = B64.get(seg[i]); v |= (d & 31) << shift; if (d & 32) shift += 5; else { n.push(v & 1 ? -(v >> 1) : v >> 1); v = shift = 0; } }
      upTo(column + n[0]);
      column += n[0]; from = column;
      if (n.length > 1) { source += n[1]; last = source; } else last = -1;
    }
    upTo(rows[line]?.length ?? from);
  });
  const packed = gzipSync(code).length, all = [...chars].sort((a, b) => b[1] - a[1]), sum = code.length;
  console.log(`${file}: ${(packed / 1000).toFixed(1)} kB packed, ${(sum / 1000).toFixed(0)} kB as text`);
  for (const [s, n] of all.slice(0, Number(lines))) console.log(`${((packed * n) / sum / 1000).toFixed(2).padStart(7)} kB  ${(n / 1000).toFixed(1).padStart(6)}  ${s.replace(/^(\.\.\/)+/, '')}`);
}
