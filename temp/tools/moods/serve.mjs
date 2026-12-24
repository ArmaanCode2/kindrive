// A page server only for as long as it is needed: serve(which) finds a free port, starts it there, waits until it answers, and gives [port, stop].
import { spawn, spawnSync } from 'node:child_process'; import { createServer } from 'node:net'; import { resolve } from 'node:path';
const free = (port) => new Promise((ok) => { const s = createServer(); s.once('error', () => ok(false)); s.listen(port, '127.0.0.1', () => s.close(() => ok(true))); });
export async function serve(before = false) {
  let port = 5313; while (!(await free(port))) port++;
  const cwd = before ? resolve('temp/tools/out/moods/before') : process.cwd();
  const c = spawn(process.execPath, [resolve('node_modules/vite/bin/vite.js'), '--config', before ? 'vite.mine.ts' : 'temp/tools/out/moods/vite.mine.ts', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd, stdio: 'ignore' });
  const stop = () => { spawnSync('taskkill', ['/PID', String(c.pid), '/F', '/T'], { stdio: 'ignore' }); }; process.on('exit', stop);
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/src/main.ts`)).ok) return [port, stop]; } catch {} await new Promise((r) => setTimeout(r, 500)); }
  stop(); throw new Error('the page server did not start');
}
