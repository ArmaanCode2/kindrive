// A friend's drive as a rider or watcher sees it, picture by picture, next to how it really was. The parts are the
// game's own, put together the way game.ts and multiplayer.ts do: the driver's page (picture pacing, physics steps, run
// clock, send schedule, wire format), a connection, and the watcher's page (playback clock, tracker, body, camera).
// Only the time is made up: when a display asks for a picture, and how long after that the page gets to its work.
//
// The truth is the physics itself, by step number. (The run time of a sample is no truth: it is part of what is tested.)
import * as THREE from 'three';
import { FixedStepper } from '../../src/core/fixedStep';
import { FramePacer } from '../../src/core/framePacer';
import { Rng } from '../../src/core/prng';
import { fillCarState, poseRunMs, SendSchedule } from '../../src/game/carState';
import { BODY_ORIGIN_HEIGHT, MAX_STEPS_PER_FRAME, Simulation, type SimInput } from '../../src/game/simulation';
import { ArrivalFilter } from '../../src/net/arrivals';
import { decodeCarState, encodeCarState, newCarStateRecord } from '../../src/net/codec';
import type { CarStateRecord, RemotePose } from '../../src/net/contracts';
import { createInterpolatedCarTracker, EXTRAPOLATE_LIMIT_MS } from '../../src/net/interpolatedCars';
import { createPlaybackClock } from '../../src/net/playbackClock';
import { CAR_STATE_BYTES, CAR_STATE_HZ } from '../../src/net/protocol';
import { createRemoteCarTracker } from '../../src/net/remoteCars';
import { PHYSICS_DT } from '../../src/physics/physics';
import { BodyMotion } from '../../src/render/bodyMotion';
import { CameraRig, type CameraMode } from '../../src/render/cameras';
import { carsInRange, OUR_LANE_INDEXES, scheduledCar, type TrafficCar } from '../../src/traffic/conveyor';
import type { CarId } from '../../src/vehicle/cars';
import { Road, ROAD } from '../../src/world/road';
import { steerToward } from '../../tools/driver';

export const STEP_MS = PHYSICS_DT * 1000;

/** A page on a display: pictures a second, and how long after the display's call the page reads its clock (ms: always, on average more, and now and then a lot more). */
export interface PageTiming { hz: number; callMs: number; callJitterMs: number; hitchChance: number; /** Every so often it stands still for a while (`[every, for]`, ms): another program, a big piece of road. */ stalls?: readonly [number, number] }
export const EVEN: PageTiming = { hz: 60, callMs: 2, callJitterMs: 0, hitchChance: 0 };
export const LIKE_A_LAPTOP: PageTiming = { hz: 60, callMs: 2, callJitterMs: 1.2, hitchChance: 0.02 };

const stands = (t: PageTiming, ms: number): boolean => t.stalls !== undefined && ms > t.stalls[0] && ms % t.stalls[0] < t.stalls[1];
const late = (t: PageTiming, rng: Rng): number => t.callMs - t.callJitterMs * Math.log(1 - rng.next()) + (rng.next() < t.hitchChance ? rng.range(4, 10) : 0);

/** `clockMs`: what the run clock said, by which places were timed before. */
export interface Sent { at: number; bytes: ArrayBuffer; exact: CarStateRecord; clockMs: number }
export interface Drive {
  sent: Sent[];
  /** Per physics step: place, orientation, velocity (world coordinates), 10 numbers. */
  truth: Float64Array;
  steps: number;
  /** A sample's run time minus its step's time, ms: on average, and how far it strays from that at most. */
  stampMs: number;
  stampError: number;
  carId: CarId;
  /** Every picture of the driver's own page: when it is shown, when the page gets to it, the run time it shows, what makes that the time of the car's pose, and where the car is on it (world z). */
  pictures: { at: number; call: number; ms: number; shift: number; z: number; other?: { drawn: number; body: number; mode: string } | undefined }[];
}

