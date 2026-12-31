// Several commands in one heavy run: stages one after the other, the commands of a stage side by side. node temp/tools/many.mjs <file.json> ; file: [[{ run: ["node", ...], env: {...} }, ...], ...]
import { spawn } from 'node:child_process'; import { readFileSync } from 'node:fs';
for (const stage of JSON.parse(readFileSync(process.argv[2], 'utf8'))) await Promise.all(stage.map(({ run, env }) => new Promise((done) => {
  const t = Date.now(), c = spawn(run[0] === 'node' ? process.execPath : run[0], run.slice(1), { env: { ...process.env, ...env } }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
  c.on('close', (code) => { console.log(`--- ${run.slice(1, 5).join(' ')} -> ${code} (${Math.round((Date.now() - t) / 1000)} s)\n${out.trim().split('\n').slice(-22).join('\n')}`); done(); });
})));
