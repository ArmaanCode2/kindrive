import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../src/physics/physics';
import { Simulation } from '../src/game/simulation';
import { ROAD } from '../src/world/road';

beforeAll(async () => {
  await initPhysics();
});

/** Steer toward a point 15 m ahead on a lane centre. */
function laneKeepSteer(sim: Simulation, lane: number): number {
  const z = sim.worldZ();
  const p = sim.road.pointAt(z + 15, ROAD.laneOffset(lane, -1));
  const t = sim.car.body.translation();
  const q = sim.car.body.rotation();
  const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
  let d = Math.atan2(p.x - t.x, sim.physics.localZ(p.z) - t.z) - Math.atan2(fx, fz);
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.max(-1, Math.min(1, d * 4));
}

describe('Simulation', () => {
  it('advances the run clock by one fixed step per call', () => {
    const sim = new Simulation(42);
    for (let i = 0; i < 60; i++) sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false });
    expect(sim.runTime).toBeCloseTo(1, 9);
    sim.dispose();
  });

  it('rebases the floating origin without any jump in world position', () => {
    const sim = new Simulation(42);
    let rebased = 0;
    let prevZ = sim.worldZ();
    let maxJump = 0;
    // Drive the empty fast lane (lane 3 has room) for up to 60 s, past at least one rebase.
    for (let i = 0; i < 60 * 60 && sim.worldZ() < 1400; i++) {
      sim.step({ throttle: 1, brake: 0, steer: laneKeepSteer(sim, 3), handbrake: false });
      if (sim.lastShift !== 0) rebased++;
      const z = sim.worldZ();
      maxJump = Math.max(maxJump, Math.abs(z - prevZ));
      prevZ = z;
    }
    expect(rebased).toBeGreaterThan(0);
    expect(sim.physics.originZ).toBeGreaterThan(0);
    expect(maxJump).toBeLessThan(1.2); // under 60 m/s * 1/60 s plus margin
    sim.dispose();
  });

  it('keeps all four wheels on the road through a floating-origin rebase and a restart', () => {
    const sim = new Simulation(42);
    const contacts = () => [0, 1, 2, 3].filter((i) => sim.car.vehicle.wheelIsInContact(i)).length;
    let checked = 0;
    for (let i = 0; i < 60 * 60 && checked < 2; i++) {
      sim.step({ throttle: 1, brake: 0, steer: laneKeepSteer(sim, 3), handbrake: false });
      if (sim.lastShift !== 0) {
        expect(contacts()).toBe(4); // during the rebasing step
        sim.step({ throttle: 1, brake: 0, steer: laneKeepSteer(sim, 3), handbrake: false });
        expect(contacts()).toBe(4); // and the step after it
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
    for (let i = 0; i < 30; i++) sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false });
    sim.restart();
    sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false });
    sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false });
    expect(sim.car.airborneSeconds).toBe(0);
    sim.dispose();
  });

  it('keeps road collision under the car as it drives (it never falls through)', () => {
    const sim = new Simulation(7);
    for (let i = 0; i < 60 * 20; i++) {
      sim.step({ throttle: 1, brake: 0, steer: laneKeepSteer(sim, 3), handbrake: false });
    }
    const roadY = sim.road.elevation(sim.worldZ());
    expect(sim.car.body.translation().y).toBeGreaterThan(roadY - 0.5);
    sim.dispose();
  });

  it('restarts with the clock at zero, the car at the start and a new traffic seed', () => {
    const sim = new Simulation(42);
    for (let i = 0; i < 120; i++) sim.step({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    const seed = sim.trafficSeed;
    sim.restart();
    expect(sim.runTime).toBe(0);
    expect(sim.physics.originZ).toBe(0);
    expect(sim.trafficSeed).not.toBe(seed);
    expect(Math.abs(sim.car.speed)).toBeLessThan(0.01);
    sim.dispose();
  });
});