/** `passing`: this traffic car is on the road, alone; every picture says where it is drawn (as Game.drawTraffic has it) and where its body is (world z). */
export interface DriveOptions { seed: number; kmh: number; seconds: number; car?: CarId; page: PageTiming; from?: number; steady?: boolean; passing?: number }

const F = 10;
/** The traffic of the drives: it is not on the road (nobody touches it), but it can be looked at. */
const TRAFFIC = 5;

/** Somebody drives for a while on an empty road, along the lanes and across them, faster and slower. */
export function drive(o: DriveOptions): Drive {
  const sim = new Simulation(o.seed), rng = new Rng(o.seed * 7 + 1), pacer = new FramePacer(60), stepper = new FixedStepper(PHYSICS_DT, MAX_STEPS_PER_FRAME), schedule = new SendSchedule(CAR_STATE_HZ);
  const car: CarId = o.car ?? 'brz', input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };
  if (o.passing === undefined) sim.traffic.preStep = () => {};
  sim.restartRun(TRAFFIC, 0, car);
  if (o.passing !== undefined) for (let t = 0, cars: TrafficCar[] = []; t < o.seconds; t += 0.5) for (let i = 0, n = carsInRange(TRAFFIC, t, 0, 8000, cars, OUR_LANE_INDEXES); i < n; i++) if (cars[i].id !== o.passing) sim.traffic.claim(cars[i].id);
  const z0 = o.from ?? 900, fast = o.kmh / 3.6, start = sim.road.pointAt(z0, ROAD.laneOffset(1, -1)), t = sim.road.tangent(z0), yaw = Math.atan2(t.x, t.z);
  sim.restoreCar({ px: start.x, py: start.y + BODY_ORIGIN_HEIGHT, pz: start.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: t.x * fast, vy: 0, vz: t.z * fast, wx: 0, wy: 0, wz: 0 });
  const total = Math.ceil(o.seconds * 60) + 200, truth = new Float64Array(total * F), sent: Sent[] = [], pictures: Drive['pictures'] = [], first = sim.snapshot.tick;
  const rec = newCarStateRecord();
  let last = -1, lane = 1, laneAt = 3000, speed = fast, speedAt = 5000, step = 0;
  for (let n = 0; ; n++) {
    const v = (n * 1000) / o.page.hz;
    if (v > o.seconds * 1000) break;
    if (stands(o.page, v) || !pacer.shouldRender(v)) continue;
    const plan = stepper.advance(last < 0 ? 0 : (v - last) / 1000), call = v + late(o.page, rng);
    last = v;
    if (!o.steady && v > laneAt) { laneAt = v + rng.range(2500, 6000); lane = lane === 1 ? (rng.next() < 0.5 ? 0 : 2) : 1; }
    if (!o.steady && v > speedAt) { speedAt = v + rng.range(3000, 7000); speed = fast * rng.range(0.8, 1.1); }
    for (let i = 0; i < plan.steps; i++) {
      const c = sim.snapshot.carCurr, z = sim.worldZ(), now = sim.snapshot.speed, to = sim.road.pointAt(z + Math.max(12, 0.8 * now), ROAD.laneOffset(lane, -1));
      input.steer = steerToward(c.x, z, c.qx, c.qy, c.qz, c.qw, to.x, to.z, 2);
      input.throttle = Math.min(1, Math.max(0, 0.3 + 0.4 * (speed - now)));
      input.brake = speed - now < -2 ? Math.min(0.6, -0.12 * (speed - now)) : 0;
      sim.step(input);
      const s = sim.snapshot, q = s.carCurr, k = (step = s.tick - first) * F;
      truth[k] = q.x; truth[k + 1] = q.y; truth[k + 2] = q.z + s.originZ;
      truth[k + 3] = q.qx; truth[k + 4] = q.qy; truth[k + 5] = q.qz; truth[k + 6] = q.qw;
      truth[k + 7] = s.velocity.x; truth[k + 8] = s.velocity.y; truth[k + 9] = s.velocity.z;
    }
    sim.takeShift();
    const { carPrev, carCurr, originZ } = sim.snapshot;
    const ms = sim.snapshot.runTime * 1000 + (plan.alpha - 1) * STEP_MS, shift = sim.snapshot.poseShiftMs, e = o.passing === undefined ? undefined : sim.traffic.entries.get(o.passing);
    let other: Drive['pictures'][number]['other'];
    if (e) {
      const c = scheduledCar(TRAFFIC, e.id, (ms + shift) / 1000)!, body = e.prev.z + (e.curr.z - e.prev.z) * plan.alpha + originZ; let drawn = sim.road.pointAt(c.z, c.offset).z;
      for (let i = 0; i < sim.snapshot.drivenCount; i++) { const { id, prev, curr } = sim.snapshot.driven[i]; if (id === e.id) drawn = prev.z + (curr.z - prev.z) * plan.alpha + originZ; }
      other = { drawn, body, mode: e.mode };
    }
    pictures.push({ at: v, call, ms, shift, z: carPrev.z + (carCurr.z - carPrev.z) * plan.alpha + originZ, other });
    sim.syncRunTime(call / 1000);
    if (step > 0 && schedule.due(call)) {
      fillCarState(sim.snapshot, 0, rec);
      const bytes = new ArrayBuffer(CAR_STATE_BYTES);
      encodeCarState(rec, new DataView(bytes));
      sent.push({ at: call, bytes, exact: { ...rec, tick: step, runMs: poseRunMs(sim.snapshot) }, clockMs: sim.snapshot.runTime * 1000 });
    }
  }
  sim.dispose();
  let sum = 0, n = 0, most = 0;
  for (const s of sent) if (s.at > 2000) { sum += s.exact.runMs - s.exact.tick * STEP_MS; n++; }
  for (const s of sent) if (s.at > 2000) most = Math.max(most, Math.abs(s.exact.runMs - s.exact.tick * STEP_MS - sum / n));
  return { sent, truth, steps: step, stampMs: sum / n, stampError: most, carId: car, pictures };
}

