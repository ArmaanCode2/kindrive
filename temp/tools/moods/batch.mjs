// Several mood.mjs in one turn: node ../turn.mjs node ../batch.mjs "name|K=V|K=V" ...
import { spawnSync } from 'node:child_process'; import { serve } from './serve.mjs';
const [port, stop] = await serve();
for (const a of process.argv.slice(2)) { if (a[0] === '!') { console.log('==', a); spawnSync(process.execPath, [a.slice(1)], { stdio: 'inherit' }); continue; } const [name, ...kv] = a.split('|'), env = { ...process.env, PORT: String(port) }; for (const x of kv) { const i = x.indexOf('='); env[x.slice(0, i)] = x.slice(i + 1); } console.log('==', a); spawnSync(process.execPath, ['../mood.mjs', name], { stdio: 'inherit', env }); }
stop(); process.exit(0);
