// How well the car keeps its lane by itself after the finish (rollOut.ts), for many settings of AIM.
// PROBE=rollout npx vitest run --config temp/tools/feel.config.ts; output temp/tools/out/rollout.txt
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { AIM, RollOut } from '../../src/game/rollOut';
import { gateZ } from '../../src/game/race';
import { BODY_ORIGIN_HEIGHT, Simulation, type SimInput } from '../../src/game/simulation';
import { initPhysics, PHYSICS_DT } from '../../src/physics/physics';
import { ROAD } from '../../src/world/road';

it('rolls out', async () => {
  await initPhysics();
  const rows = ['car, ahead gain | nearest to the barrier, and to the rail | furthest from its lane at first | after 2 s | in the last 1.5 s | changes of side | most steering, and in one step'];
  const starts = [[55, 0, 0.03], [55, 0, -0.04], [66, 0.4, 0.02], [66, -1.4, 0], [40, 0.6, 0.03], [25, -1, -0.05]], CARS = [['swift', 'own'], ['fortuner', 'own'], ['brz', 'own'], ['brz', 'runner']] as const, sims = [3, 11, 27].map((seed) => new Simulation(seed));
  for (const [car, tune] of CARS) for (const ahead of [0.45, 0.6, 0.8]) for (const gain of [1.5, 2.2, 3, 4]) {
    Object.assign(AIM, { ahead, gain }); let near = 9, rail = 9, first = 0, then = 0, last = 0, sides = 0, most = 0, jerk = 0;
    for (const sim of sims) for (const [n, [speed, beside, turned]] of starts.entries()) {
      sim.restartRun(sim.seed + n, 0, car, undefined, 'normal', tune); sim.syncRunTime(100 + n);
      const z = gateZ([5, 10, 20][n % 3]), lane = n % 3 ? 2 : 0, mid = ROAD.laneOffset(lane, -1), p = sim.road.levelAt(z, mid + beside), t = sim.road.tangent(z), yaw = Math.atan2(t.x, t.z) + turned;
      sim.restoreCar({ px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: speed * Math.sin(yaw), vy: 0, vz: speed * Math.cos(yaw), wx: 0, wy: 0, wz: 0 });
      const roll = new RollOut(), input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false }; sim.coast(true); roll.begin(sim);
      let side = 0, was = 0;
      for (let i = 0; i < 288; i++) {
        roll.drive(sim, PHYSICS_DT, input); sim.step(input);
        const off = sim.road.offsetAt(sim.snapshot.carCurr.x, sim.worldZ()), d = off - mid; near = Math.min(near, -ROAD.medianHalfWidth - off); rail = Math.min(rail, off + ROAD.outerEdge);
        if (i < 120) first = Math.max(first, Math.abs(d)); else then = Math.max(then, Math.abs(d)); if (i > 198) last = Math.max(last, Math.abs(d));
        if (Math.abs(d) > 0.08 && Math.sign(d) !== side) { side = Math.sign(d); sides++; }
        most = Math.max(most, Math.abs(input.steer)); if (i > 0) jerk = Math.max(jerk, Math.abs(input.steer - was)); was = input.steer;
      }
    }
    rows.push([car, tune, ahead, gain, '|', near.toFixed(2), rail.toFixed(2), '|', first.toFixed(2), '|', then.toFixed(2), '|', last.toFixed(2), '|', (sides / 18).toFixed(1), '|', most.toFixed(2), jerk.toFixed(3)].join(' '));
  }
  mkdirSync('temp/tools/out', { recursive: true }); writeFileSync('temp/tools/out/rollout.txt', rows.join('\n')); console.log(rows.join('\n'));
}, 600_000);
