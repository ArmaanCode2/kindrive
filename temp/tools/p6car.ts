// Phase 6: how the car drives, in numbers, on a flat road without traffic: acceleration, top speed, braking, grip,
// lane changes with the keyboard, what the handbrake does, and what a step costs. One table line per manoeuvre.
// CAR=hatchback|sedan|sports, ASSISTS=0 switches all driving aids off.
import { it } from 'vitest';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import { smoothSteer } from '../../src/input/steering';
import { Simulation } from '../../src/game/simulation';
import type { CarId } from '../../src/vehicle/cars';
import { PlayerCar, type DriveControls } from '../../src/vehicle/playerCar';
import { ROAD } from '../../src/world/road';
import { ROAD_SEED, steerToward } from '../../tools/driver';

const DT = 1 / 60, KMH = 3.6;
const CAR = (process.env.CAR ?? 'sedan') as CarId;
type Keys = { throttle?: number; brake?: number; steer?: number; handbrake?: boolean };

class Rig {
  readonly physics = new PhysicsWorld();
  readonly car: PlayerCar;
  t = 0;
  steer = 0;
  /** `slope`: the road climbs this many radians toward +Z (then the car starts in its middle). */
  constructor(slope = 0) {
    const q = { x: -Math.sin(slope / 2), y: 0, z: 0, w: Math.cos(slope / 2) };
    this.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(4000, 0.5, 9000).setTranslation(0, -0.5 / Math.cos(slope), 0).setRotation(q).setFriction(1).setCollisionGroups(groups(GROUP.WORLD, 0xffff)));
    this.car = new PlayerCar(this.physics, { x: 0, y: 0.6, z: slope ? 0 : -8000 }, q);
    this.car.setCar(CAR);
    if (process.env.ASSISTS === '0') Object.assign(this.car.assists, { abs: false, traction: false, stability: false, steering: false });
    this.run({}, 1);
  }
  /** Keyboard: the steering key moves the wheel as in the game. */
  run(k: Keys, seconds: number, each?: () => boolean | void): void {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      this.steer = smoothSteer(this.steer, k.steer ?? 0, DT, this.car.speed);
      const c: DriveControls = { throttle: k.throttle ?? 0, brake: k.brake ?? 0, steer: this.steer, handbrake: k.handbrake ?? false };
      this.car.prePhysics(c, DT);
      this.physics.step();
      this.car.postPhysics();
      this.t += DT;
      if (each?.()) return;
    }
  }
  to(kmh: number): void {
    this.run({ throttle: 1 }, 60, () => this.car.speed * KMH >= kmh);
  }
  get pos() { return this.car.body.translation(); }
  get v() { return this.car.body.linvel(); }
  get yaw() { const q = this.car.body.rotation(); return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); }
  get up() { const q = this.car.body.rotation(); return 1 - 2 * (q.x * q.x + q.z * q.z); }
  get slipDeg() { const v = this.v; let a = Math.atan2(v.x, v.z) - this.yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); return (a * 180) / Math.PI; }
}
const line = (name: string, text: string) => process.stdout.write(`${name.padEnd(34)} ${text}\n`);
const f = (x: number, d = 1) => x.toFixed(d);