/** Where the car really was, `ms` after step 0: between two steps, along its velocity. */
export function truthAt(d: Drive, ms: number, out: RemotePose): void {
  const at = Math.min(d.steps - 1.001, Math.max(1, ms / STEP_MS)), i = Math.floor(at), u = at - i, a = i * F, b = a + F, t = d.truth;
  const h01 = 3 * u * u - 2 * u * u * u, h10 = u * u * u - 2 * u * u + u, h11 = u * u * u - u * u;
  const on = (k: number): number => t[a + k] + h01 * (t[b + k] - t[a + k]) + PHYSICS_DT * (h10 * t[a + 7 + k] + h11 * t[b + 7 + k]), mix = (k: number): number => t[a + k] + u * (t[b + k] - t[a + k]);
  out.px = on(0); out.py = on(1); out.pz = on(2);
  const x = mix(3), y = mix(4), z = mix(5), w = mix(6), n = Math.hypot(x, y, z, w);
  out.qx = x / n; out.qy = y / n; out.qz = z / n; out.qw = w / n;
  out.vx = mix(7); out.vy = mix(8); out.vz = mix(9);
  out.steer = 0; out.flags = 0; out.stale = false;
}

/** What arrives. `before`: as the frame was, without what its last six bytes say, and with the run clock's time. */
function read(s: Sent, rec: CarStateRecord, before: boolean): void {
  const v = new DataView(before ? s.bytes.slice(0) : s.bytes);
  if (before) { v.setUint16(38, 0x4210, true); v.setInt32(40, 0); }
  decodeCarState(v, rec);
  if (before) rec.runMs = Math.round(s.clockMs);
}

export interface Way { delayMs: number; jitterMs: number; loss: number; /** Through the room only: in order, nothing lost, late in one go. */ room?: boolean; /** The line stands still from here for so long, `[at, for]` ms: what is under way comes in one go at the end. */ standstill?: readonly [number, number] }

