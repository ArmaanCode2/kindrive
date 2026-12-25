// What the scripts of the built game are made of: node tools/whatIsBig.mjs [folder of the build] [name of the file, main] after
// `npx vite build --sourcemap hidden --outDir <folder>`. The source map says which character of the packed file comes from which
// source file; the kilobytes before it are how much smaller the gzipped file is without it (what is packed already, as pictures
// and hands in base64, hardly gets smaller; code gets three times as small).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const [folder = 'dist', name = 'main', lines = '60'] = process.argv.slice(2);
const B64 = new Map([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((c, i) => [c, i]));
for (const file of readdirSync(join(folder, 'assets')).filter((f) => f.startsWith(`${name}-`) && f.endsWith('.js'))) {
  const path = join(folder, 'assets', file), code = readFileSync(path, 'utf8'), map = JSON.parse(readFileSync(`${path}.map`, 'utf8')), rows = code.split('\n');
  const parts = new Map();
  let source = 0, start = 0;
  map.mappings.split(';').forEach((row, line) => {
    let column = 0, last = -1, from = 0;
    const upTo = (end) => { if (last >= 0 && end > from) { const s = map.sources[last]; (parts.get(s) ?? parts.set(s, []).get(s)).push([start + from, start + end]); } };
    for (const seg of row ? row.split(',') : []) {
      const n = [];
      for (let i = 0, shift = 0, v = 0; i < seg.length; i++) { const d = B64.get(seg[i]); v |= (d & 31) << shift; if (d & 32) shift += 5; else { n.push(v & 1 ? -(v >> 1) : v >> 1); v = shift = 0; } }
      upTo(column + n[0]);
      column += n[0]; from = column;
      if (n.length > 1) { source += n[1]; last = source; } else last = -1;
    }
    upTo(rows[line]?.length ?? from);
    start += (rows[line]?.length ?? 0) + 1;
  });
  const packed = gzipSync(code).length, all = [];
  for (const [s, ranges] of parts) {
    ranges.sort((a, b) => a[0] - b[0]);
    let rest = '', at = 0, chars = 0;
    for (const [a, b] of ranges) { rest += code.slice(at, a); at = b; chars += b - a; }
    all.push([s, chars, packed - gzipSync(rest + code.slice(at)).length]);
  }
  all.sort((a, b) => b[2] - a[2]);
  console.log(`${file}: ${(packed / 1000).toFixed(1)} kB packed, ${(code.length / 1000).toFixed(0)} kB as text`);
  for (const [s, chars, kB] of all.slice(0, Number(lines))) console.log(`${(kB / 1000).toFixed(2).padStart(7)} kB  ${(chars / 1000).toFixed(1).padStart(6)}  ${s.replace(/^.*?(?=(src|node_modules|tools)\/)/, '')}`);
}
