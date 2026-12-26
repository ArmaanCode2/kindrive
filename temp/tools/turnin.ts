// How quickly a car follows the keys, for steering speeds (setKeyboardSteerRate), turn-in times (PlayerCar.turnIn) and cornering strengths (PlayerCar.bite), and whether it stays calm: one car of each
// kind, the police's too, dry and in a storm. PROBE=turnin PART=0 PARTS=4 npx vitest run --config temp/tools/feel.config.ts; lines to temp/tools/out/turnin-<part>.txt
// Each speed, km/h: seconds to 90 % of the turning / to the next lane; a lane change (keys left 0.5 s, right 0.5 s): slide in degrees, heading afterwards;
// a fright (left, right, left, 0.3 s each, full throttle): slide, heading, most lean; the turning in the end, g and degrees a second.
// (2026-12-26: turn-in alone does next to nothing, 0.80 -> 0.75 s to the next lane at 150 km/h: the tyres are at their most after 0.15 s.)
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { setKeyboardSteerRate, smoothSteer } from '../../src/input/steering';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import type { CarId, Tune } from '../../src/vehicle/cars';
import { PlayerCar } from '../../src/vehicle/playerCar';
import { conditionsAt, newConditions, wetGrip } from '../../src/world/conditions';

const DT = 1 / 60, DEG = 180 / Math.PI, storm = conditionsAt(1, { weather: 'storm', time: 'day' }, 60, newConditions());
type Drive = { id: CarId; tune: Tune; speeds: readonly number[] };
const CARS: readonly Drive[] = [{ id: 'swift', tune: 'own', speeds: [60, 100, 150] }, { id: 'fortuner', tune: 'own', speeds: [60, 100, 150] }, { id: 'brz', tune: 'own', speeds: [60, 100, 150, 200, 240] }, { id: 'brz', tune: 'police', speeds: [150, 270] }];
/** Steering speed, turn-in time, bite. The first two are what 100 and 150 % did before. */
const TRY: readonly (readonly [number, number, number])[] = [[1, 1, 1], [1.5, 1, 1], [1, 0.6, 1.1], [1, 0.6, 1.2], [1.25, 0.45, 1.3], [1.5, 0.3, 1.4], [1.5, 0.3, 1.5], [1.75, 0.2, 1.6], [2, 0.15, 1.6], [2, 0.15, 1.8], [2, 0.15, 2]];

function track({ id, tune }: Drive, kmh: number, wet: boolean, turnIn: number, bite: number) {
  const physics = new PhysicsWorld(); let steer = 0;
  physics.world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 0.5, 9000).setTranslation(0, -0.5, 0).setCollisionGroups(groups(GROUP.WORLD, 0xffff)));
  const car = new PlayerCar(physics, { x: 0, y: 0.6, z: -8000 }, { x: 0, y: 0, z: 0, w: 1 }); car.setCar(id, tune); car.turnIn = turnIn; car.bite = bite;
  const heading = () => { const q = car.body.rotation(); return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); };
  let slide = 0, lean = 0;
  const go = (throttle: number, to: number, seconds: number, each?: (i: number) => boolean | void) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      steer = smoothSteer(steer, to, DT, car.speed); car.roadGrip = wet ? wetGrip(storm, car.speed) : 1; car.prePhysics({ throttle, brake: 0, steer, handbrake: false }, DT); physics.step(); car.postPhysics();
      const v = car.body.linvel(), a = Math.atan2(v.x, v.z) - heading(); if (car.speed > 3) slide = Math.max(slide, Math.abs(Math.atan2(Math.sin(a), Math.cos(a)))); const q = car.body.rotation(); lean = Math.max(lean, Math.acos(Math.min(1, 1 - 2 * (q.x * q.x + q.z * q.z)))); if (each?.(i)) return;
    }
  };
  go(0, 0, 1); car.body.setLinvel({ x: 0, y: 0, z: kmh / 3.6 }, true); car.syncWheels(); go(0.6, 0, 0.3); slide = lean = 0;
  return { go, heading, yaw: () => car.body.angvel().y, x: () => car.body.translation().x, slide: () => slide * DEG, lean: () => lean * DEG, done: () => physics.dispose() };
}
function answer(d: Drive, kmh: number, wet: boolean, turnIn: number, bite: number): string {
  let t = track(d, kmh, wet, turnIn, bite); const yaw: number[] = []; t.go(0.6, 1, 1.5, () => { yaw.push(t.yaw()); }); const steady = yaw.slice(66, 88).reduce((a, b) => a + b) / 22; t.done();
  const most = (yaw.findIndex((y) => y > 0.9 * steady) + 1) * DT, g = (steady * kmh) / 3.6 / 9.81;
  t = track(d, kmh, wet, turnIn, bite); let x0 = t.x(), lane = 9; t.go(0.6, 1, 2, (i) => { if (t.x() - x0 > 3.4) { lane = (i + 1) * DT; return true; } return false; }); t.done();
  t = track(d, kmh, wet, turnIn, bite); t.go(0.6, 1, 0.5); t.go(0.6, -1, 0.5); t.go(0.6, 0, 1.2); const s1 = t.slide(), o1 = Math.abs(t.heading()) * DEG; t.done();
  t = track(d, kmh, wet, turnIn, bite); x0 = t.x(); for (const to of [1, -1, 1, -1]) t.go(1, to, 0.3); t.go(1, 0, 1.5); const s2 = t.slide(), o2 = Math.abs(t.heading()) * DEG, l2 = t.lean(); t.done();
  return `${kmh}: ${most.toFixed(2)}/${lane.toFixed(2)} ${s1.toFixed(1)},${o1.toFixed(1)} ${s2.toFixed(1)},${o2.toFixed(1)},${l2.toFixed(1)} ${g.toFixed(2)}g ${(steady * DEG).toFixed(0)}`;
}

it('turn-in', async () => {
  await initPhysics(); mkdirSync('temp/tools/out', { recursive: true });
  const part = Number(process.env.PART ?? 0), parts = Number(process.env.PARTS ?? 1), out: string[] = []; let n = 0;
  for (const wet of [false, true]) for (const [rate, turnIn, bite] of TRY) for (const d of CARS) {
    if (n++ % parts !== part) continue;
    setKeyboardSteerRate(rate); out.push(`${wet ? 'storm' : 'dry'} | ${rate} x${turnIn} b${bite} | ${d.id}${d.tune === 'own' ? '' : ` ${d.tune}`} | ${d.speeds.map((v) => answer(d, v, wet, turnIn, bite)).join(' | ')}`);
  }
  writeFileSync(`temp/tools/out/turnin-${part}.txt`, out.join('\n') + '\n');
}, 600_000);
