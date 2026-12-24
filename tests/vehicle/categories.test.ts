// Two cars of one category drive alike, whatever is added later: the same engine, brakes, grip, weight and steering. Only looks,
// size, inside and sound are a car's own.
import { beforeAll, describe, expect, it } from 'vitest';
import { smoothSteer } from '../../src/input/steering';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import { CAR_IDS, carNamed, CARS, carsOf, CATEGORY_IDS, DRIVING, specOf, type CarId } from '../../src/vehicle/cars';
import { PlayerCar } from '../../src/vehicle/playerCar';
import { SHAPES } from '../../src/vehicle/shapes';

beforeAll(async () => { await initPhysics(); });

/** Half a minute of everything: full throttle, a lane change, braking in a bend, the handbrake. Where it is, how fast and which way, step by step. */
function trip(id: CarId): number[] {
  const physics = new PhysicsWorld(), out: number[] = []; let steer = 0;
  physics.world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 0.5, 9000).setTranslation(0, -0.5, 0).setCollisionGroups(groups(GROUP.WORLD, 0xffff)));
  const car = new PlayerCar(physics, { x: 0, y: 0.6, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }); car.setCar(id);
  const plan: readonly (readonly [number, number, number, number, boolean])[] = [[1, 0, 0, 0, false], [8, 1, 0, 0, false], [0.5, 0.6, 0, 1, false], [0.5, 0.6, 0, -1, false], [3, 1, 0, 0.4, false], [2, 0, 1, 0.4, false], [4, 1, 0, 0, false], [1, 0, 0, 1, true], [3, 0, 1, 0, false]];
  for (const [seconds, throttle, brake, to, handbrake] of plan) for (let i = 0; i < seconds * 60; i++) {
    steer = smoothSteer(steer, to, 1 / 60, car.speed);
    car.prePhysics({ throttle, brake, steer, handbrake }, 1 / 60); physics.step(); car.postPhysics();
    if (i % 20 === 0) { const p = car.body.translation(), v = car.body.linvel(), w = car.body.angvel(); out.push(p.x, p.y, p.z, v.x, v.z, w.x, w.y, w.z, car.drivetrain.rpm); }
  }
  physics.dispose();
  return out;
}

describe('cars of one category', () => {
  it('every car is in a category that has a way to drive, and no category is empty', () => {
    for (const id of CAR_IDS) expect(CATEGORY_IDS).toContain(CARS[id].category);
    for (const kind of CATEGORY_IDS) { expect(carsOf(kind).length).toBeGreaterThan(0); expect(DRIVING[kind].category).toBe(kind); }
  });
  it('share one description of how they drive, in every mode', () => {
    for (const kind of CATEGORY_IDS) for (const id of carsOf(kind)) for (const tune of ['own', 'runner', 'police'] as const) expect(specOf(id, tune)).toBe(specOf(carsOf(kind)[0], tune));
  });
  it('drive the same way to the millimetre', () => {
    for (const kind of CATEGORY_IDS) { const [first, ...others] = carsOf(kind); if (others.length === 0) continue; const a = trip(first); for (const id of others) expect(trip(id)).toEqual(a); }
  });
  it('and are still not the same size', () => {
    expect(SHAPES.porsche.width).toBeGreaterThan(SHAPES.brz.width); expect(new Set(CAR_IDS.map((id) => SHAPES[id].length)).size).toBe(CAR_IDS.length);
  });
});

describe('the names of the cars', () => {
  it('choices from before the new cars still mean something', () => {
    expect([carNamed('hatchback'), carNamed('sedan'), carNamed('sports')]).toEqual(['swift', 'fortuner', 'brz']);
    for (const id of CAR_IDS) expect(carNamed(id)).toBe(id);
    for (const no of ['toString', '', 'tank', null, 3, {}]) expect(carNamed(no)).toBeUndefined();
  });
});