it('drives', async () => {
  await initPhysics();
  {
    const r = new Rig(); const t0 = r.t; const at: Record<number, number> = {};
    r.run({ throttle: 1 }, 70, () => { for (const k of [50, 100, 150, 200]) if (at[k] === undefined && r.car.speed * KMH >= k) at[k] = r.t - t0; });
    line('full throttle', `0-50 ${f(at[50] ?? NaN)} s, 0-100 ${f(at[100] ?? NaN)} s, 0-150 ${f(at[150] ?? NaN)} s, 0-200 ${f(at[200] ?? NaN)} s, top ${f(r.car.speed * KMH, 0)} km/h`);
    const v0 = r.car.speed; r.run({}, 5); line('let go at top speed', `${f((v0 - r.car.speed) / 5, 2)} m/s2 over 5 s`);
  }
  for (const kmh of [50, 100, 150]) {
    const r = new Rig(); r.to(kmh); const z = r.pos.z, t = r.t;
    r.run({ brake: 1 }, 15, () => r.car.speed < 0.3);
    line(`brake from ${kmh}`, `${f(r.pos.z - z)} m in ${f(r.t - t)} s (${f((kmh / KMH) ** 2 / 2 / (r.pos.z - z) / 9.81, 2)} g)`);
  }
  for (const kmh of [50, 100, 150]) {
    const r = new Rig(); r.to(kmh); let g = 0, slip = 0; const w = r.v; let px = w.x, pz = w.z;
    r.run({ throttle: 0.5, steer: 1 }, 3, () => { const v = r.v; const a = Math.abs((v.x - px) * v.z - (v.z - pz) * v.x) / Math.hypot(v.x, v.z) / DT / 9.81; g = g + (a - g) * 0.1; px = v.x; pz = v.z; slip = Math.max(slip, Math.abs(r.slipDeg)); });
    line(`full left at ${kmh}`, `${f(g, 2)} g sideways after 3 s, turned ${f((r.yaw * 180) / Math.PI, 0)} deg, slide angle up to ${f(slip)} deg, ${f(r.car.speed * KMH, 0)} km/h left, up ${f(r.up, 2)}`);
  }
  for (const kmh of [100, 130, 150, 180]) {
    const r = new Rig(); r.to(kmh); const x = r.pos.x; let h = 0, slip = 0;
    const each = () => { h = Math.max(h, Math.abs(r.yaw)); slip = Math.max(slip, Math.abs(r.slipDeg)); };
    r.run({ throttle: 0.6, steer: 1 }, 0.5, each); r.run({ throttle: 0.6, steer: -1 }, 0.5, each); r.run({ throttle: 0.6 }, 1.5, each);
    line(`left 0.5 s, right 0.5 s at ${kmh}`, `${f(r.pos.x - x)} m sideways, heading up to ${f((h * 180) / Math.PI)} deg, ends at ${f((r.yaw * 180) / Math.PI)} deg, slide up to ${f(slip)} deg`);
  }
  for (const kmh of [100, 130, 150, 180]) {
    const r = new Rig(); r.to(kmh); const x = r.pos.x, t = r.t; let tg = NaN, tl = NaN, g = 0; const w = r.v; let px = w.x, pz = w.z;
    r.run({ throttle: 0.6, steer: 1 }, 3, () => { const v = r.v; g = Math.abs((v.x - px) * v.z - (v.z - pz) * v.x) / Math.hypot(v.x, v.z) / DT / 9.81; px = v.x; pz = v.z; if (!(tg >= 0) && g > 0.5) tg = r.t - t; if (!(tl >= 0) && Math.abs(r.pos.x - x) > 3.6) tl = r.t - t; return tl >= 0; });
    line(`key left at ${kmh}`, `0.5 g after ${f(tg * 1000, 0)} ms, one lane (3.6 m) sideways after ${f(tl * 1000, 0)} ms`);
  }
  for (const deg of [3, 8]) {
    const r = new Rig((deg * Math.PI) / 180); const a = r.pos.z; let v = 0; r.run({}, 60, () => { v = Math.max(v, Math.abs(r.car.speed)); });
    line(`stand on a ${deg} degree slope 60 s`, `moved ${f((r.pos.z - a) * 100, 1)} cm, fastest ${f(v * 100, 1)} cm/s`);
  }
  for (const kmh of [120, 160]) {
    const sim = new Simulation(ROAD_SEED); sim.restartRun(1, 0); const off = ROAD.laneOffset(1, -1);
    let worst = 0, g = 0, slip = 0; const point = (z: number) => sim.road.pointAt(z, off);
    for (let i = 0; i < 60 * 40; i++) {
      for (const id of [...sim.traffic.entries.values()].map((e) => e.id)) sim.applyClaim(id); // an empty road
      const s = sim.snapshot, c = s.carCurr, z = c.z + s.originZ, t = point(z + Math.max(12, s.speed * 0.5));
      const steer = steerToward(c.x, c.z, c.qx, c.qy, c.qz, c.qw, t.x, t.z - s.originZ, 3);
      sim.step({ throttle: s.speed * KMH < kmh ? 1 : 0.2, brake: 0, steer, handbrake: false, analog: true });
      if (i > 60 * 20) { worst = Math.max(worst, Math.abs(c.x - point(z).x)); slip = Math.max(slip, Math.abs(steer)); }
    }
    line(`real road, lane kept at ${kmh}`, `at most ${f(worst, 2)} m off the lane centre, steering up to ${f(slip, 2)}, ${f(sim.snapshot.speed * KMH, 0)} km/h`); sim.dispose();
  }
  {
    const r = new Rig(); r.to(130); const x = r.pos.x; let slip = 0;
    r.run({ throttle: 0.6, steer: 1 }, 0.15, () => { slip = Math.max(slip, Math.abs(r.slipDeg)); }); r.run({ throttle: 0.6 }, 1);
    line('tap left 0.15 s at 130', `${f(r.pos.x - x, 2)} m sideways after 1 s, heading ${f((r.yaw * 180) / Math.PI)} deg`);
  }
  {
    const r = new Rig(); r.to(80); let slip = 0; r.run({ steer: 1, handbrake: true }, 1, () => { slip = Math.max(slip, Math.abs(r.slipDeg)); });
    const at1 = (r.yaw * 180) / Math.PI; r.run({ throttle: 0.5 }, 2, () => { slip = Math.max(slip, Math.abs(r.slipDeg)); });
    line('handbrake + left 1 s at 80', `turned ${f(at1, 0)} deg, slide up to ${f(slip, 0)} deg, 2 s later ${f((r.yaw * 180) / Math.PI, 0)} deg and ${f(r.car.speed * KMH, 0)} km/h`);
  }
  {
    const r = new Rig(); r.to(120); let slip = 0, up = 1;
    for (let k = 0; k < 6; k++) r.run({ throttle: 0.6, steer: k % 2 ? -1 : 1 }, 0.8, () => { slip = Math.max(slip, Math.abs(r.slipDeg)); up = Math.min(up, r.up); });
    line('slalom 6 x 0.8 s at 120', `slide up to ${f(slip)} deg, up at least ${f(up, 2)}, ends ${f(r.car.speed * KMH, 0)} km/h`);
  }
  {
    const r = new Rig(); r.to(100); const n = 6000, c: DriveControls = { throttle: 0.5, brake: 0, steer: 0.05, handbrake: false }; let a = 0;
    for (let i = 0; i < n; i++) { const t = performance.now(); r.car.prePhysics(c, DT); a += performance.now() - t; r.physics.step(); r.car.postPhysics(); }
    line('cost of the car per step', `${f((a / n) * 1000, 1)} microseconds`);
  }
});
