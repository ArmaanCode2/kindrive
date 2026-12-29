// The trial of Phase 4: do bumps between two friends' cars feel right, when each car is moved by its own player's page only?
// Two simulations side by side (page A, page B) send each other what the game sends, as often as the game does, over a link
// that is late, uneven and loses messages; each has the other car as a stand-in (src/game/bumpCars.ts). The same start is
// also driven with both cars in one physics world: the truth. How far apart the two are, and what a player would see of
// it, is measured against the marks in temp/bump-trial.md. Started by tools/bumptrial.bots.ts.
//
// Everything is drawn from seeds. The simulations are used again for the next run, so a run done alone (FROM, SEEDS=1) can
// differ a little from the same one in the table.
import { hashInts, Rng } from '../src/core/prng';
import { BUMP, BumpCars, carGap, type BumpTuning, type StandIn } from '../src/game/bumpCars';
import { fillCarState, SendSchedule } from '../src/game/carState';
import { BODY_ORIGIN_HEIGHT, Simulation, type SimInput } from '../src/game/simulation';
import type { Pose } from '../src/game/snapshot';
import { pickBump } from '../src/net/bumpMessage';
import type { CarStateRecord, RemotePose } from '../src/net/contracts';
import { createRemoteCarTracker, decodeCarState, encodeCarState, newCarStateRecord } from '../src/net/index';
import { CAR_STATE_BYTES, CAR_STATE_HZ, ROAD_SEED } from '../src/net/protocol';
import { GROUP, groups, PHYSICS_DT } from '../src/physics/physics';
import { type CarId, specOf } from '../src/vehicle/cars';
import { halfLength, halfWidth } from '../src/vehicle/shapes';
import { CrashDetector } from '../src/vehicle/crashDetector';
import { PlayerCar } from '../src/vehicle/playerCar';
import { Road, ROAD } from '../src/world/road';
import { steerToward } from './driver';

export const DT = PHYSICS_DT;
export const STEP_MS = 1000 * DT;
/** Run time at the start: past the first seconds without bumps. */
export const FROM_S = 10;
/** A driver answers a hit after this long, s. */
const REACTION = 0.25;
const STEER_GAIN = 3;
/** The change of a car's velocity: from two steps before the first touch to so many steps after it (0.4 s). */
const BEFORE = 2, AFTER = 24;
const SECOND = 60;

// ---------------------------------------------------------------- marks (temp/bump-trial.md)

export const MARKS = {
  change: 1, changeShare: 0.35, more: 1, moreShare: 0.2, holding: 1.5,
  deep: 0.35, deepMs: 150, apart: 0.6, jump: 0.35, flung: 3, knock: 0.5, knocks: 1,
  /** Share of the runs that must keep marks 1 to 5 and 8; the others every run. */
  share: 0.9,
};
export const MARK_NAMES = ['', 'change off', 'too strong', 'inside', 'place after 1 s', 'jump', 'flung', 'wrong crash', 'knocks'];

// ---------------------------------------------------------------- cases

export interface Start {
  /** Ahead of the place, m; from the median, m (ours is negative); speed and drift to the left, m/s. */
  along: number;
  side: number;
  speed: number;
  drift: number;
  /** What the driver wants at `t` seconds, `hit` seconds after the own car was first touched (-1: not yet). */
  line(t: number, hit: number): number;
  want(t: number, hit: number): number;
  brakes?(t: number): boolean;
}

export interface Case {
  name: string;
  seconds: number;
  bend: boolean;
  /** One hit, or a touch that lasts (until so many seconds after the start). */
  holdUntil: number;
  cars: readonly [CarId, CarId];
  start(rng: Rng): [Start, Start];
}

const LONG = 4.4, WIDE = 1.8;
const smooth = (u: number): number => { const t = Math.min(1, Math.max(0, u)); return t * t * (3 - 2 * t); };
/** The heavy car and a light one: what the friend's weight does is part of what is tried. (PAIR=swift,fortuner for others.) */
export const PAIR = (process.env.PAIR?.split(',') ?? ['fortuner', 'brz']) as unknown as readonly [CarId, CarId];

/** Half the length and the width of the car of page `own`, and of the other one. */
export const sizes = (c: Case, own: 0 | 1): [number, number, number, number] => { const a = c.cars[own], b = c.cars[1 - own]; return [halfLength(a), halfWidth(a), halfLength(b), halfWidth(b)]; };

/** B runs into A from behind. */
export function rear(dv: number, kmh: number, beside = 0, name = `rear${dv}`): Case {
  return {
    name: `${name}@${kmh}`, seconds: 4, bend: false, holdUntil: 0, cars: PAIR,
    start(rng) {
      const v = kmh / 3.6, faster = dv + rng.range(-0.3, 0.3), side = -6.2;
      const own = side - beside + rng.range(-0.15, 0.15);
      return [
        { along: LONG + dv * rng.range(1.1, 1.3), side, speed: v, drift: 0, line: () => side, want: () => v },
        { along: 0, side: own, speed: v + faster, drift: 0, line: () => own, want: (_t, hit) => (hit > REACTION ? v - 1 : v + faster) },
      ];
    },
  };
}

/** B comes over from the right until it touches A. */
export function side(drift: number, kmh: number): Case {
  return {
    name: `side${drift}@${kmh}`, seconds: 4, bend: false, holdUntil: 0, cars: PAIR,
    start(rng) {
      const v = kmh / 3.6, a = -4.5, b = a - WIDE - drift * rng.range(1.1, 1.3), along = rng.range(-1, 1), speed = v + rng.range(-0.2, 0.2);
      return [
        { along: 0, side: a, speed: v, drift: 0, line: () => a, want: () => v },
        { along, side: b, speed, drift, line: (t, hit) => (hit > REACTION ? a - WIDE - 0.3 : b + drift * t), want: () => speed },
      ];
    },
  };
}

