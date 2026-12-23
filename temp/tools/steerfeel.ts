// How each car turns in and comes back at speed, for many settings of FEEL (handling.ts). One process does a share of them:
// PART=0 PARTS=4 PROBE=steerfeel npx vitest run --config temp/tools/feel.config.ts; output temp/tools/out/steer-<part>.txt
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { smoothSteer } from '../../src/input/steering';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import { CAR_IDS, type CarId } from '../../src/vehicle/cars';
import { FEEL } from '../../src/vehicle/handling';
import { PlayerCar } from '../../src/vehicle/playerCar';

const DT = 1 / 60;
interface Answer { g: number; half: number; most: number; over: number; back: number; tap: number; lane: number; swerve: number; slide: number; off: number }
function track(id: CarId, kmh: number) {
  const physics = new PhysicsWorld(); let steer = 0;
  physics.world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 0.5, 9000).setTranslation(0, -0.5, 0).setCollisionGroups(groups(GROUP.WORLD, 0xffff)));
  const car = new PlayerCar(physics, { x: 0, y: 0.6, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }); car.setCar(id);
  const go = (t: number, s: number, seconds: number, each?: (i: number) => boolean | void) => { for (let i = 0; i < Math.round(seconds * 60); i++) { steer = smoothSteer(steer, s, DT, car.speed); car.prePhysics({ throttle: t, brake: 0, steer, handbrake: false }, DT); physics.step(); car.postPhysics(); if (each?.(i)) return; } };
  go(0, 0, 1); car.body.setLinvel({ x: 0, y: 0, z: kmh / 3.6 }, true); car.syncWheels(); go(0.6, 0, 0.3);
  const yaw = () => car.body.angvel().y, x = () => car.body.translation().x;
  const slide = () => { const q = car.body.rotation(), v = car.body.linvel(), a = Math.atan2(v.x, v.z) - Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))); };
  const heading = () => { const q = car.body.rotation(); return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); };
  return { go, yaw, x, slide, heading, done: () => physics.dispose() };
}
function answer(id: CarId, kmh: number): Answer {
  let t = track(id, kmh); const yaw: number[] = [];
  t.go(0.6, 1, 1.3, () => { yaw.push(t.yaw()); });
  const steady = yaw.slice(54, 76).reduce((a, b) => a + b) / 22, last = t.yaw(); let back = 0; t.go(0.6, 0, 1, (i) => { if (!back && Math.abs(t.yaw()) < 0.1 * last) back = (i + 1) * DT; }); t.done();
  t = track(id, kmh); let x0 = t.x(); t.go(0.6, 1, 0.08); t.go(0.6, 0, 0.92); const tap = t.x() - x0; t.done();
  t = track(id, kmh); x0 = t.x(); let lane = 9; t.go(0.6, 1, 2, (i) => { if (t.x() - x0 > 3.4) { lane = (i + 1) * DT; return true; } }); t.done();
  t = track(id, kmh); x0 = t.x(); let slide = 0; const each = () => { slide = Math.max(slide, t.slide()); }; t.go(0.6, 1, 0.5, each); t.go(0.6, -1, 0.5, each); t.go(0.6, 0, 1.2, each); const swerve = t.x() - x0, off = Math.abs(t.heading()); t.done();
  return { g: (steady * kmh) / 3.6 / 9.81, half: (yaw.findIndex((y) => y > 0.5 * steady) + 1) * DT, most: (yaw.findIndex((y) => y > 0.9 * steady) + 1) * DT, over: Math.max(...yaw) / steady - 1, back, tap, lane, swerve, slide, off };
}
const show = (a: Answer) => `${a.g.toFixed(2)}g ${a.half.toFixed(2)}/${a.most.toFixed(2)}s +${(a.over * 100).toFixed(0)}% back ${a.back.toFixed(2)} tap ${a.tap.toFixed(2)} lane ${a.lane.toFixed(2)}s S ${a.swerve.toFixed(1)}m slide ${a.slide.toFixed(3)} off ${a.off.toFixed(3)}`;

it('sweep', async () => {
  await initPhysics();
  const all: (typeof FEEL)[] = [{ slip: [0.098, 0.098], build: [0, 0], fade: [0, 0], help: [7, 7], from: 16, to: 50 }];
  for (const slip of [0.05, 0.065, 0.08]) for (const build of [0.06, 0.1, 0.14, 0.19]) for (const fade of [0.03, 0.06, 0.1]) for (const help of [3, 5]) all.push({ slip: [0.098, slip], build: [0.02, build], fade: [0.015, fade], help: [7, help], from: 16, to: 50 });
  const part = Number(process.env.PART ?? 0), parts = Number(process.env.PARTS ?? 1), out: string[] = [];
  for (let n = 0; n < all.length; n++) {
    if (n % parts !== part) continue;
    Object.assign(FEEL, all[n]);
    out.push(`#${n} slip ${all[n].slip[1]} build ${all[n].build[1]} fade ${all[n].fade[1]} help ${all[n].help[1]}`);
    for (const id of CAR_IDS) for (const kmh of [60, 100, 150, 200]) if (!(id === 'hatchback' && kmh === 200)) out.push(`  ${id} ${kmh}: ${show(answer(id, kmh))}`);
  }
  writeFileSync(`temp/tools/out/steer-${part}.txt`, out.join('\n') + '\n');
}, 600_000);
