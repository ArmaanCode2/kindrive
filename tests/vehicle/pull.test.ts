// pullAlong says what the pedals do to a friend's car (game/bumpCars.ts). It has to be what they do to a real one.
import { beforeAll, describe, expect, it } from 'vitest';
import { GROUP, groups, initPhysics, PHYSICS_DT, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import { CAR_IDS, specOf } from '../../src/vehicle/cars';
import { PlayerCar } from '../../src/vehicle/playerCar';
import { pullAlong } from '../../src/vehicle/pull';

beforeAll(async () => {
  await initPhysics();
});

const DT = PHYSICS_DT;

describe.each(CAR_IDS)('%s on a flat road', (id) => {
  /** How much slower the pedal makes the car in half a second, once it has settled on it: for real, and by the sum. */
  function slower(kmh: number, brake: number): { real: number; said: number } {
    const physics = new PhysicsWorld();
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(100, 0.5, 2000).setTranslation(0, -0.5, 0).setFriction(1).setCollisionGroups(groups(GROUP.WORLD, 0xffff)),
    );
    const car = new PlayerCar(physics, { x: 0, y: 0.6, z: -900 });
    car.setCar(id);
    const step = (pedal: number, handbrake = false) => {
      car.prePhysics({ throttle: 0, brake: pedal, steer: 0, handbrake }, DT);
      physics.step();
      car.postPhysics();
    };
    for (let i = 0; i < 60; i++) step(0, true);
    car.body.setLinvel({ x: 0, y: 0, z: kmh / 3.6 }, true);
    car.syncWheels();
    for (let i = 0; i < 30; i++) step(0);
    for (let i = 0; i < 15; i++) step(brake);
    const from = car.speed;
    let said = 0;
    for (let i = 0; i < 30; i++) {
      said -= pullAlong(specOf(id), car.speed, brake, false, car.drivetrain.torque, 1) * DT;
      step(brake);
    }
    const real = from - car.speed;
    physics.dispose();
    return { real, said };
  }

  it.each([[100, 1], [200, 1], [100, 0.4]])('%i km/h, brake pedal at %f: as hard as the car itself', (kmh, brake) => {
    const { real, said } = slower(kmh, brake);
    const both = `brakes with ${(2 * real).toFixed(2)} m/s2, the sum says ${(2 * said).toFixed(2)}`;
    console.log(`${id} ${kmh} km/h pedal ${brake}: ${both}`);
    expect(real).toBeGreaterThan(2);
    // Two cars braking to a stop bumper to bumper add the mistake up: at 200 km/h each per cent is some 0.2 m/s in the end.
    // (Short of the tyres' limit wheels and engine have to be slowed, too, which the sum leaves out.)
    expect(Math.abs(said / real - 1), both).toBeLessThan(brake < 1 ? 0.12 : kmh > 150 ? 0.03 : 0.05);
  });

  it('at rest and with no pedal it wants nothing, and the road decides how hard it brakes', () => {
    expect(pullAlong(specOf(id), 0, 0, false, 0, 1)).toBeCloseTo(0, 9);
    expect(pullAlong(specOf(id), 20, 1, false, 0, 0.6)).toBeGreaterThan(0.7 * pullAlong(specOf(id), 20, 1, false, 0, 1));
    expect(pullAlong(specOf(id), -5, 1, false, 0, 1)).toBeGreaterThan(5); // rolling backwards, the brakes push forward
  });
});
