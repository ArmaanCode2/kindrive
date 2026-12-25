// Two short scripts in one place of the line. node multi.mjs "script arg arg" "script arg"
import { spawnSync } from 'node:child_process'; import { dirname, join } from 'node:path';
for (const line of process.argv.slice(2)) { const [s, ...a] = line.split(' '); console.log(`#### ${line}`); spawnSync(process.execPath, [join(dirname(process.argv[1]), s), ...a], { stdio: 'inherit' }); }
console.log('no more of them');