/** A changes lanes right in front of B, who is 3 m/s faster. */
export function cut(kmh: number): Case {
  return {
    name: `cut@${kmh}`, seconds: 4.5, bend: false, holdUntil: 0, cars: PAIR,
    start(rng) {
      const v = kmh / 3.6, from = ROAD.laneOffset(2, -1), to = ROAD.laneOffset(1, -1), past = 0.8 + rng.range(-0.6, 0.6);
      return [
        { along: LONG - past + 3 * 1.3, side: from, speed: v, drift: 0, line: (t, hit) => (hit > REACTION ? from - 0.7 : from + (to - from) * smooth((t - 0.4) / 1.8)), want: () => v },
        { along: 0, side: to, speed: v + 3, drift: 0, line: () => to, want: (_t, hit) => (hit > REACTION ? v - 3 : v + 3) },
      ];
    },
  };
}

/** Both steer into each other for five seconds. */
export function lean(kmh: number, bend: boolean): Case {
  return {
    name: `lean${bend ? 'bend' : ''}@${kmh}`, seconds: 7.5, bend, holdUntil: 6.3, cars: PAIR,
    start(rng) {
      const v = kmh / 3.6, a = -5, b = a - WIDE - 0.5, along = rng.range(-0.4, 0.4), speed = v + rng.range(-0.1, 0.1);
      const press = (own: number, into: number, away: number) => (t: number) => (t < 0.6 ? own : t < 6.3 ? into : away);
      return [
        { along: 0, side: a, speed: v, drift: 0, line: press(a, a - 0.7, a + 0.5), want: () => v },
        { along, side: b, speed, drift: 0, line: press(b, b + 0.7, b - 0.5), want: () => speed },
      ];
    },
  };
}

/** B pushes gently from behind, then both brake to a stop, bumper to bumper. (The front car brakes better.) */
function brake(kmh: number): Case {
  return {
    name: `brake@${kmh}`, seconds: 3 + kmh / 3.6 / 11, bend: false, holdUntil: 3 + kmh / 3.6 / 11, cars: ['brz', 'fortuner'],
    start(rng) {
      const v = kmh / 3.6, side = -6.2, own = side + rng.range(-0.2, 0.2), late = rng.range(0, 0.12);
      return [
        { along: LONG + rng.range(0.4, 0.6), side, speed: v, drift: 0, line: () => side, want: () => v, brakes: (t) => t > 1.6 },
        { along: 0, side: own, speed: v + 0.6, drift: 0, line: () => own, want: () => v + 0.6, brakes: (t) => t > 1.6 + late },
      ];
    },
  };
}

export const CASES: readonly Case[] = [100, 200].flatMap((kmh) => [
  ...[3, 8, 15].map((dv) => rear(dv, kmh)),
  ...[0.5, 1.5, 3].map((s) => side(s, kmh)),
  cut(kmh), rear(8, kmh, 1.25, 'corner'), lean(kmh, false), brake(kmh),
]).concat(lean(100, true));

/** Where the road is straight (or bends most) for `metres`, and a run stays clear of a move of the floating origin. */
export function findPlace(road: Road, metres: number, bend: boolean): number {
  let best = 0, bestIs = Infinity;
  for (let z = 2000; z < 60000; z += 50) {
    if (z % 1000 > 450) continue;
    let most = 0, least = Infinity;
    for (let d = 0; d <= (bend ? Math.min(160, metres) : metres); d += 20) { // (no bend is longer than that)
      const k = road.lateralBend(z + d);
      most = Math.max(most, Math.abs(k));
      least = Math.min(least, k);
    }
    const is = bend ? -least : most;
    if (is < bestIs) { bestIs = is; best = z; }
  }
  return best;
}

// ---------------------------------------------------------------- driving and writing down

/** One value set per step: where a car was and how it moved (world coordinates; 1 and 4 are up and down, never asked for). */
export const X = 0, Z = 2, VX = 3, VZ = 5, FX = 6, FZ = 7, WY = 8, AIR = 9, FIELDS = 10;

export class Path {
  readonly d: Float64Array;
  n = 0;

  constructor(steps: number) {
    this.d = new Float64Array(steps * FIELDS);
  }

  add(p: Pose, originZ: number, vx: number, vy: number, vz: number, wy: number, air: boolean): void {
    const fx = 2 * (p.qx * p.qz + p.qw * p.qy), fz = 1 - 2 * (p.qx * p.qx + p.qy * p.qy), n = Math.hypot(fx, fz) || 1;
    this.d.set([p.x, p.y, p.z + originZ, vx, vy, vz, fx / n, fz / n, wy, air ? 1 : 0], this.n++ * FIELDS);
  }

  at(step: number, field: number): number {
    return this.d[Math.min(this.n - 1, Math.max(0, step)) * FIELDS + field];
  }

  /** The largest step a car made beyond its own speed, m. (Rapier holds fast bodies up for a step when they meet: ccd.) */
  slip(): number {
    let most = 0;
    for (let k = 1; k < this.n; k++) if (!Number.isNaN(this.at(k - 1, X))) most = Math.max(most, this.slipAt(k));
    return most;
  }

  private slipAt(k: number): number {
    const half = DT / 2;
    return Math.hypot(
      this.at(k, X) - this.at(k - 1, X) - half * (this.at(k, VX) + this.at(k - 1, VX)), this.at(k, Z) - this.at(k - 1, Z) - half * (this.at(k, VZ) + this.at(k - 1, VZ)),
    );
  }

  /** How the velocity changed between two steps (from above). */
  change(from: number, to: number): [number, number] {
    return [this.at(to, VX) - this.at(from, VX), this.at(to, VZ) - this.at(from, VZ)];
  }
}

