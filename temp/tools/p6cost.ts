// Phase 6: cost of a whole simulation step (car, traffic, physics, snapshot), old game against new one.
// Before: git archive 47ff298 src | tar -x -C temp/tools/out/old
// P6=p6cost npx vitest run --config temp/tools/p6car.config.ts
import { it } from 'vitest';

it('cost', async () => {
  const load = async (dir: string) => ({ ...(await import(/* @vite-ignore */ `${dir}/game/simulation.ts`)), ...(await import(/* @vite-ignore */ `${dir}/physics/physics.ts`)) });
  const games = { old: await load('./out/old/src'), new: await load('../../src') };
  const all: Record<string, number[]> = { old: [], new: [] };
  for (let round = 0; round < 6; round++) for (const name of ['old', 'new'] as const) {
    const g = games[name]; await g.initPhysics();
    const sim = new g.Simulation(42); sim.restartRun(5 + round, 0);
    for (let i = 0; i < 60 * 25; i++) {
      const s = sim.snapshot, z = s.carCurr.z + s.originZ, off = s.carCurr.x - sim.road.lateral(z), t = sim.road.tangent(z + 10), q = s.carCurr, yaw = 2 * Math.atan2(q.qy, q.qw);
      const steer = Math.max(-1, Math.min(1, 2 * (Math.atan2(t.x, t.z) - yaw) - 0.05 * (off + 14)));
      const start = performance.now();
      sim.step({ throttle: s.speed < 33 ? 1 : 0, brake: 0, steer, handbrake: false, analog: true });
      if (i > 120) all[name].push(performance.now() - start);
    }
    sim.dispose?.();
  }
  for (const name of ['old', 'new']) { const a = all[name].sort((x, y) => x - y); process.stdout.write(`${name}: median ${a[a.length >> 1].toFixed(3)} ms, p99 ${a[Math.floor(a.length * 0.99)].toFixed(3)} ms, ${a.length} steps\n`); }
});
