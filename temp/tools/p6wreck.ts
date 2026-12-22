// Phase 6: how a crashed car (wheels locked) comes to rest, against the wreck other players draw (ghostWreck.ts).
// STEER=60 (how gently it is steered into the crash; default 25) P6=p6wreck npx vitest run --config temp/tools/p6car.config.ts
import { it } from 'vitest';
import { Simulation } from '../../src/game/simulation';
import { initPhysics } from '../../src/physics/physics';
import { crashWreckStart, ghostWreckPose, newBodyState } from '../../src/render/ghostWreck';

it('wrecks', async () => {
  await initPhysics();
  const sim = new Simulation(5), out = newBodyState(), idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  const rows: string[] = [], errs: number[] = [], decel: number[] = [];
  for (let s = 0; errs.length < 24 && s < 60; s++) {
    sim.restartRun(100 + s * 13, s % 4);
    const steer = (((s * 7) % 11) - 5) / Number(process.env.STEER ?? 25);
    for (let i = 0; i < 60 * 20 && !sim.snapshot.crash; i++) sim.step({ ...idle, throttle: 1, steer: i > 60 * (3 + (s % 9)) ? steer : 0 });
    const c = sim.snapshot.crash; if (!c) continue;
    const rep = { ...c, after: { ...c.after } }, v0 = Math.hypot(c.after.vx, c.after.vz), z0 = sim.worldZ(), x0 = sim.snapshot.carCurr.x;
    let path = 0, px = x0, pz = z0, t = 0;
    for (let i = 0; i < 60 * 7; i++) { sim.step(idle); const x = sim.snapshot.carCurr.x, z = sim.worldZ(); path += Math.hypot(x - px, z - pz); px = x; pz = z; if (Math.hypot(sim.snapshot.velocity.x, sim.snapshot.velocity.z) > 0.3) t = i / 60; }
    ghostWreckPose(crashWreckStart(rep, newBodyState(), rep.after), 7, null, out, undefined, (z) => sim.road.lateral(z));
    const err = Math.hypot(out.px - px, out.pz - pz); errs.push(err); if (path > 3) decel.push((v0 * v0) / 2 / path);
    rows.push(`${(v0 * 3.6).toFixed(0)} km/h after: slid ${path.toFixed(1)} m in ${t.toFixed(1)} s, model ${Math.hypot(out.px - rep.px, out.pz - rep.pz).toFixed(1)} m, off by ${err.toFixed(1)} m`);
  }
  const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
  process.stdout.write(`${rows.join('\n')}\nmedian error ${med(errs).toFixed(1)} m, worst ${Math.max(...errs).toFixed(1)} m; mean slowing ${med(decel).toFixed(1)} m/s2 (${errs.length} crashes)\n`);
});