function drive(road: Road, x: number, z: number, p: Pose, speed: number, s: Start, t: number, hit: number, out: SimInput): void {
  const ahead = Math.max(10, 0.6 * speed), goal = road.pointAt(z + ahead, s.line(t + ahead / Math.max(5, speed), hit));
  out.steer = steerToward(x, z, p.qx, p.qy, p.qz, p.qw, goal.x, goal.z, STEER_GAIN);
  out.throttle = out.brake = 0;
  out.handbrake = false;
  if (s.brakes?.(t)) {
    // (The brake pedal of a standing car is the reverse gear.)
    if (speed > 1.5) out.brake = 1; else out.handbrake = true;
    return;
  }
  const need = (0.12 + 0.00037 * speed * speed) / Math.min(8, 200 / Math.max(1, speed));
  out.throttle = Math.min(1, Math.max(0, need + 0.3 * (s.want(t, hit) - speed)));
}

/** World pose and velocity of a car at its start. */
function startState(road: Road, place: number, s: Start) {
  const z = place + s.along, p = road.levelAt(z, s.side), t = road.tangent(z);
  const yaw = Math.atan2(t.x, t.z) + Math.atan2(s.drift, s.speed), vz = s.speed * Math.cos(yaw);
  return {
    px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
    vx: s.speed * Math.sin(yaw), vy: road.elevationSlope(z) * vz, vz, wx: 0, wy: 0, wz: 0,
  };
}

const newInput = (): SimInput => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true });

/** A simulation without traffic, its car in the run. */
function emptyRoad(car: CarId): Simulation {
  const sim = new Simulation(ROAD_SEED);
  sim.traffic.preStep = () => {};
  // (Nor by the timetable: a car in our place there would make ours a ghost for two steps, and solid again it would no longer touch the other one in OneWorld.)
  sim.traffic.taken = () => false;
  sim.restartRun(1, 0, car);
  return sim;
}

/** Put the simulation's car at its start, FROM_S into the run. */
function begin(sim: Simulation, car: CarId, state: ReturnType<typeof startState>, lateS = 0): void {
  if (sim.snapshot.crash || sim.car.id !== car) sim.restartRun(1, 0, car);
  sim.restoreCar(state);
  sim.syncRunTime(FROM_S + lateS); // (a jump: taken at once)
}

// ---------------------------------------------------------------- the truth: both cars in one world

export interface Truth { a: Path; b: Path; touch: number; crashed: [boolean, boolean]; stepMs: number }

export class OneWorld {
  private readonly sim: Simulation;
  private readonly other: PlayerCar;
  private readonly detector = new CrashDetector();
  private readonly inputs = [newInput(), newInput()];

  constructor() {
    this.sim = emptyRoad('fortuner');
    this.other = new PlayerCar(this.sim.physics, { x: 0, y: -100, z: 0 });
  }

  /** `each`: after every step, how hard the two push each other in it, N s (0: they do not touch). */
  run(c: Case, place: number, seed: number, each?: (k: number, push: number) => void): Truth {
    const { sim, other, detector, inputs } = this, road = sim.road, [sa, sb] = c.start(new Rng(hashInts(seed, 1)));
    const steps = Math.round(c.seconds / DT), a = new Path(steps), b = new Path(steps), pose: Pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
    begin(sim, c.cars[0], startState(road, place, sa));
    const s = startState(road, place, sb);
    if (other.id !== c.cars[1]) other.setCar(c.cars[1]);
    other.locked = false;
    other.resetTo({ x: s.px, y: s.py, z: s.pz - sim.physics.originZ }, { x: s.qx, y: s.qy, z: s.qz, w: s.qw });
    other.body.setLinvel({ x: s.vx, y: s.vy, z: s.vz }, true);
    other.syncWheels();
    for (const box of [sim.car.chassis, other.chassis]) box.setCollisionGroups(groups(GROUP.CAR, GROUP.WORLD | GROUP.CAR));
    detector.reset();
    let touch = -1, ms = 0, crashedB = false;
    for (let k = 0; k < steps; k++) {
      const t = k * DT, hit = touch < 0 ? -1 : (k - touch) * DT, o = sim.physics.originZ, sn = sim.snapshot;
      drive(road, sn.carCurr.x, sn.carCurr.z + o, sn.carCurr, sim.car.speed, sa, t, hit, inputs[0]);
      const p = other.currPos, q = other.currRot;
      pose.x = p.x; pose.y = p.y; pose.z = p.z; pose.qx = q.x; pose.qy = q.y; pose.qz = q.z; pose.qw = q.w;
      drive(road, p.x, p.z + o, pose, other.speed, sb, t, hit, inputs[1]);
      other.roadGrip = sim.car.roadGrip;
      other.prePhysics(inputs[1], DT);
      sim.step(inputs[0]);
      other.postPhysics();
      ms += sim.lastStepMs;
      let touching = false, push = 0;
      sim.physics.world.contactPair(sim.car.chassis, other.chassis, (m) => {
        for (let i = 0; i < m.numContacts(); i++) if (m.contactImpulse(i) > 0) { touching = true; push += m.contactImpulse(i); }
      });
      if (touching && touch < 0) touch = k;
      const v = other.body.linvel(), w = other.body.angvel();
      pose.x = p.x; pose.y = p.y; pose.z = p.z; pose.qx = q.x; pose.qy = q.y; pose.qz = q.z; pose.qw = q.w;
      if (touching) detector.contact(0);
      detector.push(p.x, p.y, p.z + o, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z);
      if (detector.evaluate(!crashedB, 1 - 2 * (q.x * q.x + q.z * q.z), other.airborneSeconds) === 'crash') crashedB = other.locked = true;
      b.add(pose, o, v.x, v.y, v.z, w.y, other.airborneSeconds > 0);
      addOwn(a, sim);
      each?.(k, push);
    }
    return { a, b, touch, crashed: [sim.snapshot.crash !== null, crashedB], stepMs: ms / steps };
  }

