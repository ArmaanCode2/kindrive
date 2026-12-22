// The new car (P6) inside the simulation: its wheels, gear and revs are state of their own, so everything that sets
// the car's speed from outside (a reload in the middle of a run, coming back from a hidden tab, a new run) has to
// take them along; and gear presses come per frame, not per step.
import { beforeAll, describe, expect, it } from 'vitest';
import { fillCarState } from '../src/game/carState';
import { BODY_ORIGIN_HEIGHT, Simulation, type SimInput } from '../src/game/simulation';
import { newCarStateRecord } from '../src/net/index';
import { initPhysics } from '../src/physics/physics';
import { CARS } from '../src/vehicle/cars';
import { ROAD } from '../src/world/road';

beforeAll(async () => { await initPhysics(); });

const idle = (over: Partial<SimInput> = {}): SimInput => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, ...over });

function started(): Simulation {
  const sim = new Simulation(42);
  sim.restartRun(5, 0);
  return sim;
}
/** In the second lane at z 2600, at this speed, on an empty road. */
function placed(sim: Simulation, speed: number): void {
  const z = 2600, p = sim.road.pointAt(z, ROAD.laneOffset(1, -1)), t = sim.road.tangent(z), yaw = Math.atan2(t.x, t.z);
  sim.restoreCar({ px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: t.x * speed, vy: 0, vz: t.z * speed, wx: 0, wy: 0, wz: 0 });
}
function steps(sim: Simulation, n: number, input: SimInput): void {
  for (let i = 0; i < n; i++) { for (const id of [...sim.traffic.entries.keys()]) sim.applyClaim(id); sim.step(input); }
}
const rolling = (sim: Simulation) => sim.car.wheels.map((w) => w.omega * w.radius);

describe('the car is put somewhere at speed', () => {
  it('a reload at 150 km/h: it drives on, wheels rolling, in a high gear', () => {
    const sim = started();
    placed(sim, 41.7);
    for (const v of rolling(sim)) expect(v).toBeCloseTo(41.7, 1);
    expect(sim.snapshot.gear).toBeGreaterThanOrEqual(3);
    expect(sim.snapshot.rpm).toBeGreaterThan(2000);
    let least = Infinity;
    for (let i = 0; i < 60; i++) { steps(sim, 1, idle({ throttle: 0.4 })); least = Math.min(least, sim.snapshot.speed); }
    expect(least).toBeGreaterThan(40.5);
    sim.dispose();
  });

  it('back from a hidden tab: the missed braking is applied and the wheels go with it', () => {
    const sim = started();
    placed(sim, 40);
    sim.setPaused(true);
    sim.setPaused(false, 2); // hidden for two seconds without a step: 16 m/s less
    expect(sim.snapshot.speed).toBeCloseTo(24, 0);
    for (const v of rolling(sim)) expect(v).toBeCloseTo(24, 0);
    steps(sim, 30, idle({ throttle: 0.4 }));
    expect(sim.snapshot.speed).toBeGreaterThan(23);
    sim.dispose();
  });

  it('a new run after a wreck: first gear, idling, wheels free', () => {
    const sim = started();
    placed(sim, 40);
    sim.car.locked = true;
    steps(sim, 30, idle());
    sim.restartRun(6, 0);
    expect([sim.snapshot.gear, Math.round(sim.snapshot.rpm)]).toEqual([1, CARS.sedan.engine.idle]);
    steps(sim, 120, idle({ throttle: 1 }));
    expect(sim.snapshot.speed).toBeGreaterThan(8);
    sim.dispose();
  });
});

describe('the choice of car', () => {
  it('counts from the next run on, never in the middle of one', () => {
    const sim = started();
    sim.chooseCar('sports');
    steps(sim, 10, idle({ throttle: 1 }));
    expect(sim.car.spec.id).toBe('sedan');
    sim.restartRun(6, 0);
    expect(sim.car.spec.id).toBe('sports');
    placed(sim, 30); // (a reload in the middle of a run starts it first, then puts the car back)
    expect(sim.car.spec.id).toBe('sports');
    sim.dispose();
  });
});

describe('gear presses', () => {
  it('one press is one gear, whether the frame runs no step, one or three', () => {
    const sim = started();
    sim.car.drivetrain.manual = true;
    placed(sim, 25);
    const g = sim.snapshot.gear, input = idle({ throttle: 0.5 });
    input.shift = 1;
    expect(sim.snapshot.gear).toBe(g); // a frame without a step: the press waits
    steps(sim, 3, input);
    expect(input.shift).toBe(0);
    steps(sim, 60, input);
    expect(sim.snapshot.gear).toBe(g + 1);
    sim.dispose();
  });
});

describe('what others see', () => {
  it('the front wheels in the car state are the real ones, also when the steering help turns them less than asked', () => {
    const sim = started();
    placed(sim, 45);
    const rec = newCarStateRecord();
    steps(sim, 40, idle({ throttle: 0.5, steer: 1 }));
    fillCarState(sim.snapshot, 0, rec);
    expect(rec.steer).toBeGreaterThan(0.1);
    expect(rec.steer).toBeLessThanOrEqual(1);
    expect(sim.snapshot.wheels[0].steer).toBeCloseTo(sim.car.steerAngle, 9);
    expect(sim.snapshot.wheels[2].steer).toBe(0);
    sim.dispose();
  });

  it('drives a real stretch of road for a minute without a jolt: the car and its wheels stay on it', () => {
    const sim = started();
    placed(sim, 30);
    steps(sim, 2, idle()); // (the first step after a jump has no road under the wheels yet)
    let air = 0;
    for (let i = 0; i < 1800; i++) {
      const c = sim.snapshot.carCurr, z = c.z + sim.snapshot.originZ, t = sim.road.pointAt(z + 18, ROAD.laneOffset(1, -1));
      const yaw = Math.atan2(2 * (c.qx * c.qz + c.qw * c.qy), 1 - 2 * (c.qx * c.qx + c.qy * c.qy));
      steps(sim, 1, idle({ throttle: 0.6, steer: Math.max(-1, Math.min(1, 3 * (Math.atan2(t.x - c.x, t.z - sim.snapshot.originZ - c.z) - yaw))), analog: true }));
      if (sim.snapshot.airborne) air++;
    }
    expect(air).toBe(0);
    expect(sim.snapshot.crash).toBeNull();
    expect(sim.snapshot.speed).toBeGreaterThan(40);
    sim.dispose();
  });
});
