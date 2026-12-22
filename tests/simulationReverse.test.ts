// Rolling backwards faster than the reverse top speed (after a spin at speed): S is the brake there. It
// used to do nothing until the car had slowed by itself.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_ORIGIN_HEIGHT, Simulation } from '../src/game/simulation';
import { initPhysics } from '../src/physics/physics';
import { carsInRange, type TrafficCar } from '../src/traffic/conveyor';
import { HANDLING } from '../src/vehicle/handling';
import { ROAD } from '../src/world/road';

beforeAll(async () => {
  await initPhysics();
});

/** Speed after `seconds` with the given pedals, starting at `speed` along the road (negative: backwards). */
function rollFrom(speed: number, pedals: { throttle: number; brake: number }, seconds: number): { speed: number; max: number; min: number } {
  const sim = new Simulation(42);
  sim.restartRun(5, 0);
  sim.syncRunTime(10);
  const z0 = 2600;
  const cars: TrafficCar[] = [];
  for (let t = 10; t < 10 + seconds + 2; t += 0.5) {
    const n = carsInRange(sim.trafficSeed, t, z0 - 400, z0 + 400, cars);
    for (let i = 0; i < n; i++) sim.applyClaim(cars[i].id);
  }
  const p = sim.road.pointAt(z0, ROAD.laneOffset(1, -1)), t = sim.road.tangent(z0), yaw = Math.atan2(t.x, t.z);
  sim.restoreCar({
    px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
    vx: t.x * speed, vy: 0, vz: t.z * speed, wx: 0, wy: 0, wz: 0,
  });
  let max = -Infinity, min = Infinity;
  for (let i = 0; i < seconds * 60; i++) {
    sim.step({ ...pedals, steer: 0, handbrake: false });
    if (i > (seconds - 1) * 60) { max = Math.max(max, sim.snapshot.speed); min = Math.min(min, sim.snapshot.speed); }
  }
  const out = { speed: sim.snapshot.speed, max, min };
  sim.dispose();
  return out;
}

describe('S while rolling backwards', () => {
  it('brakes a car rolling backwards at 72 km/h down to the reverse top speed', () => {
    const coasting = rollFrom(-20, { throttle: 0, brake: 0 }, 1.5).speed;
    const braking = rollFrom(-20, { throttle: 0, brake: 1 }, 1.5).speed;
    expect(coasting).toBeLessThan(-18);
    expect(braking).toBeGreaterThan(-(HANDLING.maxReverseSpeed + 1.5));
    expect(braking).toBeLessThan(-5); // it keeps reversing, it does not stop dead
  });

  it('holds a steady reverse top speed (the brake and the engine do not fight around it)', () => {
    const r = rollFrom(0, { throttle: 0, brake: 1 }, 6);
    expect(r.speed).toBeLessThan(-HANDLING.maxReverseSpeed + 1);
    expect(r.max - r.min).toBeLessThan(0.3);
  });
});
