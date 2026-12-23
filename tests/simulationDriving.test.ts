// The new car (P6) inside the simulation: its wheels, gear and revs are state of their own, so everything that sets
// the car's speed from outside (a reload in the middle of a run, coming back from a hidden tab, a new run) has to
// take them along; and gear presses come per frame, not per step.
import { beforeAll, describe, expect, it } from 'vitest';
import { fillCarState } from '../src/game/carState';
import { BODY_ORIGIN_HEIGHT, Simulation, type SimInput } from '../src/game/simulation';
import { newCarStateRecord } from '../src/net/index';
import { fillRemoteWheels } from '../src/render/playerCarView';
import { shownSteer, steerFromWire, steerLock } from '../src/vehicle/handling';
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
/** In the second lane at the start of a straight, at this speed, on an empty road. */
function placed(sim: Simulation, speed: number): void {
  let z = 2600;
  while ([0, 40, 80, 120].some((d) => Math.abs(sim.road.lateralBend(z + d)) > 0.0009)) z += 5;
  const p = sim.road.pointAt(z, ROAD.laneOffset(1, -1)), t = sim.road.tangent(z), yaw = Math.atan2(t.x, t.z);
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

  it('the connection drops for a moment while the car keeps driving: gear and speed stay as they are', () => {
    const sim = started();
    sim.car.drivetrain.manual = true;
    placed(sim, 25);
    const input = idle({ throttle: 1, shift: -1 });
    steps(sim, 40, input);
    const gear = sim.snapshot.gear, settled = started();
    placed(settled, sim.car.speed);
    expect(gear).not.toBe(settled.snapshot.gear); // (not the gear it would pick by itself)
    sim.setPaused(true);
    steps(sim, 6, input);
    const v = sim.car.speed;
    sim.setPaused(false, 6 / 60 + 0.03);
    expect(sim.car.drivetrain.gear).toBe(gear);
    expect(sim.car.speed).toBe(v);
    sim.dispose();
    settled.dispose();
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
    sim.dispose();
  });

  it('a reload in the middle of a run brings back the car of that run, the new choice comes with the next one', () => {
    const sim = started();
    sim.chooseCar('sports');
    sim.restartRun(5, 0, 'hatchback');
    placed(sim, 30);
    expect(sim.car.spec.id).toBe('hatchback');
    sim.restartRun(6, 0);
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

describe('settings changed while driving', () => {
  /** The largest change of speed in one step while `change` happens and for a second after, m/s. */
  const jolt = (sim: Simulation, input: SimInput, change: () => void): number => {
    let v = sim.car.speed, most = 0;
    change();
    for (let i = 0; i < 60; i++) { steps(sim, 1, input); most = Math.max(most, Math.abs(sim.car.speed - v)); v = sim.car.speed; }
    return most;
  };

  it('from manual at the limiter in first gear to automatic: it shifts up and pulls on', () => {
    const sim = started();
    placed(sim, 5);
    sim.car.drivetrain.manual = true;
    steps(sim, 300, idle({ throttle: 1 }));
    expect(sim.snapshot.gear).toBe(1);
    const v = sim.car.speed;
    expect(jolt(sim, idle({ throttle: 1 }), () => { sim.car.drivetrain.manual = false; })).toBeLessThan(0.2); // (1.2 g)
    expect(sim.snapshot.gear).toBeGreaterThan(1);
    expect(sim.car.speed).toBeGreaterThan(v + 1);
    sim.dispose();
  });

  it('from automatic to manual at 130 km/h: it stays in its gear', () => {
    const sim = started();
    placed(sim, 36);
    steps(sim, 60, idle({ throttle: 0.5 }));
    const gear = sim.snapshot.gear;
    expect(jolt(sim, idle({ throttle: 0.5 }), () => { sim.car.drivetrain.manual = true; })).toBeLessThan(0.1);
    expect(sim.snapshot.gear).toBe(gear);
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
    expect(steerFromWire(rec.steer)).toBeGreaterThan(0.05);
    expect(steerFromWire(rec.steer)).toBeLessThan(0.95 * steerLock(sim.snapshot.speed));
    expect(sim.snapshot.wheels[0].steer).toBeCloseTo(sim.car.steerAngle, 9);
    expect(sim.snapshot.wheels[2].steer).toBe(0);
    sim.dispose();
  });

  it('friends draw the front wheels where they really are, all through a handbrake turn', () => {
    const sim = started();
    placed(sim, 22);
    const rec = newCarStateRecord(), wheels = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, spin: 0, steer: 0, slide: 0 }));
    let widest = 0;
    for (let i = 0; i < 90; i++) {
      steps(sim, 1, idle({ steer: i < 45 ? 1 : 0, handbrake: i < 45 }));
      fillCarState(sim.snapshot, 0, rec);
      fillRemoteWheels(wheels, rec.steer, sim.snapshot.speed, 1 / 60);
      expect(wheels[0].steer).toBeCloseTo(sim.car.steerAngle, 6);
      widest = Math.max(widest, -sim.car.steerAngle);
    }
    expect(widest).toBeGreaterThan(0.25); // (countersteer, more than full steering at that speed)
    sim.dispose();
  });

  it('the steering wheel in the cockpit follows the front wheels: full turn at the lock for this speed', () => {
    const sim = started();
    placed(sim, 45);
    expect(shownSteer(sim.car.steerAngle, 45)).toBe(0);
    sim.car.assists.steering = false;
    steps(sim, 40, idle({ throttle: 0.5, steer: 1 }));
    expect(shownSteer(sim.car.steerAngle, sim.car.speed)).toBeCloseTo(1, 1);
    expect(shownSteer(-0.6, 45)).toBe(-1);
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
