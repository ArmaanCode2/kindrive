// Braking distance from 100 km/h, all aids on. PROBE=stop
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import { CAR_IDS } from '../../src/vehicle/cars';
import { PlayerCar } from '../../src/vehicle/playerCar';
it('stop', async () => { await initPhysics(); const out: string[] = [];
  for (const id of CAR_IDS) { const physics = new PhysicsWorld(); physics.world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 0.5, 9000).setTranslation(0, -0.5, 0).setCollisionGroups(groups(GROUP.WORLD, 0xffff)));
    const car = new PlayerCar(physics, { x: 0, y: 0.6, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }); car.setCar(id);
    const go = (t: number, b: number) => { car.prePhysics({ throttle: t, brake: b, steer: 0, handbrake: false }, 1 / 60); physics.step(); car.postPhysics(); };
    for (let i = 0; i < 60; i++) go(0, 0); car.body.setLinvel({ x: 0, y: 0, z: 101 / 3.6 }, true); car.syncWheels(); let z = 0, i = 0;
    while (car.speed * 3.6 > 100 && i++ < 60) go(0, 1); z = car.body.translation().z; while (car.speed > 0.3 && i++ < 900) go(0, 1); out.push(`${id} ${(car.body.translation().z - z).toFixed(1)} m`); }
  writeFileSync('temp/tools/out/stop.txt', out.join('\n') + '\n'); });
