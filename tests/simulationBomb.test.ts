// Pass the Bomb in the simulation: another engine without a ghost, the short ghost after a leap, and the bang.
import { beforeAll, describe, expect, it } from 'vitest';
import { SimulationCrashApi } from '../src/game/crashPorts';
import { ejectSeed } from '../src/game/eject';
import { Simulation } from '../src/game/simulation';
import { isBodyMotion, isCrashReport } from '../src/net/protocol';
import { initPhysics } from '../src/physics/physics';
import { specOf } from '../src/vehicle/cars';
import { ROAD } from '../src/world/road';

beforeAll(async () => { await initPhysics(); });

const coast = { throttle: 0, brake: 0, steer: 0, handbrake: false }, LANE = ROAD.laneOffset(1, -1);

/** On an empty road, 10 s into the run. */
function driving(speed: number): Simulation {
  const sim = new Simulation(42);
  sim.traffic.preStep = () => {};
  sim.restartRun(7, 0, undefined, undefined, undefined, 'runner');
  sim.syncRunTime(10);
  sim.putOnRoad(2600, LANE, speed);
  for (let i = 0; i < 30; i++) sim.step(coast);
  return sim;
}
const steps = (sim: Simulation, n: number, each: (i: number) => void = () => {}): void => { for (let i = 0; i < n; i++) { sim.step(coast); each(i); } };

describe('the engine at a pass', () => {
  it('is another one at once, and the car stays as solid as it was; in a police chase it is a ghost for a moment', () => {
    const sim = driving(25);
    sim.retune('police', false); steps(sim, 1);
    expect([sim.car.spec, sim.snapshot.ghost]).toEqual([specOf(sim.car.id, 'police'), false]);
    sim.retune('runner'); steps(sim, 1);
    expect([sim.car.spec, sim.snapshot.ghost]).toEqual([specOf(sim.car.id, 'runner'), true]);
    sim.dispose();
  });

  it('given to a wreck it is there as the car comes back, with the whole ghost of a comeback', () => {
    const sim = driving(25);
    sim.blowUp(); steps(sim, 30);
    sim.retune('police', false);
    sim.comeBack(2500, LANE, 23);
    expect(sim.car.spec).toBe(specOf(sim.car.id, 'police'));
    steps(sim, 120);
    expect(sim.snapshot.ghost).toBe(true);
    sim.dispose();
  });
});

it('after a leap the car is a ghost for half a second only', () => {
  const sim = driving(40);
  let ghost = 0;
  sim.comeBack(2900, LANE, 35, 500);
  steps(sim, 120, () => { if (sim.snapshot.ghost) ghost++; });
  expect(ghost).toBeGreaterThan(20);
  expect(ghost).toBeLessThan(35);
  sim.dispose();
});

describe('the bang', () => {
  it.each([0, 25, 70])('at %i m/s: the car is thrown up and is a wreck, and the crash is one the room and the others believe', (speed) => {
    const sim = driving(speed), z = sim.worldZ(), v = { ...sim.snapshot.velocity };
    expect(sim.blowUp()).toBe(true);
    const c = sim.snapshot.crash!;
    expect(isCrashReport(c)).toBe(true);
    expect(isBodyMotion(c.after)).toBe(true);
    expect(c.pz).toBeCloseTo(z, 3);
    expect(Math.hypot(c.vx - v.x, c.vz - v.z)).toBeLessThan(0.01);
    expect(c.after.vy).toBeLessThan(25);
    expect(Math.abs(c.after.wy)).toBeLessThan(15);
    expect(c.runMs).toBe(Math.round(sim.snapshot.runTime * 1000));
    steps(sim, 60);
    expect(sim.snapshot.crash).toBe(c);
    // Everybody is thrown out of it.
    const ids = new SimulationCrashApi(sim).ejectOccupants(c, ejectSeed(7, 0, c.runMs), [0, 1], true, sim.car.id);
    expect(ids).toHaveLength(2);
    steps(sim, 600);
    expect(sim.snapshot.speed).toBeLessThan(1);
    expect(sim.car.locked).toBe(true);
    sim.dispose();
  });

  it('throws the car as high at any speed', () => {
    const high = [0, 25, 45, 70].map((speed) => {
      const sim = driving(speed), over = (): number => sim.snapshot.carCurr.y - sim.road.elevation(sim.worldZ()), from = over(); // (over the road: that goes downhill here)
      let most = 0;
      sim.blowUp();
      steps(sim, 60, () => { most = Math.max(most, over() - from); });
      sim.dispose();
      return most;
    });
    expect(Math.min(...high)).toBeGreaterThan(1.9); // (7 m/s are 2.5 m)
    expect(Math.max(...high) - Math.min(...high)).toBeLessThan(0.6);
  });

  it('is nothing to a car that lies there already', () => {
    const sim = driving(25);
    sim.blowUp(); steps(sim, 20);
    const at = sim.snapshot.crash!.runMs, v = sim.snapshot.velocity.y;
    expect(sim.blowUp()).toBe(false);
    expect([sim.snapshot.crash!.runMs, sim.snapshot.velocity.y]).toEqual([at, v]);
    sim.dispose();
  });
});