export interface WatchOptions {
  page: PageTiming; way: Way; view: CameraMode; seed: number;
  /** As it was: places with the run clock's time, in whole centimetres, milliseconds and sixths of a degree, playback by the page's own clock. */
  before?: boolean;
  /** Numbers as exact as the driver's own. */
  exact?: boolean;
  /** The right picture is that of each picture's own playback time, not of a delay that changes smoothly over two seconds: while the delay is meant to change quickly. */
  ownTime?: boolean;
}

export const newPose = (): RemotePose => ({ px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false });

/** What one picture shows: the camera, and the body of the car on it (from outside). */
class Picture {
  readonly rig = new CameraRig(16 / 9, 4000);
  readonly motion = new BodyMotion();
  private readonly pos = new THREE.Vector3();
  private readonly rot = new THREE.Quaternion();
  private readonly vel = new THREE.Vector3();
  private readonly bodyPos = new THREE.Vector3();
  private readonly bodyRot = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly p = new THREE.Vector3();
  constructor(view: CameraMode, private readonly car: CarId) { this.rig.setMode(view); this.motion.setCar(this.car); }

  /** As game.ts does for who rides along or watches. Fills in PICTURE numbers. `z0` keeps the numbers small. */
  show(p: RemotePose, z0: number, dt: number, out: Float64Array, at: number): void {
    const { rig, motion, pos, rot, vel } = this;
    pos.set(p.px, p.py, p.pz - z0); rot.set(p.qx, p.qy, p.qz, p.qw).normalize(); vel.set(p.vx, p.vy, p.vz);
    const fx = 2 * (rot.x * rot.z + rot.w * rot.y), fy = 2 * (rot.y * rot.z - rot.w * rot.x), fz = 1 - 2 * (rot.x * rot.x + rot.y * rot.y), speed = p.vx * fx + p.vy * fy + p.vz * fz;
    motion.step(rot, vel, dt);
    const inside = rig.mode === 'cockpit';
    motion.pose(pos, rot, this.bodyPos, this.bodyRot, inside ? 0.5 : 1);
    rig.update(inside ? this.bodyPos : pos, inside ? this.bodyRot : rot, vel, speed, dt);
    const cam = rig.camera, f = 540 / Math.tan((cam.fov * Math.PI) / 360);
    this.e.setFromQuaternion(cam.quaternion);
    out[at] = cam.position.x; out[at + 1] = cam.position.y; out[at + 2] = cam.position.z;
    out[at + 3] = this.e.x * f; out[at + 4] = this.e.y; out[at + 5] = this.e.z * 540; // (pixels of a picture 1080 high: up and down in the middle, tilt at the upper edge)
    out[at + 6] = f;
    out[at + 7] = speed;
    // The roof's middle on the picture, from outside: up and down, across, and how far off it is.
    cam.updateMatrixWorld(true);
    this.p.set(0, 0.6, -2).applyQuaternion(this.bodyRot).add(this.bodyPos).applyMatrix4(cam.matrixWorldInverse);
    out[at + 8] = (this.p.y / -this.p.z) * f; out[at + 9] = (this.p.x / -this.p.z) * f; out[at + 10] = -this.p.z;
    this.e.setFromQuaternion(rot);
    out[at + 11] = p.px; out[at + 12] = p.py; out[at + 13] = p.pz; out[at + 14] = this.e.x; out[at + 15] = this.e.y; out[at + 16] = this.e.z;
  }
}
export const PICTURE = 17;

export interface Watched {
  pictures: number; hz: number;
  /** Per picture, PICTURE numbers each: as it was shown, and as it would be with the car where it really was. */
  shown: Float64Array; real: Float64Array;
  /** Display time and playback time of each picture, ms. */
  at: Float64Array; playback: Float64Array;
  /** The viewer's distance behind the present: on average. */
  delayMs: number;
  /** Pictures that ran out of samples. */
  starved: number;
}

