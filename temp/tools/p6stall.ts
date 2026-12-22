// Phase 6: what a simulation step costs with people on the road, old game against new, and whether any single step is
// slow because of the game itself. Same drives and crashes, repeated; the fastest time of each step over the repeats is
// what the game needs, the rest is the PC. The seed is the bots' run that stood still for a second.
// Before: git archive 1a934e8 src | tar -x -C temp/tools/out/old
// P6=p6stall npx vitest run --config temp/tools/p6car.config.ts
import { it } from 'vitest';

const REPEATS = 5, SECONDS = 36;
it('stall', async () => {
  const load = async (dir: string) => ({ ...(await import(/* @vite-ignore */ `${dir}/game/simulation.ts`)), ...(await import(/* @vite-ignore */ `${dir}/physics/physics.ts`)) });
  const games: Record<string, any> = { old: await load('./out/old/src'), new: await load('../../src') };
  const cost: Record<string, number[][]> = { old: [], new: [] }; const worst: Record<string, number> = { old: 0, new: 0 };
  for (const g of Object.values(games)) await g.initPhysics();
  for (const [seed, slot] of [[3954256756, 1], [3954256756, 4], [11, 2]]) {
    const best: Record<string, number[]> = { old: [], new: [] }, people: Record<string, number[]> = { old: [], new: [] };
    for (let r = 0; r < REPEATS; r++) for (const name of ['old', 'new']) {
      const sim = new games[name].Simulation(42); sim.restartRun(seed, slot);
      for (let i = 0; i < 60 * SECONDS; i++) {
        const s = sim.snapshot, q = s.carCurr, z = q.z + s.originZ, off = q.x - sim.road.lateral(z), t = sim.road.tangent(z + 10), yaw = 2 * Math.atan2(q.qy, q.qw);
        const steer = Math.max(-1, Math.min(1, 2 * (Math.atan2(t.x, t.z) - yaw) - 0.05 * (off + 14)));
        // At 12 s and 24 s someone crashes beside us: two people thrown out, then four.
        if (i === 720 || i === 1440) sim.ejectOccupants({ px: q.x + 3, py: q.y, pz: z + 5, qx: q.qx, qy: q.qy, qz: q.qz, qw: q.qw, vx: 0, vy: 0, vz: 30, wx: 0, wy: 0.5, wz: 0, dx: 0, dy: 0, dz: 1 }, 3632090312 + i, i === 720 ? [0, 1] : [0, 1, 2, 3]);
        const from = performance.now();
        sim.step({ throttle: s.speed < 30 ? 1 : 0, brake: 0, steer, handbrake: false, analog: true });
        const ms = performance.now() - from;
        best[name][i] = r === 0 ? ms : Math.min(best[name][i], ms); people[name][i] = s.ragdollCount;
      }
      sim.dispose();
    }
    for (const name of ['old', 'new']) best[name].forEach((ms, i) => { if (i > 120) { (cost[name][people[name][i]] ??= []).push(ms); worst[name] = Math.max(worst[name], ms); } });
  }
  for (const name of ['old', 'new']) {
    const parts = cost[name].map((a, n) => { a.sort((x, y) => x - y); return `${n} people ${a[a.length >> 1].toFixed(3)} / ${a[Math.floor(a.length * 0.99)].toFixed(2)} (${a.length} steps)`; }).filter(Boolean);
    process.stdout.write(`${name}: ms a step, median / p99: ${parts.join('; ')}; slowest ${worst[name].toFixed(2)}\n`);
  }
});
