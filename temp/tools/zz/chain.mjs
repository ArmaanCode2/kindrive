// Runs my scripts one after the other through the line; my page server and room server are up only when a turn is near. node chain.mjs <jobs.json>   [{ log, script, args, env }]
import { spawn, execFileSync } from 'node:child_process'; import { readFileSync, openSync, existsSync, writeFileSync } from 'node:fs'; import { dirname, join } from 'node:path';
const S = dirname(dirname(process.argv[1])), dir = join(S, 'check'), jobs = JSON.parse(readFileSync(process.argv[2], 'utf8')), servers = {};
const up = (name, args, env = {}) => { if (servers[name]) return; const log = openSync(join(S, `check-${name}.log`), 'w'); servers[name] = spawn(process.execPath, ['scripts/lib/capped.mjs', 'node', ...args], { cwd: dir, env: { ...process.env, ...env }, stdio: ['ignore', log, log], windowsHide: true }); };
const start = (j) => { up('wrangler', ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', '8847', '--ip', '127.0.0.1']); if (!j.built) up('vite', ['node_modules/vite/bin/vite.js', '--config', join(S, 'vite-own.config.mjs'), '--host', '127.0.0.1', '--port', '5343', '--strictPort'], { KINDRIVE_SERVER: 'http://127.0.0.1:8847' }); };
const stop = () => { for (const [n, p] of Object.entries(servers)) { try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} delete servers[n]; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  for (const j of jobs) {
    const log = join(S, 'check-out', j.log), fd = openSync(log, 'w'), p = spawn(process.execPath, [join(S, 'turn.mjs'), 'node', j.script.includes('/') ? j.script : join(S, 'check-out', j.script), ...(j.args ?? [])], { cwd: dir, env: { ...process.env, ...j.env }, stdio: ['ignore', fd, fd], windowsHide: true }); const began = Date.now(); let over = false; p.on('exit', () => { over = true; });
    while (!over) { const last = readFileSync(log, 'utf8').trim().split('\n').pop() ?? '', n = /waiting: (\d+) before/.exec(last); if ((last || Date.now() - began > 6000) && (!n || Number(n[1]) <= 1)) start(j); await sleep(1500); }
    writeFileSync(join(S, 'check-out', 'chain.state'), `${new Date().toTimeString().slice(0, 8)} ${j.log} is through\n`, { flag: 'a' }); stop(); if (existsSync(join(S, 'check-out', 'chain.stop'))) break;
  }
} finally { stop(); }
