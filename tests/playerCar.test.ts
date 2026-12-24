import { beforeAll, describe, expect, it } from 'vitest';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../src/physics/physics';
import { PlayerCar, type DriveControls } from '../src/vehicle/playerCar';
import { smoothSteer } from '../src/input/steering';

beforeAll(async () => {
  await initPhysics();
});

function flatWorld(): PhysicsWorld {
  const physics = new PhysicsWorld();
  physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(500, 0.5, 5000).setTranslation(0, -0.5, 0).setFriction(1)
      .setCollisionGroups(groups(GROUP.WORLD, 0xffff)),
  );
  return physics;
}

const idle = (): DriveControls => ({ throttle: 0, brake: 0, steer: 0, handbrake: false });

function run(physics: PhysicsWorld, car: PlayerCar, controls: DriveControls, seconds: number,
  each?: (t: number) => void): void {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    car.prePhysics(controls, 1 / 60);
    physics.step();
    car.postPhysics();
    each?.(i / 60);
  }
}

function upY(car: PlayerCar): number {
  const q = car.body.rotation();
  return 1 - 2 * (q.x * q.x + q.z * q.z);
}

describe('PlayerCar', () => {
  it('settles on its wheels and stays put with no input', () => {
    const physics = flatWorld();
    const car = new PlayerCar(physics, { x: 0, y: 1, z: 0 });
    run(physics, car, idle(), 3);
    expect(Math.abs(car.speed)).toBeLessThan(0.1);
    expect(upY(car)).toBeGreaterThan(0.99);
    const y = car.body.translation().y;
    expect(y).toBeGreaterThan(0.3);
    expect(y).toBeLessThan(1.0);
    physics.dispose();
  });

  it('drives toward +Z under throttle and reaches highway speed within 12 s', () => {
    const physics = flatWorld();
    const car = new PlayerCar(physics, { x: 0, y: 1, z: 0 });
    run(physics, car, idle(), 1);
    run(physics, car, { ...idle(), throttle: 1 }, 12);
    expect(car.body.translation().z).toBeGreaterThan(100);
    expect(car.speed).toBeGreaterThan(30);
    expect(car.speed).toBeLessThan(70);
    physics.dispose();
  });

  it('stops from about 100 km/h within 70 m', () => {
    const physics = flatWorld();
    const car = new PlayerCar(physics, { x: 0, y: 1, z: 0 });
    run(physics, car, idle(), 1);
    while (car.speed < 27.8) run(physics, car, { ...idle(), throttle: 1 }, 0.1);
    const z0 = car.body.translation().z;
    let t = 0;
    while (car.speed > 0.5 && t < 10) {
      run(physics, car, { ...idle(), brake: 1 }, 0.1);
      t += 0.1;
    }
    expect(car.speed).toBeLessThanOrEqual(0.5);
    expect(car.body.translation().z - z0).toBeLessThan(70);
    physics.dispose();
  });

  it('turns left (toward +X) with positive steering', () => {
    const physics = flatWorld();
    const car = new PlayerCar(physics, { x: 0, y: 1, z: 0 });
    run(physics, car, idle(), 1);
    while (car.speed < 15) run(physics, car, { ...idle(), throttle: 1 }, 0.1);
    run(physics, car, { ...idle(), throttle: 0.4, steer: 1 }, 1.5);
    expect(car.body.translation().x).toBeGreaterThan(2);
    physics.dispose();
  });

  it('stays upright through a hard slalom at 130 km/h', () => {
    const physics = flatWorld();
    const car = new PlayerCar(physics, { x: 0, y: 1, z: 0 });
    run(physics, car, idle(), 1);
    while (car.speed < 36) run(physics, car, { ...idle(), throttle: 1 }, 0.1);
    let minUp = 1;
    for (let k = 0; k < 6; k++) {
      run(physics, car, { ...idle(), throttle: 0.6, steer: k % 2 === 0 ? 1 : -1 }, 0.9, () => {
        minUp = Math.min(minUp, upY(car));
      });
    }
    expect(minUp).toBeGreaterThan(0.85);
    physics.dispose();
  });

  // Regression guard for keyboard lane changes at speed (stays straight-ish, upright and moving).
  it('turns a 0.5 s left tap then 0.5 s right tap at 130 km/h into a lane change, not a crash', () => {
    const physics = flatWorld();
    const car = new PlayerCar(physics, { x: 0, y: 1, z: 0 });
    run(physics, car, idle(), 1);
    while (car.speed < 36) run(physics, car, { ...idle(), throttle: 1 }, 0.1);
    const x0 = car.body.translation().x;
    let steer = 0;
    let maxHeading = 0;
    let heading = 0;
    // Same keys as the browser run that hit the barrier: A for 0.5 s, D for 0.5 s, then release for 1 s.
    for (let i = 0; i < 120; i++) {
      const target = i < 30 ? 1 : i < 60 ? -1 : 0;
      steer = smoothSteer(steer, target, 1 / 60, car.speed);
      car.prePhysics({ throttle: 0.6, brake: 0, steer, handbrake: false }, 1 / 60);
      physics.step();
      car.postPhysics();
      const q = car.body.rotation();
      const fx = 2 * (q.x * q.z + q.w * q.y);
      const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
      heading = Math.atan2(fx, fz);
      maxHeading = Math.max(maxHeading, Math.abs(heading));
    }
    const dx = car.body.translation().x - x0;
    expect(maxHeading).toBeLessThan(0.23); // never more than ~13 degrees off straight
    expect(Math.abs(heading)).toBeLessThan(0.12); // ends up roughly straight again
    expect(Math.abs(dx)).toBeLessThan(7.2); // at most about two lanes sideways
    expect(car.speed).toBeGreaterThan(30); // still driving, not crashed or spun
    expect(upY(car)).toBeGreaterThan(0.95);
    physics.dispose();
  });

  it('levels itself while airborne instead of flipping over', () => {
    for (const axis of ['roll', 'pitch'] as const) {
      const physics = flatWorld();
      const a = (10 * Math.PI) / 180;
      const rot = axis === 'roll'
        ? { x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) }
        : { x: Math.sin(a / 2), y: 0, z: 0, w: Math.cos(a / 2) };
      const car = new PlayerCar(physics, { x: 0, y: 30, z: 0 }, rot);
      const tilt = () => Math.acos(Math.min(1, upY(car)));
      const start = tilt();
      let maxTilt = start;
      for (let i = 0; i < 60 * 2; i++) {
        car.prePhysics(idle(), 1 / 60);
        physics.step();
        car.postPhysics();
        if (car.airborneSeconds > 0) maxTilt = Math.max(maxTilt, tilt());
      }
      expect(maxTilt).toBeLessThanOrEqual(start + 0.01);
      expect(tilt()).toBeLessThan(start);
      physics.dispose();
    }
  });

  it('shifts with the floating origin without changing its velocity', () => {
    const physics = flatWorld();
    const car = new PlayerCar(physics, { x: 0, y: 1, z: 500 });
    run(physics, car, idle(), 1);
    run(physics, car, { ...idle(), throttle: 1 }, 2);
    const v = car.body.linvel().z;
    const z = car.body.translation().z;
    car.shiftZ(-400);
    expect(car.body.translation().z).toBeCloseTo(z - 400, 3);
    expect(car.body.linvel().z).toBeCloseTo(v, 3);
    physics.dispose();
  });
});