  dispose(): void {
    this.sim.dispose();
  }
}

function addOwn(to: Path, sim: Simulation): void {
  const s = sim.snapshot, v = s.velocity;
  to.add(s.carCurr, s.originZ, v.x, v.y, v.z, s.angularVelocity.y, s.airborne);
}

// ---------------------------------------------------------------- the link

export interface LinkSpec {
  /** One way, ms; share of the messages lost. */
  delayMs: number;
  loss: number;
}
export const LINKS: readonly LinkSpec[] = [20, 50, 100, 150].flatMap((delayMs) => [0, 0.01, 0.03].map((loss) => ({ delayMs, loss })));
export const linkName = (l: LinkSpec): string => `${l.delayMs} ms ${Math.round(l.loss * 100)} %`;

/** A state (unordered, never sent again) or something that must arrive (in order, sent again when lost). */
type Parcel = { at: number; state: ArrayBuffer } | { at: number; news: string };
/** So many arrive up to LATE_MS late, and are overtaken (as the bots' links do, tools/rtc.ts). */
const LATE = 0.03, LATE_MS = 80;

class Link {
  private readonly waiting: Parcel[] = [];
  private readonly rng: Rng;
  private readonly jitterMs: number;
  private lastNews = 0;

  constructor(private readonly spec: LinkSpec, seed: number) {
    this.rng = new Rng(seed);
    this.jitterMs = this.rng.range(10, 20);
  }

  private arrives(now: number): number {
    const r = this.rng, late = r.next() < LATE ? r.range(0, LATE_MS) : 0;
    return now + Math.max(1, this.spec.delayMs + r.range(-this.jitterMs, this.jitterMs)) + late;
  }

  sendState(now: number, state: ArrayBuffer): void {
    const at = this.arrives(now);
    if (this.rng.next() >= this.spec.loss) this.waiting.push({ at, state });
  }

  sendNews(now: number, news: string): void {
    let at = this.arrives(now);
    while (this.rng.next() < this.spec.loss) at += Math.max(200, 3 * this.spec.delayMs); // noticed, then sent again
    this.lastNews = at = Math.max(at, this.lastNews);
    this.waiting.push({ at, news });
  }

  /** What has arrived by now, in the order it came. */
  take(now: number): Parcel[] {
    const here = this.waiting.filter((p) => p.at <= now).sort((a, b) => a.at - b.at);
    for (const p of here) this.waiting.splice(this.waiting.indexOf(p), 1);
    return here;
  }
}

// ---------------------------------------------------------------- the two pages

const newRemotePose = (): RemotePose => ({ px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false });

class Page {
  readonly sim: Simulation;
  readonly bumps: BumpCars;
  readonly tracker = createRemoteCarTracker();
  readonly friend: StandIn;
  readonly input = newInput();
  own = new Path(0);
  seen = new Path(0);
  touch = -1;
  crashedAt = -1;
  used = 0;
  stepMs = 0;
  private schedule = new SendSchedule(CAR_STATE_HZ);
  private readonly rec: CarStateRecord = newCarStateRecord();
  private readonly pose = newRemotePose();
  private readonly drawn: Pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  private toldBrake = 0;

  /** `quick`: a brake pedal that is pressed or let go is told at once, not with the next state (up to 50 ms later). */
  constructor(readonly slot: 0 | 1, tuning: BumpTuning, private readonly quick: boolean) {
    this.sim = emptyRoad('fortuner');
    this.sim.setBumps(true, tuning);
    this.bumps = this.sim.bumps!;
    this.friend = this.bumps.friends[1 - slot];
  }

  begin(c: Case, state: ReturnType<typeof startState>, steps: number, lateS: number): void {
    begin(this.sim, c.cars[this.slot], state, lateS);
    this.tracker.reset();
    this.schedule = new SendSchedule(CAR_STATE_HZ);
    this.own = new Path(steps);
    this.seen = new Path(steps);
    this.touch = this.crashedAt = -1;
    this.stepMs = this.toldBrake = 0;
    this.used = this.bumps.notesUsed;
    const f = this.friend.friend;
    f.inRun = f.direct = true;
    f.car = c.cars[1 - this.slot];
    f.tracker = this.tracker;
    this.friend.touches = 0;
  }

  receive(p: Parcel): void {
    if ('state' in p) {
      if (decodeCarState(new DataView(p.state), this.rec)) this.tracker.push(this.rec);
      return;
    }
    const news: unknown = JSON.parse(p.news), bump = pickBump(news);
    if (bump && bump.car === this.slot) this.bumps.hear(1 - this.slot, bump);
    else if (news === 'out') this.friend.friend.inRun = false;
  }

  step(k: number, s: Start): void {
    const { sim } = this, c = sim.snapshot.carCurr;
    drive(sim.road, c.x, c.z + sim.physics.originZ, c, sim.car.speed, s, k * DT, this.touch < 0 ? -1 : (k - this.touch) * DT, this.input);
    sim.step(this.input);
    this.stepMs += sim.lastStepMs;
    if (this.touch < 0 && this.friend.touches > 0) this.touch = k;
  }

