// How the cars feel, in numbers. Run: npx vitest run --config temp/tools/feel.config.ts
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { smoothSteer } from '../../src/input/steering';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import { CAR_IDS, type CarId } from '../../src/vehicle/cars';
import { PlayerCar } from '../../src/vehicle/playerCar';
const DT = 1 / 60;
function track(id: CarId) {
  const physics = new PhysicsWorld(); let steer = 0;
  physics.world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 0.5, 9000).setTranslation(0, -0.5, 0).setCollisionGroups(groups(GROUP.WORLD, 0xffff)));
  const car = new PlayerCar(physics, { x: 0, y: 0.6, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }); car.setCar(id);
  const go = (t: number, b: number, s: number, seconds: number, each?: (i: number) => boolean | void) => { for (let i = 0; i < Math.round(seconds * 60); i++) { steer = smoothSteer(steer, s, DT, car.speed); car.prePhysics({ throttle: t, brake: b, steer, handbrake: false }, DT); physics.step(); car.postPhysics(); if (each?.(i)) return; } };
  const roll = () => { const q = car.body.rotation(); return Math.asin(2 * (q.x * q.y + q.w * q.z)) * 57.3; }, pitch = () => { const q = car.body.rotation(); return -Math.asin(2 * (q.y * q.z - q.w * q.x)) * 57.3; };
  go(0, 0, 0, 1);
  return { physics, car, go, roll, pitch, at(kmh: number) { car.body.setLinvel({ x: 0, y: 0, z: kmh / 3.6 }, true); car.syncWheels(); go(0.6, 0, 0, 0.3); } };
}
it('probe', async () => {
  await initPhysics(); const out: string[] = [];
  for (const id of CAR_IDS) {
    let t = track(id), s = 0; const marks = [30, 60, 100, 130, 160, 200], hit: Record<number, number> = {}; let squat = 0;
    t.go(1, 0, 0, 45, () => { s += DT; squat = Math.min(squat, t.pitch()); for (const m of marks) if (!hit[m] && t.car.speed * 3.6 >= m) hit[m] = s; });
    out.push(`${id}: ${marks.map((m) => `0-${m} ${hit[m]?.toFixed(1) ?? '-'}s`).join('  ')}  top ${(t.car.speed * 3.6).toFixed(0)}  squat ${squat.toFixed(1)} deg`); t.physics.dispose();
    for (const kmh of [50, 100, 150, 200]) {
      t = track(id); t.at(kmh); const yaw: number[] = [], x: number[] = []; let lean = 0;
      t.go(0.6, 0, 1, 1.2, () => { yaw.push(t.car.body.angvel().y); x.push(t.car.body.translation().x); lean = Math.max(lean, Math.abs(t.roll())); });
      const steady = yaw.slice(50, 70).reduce((a, b) => a + b) / 20, peak = Math.max(...yaw), t50 = yaw.findIndex((y) => y > steady * 0.5) / 60, t90 = yaw.findIndex((y) => y > steady * 0.9) / 60;
      let back = 0; const last = t.car.body.angvel().y; t.go(0.6, 0, 0, 1.5, (i) => { if (!back && t.car.body.angvel().y < 0.1 * last) back = (i + 1) / 60; });
      out.push(`   ${kmh}: yaw ${(steady * 57.3).toFixed(0)} deg/s (${(steady * kmh / 3.6 / 9.81).toFixed(2)} g) half ${t50.toFixed(2)}s 90% ${t90.toFixed(2)}s over ${(100 * (peak / steady - 1)).toFixed(0)}%  side 0.25s ${x[14].toFixed(2)} 0.5s ${x[29].toFixed(2)} 1s ${x[59].toFixed(2)} m  lean ${lean.toFixed(1)} deg  settles ${back.toFixed(2)}s`); t.physics.dispose();
    }
  }
  writeFileSync('temp/tools/out/feel.txt', out.join('\n') + '\n');
});
