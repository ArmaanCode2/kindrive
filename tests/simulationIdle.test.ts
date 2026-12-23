// An idle car must not be rammed. Behind the start menu it is parked on the hard shoulder while traffic
// flows; a solo run holds the clock (and with it the traffic) until the player first drives.
import { beforeAll, describe, expect, it } from 'vitest';
import { Simulation, START_Z } from '../src/game/simulation';
import { initPhysics } from '../src/physics/physics';
import { ROAD_SEED } from '../src/net/protocol';
import { ROAD } from '../src/world/road';

beforeAll(async () => {
  await initPhysics();
});

const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };

describe('a car parked on the shoulder', () => {
  it('stands there untouched for a minute of traffic, for several seeds', () => {
    const sim = new Simulation(ROAD_SEED);
    for (let s = 0; s < 3; s++) {
      sim.restartRun(1000 + s * 7, 0);
      sim.parkOnShoulder();
      const x0 = sim.snapshot.carCurr.x;
      const right = -(ROAD.outerEdge - x0 + sim.road.lateral(START_Z)); // for the message only
      for (let i = 0; i < 60 * 60; i++) sim.step(idle);
      expect(sim.snapshot.crash, `seed ${s}, ${right.toFixed(1)}`).toBeNull();
      expect(sim.traffic.hits).toBe(0);
      expect(Math.abs(sim.snapshot.carCurr.x - x0)).toBeLessThan(0.3);
      expect(Math.abs(sim.worldZ() - START_Z)).toBeLessThan(1);
    }
    sim.dispose();
  }, 60_000);

  it('is on the pavement between the slow lane and the guardrail', () => {
    const sim = new Simulation(3);
    sim.parkOnShoulder();
    for (let i = 0; i < 120; i++) sim.step(idle);
    const c = sim.snapshot.carCurr;
    const offset = sim.road.offsetAt(c.x, sim.worldZ());
    expect(offset).toBeLessThan(ROAD.laneOffset(0, -1) - ROAD.laneWidth / 2 - 0.9);
    expect(offset).toBeGreaterThan(-ROAD.outerEdge + 0.9 - 0.1);
    sim.dispose();
  });
});

describe('a held start', () => {
  it('an idle player with the clock held is safe, and drives off into a clear road', () => {
    const sim = new Simulation(ROAD_SEED);
    for (let s = 0; s < 3; s++) {
      sim.restartRun(1000 + s * 7, 0);
      sim.setClockFrozen(true);
      for (let i = 0; i < 20 * 60; i++) sim.step(idle);
      expect(sim.snapshot.crash).toBeNull();
      expect(sim.runTime).toBe(0);
      sim.setClockFrozen(false);
      for (let i = 0; i < 8 * 60; i++) sim.step({ ...idle, throttle: 1 });
      expect(sim.snapshot.crash).toBeNull();
      expect(sim.snapshot.speed).toBeGreaterThan(20);
    }
    sim.dispose();
  }, 60_000);
});