  send(k: number, now: number, first: number, link: Link): void {
    const { sim } = this;
    for (let i = 0; i < this.bumps.noteCount; i++) link.sendNews(now, JSON.stringify(this.bumps.notes[i]));
    if (sim.snapshot.crash && this.crashedAt < 0) {
      this.crashedAt = k;
      link.sendNews(now, '"out"');
    }
    if (k < first) return;
    const due = this.schedule.due(now), brake = sim.snapshot.brake;
    if (!due && !(this.quick && Math.abs(brake - this.toldBrake) > 0.5)) return;
    this.toldBrake = brake;
    fillCarState(sim.snapshot, this.slot, this.rec);
    const state = new ArrayBuffer(CAR_STATE_BYTES);
    encodeCarState(this.rec, new DataView(state));
    link.sendState(now, state);
  }

  /** What this page draws now: its own car, and the friend (the stand-in while there is one, as the game would). */
  draw(): void {
    const { sim, friend, pose, drawn } = this, o = sim.physics.originZ;
    addOwn(this.own, sim);
    const known = this.tracker.sample(sim.runTime * 1000, pose);
    if (friend.solid) {
      const v = friend.body.linvel();
      this.seen.add(friend.curr, o, v.x, v.y, v.z, 0, false);
    } else if (known) {
      drawn.x = pose.px; drawn.y = pose.py; drawn.z = pose.pz;
      drawn.qx = pose.qx; drawn.qy = pose.qy; drawn.qz = pose.qz; drawn.qw = pose.qw;
      this.seen.add(drawn, 0, pose.vx, pose.vy, pose.vz, 0, false);
    } else {
      this.seen.d[this.seen.n++ * FIELDS] = Number.NaN; // nothing heard yet: not drawn
    }
  }
}

export interface PageResult { own: Path; seen: Path; touch: number; crashed: boolean; crashedAt: number; used: number; stepMs: number }

export class TwoPages {
  private readonly pages: readonly [Page, Page];

  constructor(tuning: BumpTuning = BUMP, quick = false) {
    this.pages = [new Page(0, tuning, quick), new Page(1, tuning, quick)];
  }

  /** `clockMs`: how far page B's clock is ahead of page A's. `each`: after every step (for a trace). */
  run(c: Case, place: number, seed: number, link: LinkSpec, clockMs = 0, each?: (k: number, a: StandIn, b: StandIn) => void): [PageResult, PageResult] {
    const [a, b] = this.pages, starts = c.start(new Rng(hashInts(seed, 1))), steps = Math.round(c.seconds / DT);
    const key = hashInts(seed, link.delayMs, Math.round(link.loss * 1000), 2), rng = new Rng(key);
    const toB = new Link(link, hashInts(key, 3)), toA = new Link(link, hashInts(key, 4));
    const firstA = Math.floor(rng.range(0, 3)), firstB = Math.floor(rng.range(0, 3));
    a.begin(c, startState(a.sim.road, place, starts[0]), steps, 0);
    b.begin(c, startState(b.sim.road, place, starts[1]), steps, clockMs / 1000);
    for (let k = 0; k < steps; k++) {
      const now = (k + 1) * STEP_MS;
      for (const p of toA.take(now)) a.receive(p);
      for (const p of toB.take(now)) b.receive(p);
      a.step(k, starts[0]);
      b.step(k, starts[1]);
      a.send(k, now, firstA, toB);
      b.send(k, now, firstB, toA);
      a.draw();
      b.draw();
      each?.(k, a.friend, b.friend);
    }
    const result = (p: Page): PageResult => {
      if (p.sim.traffic.hits > 0) throw new Error('traffic in the trial');
      return { own: p.own, seen: p.seen, touch: p.touch, crashed: p.crashedAt >= 0, crashedAt: p.crashedAt, used: p.bumps.notesUsed - p.used, stepMs: p.stepMs / steps };
    };
    return [result(a), result(b)];
  }

  dispose(): void {
    for (const p of this.pages) p.sim.dispose();
  }
}

// ---------------------------------------------------------------- judging a run

export interface Judged {
  seed: number;
  /** The truth's change of each car, m/s. */
  truth: [number, number];
  /** Per car: difference to it, and how much larger, m/s. */
  off: [number, number];
  more: [number, number];
  /** Speed both cars together made or lost beyond the truth, m/s. */
  made: number;
  touchedTruth: boolean;
  touched: [boolean, boolean];
  used: number;
  deepMs: number;
  deepest: number;
  apart: number;
  apartMost: number;
  jump: number;
  knocks: number;
  /** Largest step of an own car beyond its speed: on the pages, in the truth, m. */
  slip: number;
  slipTrue: number;
  /** Turning (yaw rate) of the car that was hit, 0.15 s after it: difference to the truth, rad/s. */
  turn: number;
  flung: boolean;
  wrongCrash: boolean;
  missedCrash: boolean;
  /** Marks 1 to 8: kept? */
  marks: boolean[];
}

const size = (v: readonly [number, number]): number => Math.hypot(v[0], v[1]);