/** Somebody watches the drive. */
export function watch(d: Drive, o: WatchOptions): Watched {
  const rng = new Rng(o.seed * 31 + 3), filter = new ArrivalFilter(), clock = createPlaybackClock(), tracker = createInterpolatedCarTracker(), pacer = new FramePacer(60), pose = newPose(), rec = newCarStateRecord();
  interface Packet { at: number; sent: Sent }
  const packets: Packet[] = [];
  let before = 0;
  d.sent.forEach((s, i) => {
    const lag = o.way.delayMs + rng.range(0, 1) * o.way.jitterMs;
    if (o.way.room) { before = Math.max(before, s.at + lag); packets.push({ at: before, sent: s }); return; }
    if (rng.next() >= o.way.loss) packets.push({ at: s.at + lag, sent: s });
    // The room's copies: every fourth position, once a second, a little slower.
    if (i % 4 === 0) packets.push({ at: d.sent[Math.min(d.sent.length - 1, Math.floor(i / 20) * 20 + 20)].at + o.way.delayMs * 1.5 + 30, sent: s });
  });
  const still = o.way.standstill;
  if (still) for (const p of packets) if (p.at >= still[0] && p.at < still[0] + still[1]) p.at = still[0] + still[1];
  packets.sort((a, b) => a.at - b.at || a.sent.at - b.sent.at);
  const end = d.sent[d.sent.length - 1].at, most = Math.ceil((end / 1000) * o.page.hz) + 10;
  const shown = new Float64Array(most * PICTURE), real = new Float64Array(most * PICTURE), at = new Float64Array(most), playback = new Float64Array(most), dts = new Float64Array(most), z0s = new Float64Array(most);
  const picture = new Picture(o.view, d.carId);
  let next = 0, n = 0, lastV = -1, lastCall = -1, starved = 0;
  for (let k = 0; ; k++) {
    const v = (k * 1000) / o.page.hz;
    if (v > end) break;
    if (stands(o.page, v) || !pacer.shouldRender(v)) continue;
    const call = v + late(o.page, rng), dt = lastV < 0 ? 0 : (v - lastV) / 1000, step = o.before ? (lastCall < 0 ? 0 : call - lastCall) : dt * 1000;
    lastV = v; lastCall = call;
    while (next < packets.length && packets[next].at <= call) {
      const p = packets[next++], x = p.sent.exact;
      read(p.sent, rec, o.before === true);
      if (o.exact) { const { tick } = rec; Object.assign(rec, x, { tick }); }
      if (!filter.accept(0, rec.tick, rec.runMs, rec.flags, p.at)) continue;
      tracker.push(rec);
      clock.observe(rec.runMs, p.at);
    }
    const t = clock.advance(call, step, tracker.lastRunMs + EXTRAPOLATE_LIMIT_MS);
    if (!tracker.sample(Math.max(0, t), pose)) continue;
    if (t > tracker.lastRunMs && v > 5000) starved++;
    at[n] = v; playback[n] = t; dts[n] = dt;
    z0s[n] = Math.trunc(pose.pz / 2000) * 2000;
    picture.show(pose, z0s[n], dt, shown, n * PICTURE);
    n++;
  }
  // As it would be: the same pictures, a delay that changes smoothly, and the car where the physics had it.
  const clean = new Picture(o.view, d.carId);
  let delays = 0;
  for (let i = 0; i < n; i++) {
    const w = o.ownTime ? 0 : Math.min(60, i, n - 1 - i); let sum = 0;
    for (let j = i - w; j <= i + w; j++) sum += at[j] - playback[j];
    const delay = sum / (2 * w + 1);
    delays += delay;
    truthAt(d, at[i] - delay - d.stampMs, pose);
    clean.show(pose, z0s[i], dts[i], real, i * PICTURE);
  }
  return { pictures: n, hz: ((n - 1) * 1000) / (at[n - 1] - at[0]), shown, real, at, playback, delayMs: delays / n, starved };
}

/**
 * Somebody drives beside them: how far ahead of its place the friend's car is on each picture, metres, without what stays
 * the same for a second or changes slowly. (The own car is drawn where it is; so this is how the friend's shakes beside it.)
 */
