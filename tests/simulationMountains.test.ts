// Driving through the mountains with the real car: every car takes the tightest bend at 150 km/h on the road, a wall of a
// tunnel is scraped along like the rail outside, and in a tunnel the road is dry in any rain.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_ORIGIN_HEIGHT, Simulation, type SimInput } from '../src/game/simulation';
import { initPhysics } from '../src/physics/physics';
import { CAR_IDS, type CarId } from '../src/vehicle/cars';
import { Road, ROAD } from '../src/world/road';
import { type Conditions, wetGrip } from '../src/world/conditions';
import { coverAt, firstWorks, inTunnel, workNear } from '../src/world/works';
import { steerToward } from '../tools/driver';

beforeAll(async () => { await initPhysics(); });

const radius = (r: Road, z: number): number => Math.pow(1 + r.lateralSlope(z) ** 2, 1.5) / Math.max(1e-9, Math.abs(r.lateralBend(z)));
const FAST = 150 / 3.6;

function placed(sim: Simulation, z: number, offset: number, speed: number): void {
  const p = sim.road.pointAt(z, offset), t = sim.road.tangent(z), yaw = Math.atan2(t.x, t.z);
  sim.restoreCar({ px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: t.x * speed, vy: 0, vz: t.z * speed, wx: 0, wy: 0, wz: 0 });
}
/** One step on an empty road. */
function step(sim: Simulation, input: SimInput): void {
  for (const id of [...sim.traffic.entries.keys()]) sim.applyClaim(id);
  sim.step(input);
}
/** Steers for a point 20 m ahead at this place beside the middle of the road, and keeps the speed. */
function follow(sim: Simulation, offset: number, speed: number, input: SimInput): void {
  const c = sim.snapshot.carCurr, p = sim.road.pointAt(sim.worldZ() + 20, offset);
  input.steer = steerToward(c.x, c.z, c.qx, c.qy, c.qz, c.qw, p.x, p.z - sim.snapshot.originZ, 3);
  input.throttle = Math.min(1, Math.max(0, (speed - sim.snapshot.speed) * 0.8));
}
const input = (): SimInput => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true });

describe('the tightest bend of the mountains at 150 km/h', () => {
  /** The tightest of the first 9 km of some roads, for the slow lane: in a bend to the right that one is furthest in. */
  const found = ((): { seed: number; z: number; R: number } => {
    let best = { seed: 0, z: 0, R: Infinity };
    for (let seed = 1; seed <= 60; seed++) { const r = new Road(seed); for (let z = 1500; z < 9000; z += 5) { const R = radius(r, z) + Math.sign(r.lateralBend(z)) * ROAD.laneOffset(0, 1); if (R < best.R && !workNear(seed, z, 200)) best = { seed, z, R }; } }
    return best;
  })();

  it.each(CAR_IDS)('the %s stays on its side of the road, from the outer lane and from the inner one', (car: CarId) => {
    expect(found.R).toBeLessThan(205);
    for (const lane of [0, 1, 2]) {
      const sim = new Simulation(found.seed), at = ROAD.laneOffset(lane, -1), keys = input(); let least = Infinity, most = 0, slowest = Infinity;
      sim.restartRun(5, 0, car);
      placed(sim, found.z - 170, at, FAST);
      while (sim.worldZ() < found.z + 90 && sim.runTime < 20) {
        follow(sim, at, FAST, keys); step(sim, keys);
        const off = -sim.road.offsetAt(sim.snapshot.carCurr.x, sim.worldZ());
        least = Math.min(least, off); most = Math.max(most, off); slowest = Math.min(slowest, sim.snapshot.speed);
        expect(sim.snapshot.crash, `${car}, lane ${lane} at ${sim.worldZ().toFixed(0)}`).toBeNull();
      }
      // (0.9 m: half the car.) On the paved road, between the concrete and the rail.
      expect(least - 0.9, `lane ${lane}`).toBeGreaterThan(0.3); expect(most + 0.9, `lane ${lane}`).toBeLessThan(ROAD.outerEdge); expect(slowest).toBeGreaterThan(FAST - 5);
      sim.dispose();
    }
  });
});

describe('a car in a tunnel', () => {
  it('slides along the wall and drives on: no crash, and it stays inside', () => {
    const seed = 4, w = workNear(seed, firstWorks(seed).tunnel + 50, 0)!, sim = new Simulation(seed), keys = input(), { from, to } = w;
    sim.restartRun(5, 0);
    placed(sim, from - 60, ROAD.laneOffset(0, -1), 30);
    let touched = 0;
    while (sim.worldZ() < to + 60 && sim.runTime < 30) {
      // Towards the wall by degrees, as someone does who is not looking, and against it from half way on.
      follow(sim, ROAD.laneOffset(0, -1) - (inTunnel(seed, sim.worldZ()) ? Math.min(4.5, (sim.worldZ() - from) / 20) : 0), 30, keys); step(sim, keys);
      const off = Math.abs(sim.road.offsetAt(sim.snapshot.carCurr.x, sim.worldZ()));
      if (off > ROAD.outerEdge + 0.2 - 1.05) touched++;
      expect(off).toBeLessThan(ROAD.outerEdge + 0.2 - 0.6);
      expect(sim.snapshot.crash, `at ${sim.worldZ().toFixed(0)}`).toBeNull();
    }
    expect(touched).toBeGreaterThan(30); expect(sim.worldZ()).toBeGreaterThan(to);
    sim.dispose();
  });

  it('has the grip of a dry road in a storm, and that of a wet one outside', () => {
    const seed = 4, w = workNear(seed, firstWorks(seed).tunnel + 50, 0)!, sim = new Simulation(seed), keys = input(), middle = (w.from + w.to) / 2, before = w.from - 150;
    sim.restartRun(5, 0, 'fortuner', { weather: 'storm', time: 'day' });
    placed(sim, middle, ROAD.laneOffset(1, -1), 20); for (let i = 0; i < 24; i++) step(sim, keys);
    expect(sim.car.roadGrip).toBe(1);
    placed(sim, before, ROAD.laneOffset(1, -1), 20); for (let i = 0; i < 24; i++) step(sim, keys);
    expect(sim.car.roadGrip).toBeLessThan(0.9);
    // Out of the mouth at 300 km/h: no step lags behind the place.
    placed(sim, w.to - 40, ROAD.laneOffset(1, -1), 83);
    for (let i = 0; i < 60; i++) { step(sim, keys); expect(sim.car.roadGrip).toBeCloseTo(wetGrip((sim as unknown as { conditions: Conditions }).conditions, sim.car.speed, coverAt(seed, sim.worldZ())), 1); }
    sim.dispose();
  });
});