export function judge(c: Case, seed: number, truth: Truth, pages: readonly [PageResult, PageResult]): Judged {
  const hold = c.holdUntil > 0, end = pages[0].own.n - 1, until = hold ? Math.min(end, Math.round(c.holdUntil / DT)) : end;
  const truths = [truth.a, truth.b], off: [number, number] = [0, 0], more: [number, number] = [0, 0], was: [number, number] = [0, 0];
  const m = c.cars.map((id) => specOf(id).mass), sum = [0, 0];
  let deepMs = 0, deepest = 0, apart = 0, apartMost = 0, jump = 0, knocks = 0, slip = 0, flung = false, turn = 0;
  const strong = [false, false], far = [false, false];
  for (const i of [0, 1]) {
    const me = pages[i], other = pages[1 - i], t = truths[i], own = me.own;
    let deepHere = 0; // (each page on its own: that is what its player sees)
    slip = Math.max(slip, own.slip());
    jump = Math.max(jump, me.seen.slip());
    // The touch as this car has it; one only the other page saw comes by message.
    const mine = me.touch >= 0 ? me.touch : other.touch, atNet = mine >= 0 ? mine : truth.touch, atTrue = truth.touch >= 0 ? truth.touch : mine;
    if (atNet >= 0) {
      const now = own.change(atNet - BEFORE, atNet + AFTER), then = t.change(atTrue - BEFORE, atTrue + AFTER);
      was[i] = size(then);
      if (hold) {
        for (let k = atNet; k <= until; k++) off[i] = Math.max(off[i], Math.hypot(own.at(k, VX) - t.at(k, VX), own.at(k, VZ) - t.at(k, VZ)));
        far[i] = strong[i] = off[i] > MARKS.holding;
      } else {
        off[i] = size([now[0] - then[0], now[1] - then[1]]);
        more[i] = size(now) - size(then);
        far[i] = off[i] > Math.max(MARKS.change, MARKS.changeShare * was[i]);
        strong[i] = more[i] > Math.max(MARKS.more, MARKS.moreShare * was[i]);
      }
      sum[0] += m[i] * (now[0] - then[0]);
      sum[1] += m[i] * (now[1] - then[1]);
      if (i === 0) turn = Math.abs(own.at(atNet + 9, WY) - t.at(atTrue + 9, WY));
      // Flung: within a second of the touch, or without wheels on the road when the truth has them there. Both over the
      // same steps, from the earlier touch to a second after the later one: cars that brake are changing speed all the
      // time, and a touch some steps later would count more of that on one side.
      const from = Math.min(atNet, atTrue) - BEFORE, last = Math.max(atNet, atTrue) + SECOND;
      let most = 0, mostTrue = 0, air = 0, airTrue = 0;
      for (let k = from; k <= last; k++) {
        most = Math.max(most, size(own.change(from, k)));
        mostTrue = Math.max(mostTrue, size(t.change(from, k)));
        air += own.at(k, AIR);
        airTrue += t.at(k, AIR);
      }
      if (most > mostTrue + MARKS.flung || air > airTrue + 5) flung = true;
      if (hold) {
        let more = 0;
        for (let k = atNet; k < until; k++) {
          if (size(own.change(k, k + 1)) >= MARKS.knock) more++;
          if (size(t.change(k, k + 1)) >= MARKS.knock) more--;
        }
        knocks = Math.max(knocks, more / Math.max(1, c.holdUntil - 1)); // (a second)
      }
    }
    for (let k = 1; k <= end; k++) {
      const s = me.seen;
      if (Number.isNaN(s.at(k - 1, X))) continue;
      const gap = carGap(s.at(k, X) - own.at(k, X), s.at(k, Z) - own.at(k, Z), own.at(k, FX), own.at(k, FZ), s.at(k, FX), s.at(k, FZ), ...sizes(c, i as 0 | 1));
      deepest = Math.max(deepest, -gap);
      if (-gap > MARKS.deep) deepHere += STEP_MS;
      const away = Math.hypot(s.at(k, X) - other.own.at(k, X), s.at(k, Z) - other.own.at(k, Z));
      if (k > 30) apartMost = Math.max(apartMost, away);
      if (atNet >= 0 && (hold ? k >= atNet + SECOND && k <= until : k === Math.min(end, atNet + SECOND))) apart = Math.max(apart, away);
    }
    deepMs = Math.max(deepMs, deepHere);
  }
  const crashed = [pages[0].crashed, pages[1].crashed], wrongCrash = crashed.some((x, i) => x && !truth.crashed[i]);
  return {
    seed, truth: was, off, more, made: Math.hypot(sum[0], sum[1]) / (m[0] + m[1]),
    touchedTruth: truth.touch >= 0, touched: [pages[0].touch >= 0, pages[1].touch >= 0], used: pages[0].used + pages[1].used,
    deepMs, deepest, apart, apartMost, jump, knocks, slip, slipTrue: Math.max(truth.a.slip(), truth.b.slip()), turn, flung, wrongCrash, missedCrash: truth.crashed.some((x, i) => x && !crashed[i]),
    marks: [
      !far[0] && !far[1], !strong[0] && !strong[1], deepMs <= MARKS.deepMs, apart <= MARKS.apart, jump <= MARKS.jump, !flung, !wrongCrash, knocks <= MARKS.knocks,
    ],
  };
}

// ---------------------------------------------------------------- reporting

/** Marks (1 to 8) a set of runs does not keep. */
export function failedMarks(runs: readonly Judged[]): number[] {
  const failed: number[] = [];
  for (let i = 0; i < 8; i++) {
    const kept = runs.filter((r) => r.marks[i]).length / Math.max(1, runs.length);
    if (kept < (i === 5 || i === 6 ? 1 : MARKS.share)) failed.push(i + 1);
  }
  return failed;
}

const sorted = (v: number[]): number[] => v.sort((a, b) => a - b);
const quantile = (v: number[], q: number): number => sorted(v)[Math.min(v.length - 1, Math.floor(q * v.length))] ?? Number.NaN;
const most = (v: number[]): number => v.reduce((a, b) => Math.max(a, b), 0);

const HEAD = ['case', 'link', 'truth A B', 'off p50 p90 max', 'more max', 'made p50', 'both/one/none', 'told', 'deep ms max', 'deepest', '1 s p50 p90 max', 'apart most', 'jump', 'step off own/truth', 'turn', 'knocks', 'flung', 'crash wrong/missed', 'marks missed'];

