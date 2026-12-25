// Before and after in turns, on the same computer at the same time. node temp/tools/bounce-pairs.mjs rider watcher beside bad-rider room-watcher
import { spawnSync } from 'node:child_process';
const good = { DELAY: '40', JITTER: '10', LOSS: '0' }, bad = { DELAY: '120', JITTER: '50', LOSS: '0.03' }, room = { DELAY: '60', JITTER: '30', LINKS: '0' };
const all = { 'rider': { ...good, HZ: '60' }, 'watcher': { ...good, HZ: '59', ROLE: 'spectator' }, 'beside': { ...good, HZ: '59', ROLE: 'driver' }, 'bad-rider': bad, 'room-watcher': { ...room, ROLE: 'spectator' } };
for (const name of process.argv.slice(2)) { const env = all[name.replace(/-\d$/, '')]; for (const OLD of ['1', '0']) {
  const r = spawnSync(process.execPath, ['temp/tools/bounce.mjs', `${name}-${OLD === '1' ? 'before' : 'after'}`], { encoding: 'utf8', timeout: 150000, env: { ...process.env, BASE: 'http://127.0.0.1:5363', SECONDS: '16', SHOT: '1', OLD, ...env } });
  console.log(`===== ${name} ${OLD === '1' ? 'BEFORE' : 'AFTER'} ${JSON.stringify(env)}\n${r.stdout}${r.stderr.slice(0, 600)}`);
} }