export function beside(d: Drive, me: Drive, way: Way, seed: number, before = false): Float64Array {
  const rng = new Rng(seed * 13 + 1), filter = new ArrivalFilter(), tracker = createRemoteCarTracker(), rec = newCarStateRecord(), pose = newPose(), real = newPose(), off: number[] = [];
  const packets = d.sent.filter(() => rng.next() >= way.loss).map((sent) => ({ at: sent.at + way.delayMs + rng.range(0, 1) * way.jitterMs, sent })).sort((a, b) => a.at - b.at);
  const end = d.sent[d.sent.length - 1].at, clock = me.pictures.filter((p) => p.at > 3000), offset = clock.reduce((s, p) => s + p.ms - p.at, 0) / clock.length;
  let next = 0;
  for (const p of me.pictures) {
    if (p.at > end - 100) break;
    for (; next < packets.length && packets[next].at <= p.call; next++) {
      const { sent, at } = packets[next];
      read(sent, rec, before);
      if (filter.accept(0, rec.tick, rec.runMs, rec.flags, at)) tracker.push(rec);
    }
    if (!tracker.sample(Math.max(0, p.ms + (before ? 0 : p.shift)), pose)) continue;
    truthAt(d, p.at + offset - d.stampMs, real);
    if (p.at > 4000) off.push(pose.pz - real.pz);
  }
  return shaking(off, 30);
}

/** What of it changes within a second: without its average over so many values before and after. */
const shaking = (x: readonly number[], around: number): Float64Array => Float64Array.from(x, (v, i) => { const w = Math.min(around, i, x.length - 1 - i); let s = 0; for (let j = i - w; j <= i + w; j++) s += x[j]; return v - s / (2 * w + 1); });

/**
 * A traffic car beside the driver: how it shakes along the road against the own car, metres, picture by picture, as game.ts
 * draws it, beyond what the two really do (it at a time that goes on as evenly as the display). It is the one that is
 * nearest halfway: drive as fast as the traffic, and it stays beside.
 * `before`: at the time of the run clock, as it was. `gap`: how far ahead of us it is, metres.
 */
export function trafficBeside(me: Drive, before = false): { shakes: Float64Array; gap: number; speed: number } {
  const pictures = me.pictures.filter((p) => p.at > 4000), half = pictures[pictures.length >> 1], cars: TrafficCar[] = [], n = carsInRange(TRAFFIC, half.ms / 1000, half.z - 60, half.z + 60, cars, OUR_LANE_INDEXES);
  let id = -1, near = Infinity;
  for (let i = 0; i < n; i++) if (Math.abs(cars[i].z - half.z) < near) { near = Math.abs(cars[i].z - half.z); id = cars[i].id; }
  const at = (ms: number): number => scheduledCar(TRAFFIC, id, ms / 1000)!.z, even = pictures.reduce((s, p) => s + p.ms - p.at, 0) / pictures.length;
  const off = pictures.map((p) => at(p.ms + (before ? 0 : p.shift)) - at(p.at + even));
  return { shakes: shaking(off, 30), gap: pictures.reduce((s, p) => s + at(p.ms) - p.z, 0) / pictures.length, speed: scheduledCar(TRAFFIC, id, half.ms / 1000)!.velocity };
}

/**
 * We drive past a traffic car in the lane beside it, 5 m/s faster: near us its body is made ready for a blow and let go again (promotion.ts).
 * How its picture strays from an even drive, picture by picture, and how far picture and body are apart at most, metres; and what its body was on the way.
 */