function row(name: string, link: string, runs: readonly Judged[]): string[] {
  const f = (v: number, digits = 2) => v.toFixed(digits), off = runs.map((r) => Math.max(...r.off)), apart = runs.map((r) => r.apart);
  const both = runs.filter((r) => r.touched[0] && r.touched[1]).length, one = runs.filter((r) => r.touched[0] !== r.touched[1]).length;
  const failed = failedMarks(runs);
  return [
    name, link, `${f(quantile(runs.map((r) => r.truth[0]), 0.5), 1)} ${f(quantile(runs.map((r) => r.truth[1]), 0.5), 1)}`,
    `${f(quantile(off, 0.5))} ${f(quantile(off, 0.9))} ${f(most(off))}`, f(most(runs.map((r) => Math.max(...r.more)))), f(quantile(runs.map((r) => r.made), 0.5)),
    `${both}/${one}/${runs.length - both - one}`, `${runs.reduce((n, r) => n + r.used, 0)}`, f(most(runs.map((r) => r.deepMs)), 0), f(most(runs.map((r) => r.deepest))),
    `${f(quantile(apart, 0.5))} ${f(quantile(apart, 0.9))} ${f(most(apart))}`, f(most(runs.map((r) => r.apartMost))), f(most(runs.map((r) => r.jump))),
    `${f(most(runs.map((r) => r.slip)))}/${f(most(runs.map((r) => r.slipTrue)))}`, f(quantile(runs.map((r) => r.turn), 0.5)), f(quantile(runs.map((r) => r.knocks), 0.9), 1), `${runs.filter((r) => r.flung).length}`,
    `${runs.filter((r) => r.wrongCrash).length}/${runs.filter((r) => r.missedCrash).length}`, failed.length ? failed.join(' ') : 'ok',
  ];
}

export function table(rows: readonly string[][]): string {
  const wide = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  return rows.map((r) => r.map((cell, i) => cell.padEnd(wide[i])).join(' | ')).join('\n');
}

/** The links the marks are for (temp/bump-trial.md). */
const DECIDES = (l: LinkSpec): boolean => ((l.delayMs === 50 || l.delayMs === 100) && l.loss === 0.01) || (l.delayMs === 150 && l.loss === 0.03);

export interface TrialOptions {
  cases: readonly Case[];
  links: readonly LinkSpec[];
  seeds: number;
  /** The first seed (one run again: seeds 1 from here). */
  from: number;
  tuning: BumpTuning;
  clockMs: number;
  /** The brake pedal is told at once (the game does not do that yet). */
  quick: boolean;
  /** A row for every link, not only those that decide. */
  all: boolean;
  /** Print each step around the first touch. */
  trace: boolean;
  log(line: string): void;
}

export interface TrialResult { runs: { c: Case; link: LinkSpec; r: Judged }[]; undecided: string[] }

/** Run the cases on the links and print the tables. `undecided`: rows of the links that decide which miss a mark. */
export function runTrial(o: TrialOptions): TrialResult {
  const one = new OneWorld(), two = new TwoPages(o.tuning, o.quick), road = new Road(ROAD_SEED), runs: TrialResult['runs'] = [], ms: number[][] = [[], []];
  const undecided: string[] = [], rows: string[][] = [HEAD];
  for (const c of o.cases) {
    const began = performance.now(), kmh = Number(c.name.split('@')[1]), place = findPlace(road, ((kmh / 3.6 + 8) * c.seconds), c.bend);
    const truths = Array.from({ length: o.seeds }, (_, i) => one.run(c, place, o.from + i));
    for (const t of truths) ms[0].push(t.stepMs);
    for (const link of o.links) {
      const judged: Judged[] = [];
      truths.forEach((truth, i) => {
        const seed = o.from + i, lines: string[] = [];
        const pages = two.run(c, place, seed, link, o.clockMs, o.trace ? (k, a, b) => lines.push(`${String(k).padStart(3)} ${modes(a)} ${modes(b)}`) : undefined);
        const r = judge(c, seed, truth, pages);
        judged.push(r);
        runs.push({ c, link, r });
        for (const p of pages) ms[1].push(p.stepMs);
        if (o.trace) o.log(trace(c, link, r, truth, pages, lines));
      });
      const line = row(c.name, linkName(link), judged);
      if (o.all || DECIDES(link) || o.links.length <= 3) rows.push(line);
      if (DECIDES(link)) {
        const failed = failedMarks(judged).filter((n) => link.delayMs < 150 || n === 6 || n === 7);
        if (failed.length) undecided.push(`${c.name} at ${linkName(link)}: ${failed.map((n) => `${n} (${MARK_NAMES[n]})`).join(', ')}`);
      }
    }
    o.log(`${c.name}: place ${place} (slope ${(100 * road.elevationSlope(place)).toFixed(1)} %), ${o.seeds * o.links.length} runs in ${((performance.now() - began) / 1000).toFixed(1)} s, touched in the truth ${truths.filter((t) => t.touch >= 0).length} of ${truths.length}`);
  }
  o.log(`\nPer case${o.all ? '' : ' (the links that decide)'}; m, m/s, ms, rad/s. "off": change of the car it fits worst, against the truth.\n${table(rows)}`);
  const share = [['link', ...MARK_NAMES.slice(1).map((n, i) => `${i + 1} ${n}`), 'both saw it', 'worst off', 'worst 1 s']];
  for (const link of o.links) {
    const of = runs.filter((x) => x.link === link).map((x) => x.r), hit = of.filter((r) => r.touchedTruth || r.touched[0] || r.touched[1]);
    share.push([linkName(link), ...MARK_NAMES.slice(1).map((_, i) => `${Math.round((100 * of.filter((r) => r.marks[i]).length) / of.length)} %`),
      `${Math.round((100 * hit.filter((r) => r.touched[0] && r.touched[1]).length) / Math.max(1, hit.length))} %`,
      most(of.map((r) => Math.max(...r.off))).toFixed(2), most(of.map((r) => r.apart)).toFixed(2)]);
  }
  o.log(`\nRuns that keep each mark, all cases above\n${table(share)}`);
  const bad = [...runs].sort((x, y) => x.r.marks.filter(Boolean).length - y.r.marks.filter(Boolean).length || Math.max(...y.r.off) - Math.max(...x.r.off)).slice(0, 8);
  o.log(`\nThe worst runs (look at one: BUMP=<case> LINKS=<ms>/<%> FROM=<seed> SEEDS=1 TRACE=1)`);
  for (const { c, link, r } of bad) o.log(`  ${c.name} ${linkName(link)} seed ${r.seed}: off ${r.off.map((v) => v.toFixed(2)).join(' ')}, after 1 s ${r.apart.toFixed(2)}, jump ${r.jump.toFixed(2)}, misses ${r.marks.map((k, i) => (k ? '' : i + 1)).filter(Boolean).join(' ') || 'nothing'}`);
  o.log(`\nPhysics step: both cars in one world ${mean(ms[0]).toFixed(3)} ms, a page with one friend ${mean(ms[1]).toFixed(3)} ms`);
  o.log(undecided.length ? `\nMarks missed where they count:\n  ${undecided.join('\n  ')}` : '\nAll marks kept where they count.');
  one.dispose();
  two.dispose();
  return { runs, undecided };
}

