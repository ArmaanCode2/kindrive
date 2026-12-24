// Traffic cannot see the players: a car that changes lanes may move into one driving beside it. That must be a push
// one can steer against, never a crash.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_ORIGIN_HEIGHT, Simulation } from '../src/game/simulation';
import { initPhysics, PHYSICS_DT } from '../src/physics/physics';
import { carsInRange, OUR_LANE_INDEXES, type TrafficCar } from '../src/traffic/conveyor';
import { steerToward } from '../tools/driver';

beforeAll(async () => {
  await initPhysics();
});

/** Cars that are about to move over (their indicator has just come on) and where they go. */
function merges(seed: number, count: number): { car: TrafficCar; to: number; t: number }[] {
  const now: TrafficCar[] = [], later: TrafficCar[] = [], found: { car: TrafficCar; to: number; t: number }[] = [], seen = new Set<number>();
  for (let t = 40; t < 160 && found.length < count; t += 0.5) {
    const n = carsInRange(seed, t, 1500, 6000, now, OUR_LANE_INDEXES);
    for (let i = 0; i < n && found.length < count; i++) {
      const c = now[i];
      if (c.blink === 0 || seen.has(c.id)) continue;
      seen.add(c.id);
      const m = carsInRange(seed, t + 5.5, c.z + c.velocity * 5.5 - 1, c.z + c.velocity * 5.5 + 1, later, [c.laneIndex]);
      const then = later.slice(0, m).find((x) => x.id === c.id);
      if (then && Math.abs(then.offset - c.offset) > 2.5) found.push({ car: { ...c }, to: then.offset, t });
    }
  }
  return found;
}

describe('a car moves over into a player beside it', () => {
  it('pushes, at every place alongside, and nobody is thrown out', () => {
    const seed = 12;
    let pushed = 0, worst = 0;
    const all = merges(seed, 6);
    expect(all.length).toBe(6);
    for (const { car, to, t } of all) for (const along of [-3, 0, 3]) {
      const sim = new Simulation(42);
      sim.restartRun(seed, 0);
      sim.syncRunTime(t);
      const z = car.z + along, p = sim.road.pointAt(z, to), g = sim.road.tangent(z), yaw = Math.atan2(g.x, g.z), v = car.velocity / g.z;
      sim.restoreCar({ px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: g.x * v, vy: 0, vz: g.z * v, wx: 0, wy: 0, wz: 0 });
      let touched = false;
      for (let i = 0; i < 7 / PHYSICS_DT; i++) {
        const c = sim.snapshot.carCurr, o = sim.snapshot.originZ, a = sim.road.pointAt(c.z + o + 18, to), at = z + car.velocity * i * PHYSICS_DT;
        for (const e of sim.traffic.entries.values()) if (e.id !== car.id && e.mode !== 'hit') sim.applyClaim(e.id); // (only this one)
        sim.step({ throttle: c.z + o < at ? 0.7 : 0, brake: 0, handbrake: false, steer: steerToward(c.x, c.z, c.qx, c.qy, c.qz, c.qw, a.x, a.z - o, 3) });
        worst = Math.max(worst, sim.snapshot.hardHit); touched ||= sim.snapshot.touchCount > 0; // (a brush counts: the other car goes on)
        expect(sim.snapshot.crash).toBeNull();
      }
      if (touched) pushed++;
      sim.dispose();
    }
    console.log(`merges into a player: ${pushed} of ${all.length * 3} touched, hardest hit ${worst.toFixed(1)} m/s`);
    expect(pushed).toBeGreaterThan(8);
  }, 60_000);
});
