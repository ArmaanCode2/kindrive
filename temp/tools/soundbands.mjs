// The tracks and the cracks of the engines as numbers, without a browser, for measuring while they are being made: node temp/tools/soundbands.mjs [folder] [cars]
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const out = process.argv[2] ?? 'temp/tools/out/sound/bands', cars = (process.argv[3] ?? 'swift,fortuner,brz,porsche,m8,scorpio,alto,wrangler,nano,ferrari,m4,amg').split(','); mkdirSync(out, { recursive: true });
await build({ stdin: { contents: "export * from './src/sound/engine'; export * from './src/sound/tape'; export * from './src/sound/synth';", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, format: 'esm', outfile: `${out}/engine.mjs`, logLevel: 'error' });
const e = await import(pathToFileURL(resolve(`${out}/engine.mjs`)).href), save = (name, x) => writeFileSync(`${out}/${name}.f32`, Buffer.from(x.buffer, x.byteOffset, x.byteLength)), index = [];
for (const car of cars) {
  const t = performance.now(); let cracks = 0;
  for (let b = 0; b < e.BANDS; b++) { const rpm = e.bandRpm(car, b), rate = (e.TURN * rpm) / 120; for (const [kind, x] of [['off', e.exhaustTrack(car, b, false)], ['gas', e.exhaustTrack(car, b, true)], ['inlet', e.inletTrack(car, b)]]) { save(`${car}-${kind}-${b}`, x); index.push({ car, kind, band: b, rpm, rate }); } }
  const u = performance.now(); for (let i = 0; i < e.CRACKS; i++) { const c = e.crack(car, i).channels[0]; save(`${car}-crack-${i}`, c); cracks++; }
  console.log(car, `${(u - t).toFixed(0)} ms for its tracks, ${(performance.now() - u).toFixed(0)} ms for ${cracks} cracks`);
}
writeFileSync(`${out}/index.json`, JSON.stringify(index));