const mean = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
const modes = (s: StandIn): string => `${s.mode.padEnd(9)} ${String(s.touches).padStart(2)}`;

/** The steps around the first touch: own speed against the truth, and where the friend's car is drawn. */
function trace(c: Case, link: LinkSpec, r: Judged, truth: Truth, pages: readonly [PageResult, PageResult], lines: readonly string[]): string {
  const first = Math.min(...[truth.touch, pages[0].touch, pages[1].touch].filter((k) => k >= 0), 1e9), out = [
    `\n${c.name} ${linkName(link)} seed ${r.seed}: touched at step ${truth.touch} in the truth, ${pages[0].touch} on page A, ${pages[1].touch} on page B`,
    'step stand-in on A, on B | speed ahead and to the left: A (truth) | B (truth) | friend off: on A, on B | room: on A, on B',
  ];
  for (let k = Math.max(0, first - 6); k < Math.min(pages[0].own.n, first + (c.holdUntil > 0 ? 150 : 60)); k++) {
    const part = (i: 0 | 1): string => {
      const own = pages[i].own, t = i === 0 ? truth.a : truth.b;
      const say = (p: Path) => `${(p.at(k, VX) * own.at(first, FX) + p.at(k, VZ) * own.at(first, FZ)).toFixed(2)} ${(p.at(k, VX) * own.at(first, FZ) - p.at(k, VZ) * own.at(first, FX)).toFixed(2)}`;
      return `${say(own)} (${say(t)})`;
    };
    const away = (i: 0 | 1): string => {
      const s = pages[i].seen, o = pages[1 - i].own;
      return Math.hypot(s.at(k, X) - o.at(k, X), s.at(k, Z) - o.at(k, Z)).toFixed(2);
    };
    const room = (i: 0 | 1): string => {
      const s = pages[i].seen, o = pages[i].own;
      return carGap(s.at(k, X) - o.at(k, X), s.at(k, Z) - o.at(k, Z), o.at(k, FX), o.at(k, FZ), s.at(k, FX), s.at(k, FZ), ...sizes(c, i)).toFixed(2);
    };
    out.push(`${lines[k] ?? k} | ${part(0)} | ${part(1)} | ${away(0)} ${away(1)} | ${room(0)} ${room(1)}`);
  }
  return out.join('\n');
}

// ---------------------------------------------------------------- what it costs

/** Time of a physics step with nobody, one and seven friends around our car, switch off and on. */
export function stepTimes(log: (line: string) => void): void {
  const rows = [['friends', 'mean ms', 'p50', 'p95']], road = new Road(ROAD_SEED), place = findPlace(road, 700, false), v = 100 / 3.6;
  for (const n of [-1, 0, 1, 7]) {
    const sim = emptyRoad('fortuner'), input = newInput(), own: Start = { along: 0, side: -6.2, speed: v, drift: 0, line: () => -6.2, want: () => v };
    if (n >= 0) sim.setBumps(true);
    begin(sim, 'fortuner', startState(road, place, own));
    const rec = newCarStateRecord(), times: number[] = [];
    for (let i = 1; i <= n; i++) {
      const f = sim.bumps!.friends[i].friend;
      f.inRun = f.direct = true;
      f.tracker = createRemoteCarTracker();
    }
    for (let k = 0; k < 1200; k++) {
      const s = sim.snapshot;
      if (k % 3 === 0) {
        for (let i = 1; i <= n; i++) {
          // Around us, one car length and more away, driving along.
          const z = s.carCurr.z + s.originZ + (i % 2 ? 1 : -1) * (7 + 3 * i), p = road.levelAt(z, ROAD.laneOffset(i % 3, -1)), t = road.tangent(z), yaw = Math.atan2(t.x, t.z);
          Object.assign(rec, {
            playerId: i, tick: k, runMs: Math.round(sim.runTime * 1000), px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z,
            qy: Math.sin(yaw / 2), qw: Math.cos(yaw / 2), vx: t.x * s.speed, vz: t.z * s.speed, throttle: 0.3,
          });
          sim.bumps!.friends[i].friend.tracker!.push(rec);
        }
      }
      drive(road, s.carCurr.x, s.carCurr.z + s.originZ, s.carCurr, sim.car.speed, own, k * DT, -1, input);
      sim.step(input);
      if (k >= 300) times.push(sim.lastStepMs);
    }
    rows.push([n < 0 ? 'switch off' : `${n}`, mean(times).toFixed(3), quantile(times, 0.5).toFixed(3), quantile(times, 0.95).toFixed(3)]);
    sim.dispose();
  }
  log(`\nTime of a physics step\n${table(rows)}`);
}