export function passing(seed: number, seconds: number, page: PageTiming): { strays: Float64Array; apart: number; modes: string } {
  const road = new Road(seed), cars: TrafficCar[] = [], n = carsInRange(TRAFFIC, 0, 900, 1600, cars, [0]);
  // One that goes evenly itself.
  const even = (id: number, t: number): boolean => { const a = scheduledCar(TRAFFIC, id, t)!, b = scheduledCar(TRAFFIC, id, t + 1)!; return Math.abs(b.velocity - a.velocity) < 0.2 && Math.abs(b.offset - a.offset) < 0.2; };
  let c: TrafficCar | undefined;
  for (let i = 0; i < n && !c; i++) if (Array.from({ length: seconds }, (_, t) => t).every((t) => even(cars[i].id, t))) c = { ...cars[i] };
  if (!c) throw new Error('nobody goes evenly');
  const { id } = c, d = drive({ seed, kmh: 3.6 * (c.velocity + 5), seconds, page, from: c.z - 45, steady: true, passing: id }), pictures = d.pictures.filter((p) => p.at > 2000 && p.other);
  const lead = pictures.reduce((s, p) => s + p.ms - p.at, 0) / pictures.length, at = (ms: number): number => { const k = scheduledCar(TRAFFIC, id, ms / 1000)!; return road.pointAt(k.z, k.offset).z; };
  const modes = pictures.map((p) => p.other!.mode).filter((m, i, all) => m !== all[i - 1]).join(', ');
  return { strays: Float64Array.from(pictures, (p) => p.other!.drawn - at(p.at + lead)), apart: pictures.reduce((m, p) => Math.max(m, Math.abs(p.other!.drawn - p.other!.body)), 0), modes };
}

/** One number of every picture: what was shown minus what was real, from second `from` on (to second `to`). */
export function errorOf(w: Watched, k: number, from = 5, to = Infinity): Float64Array {
  let i0 = 0, i1 = w.pictures;
  while (i0 < w.pictures && w.at[i0] < from * 1000) i0++;
  while (i1 > i0 && w.at[i1 - 1] >= to * 1000) i1--;
  const out = new Float64Array(i1 - i0);
  for (let i = i0; i < i1; i++) {
    let e = w.shown[i * PICTURE + k] - w.real[i * PICTURE + k];
    if (k === 4 || k === 15) { e = Math.atan2(Math.sin(e), Math.cos(e)); if (k === 4) e *= w.real[i * PICTURE + 6]; }
    out[i - i0] = e;
  }
  return out;
}

export const rms = (x: Float64Array): number => { let s = 0, m = 0; for (const v of x) m += v; m /= x.length; for (const v of x) s += (v - m) * (v - m); return Math.sqrt(s / x.length); };
/** From one picture to the next. */
export const change = (x: Float64Array): Float64Array => { const out = new Float64Array(x.length - 1); for (let i = 1; i < x.length; i++) out[i - 1] = x[i] - x[i - 1]; return out; };
export const worst = (x: Float64Array, share = 0.99): number => { const s = Array.from(x, Math.abs).sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * share))]; };
export const column = (w: Watched, k: number, real = false, from = 5): Float64Array => { const src = real ? w.real : w.shown, out: number[] = []; for (let i = 0; i < w.pictures; i++) if (w.at[i] >= from * 1000) out.push(src[i * PICTURE + k]); return Float64Array.from(out); };

/** The strongest frequencies in it, Hz and height. */
export function peaks(x: Float64Array, hz: number, count = 3, lo = 0.3, hi = 20): { hz: number; size: number }[] {
  const n = x.length, all: { hz: number; size: number }[] = []; let mean = 0;
  for (const v of x) mean += v / n;
  for (let f = lo; f <= Math.min(hi, hz / 2); f += 0.05) {
    let re = 0, im = 0; const c = Math.cos((2 * Math.PI * f) / hz), s = Math.sin((2 * Math.PI * f) / hz); let a = 1, b = 0;
    for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n), y = (x[i] - mean) * w; re += y * a; im += y * b; const a2 = a * c - b * s; b = a * s + b * c; a = a2; }
    all.push({ hz: f, size: (4 / n) * Math.hypot(re, im) });
  }
  const tops = all.filter((p, i) => (i === 0 || p.size >= all[i - 1].size) && (i === all.length - 1 || p.size > all[i + 1].size)).sort((a, b) => b.size - a.size), out: typeof all = [];
  for (const p of tops) { if (out.every((q) => Math.abs(q.hz - p.hz) > 0.3)) out.push(p); if (out.length === count) break; }
  return out;
}
