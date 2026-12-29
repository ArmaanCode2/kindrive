// Friends' cars one can bump into (Phase 4; the room's leader turns it on, Simulation.setBumps). Every player's page moves its own car
// only, and nobody ever takes over somebody else's. So on our page a friend's car is a stand-in: a body with the car's real
// weight and shape that touches our car and nothing else, kept where the friend's newest state says it is right now
// (RemoteCarTracker.predict). Both pages work out a bump on their own, each for its own car, and the two agree as well as
// the two predictions do (temp/research-netcode.md, hard case 2; marks: temp/bump-trial.md).
//
// - following: nobody touches it. It is put on its predicted place each step, with the friend's real speed. What it was off
//   is worked off by small moves, never by extra speed: that would be a harder bump than the friend drives.
// - free: from the first touch on. The friend's states from before the touch know nothing of it and would drag the car back
//   through ours like a wall. So it rolls on by itself, with a driver who goes on as before and tyres that grip.
// - returning: the first state from after the touch is here (or none came for a while). It still does what the friend's
//   pedals make a real car do (vehicle/pull.ts), whatever that is; on top of it forces pull it to its place, blended in, and
//   only those are limited to what tyres can do: a mistake in its place must not push us harder than a real car could.
//
// Its place is the newest state carried on to now: pedals along the road, a bend as far as the last states agree on it, and
// what our car gave it since that state was sent. The friend's page feels that push as well, but its news of it are still
// on their way. Without it, two cars braking bumper to bumper would be shoved forward by a friend who seems to roll on.
//
// What a touch gives is read from the stand-in itself: nothing else changes its speed, so the difference between the speed
// it got before the step and the one it has after it is the push, and our car took the opposite through the solver. The
// crash rules see it as they see a hit by traffic (contact events on our chassis, Simulation.step). The drawn car is this
// body while there is one: what one sees is what one touches.
//
// A graze only one page saw: the other one is told (net/bumpMessage.ts) and gives its car the push it missed, softly.
//
// What a friend's page says may be made up. So: no body for a car that cannot be there like that (believable), it stands
// on the road and between its walls whatever its page says (onRoad), and a message counts only for a touch that can have
// been one by our own books, level, and all of them together give no more than a nudge a second (givePushes).
import type { PredictedCar, RemoteCarTracker } from '../net/contracts';
import type { BumpMessage } from '../net/bumpMessage';
import { MAX_BUMP_X, MAX_BUMP_Z } from '../net/bumpMessage';
import { CAR_FLAG, MAX_PLAYERS } from '../net/protocol';
import { RAPIER, GROUP, groups, type PhysicsWorld } from '../physics/physics';
import { DEFAULT_CAR, specOf, type CarId, type CarSpec, type Tune } from '../vehicle/cars';
import { Drivetrain } from '../vehicle/drivetrain';
import { CAR_DIMENSIONS, carBox, GRAVITY, reshape, weighCar, type PlayerCar } from '../vehicle/playerCar';
import { halfLength, halfWidth } from '../vehicle/shapes';
import { pullAlong } from '../vehicle/pull';
import { BARRIER_WALLS } from '../world/chunkGeometry';
import type { Road } from '../world/road';
import { newPose, type Pose } from './snapshot';

/** What can be tuned (the trial tries other values). Metres, seconds unless said, and shares of one. */
export const BUMP = {
  /** No bumping before this run time, ms: the cars start close together. */
  fromMs: 5000,
  /** A stand-in for friends nearer than this, until they are further than `far`. */
  near: 40,
  far: 45,
  /** Nothing heard of the friend for so long: no stand-in, ms. */
  silentMs: 500,
  /** It only becomes solid with so much room between the cars. */
  room: 0.1,
  /** Following: what it is off fades with this time constant, ms, and no faster than `correct` m/s. */
  settleMs: 60,
  correct: 8,
  /** The friend's place: 1 also carries on its pedals and bends, 0 only its speed. */
  accel: 1,
  /** A bend is trusted for about so long, ms: the older the state, the less it says about the steering now. */
  fadeMs: 250,
  /** 1: and what our car gave it since that state counts, too; 0: not. */
  since: 1,
  /** A state counts as "after the touch" from so much later on, ms: the friend's page may see the touch a little later. */
  marginMs: 34,
  /** Free for at most so long, ms. */
  waitMs: 300,
  /** Then the pull comes in over so long, ms. */
  blendMs: 100,
  /** How hard it pulls: 1/s (about 1 / this until it is there), up to `grip` m/s2 and `turn` rad/s2, beside what the car does by itself. */
  pull: 8,
  grip: 12,
  turn: 12,
  /** 1: Rapier looks ahead for the stand-in as for our own car, so that both are held up alike when they meet fast; 0: not. */
  ccd: 1,
  /** Free: 1 with tyres and a driver, 0 a sliding block. */
  tyres: 1,
  /** A push of so many m/s in one step, during a touch, is a new hit. */
  hit: 0.5,
  /** Messages: only touches of at least so much, m/s; they wait so long for a touch of our own, and are too old after `noteOldMs`. */
  noteFrom: 0.3,
  noteWaitMs: 150,
  noteOldMs: 700,
  /** What a message can do to our car at most, m/s, and over how many steps. */
  noteMost: 3,
  noteSteps: 3,
  /** All messages together can give so much at once at most (noteMost), and from then on so much a second, m/s. */
  noteRefill: 1,
  /** A touch we are told of counts if the two cars were this near by our own books at the time, m. */
  noteRoom: 0.8,
};
export type BumpTuning = { -readonly [K in keyof typeof BUMP]: number };

/** Touches further apart than this are two, ms. */
const NEW_TOUCH_MS = 150;
/** A hit takes a step or three; another one within a touch comes later than this, ms. */
const SAME_HIT_MS = 50;
/** A touch is summed up for so long before the friend is told, ms. */
const SUM_MS = 100;
/**
 * Pass the Bomb: the room hears of a touch at once when its push has come to HIT_HARD (HIT_FROM in bomb.ts), m/s, else when it is summed up or
 * over; and once more if it only comes to that later, within HIT_LONG_MS. The trial of the hits (tools/grazetrial.ts, Teller) tells them the same way.
 */
const HIT_HARD = 1;
const HIT_LONG_MS = 400;
/** Speed changes under this are rounding, m/s. */
const TOUCH_DV = 0.01;
/** Off by more than this, the friend is somewhere else (put back on the road, a clock that jumped): start again there, m. */
const LOST_M = 5;
/** Untouched for so long, and with this much room at its place, it follows again. */
const FREE_AGAIN_MS = 50;
const FREE_AGAIN_ROOM = 0.1;
/** The springs: height and tilt are held at any time, 1/s, height by at most so many m/s. */
const HOLD = 10;
const HOLD_MOST = 3;
/** Pedals and bends are carried on for no longer than the tracker keeps the car at full speed, s. */
const MAX_AGE = 0.25;
/** The free car's tyres grip fully from this slip on (its tangent), and steady the turning, 1/s. */
const BEST_SLIP = 0.095;
const STEADY = 8;
/** No slope takes more from a car than this, m/s2. */
const STEEPEST = 2;
const HEARD = 8;
const LOG = 4;
/** Steps with a push that are kept: longer than any state is old (silentMs). */
const GIVEN = 32;
/** Steps of which the room between the cars is kept: longer than a message can be old (noteOldMs), and what it may be off. */
const ROOMS = 64;
/** The news stopped while they touched: so long, ms, and so deep inside each other, m, they still go on where they were. */
const AGAIN_MS = 2000;
const AGAIN_DEEP = 0.6;
/** What no car on this road does: m/s along it, up or down, rad/s; how far it stands up; how high its middle is against a standing one, m. */
const TOP_SPEED = 90;
const TOP_RISE = 12;
const TOP_TURN = 12;
const UPRIGHT = 0.85;
const SUNK = 0.8;
const JUMP = 1;
/** The middle of a standing car above the road (BODY_ORIGIN_HEIGHT in simulation.ts), and how far from there a stand-in is held at most, m. */
const STANDS = 0.57;
const LEVEL = 0.3;
/** The same for its speed up and down against the slope of the road, m/s. */
const LEVEL_SPEED = 1.5;
/** The faces of the walls, from the middle of the road, m; who is deeper in than `THROUGH` is not between them any more. */
const INNER = BARRIER_WALLS[0].halfWidth, OUTER = BARRIER_WALLS[2].offset - BARRIER_WALLS[2].halfWidth;
const THROUGH = 1.5;
/** Out of a wall it goes no faster than this, m/s. */
const OUT_MOST = 1.5;

export type BumpMode = 'off' | 'waiting' | 'following' | 'free' | 'returning';

/** What the session knows about a friend; it keeps this up to date. */
export interface Friend {
  /** Drives in this run (not out, not a passenger). */
  inRun: boolean;
  /** Linked to us directly: through the room the news are too old. */
  direct: boolean;
  car: CarId;
  /** What is under its bonnet (police chase). */
  tune: Tune;
  tracker: RemoteCarTracker | null;
  /** Pass the Bomb: right after a pass between the two of us we drive through each other. */
  through: boolean;
}

/** Pass the Bomb: our car and that of `car` touched at run time `ms`; the push changed the other car's speed by `push`, m/s. */
export interface Touched { car: number; ms: number; push: number }

export const newPredictedCar = (): PredictedCar => ({
  runMs: 0, px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, ax: 0, ay: 0, az: 0,
  throttle: 0, brake: 0, flags: 0,
});

/**
 * Room between two cars seen from above, m: the widest gap along the sides of either (negative: so deep are they inside
 * each other). (dx, dz) from one to the other; (ax, az) and (bx, bz) where they point, unit length; half the length and the width
 * of the one, then of the other.
 */
export function carGap(dx: number, dz: number, ax: number, az: number, bx: number, bz: number, La: number, Wa: number, Lb: number, Wb: number): number {
  const c = Math.abs(ax * bx + az * bz), s = Math.abs(ax * bz - az * bx);
  const along = La + Lb * c + Wb * s, across = Wa + Lb * s + Wb * c, along2 = Lb + La * c + Wa * s, across2 = Wb + La * s + Wa * c;
  return Math.max(
    Math.abs(dx * ax + dz * az) - along, Math.abs(dx * az - dz * ax) - across,
    Math.abs(dx * bx + dz * bz) - along2, Math.abs(dx * bz - dz * bx) - across2,
  );
}

const clamp = (v: number, most: number): number => (v > most ? most : v < -most ? -most : v);

/** One friend's stand-in. */
export class StandIn {
  readonly friend: Friend = { inRun: false, direct: false, car: DEFAULT_CAR, tune: 'own', tracker: null, through: false };
  mode: BumpMode = 'off';
  /** Where the body was after the last two steps, physics coordinates, for drawing (like the own car's). */
  readonly prev: Pose = newPose();
  readonly curr: Pose = newPose();
  /** How often the body was put on the road: with another number it need not be where it was a step ago. */
  shows = 0;
  /** Where the friend's newest state says it is at the end of this step (z without the floating origin). */
  readonly at = newPredictedCar();
  /** Touches, and the run time of the first and last step of the newest one, ms. */
  touches = 0;
  touchMs = -Infinity;
  lastMs = -Infinity;
  /** The last ones, start and end. */
  readonly log = new Float64Array(2 * LOG).fill(-Infinity);
  knockMs = -Infinity;
  /** The push so far (N s) and its turning (N m s), and whether the friend was told. */
  jx = 0;
  jz = 0;
  spin = 0;
  told = true;
  /** Pass the Bomb: the push of the newest touch as the room hears it (speed along x and z), and whether anything is still to be said of it (`soft`: only if it gets hard). */
  hitX = 0;
  hitZ = 0;
  hit: 'open' | 'soft' | 'done' = 'done';
  /** How far the pull is blended in, 0..1. */
  back = 0;
  /** What our car gave it in the last steps it touched it: run time of the step's end, speed along x and z. */
  readonly given = new Float64Array(3 * GIVEN).fill(-Infinity);
  givenNext = 0;
  /** Room between our car and its place in the last steps: run time, m. */
  readonly rooms = new Float64Array(2 * ROOMS).fill(-Infinity);
  roomNext = 0;
  /** The friend's engine and gears, run along with its pedal and speed. */
  readonly engine = new Drivetrain(specOf(DEFAULT_CAR).engine, CAR_DIMENSIONS.wheelRadius);
  /** What the slope takes from its speed, m/s2 (the body itself has no weight: it hangs on springs). */
  climb = 0;
  /** How the bend it drives changes its speed now, m/s2. */
  sideX = 0;
  sideZ = 0;
  /** Before the touch: how fast it turned, and slid sideways. */
  turning = 0;
  sliding = 0;
  /** Speed given to it before the step. */
  readonly v = { x: 0, y: 0, z: 0 };
  readonly w = { x: 0, y: 0, z: 0 };
  /** Which car the body weighs as now, and which it has the size of. */
  weighs: CarSpec | null = null;
  shape: CarId = DEFAULT_CAR;
  readonly inertia = { x: 1, y: 1, z: 1 };

  constructor(readonly slot: number, readonly body: RAPIER.RigidBody, readonly collider: RAPIER.Collider) {}

  /** There is a body one can touch (and that is what to draw). */
  get solid(): boolean {
    return this.mode === 'following' || this.mode === 'free' || this.mode === 'returning';
  }
}

interface Heard { from: number; steps: number; runMs: number; jx: number; jy: number; jz: number; px: number; py: number; pz: number }

const newNote = (): BumpMessage => ({ t: 'bump', car: 0, runMs: 0, jx: 0, jy: 0, jz: 0, px: 0, py: 0, pz: 0 });

export class BumpCars {
  /** By slot. All made at once: nothing is made while driving. */
  readonly friends: readonly StandIn[];
  /** To tell the friends after this step, entries 0..noteCount-1 (reused: send or copy them now). `car` is whom to tell. */
  readonly notes: readonly BumpMessage[] = Array.from({ length: 2 * MAX_PLAYERS }, newNote);
  noteCount = 0;
  /** Pass the Bomb (`tellsHits`, else there are none): the touches to tell the room of after this step, entries 0..hitCount-1 (reused, as `notes`). */
  tellsHits = false;
  readonly hits: readonly Touched[] = Array.from({ length: 2 * MAX_PLAYERS }, () => ({ car: 0, ms: 0, push: 0 }));
  hitCount = 0;
  /** Messages that gave our car a push it had missed. */
  notesUsed = 0;
  private readonly heard: readonly Heard[] = Array.from({ length: HEARD }, () => ({ from: -1, steps: 0, runMs: 0, jx: 0, jy: 0, jz: 0, px: 0, py: 0, pz: 0 }));
  // Our car at the end of this step, from above.
  private ox = 0;
  private oz = 0;
  private ofx = 0;
  /** Half the length and the width of our car. */
  private ownLong = 0;
  private ownWide = 0;
  private ofz = 1;
  /** What messages may still give our car now, m/s. */
  private nudge: number;
  // Of a place (locate): the wall nearest to a car there. How deep it is in it (below 0: so far from it), and the way out of it.
  private deep = 0;
  private outX = 0;
  private outZ = 0;
  /** Grip of the road (weather): the same for the friends. */
  private grip = 1;
  // What the free car's driver and tyres do: `along` its nose by the pedals, and all of it.
  private along = 0;
  private ax = 0;
  private az = 0;
  private aw = 0;
  // Scratch objects for Rapier, so that a step does not allocate.
  private readonly p = { x: 0, y: 0, z: 0 };
  private readonly s = { x: 0, y: 0, z: 0 };
  private readonly q = { x: 0, y: 0, z: 0, w: 1 };

  /** Without a `road` (tests on a flat plane) there are no walls, and no height is wrong. */
  constructor(private readonly physics: PhysicsWorld, readonly tuning: Readonly<BumpTuning> = BUMP, private readonly road: Road | null = null) {
    this.nudge = tuning.noteMost;
    const list: StandIn[] = [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const body = physics.world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setTranslation(0, -500 - 10 * i, 0).setGravityScale(0).setCcdEnabled(tuning.ccd > 0).setCanSleep(false).setEnabled(false),
      );
      list.push(new StandIn(i, body, physics.world.createCollider(carBox(DEFAULT_CAR).setCollisionGroups(groups(GROUP.FRIEND, GROUP.CAR)), body)));
    }
    this.friends = list;
  }

  /**
   * Before the physics step that ends at run time `tNextMs` (after the floating origin has moved): where each friend's car
   * has to go. `on`: our car can be bumped at all (it is in the run, no ghost, not paused).
   */
  preStep(car: PlayerCar, tNextMs: number, dt: number, on: boolean): void {
    this.noteCount = this.hitCount = 0;
    const p = car.body.translation(this.p), v = car.body.linvel(this.s), q = car.body.rotation(this.q);
    this.ownLong = halfLength(car.id); this.ownWide = halfWidth(car.id);
    this.ox = p.x + v.x * dt;
    this.oz = p.z + v.z * dt;
    const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y), n = Math.sqrt(fx * fx + fz * fz) || 1;
    this.ofx = fx / n; this.ofz = fz / n;
    this.grip = car.roadGrip;
    const go = on && tNextMs >= this.tuning.fromMs;
    for (let i = 0; i < this.friends.length; i++) {
      const f = this.friends[i];
      if (!go || !this.isNear(f, tNextMs)) {
        this.hide(f);
        if (f.friend.through) f.lastMs = -Infinity; // (no leaning on each other goes on after it: solid only where there is room)
        continue;
      }
      this.carryOn(f, tNextMs, dt);
      this.onRoad(f);
      const at = f.at;
      f.rooms[f.roomNext] = tNextMs; f.rooms[f.roomNext + 1] = this.gapAt(f.friend.car, at.px, at.pz, at.qx, at.qy, at.qz, at.qw);
      f.roomNext = (f.roomNext + 2) % f.rooms.length;
      if (!f.solid) this.show(f, tNextMs, dt);
      else if (f.mode === 'following') this.follow(f, dt);
      else this.push(f, tNextMs, dt);
    }
    this.nudge = Math.min(this.tuning.noteMost, this.nudge + this.tuning.noteRefill * dt);
    this.givePushes(car, tNextMs, go);
  }

  /** After the physics step: who was touched, and how hard. */
  postStep(tNextMs: number): void {
    const T = this.tuning;
    for (let i = 0; i < this.friends.length; i++) {
      const f = this.friends[i];
      if (!f.solid) continue;
      const a = f.prev, b = f.curr;
      a.x = b.x; a.y = b.y; a.z = b.z; a.qx = b.qx; a.qy = b.qy; a.qz = b.qz; a.qw = b.qw;
      this.readPose(f);
      const v = f.body.linvel(this.s), dx = v.x - f.v.x, dz = v.z - f.v.z, dv = Math.sqrt(dx * dx + dz * dz);
      if (dv > TOUCH_DV) {
        const first = tNextMs - f.lastMs > NEW_TOUCH_MS, hard = dv >= T.hit;
        if (first || (hard && tNextMs - f.knockMs > SAME_HIT_MS)) this.startTouch(f, tNextMs);
        if (hard) f.knockMs = tNextMs;
        f.lastMs = tNextMs;
        f.log[2 * (f.touches % LOG) + 1] = tNextMs;
        f.given[f.givenNext] = tNextMs; f.given[f.givenNext + 1] = dx; f.given[f.givenNext + 2] = dz;
        f.givenNext = (f.givenNext + 3) % f.given.length;
        if (!f.told) {
          const m = specOf(f.friend.car, f.friend.tune).mass, w = f.body.angvel(this.s);
          f.jx += m * dx; f.jz += m * dz;
          f.spin += f.inertia.y * (w.y - f.w.y);
        }
        if (f.hit !== 'done') { f.hitX += dx; f.hitZ += dz; }
      }
      if (f.hit !== 'done') this.weighHit(f, tNextMs);
      if (!f.told && tNextMs - f.touchMs >= SUM_MS) this.tell(f);
    }
  }

  /** The friend in slot `from` tells of a touch (net/bumpMessage.ts, checked). It is looked at once our own page would have seen it. */
  hear(from: number, m: BumpMessage): void {
    if (from < 0 || from >= this.friends.length) return;
    for (let i = 0; i < HEARD; i++) {
      const h = this.heard[i];
      if (h.from >= 0) continue;
      h.from = from; h.steps = 0; h.runMs = m.runMs;
      h.jx = m.jx; h.jy = m.jy; h.jz = m.jz;
      h.px = m.px; h.py = m.py; h.pz = m.pz;
      return;
    }
  }

  /** The floating origin moved. */
  shiftZ(dz: number): void {
    for (let i = 0; i < this.friends.length; i++) {
      const f = this.friends[i];
      if (!f.solid) continue;
      const t = f.body.translation(this.p);
      t.z += dz;
      f.body.setTranslation(t, true);
      f.prev.z += dz;
      f.curr.z += dz;
    }
  }

  /** A new run, or our car was put somewhere else: no friend is here until the next step looks, and nothing was touched. */
  clear(): void {
    for (const f of this.friends) {
      this.hide(f);
      f.touchMs = f.lastMs = f.knockMs = -Infinity;
      f.log.fill(-Infinity);
      f.given.fill(-Infinity);
      f.rooms.fill(-Infinity);
      f.told = true;
    }
    for (const h of this.heard) h.from = -1;
    this.noteCount = this.hitCount = 0;
  }

  // ------------------------------------------------------------- which friends

  private isNear(f: StandIn, tNextMs: number): boolean {
    const { friend, at } = f, T = this.tuning;
    if (!friend.inRun || !friend.direct || friend.through || !friend.tracker?.predict?.(tNextMs, at)) return false;
    if ((at.flags & (CAR_FLAG.PAUSED | CAR_FLAG.GHOST)) !== 0 || tNextMs - at.runMs > T.silentMs) return false;
    at.pz -= this.physics.originZ;
    const dx = at.px - this.ox, dz = at.pz - this.oz, reach = f.solid ? T.far : T.near;
    return dx * dx + dz * dz < reach * reach && this.believable(at);
  }

  /** On its wheels or nearly, on the road or nearly, and no faster than cars are: anything else is made up, or a car that flies or falls. */
  private believable(at: PredictedCar): boolean {
    if (!(at.vx * at.vx + at.vz * at.vz <= TOP_SPEED * TOP_SPEED && Math.abs(at.vy) <= TOP_RISE && at.wx * at.wx + at.wy * at.wy + at.wz * at.wz <= TOP_TURN * TOP_TURN)) return false;
    if (1 - 2 * (at.qx * at.qx + at.qz * at.qz) < UPRIGHT) return false;
    if (!this.road) return true;
    const high = at.py - this.road.elevation(this.beside(at.px, at.pz)) - STANDS;
    return high > -SUNK && high < JUMP;
  }

  /** Where along the road (world z of its middle line) a place is, square to it. */
  private beside(x: number, z: number): number {
    const road = this.road!, zw = z + this.physics.originZ, s = road.lateralSlope(zw);
    return zw + ((x - road.lateral(zw)) * s) / (1 + s * s);
  }

  /** f.at on the road: as high as a car there is, and not in a wall, where the friend's speed would carry it on to. */
  private onRoad(f: StandIn): void {
    const { at } = f, { road } = this;
    if (!road) return;
    const z = this.beside(at.px, at.pz), s = road.lateralSlope(z), rest = road.elevation(z) + STANDS;
    at.py = rest + clamp(at.py - rest, LEVEL);
    const climb = (road.elevationSlope(z) * (at.vx * s + at.vz)) / (1 + s * s);
    at.vy = climb + clamp(at.vy - climb, LEVEL_SPEED);
    this.locate(f.friend.car, at.px, at.pz, at.qx, at.qy, at.qz, at.qw);
    if (this.deep < 0) return;
    at.px += this.outX * this.deep; at.pz += this.outZ * this.deep;
    const out = at.vx * this.outX + at.vz * this.outZ;
    if (out < 0) { at.vx -= out * this.outX; at.vz -= out * this.outZ; }
  }

  /** The nearest wall of a car at (x, z), turned like that: into deep, outX, outZ. */
  private locate(car: CarId, x: number, z: number, qx: number, qy: number, qz: number, qw: number): void {
    const road = this.road!, at = this.beside(x, z), s = road.lateralSlope(at), inv = 1 / Math.sqrt(1 + s * s);
    const off = ((x - road.lateral(at)) - (z + this.physics.originZ - at) * s) * inv, side = off < 0 ? -1 : 1, a = off * side;
    // How far the car reaches to the side: its length and width as they stand to the road.
    let fx = 2 * (qx * qz + qw * qy), fz = 1 - 2 * (qx * qx + qy * qy);
    const n = Math.sqrt(fx * fx + fz * fz) || 1;
    fx /= n; fz /= n;
    const reach = halfWidth(car) * Math.abs((fx * s + fz) * inv) + halfLength(car) * Math.abs((fx - fz * s) * inv);
    const outer = a + reach - OUTER, inner = INNER + reach - a, way = outer > inner ? -side : side;
    this.deep = Math.max(outer, inner);
    if (this.deep > THROUGH) this.deep = -Infinity;
    this.outX = way * inv; this.outZ = -way * s * inv;
  }

  /** f.at, the newest state at the friend's old speed, carried on: pedals, bend, and what our car gave it since. */
  private carryOn(f: StandIn, tNextMs: number, dt: number): void {
    const { at, engine, given } = f, T = this.tuning, spec = specOf(f.friend.car, f.friend.tune);
    let fx = 2 * (at.qx * at.qz + at.qw * at.qy), fz = 1 - 2 * (at.qx * at.qx + at.qy * at.qy);
    const n = Math.sqrt(fx * fx + fz * fz) || 1;
    fx /= n; fz /= n;
    const ahead = at.vx * fx + at.vz * fz, age = Math.min(MAX_AGE, Math.max(0, (tNextMs - at.runMs) / 1000));
    // (While reversing, the brake pedal is the engine: as good as nothing for a tenth of a second.)
    if ((at.flags & CAR_FLAG.REVERSING) !== 0) at.throttle = at.brake = 0;
    engine.spec = spec.engine;
    if (!f.solid) engine.settle(ahead);
    engine.step(at.throttle * Math.min(1, Math.max(0, spec.topSpeed - ahead)), false, ahead, ahead / CAR_DIMENSIONS.wheelRadius, dt, Math.abs(ahead), at.brake);
    f.climb = Math.abs(ahead) > 3 ? clamp((GRAVITY * at.vy) / ahead, STEEPEST) : 0;
    const a = T.accel * (pullAlong(spec, ahead, at.brake, (at.flags & CAR_FLAG.HANDBRAKE) !== 0, engine.torque, this.grip) - f.climb);
    let v = a * age, x = 0.5 * a * age * age;
    if (ahead * a < 0 && Math.abs(v) > Math.abs(ahead)) { // it stands by now: brakes do not turn a car round
      v = -ahead;
      x = (ahead * Math.abs(ahead)) / (2 * Math.abs(a)) - ahead * age;
    }
    if (T.since > 0 && f.lastMs > at.runMs) {
      // Along the car only: sideways the friend's steering answers, and that we do not know.
      for (let i = 0; i < given.length; i += 3) {
        if (!(given[i] > at.runMs + 0.5)) continue; // (its page felt that one before it sent the state; half a ms for the rounding)
        const push = given[i + 1] * fx + given[i + 2] * fz;
        v += push;
        x += (push * (tNextMs - given[i])) / 1000;
      }
    }
    const fade = T.fadeMs / 1000, side = T.accel * (at.ax * fz - at.az * fx), left = Math.exp(-age / fade), held = fade * (1 - left);
    const sv = side * held, sx = side * fade * (age - held);
    f.sideX = side * left * fz; f.sideZ = -side * left * fx;
    at.vx += fx * v + fz * sv; at.vz += fz * v - fx * sv;
    at.px += fx * x + fz * sx; at.pz += fz * x - fx * sx;
  }

  private hide(f: StandIn): void {
    if (f.solid) {
      if (!f.told) this.tell(f);
      this.endHit(f);
      f.body.setEnabled(false);
    }
    f.mode = 'off';
  }

  /**
   * A friend came near: solid from now on, unless that would be inside our car. Only if the two leaned on each other when
   * its news stopped for a moment it comes back at once, beside our car, and is pulled to its place from there: the friend's
   * page has felt our car all the time.
   */
  private show(f: StandIn, tNextMs: number, dt: number): void {
    const at = f.at, room = this.gapAt(f.friend.car, at.px, at.pz, at.qx, at.qy, at.qz, at.qw), inside = room < this.tuning.room;
    if (inside && !(tNextMs - f.lastMs < AGAIN_MS && room > -AGAIN_DEEP)) {
      f.mode = 'waiting';
      return;
    }
    const spec = specOf(f.friend.car, f.friend.tune);
    if (f.weighs !== spec) {
      f.weighs = spec;
      weighCar(f.body, spec, f.inertia);
    }
    if (f.shape !== f.friend.car) {
      f.shape = f.friend.car;
      reshape(f.collider, f.shape);
    }
    f.body.setEnabled(true);
    f.mode = inside ? 'returning' : 'following';
    f.back = 1;
    f.shows++;
    const p = this.p;
    p.x = at.px - at.vx * dt; p.y = at.py - at.vy * dt; p.z = at.pz - at.vz * dt;
    if (inside) this.moveOut(at, f.friend.car);
    f.body.setTranslation(p, true);
    this.turnedBack(at, dt);
    f.body.setRotation(this.q, true);
    this.giveSpeed(f);
    this.readPose(f);
    Object.assign(f.prev, f.curr);
  }

  /** this.p out of our car, along or across it, whichever is nearer. */
  private moveOut(at: PredictedCar, car: CarId): void {
    const La = this.ownLong, Wa = this.ownWide, L = halfLength(car), W = halfWidth(car), { ofx, ofz } = this;
    let fx = 2 * (at.qx * at.qz + at.qw * at.qy), fz = 1 - 2 * (at.qx * at.qx + at.qy * at.qy);
    const n = Math.sqrt(fx * fx + fz * fz) || 1;
    fx /= n; fz /= n;
    const c = Math.abs(ofx * fx + ofz * fz), s = Math.abs(ofx * fz - ofz * fx), dx = at.px - this.ox, dz = at.pz - this.oz;
    const along = dx * ofx + dz * ofz, across = dx * ofz - dz * ofx;
    const front = 0.02 + La + L * c + W * s - Math.abs(along), beside = 0.02 + Wa + L * s + W * c - Math.abs(across);
    if (beside <= front) {
      const m = Math.max(0, beside) * (across < 0 ? -1 : 1);
      this.p.x += ofz * m; this.p.z -= ofx * m;
    } else {
      const m = Math.max(0, front) * (along < 0 ? -1 : 1);
      this.p.x += ofx * m; this.p.z += ofz * m;
    }
  }

  // ------------------------------------------------------------- where it goes

  /** Nobody touches it: on its place, with the friend's own speed. */
  private follow(f: StandIn, dt: number): void {
    const { at, body } = f, T = this.tuning, p = body.translation(this.p);
    // Where it has to stand before the step to be at its place after it, and how far off it is.
    const bx = at.px - at.vx * dt, by = at.py - at.vy * dt, bz = at.pz - at.vz * dt;
    const ex = p.x - bx, ey = p.y - by, ez = p.z - bz, off = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (off > LOST_M) {
      this.hide(f);
      return;
    }
    const share = 1 - Math.exp((-1000 * dt) / T.settleMs), keep = off > 1e-6 ? 1 - Math.min(share, (T.correct * dt) / off) : 0;
    const x = bx + ex * keep, z = bz + ez * keep;
    if (off > 1e-6) {
      // Not into our car: there it is pulled with a car's strength, not put.
      const after = this.gapAt(f.friend.car, x + at.vx * dt, z + at.vz * dt, at.qx, at.qy, at.qz, at.qw);
      if (after < 0.02 && after < this.gapAt(f.friend.car, p.x + at.vx * dt, p.z + at.vz * dt, at.qx, at.qy, at.qz, at.qw)) {
        f.mode = 'returning';
        f.back = 1;
        this.pull(f, 0, dt);
        return;
      }
    }
    const r = body.rotation(this.q), qx = r.x, qy = r.y, qz = r.z, qw = r.w;
    p.x = x; p.y = by + ey * keep; p.z = z;
    body.setTranslation(p, true);
    this.turnedBack(at, dt);
    const t = this.q, k = qx * t.x + qy * t.y + qz * t.z + qw * t.w < 0 ? -share : share, o = 1 - share;
    const x1 = qx * o + t.x * k, y1 = qy * o + t.y * k, z1 = qz * o + t.z * k, w1 = qw * o + t.w * k;
    const n = Math.sqrt(x1 * x1 + y1 * y1 + z1 * z1 + w1 * w1) || 1;
    t.x = x1 / n; t.y = y1 / n; t.z = z1 / n; t.w = w1 / n;
    body.setRotation(t, true);
    this.giveSpeed(f);
  }

  /** Free or returning. */
  private push(f: StandIn, tNextMs: number, dt: number): void {
    const { at } = f, T = this.tuning;
    if (f.mode === 'free') {
      // (A millisecond for the rounding of the friend's clock.)
      if (at.runMs + 1 < f.touchMs + T.marginMs && tNextMs - f.touchMs <= T.waitMs) {
        this.roll(f, dt);
        this.move(f, this.ax, this.az, this.aw, dt);
        return;
      }
      f.mode = 'returning';
      f.back = 0;
    }
    if (tNextMs - f.lastMs > FREE_AGAIN_MS && this.gapAt(f.friend.car, at.px, at.pz, at.qx, at.qy, at.qz, at.qw) > FREE_AGAIN_ROOM) {
      f.mode = 'following';
      this.follow(f, dt);
      return;
    }
    f.back = Math.min(1, f.back + (1000 * dt) / T.blendMs);
    this.pull(f, f.back, dt);
  }

  /** Forces toward its place: `share` of them, the rest is the driver who goes on as before. */
  private pull(f: StandIn, share: number, dt: number): void {
    const { at } = f, T = this.tuning, k = T.pull;
    const p = f.body.translation(this.p), ex = at.px - at.vx * dt - p.x, ez = at.pz - at.vz * dt - p.z;
    if (ex * ex + ez * ez > LOST_M * LOST_M) {
      this.hide(f);
      return;
    }
    if (share >= 1) this.noteDriving(f); // (its states are from after the last touch: the next one starts from here)
    this.roll(f, dt); // (needs this.p no more)
    const q = f.body.rotation(this.q), fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y), n = Math.sqrt(fx * fx + fz * fz) || 1;
    // What the friend's car does by itself: that is no mistake to pull at, and has no limit but its own tyres.
    const ownX = (this.along * fx) / n + f.sideX, ownZ = (this.along * fz) / n + f.sideZ;
    // (Its speed is meant for the end of this step, so this step's own part of it is none either.)
    const v = f.body.linvel(this.s);
    let ax = k * k * ex + 2 * k * (at.vx - ownX * dt - v.x), az = k * k * ez + 2 * k * (at.vz - ownZ * dt - v.z);
    const a = Math.sqrt(ax * ax + az * az), most = a > T.grip ? T.grip / a : 1, rest = 1 - share;
    ax = share * (ax * most + ownX) + rest * this.ax;
    az = share * (az * most + ownZ) + rest * this.az;
    const w = f.body.angvel(this.s);
    const tx = 2 * (at.qx * at.qz + at.qw * at.qy), tz = 1 - 2 * (at.qx * at.qx + at.qy * at.qy);
    const angle = Math.atan2(tx * fz - tz * fx, tx * fx + tz * fz);
    this.move(f, ax, az, clamp(share * (k * k * angle + 2 * k * (at.wy - w.y)) + rest * this.aw, T.turn), dt);
  }

  /** What the car does by itself: its driver holds pedals and wheel as before the touch, its tyres grip. Into ax, az, aw. */
  private roll(f: StandIn, dt: number): void {
    this.along = this.ax = this.az = this.aw = 0;
    const T = this.tuning, at = f.at;
    if (T.tyres <= 0) return;
    const q = f.body.rotation(this.q);
    let fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const n = Math.sqrt(fx * fx + fz * fz) || 1;
    fx /= n; fz /= n;
    const v = f.body.linvel(this.s), ahead = v.x * fx + v.z * fz, left = v.x * fz - v.z * fx, speed = Math.abs(ahead);
    let along = pullAlong(specOf(f.friend.car, f.friend.tune), ahead, at.brake, (at.flags & CAR_FLAG.HANDBRAKE) !== 0, f.engine.torque, this.grip) - f.climb;
    if (ahead * along < 0 && Math.abs(along) * dt > speed) along = -ahead / dt; // (stopped within this step)
    this.along = along;
    const slip = (left - f.sliding) / (BEST_SLIP * Math.max(speed, 5));
    const across = clamp(ahead * f.turning - T.grip * clamp(1.5 * slip, 1), T.grip);
    this.ax = along * fx + across * fz;
    this.az = along * fz - across * fx;
    const w = f.body.angvel(this.s);
    this.aw = -clamp(STEADY * (w.y - f.turning), T.turn);
  }

  /** Speed for this step: what it has, plus these accelerations; the springs hold height and tilt. */
  private move(f: StandIn, ax: number, az: number, aw: number, dt: number): void {
    const { at, body } = f, v = body.linvel(this.s);
    f.v.x = v.x + ax * dt;
    f.v.z = v.z + az * dt;
    const p = body.translation(this.p);
    f.v.y = at.vy + clamp(HOLD * (at.py - at.vy * dt - p.y), HOLD_MOST);
    const q = body.rotation(this.q);
    if (this.road) {
      // The walls beside the road hold it as they hold the friend's own car: pushed against one, it goes no further.
      this.locate(f.friend.car, p.x, p.z, q.x, q.y, q.z, q.w);
      const most = this.deep > 0 ? -Math.min(OUT_MOST, HOLD * this.deep) : -this.deep / dt, over = -(f.v.x * this.outX + f.v.z * this.outZ) - most;
      if (over > 0) { f.v.x += over * this.outX; f.v.z += over * this.outZ; }
    }
    const w = body.angvel(this.s);
    // From its own up to the friend's: the axis between them.
    const ux = 2 * (q.x * q.y - q.w * q.z), uy = 1 - 2 * (q.x * q.x + q.z * q.z), uz = 2 * (q.y * q.z + q.w * q.x);
    const tx = 2 * (at.qx * at.qy - at.qw * at.qz), ty = 1 - 2 * (at.qx * at.qx + at.qz * at.qz), tz = 2 * (at.qy * at.qz + at.qw * at.qx);
    f.w.x = HOLD * (uy * tz - uz * ty);
    f.w.y = w.y + aw * dt;
    f.w.z = HOLD * (ux * ty - uy * tx);
    body.setLinvel(f.v, true);
    body.setAngvel(f.w, true);
  }

  /** The friend's own speed. How the car is driven is kept for when it is touched next. */
  private giveSpeed(f: StandIn): void {
    const { at, body } = f;
    f.v.x = at.vx; f.v.y = at.vy; f.v.z = at.vz;
    f.w.x = at.wx; f.w.y = at.wy; f.w.z = at.wz;
    body.setLinvel(f.v, true);
    body.setAngvel(f.w, true);
    this.noteDriving(f);
  }

  private noteDriving(f: StandIn): void {
    const at = f.at;
    let fx = 2 * (at.qx * at.qz + at.qw * at.qy), fz = 1 - 2 * (at.qx * at.qx + at.qy * at.qy);
    const n = Math.sqrt(fx * fx + fz * fz) || 1;
    fx /= n; fz /= n;
    f.turning = at.wy;
    f.sliding = at.vx * fz - at.vz * fx;
  }

  /** The friend's rotation one step earlier, into this.q. */
  private turnedBack(at: PredictedCar, dt: number): void {
    const h = -0.5 * dt, x = at.wx * h, y = at.wy * h, z = at.wz * h, q = this.q;
    const qx = at.qx + x * at.qw + y * at.qz - z * at.qy, qy = at.qy - x * at.qz + y * at.qw + z * at.qx;
    const qz = at.qz + x * at.qy - y * at.qx + z * at.qw, qw = at.qw - x * at.qx - y * at.qy - z * at.qz;
    const n = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) || 1;
    q.x = qx / n; q.y = qy / n; q.z = qz / n; q.w = qw / n;
  }

  /** Room between our car after this step and a car at (x, z). */
  private gapAt(car: CarId, x: number, z: number, qx: number, qy: number, qz: number, qw: number): number {
    const fx = 2 * (qx * qz + qw * qy), fz = 1 - 2 * (qx * qx + qy * qy), n = Math.sqrt(fx * fx + fz * fz) || 1;
    return carGap(x - this.ox, z - this.oz, this.ofx, this.ofz, fx / n, fz / n, this.ownLong, this.ownWide, halfLength(car), halfWidth(car));
  }

  private readPose(f: StandIn): void {
    const t = f.body.translation(this.p), r = f.body.rotation(this.q), c = f.curr;
    c.x = t.x; c.y = t.y; c.z = t.z;
    c.qx = r.x; c.qy = r.y; c.qz = r.z; c.qw = r.w;
  }

  // ------------------------------------------------------------- touches

  private startTouch(f: StandIn, tNextMs: number): void {
    if (!f.told) this.tell(f);
    this.endHit(f);
    if (this.tellsHits) f.hit = 'open';
    f.hitX = f.hitZ = 0;
    f.touches++;
    f.touchMs = f.knockMs = tNextMs; // (its full strength often comes a step later: still the same hit)
    f.log[2 * (f.touches % LOG)] = tNextMs;
    f.jx = f.jz = f.spin = 0;
    f.told = false;
    f.mode = 'free';
  }

  /** Pass the Bomb: is there something to say of the newest touch by now? */
  private weighHit(f: StandIn, tNextMs: number): void {
    const push = Math.sqrt(f.hitX * f.hitX + f.hitZ * f.hitZ), age = tNextMs - f.touchMs;
    if (push >= HIT_HARD) { this.handOn(f, push); f.hit = 'done'; }
    else if (f.hit === 'open' && age >= SUM_MS - 0.5) { this.handOn(f, push); f.hit = 'soft'; }
    else if (age > HIT_LONG_MS) f.hit = 'done';
  }

  /** That touch is over: if nothing was said of it yet, now. */
  private endHit(f: StandIn): void {
    if (f.hit === 'open') this.handOn(f, Math.sqrt(f.hitX * f.hitX + f.hitZ * f.hitZ));
    f.hit = 'done';
  }

  private handOn(f: StandIn, push: number): void {
    if (!(push >= this.tuning.noteFrom) || this.hitCount >= this.hits.length) return;
    const h = this.hits[this.hitCount++];
    h.car = f.slot; h.ms = f.touchMs; h.push = push;
  }

  /** The touch as the friend's page should have felt it. */
  private tell(f: StandIn): void {
    f.told = true;
    const j2 = f.jx * f.jx + f.jz * f.jz, spec = specOf(f.friend.car, f.friend.tune);
    if (!(Math.sqrt(j2) >= this.tuning.noteFrom * spec.mass) || this.noteCount >= this.notes.length) return;
    const n = this.notes[this.noteCount++], q = f.body.rotation(this.q);
    n.car = f.slot;
    n.runMs = Math.round(f.touchMs);
    n.jx = f.jx; n.jy = 0; n.jz = f.jz; // (up and down the springs take it)
    // A place that turns the car as much as the push did: beside its centre of mass, square to the push.
    const rx = (-f.jz * f.spin) / j2, rz = (f.jx * f.spin) / j2;
    let fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const u = Math.sqrt(fx * fx + fz * fz) || 1;
    fx /= u; fz /= u;
    n.px = clamp(rx * fz - rz * fx, MAX_BUMP_X);
    n.py = spec.comY;
    n.pz = clamp(rx * fx + rz * fz + spec.comZ, MAX_BUMP_Z);
  }

  /** Touches we were told of: if our own page saw none, though the two were close, our car gets the push now, over a few steps. */
  private givePushes(car: PlayerCar, tNextMs: number, on: boolean): void {
    const T = this.tuning;
    for (let i = 0; i < HEARD; i++) {
      const h = this.heard[i];
      if (h.from < 0) continue;
      if (h.steps === 0) {
        if (tNextMs < h.runMs + T.noteWaitMs) continue; // our own touch may still come
        const f = this.friends[h.from];
        const mass = car.spec.mass, asks = Math.sqrt(h.jx * h.jx + h.jz * h.jz) / mass, gets = Math.min(asks, this.nudge);
        if (!on || f.mode === 'off' || tNextMs - h.runMs > T.noteOldMs || !(gets >= 0.02) || !this.wereClose(f, h.runMs) || this.felt(f, h.runMs)) {
          h.from = -1;
          continue;
        }
        this.nudge -= gets;
        const k = gets / asks / T.noteSteps;
        // Level, and on the car: it cannot be lifted, rolled over or spun round from afar.
        h.jx *= k; h.jy = 0; h.jz *= k;
        h.px = clamp(h.px, halfWidth(car.id)); h.py = car.spec.comY; h.pz = clamp(h.pz, halfLength(car.id));
        h.steps = T.noteSteps;
        this.notesUsed++;
      }
      const p = car.body.translation(this.p), q = car.body.rotation(this.q), s = this.s;
      p.x += (1 - 2 * (q.y * q.y + q.z * q.z)) * h.px + 2 * (q.x * q.y - q.w * q.z) * h.py + 2 * (q.x * q.z + q.w * q.y) * h.pz;
      p.y += 2 * (q.x * q.y + q.w * q.z) * h.px + (1 - 2 * (q.x * q.x + q.z * q.z)) * h.py + 2 * (q.y * q.z - q.w * q.x) * h.pz;
      p.z += 2 * (q.x * q.z - q.w * q.y) * h.px + 2 * (q.y * q.z + q.w * q.x) * h.py + (1 - 2 * (q.x * q.x + q.y * q.y)) * h.pz;
      s.x = h.jx; s.y = h.jy; s.z = h.jz;
      car.body.applyImpulseAtPoint(s, p, true);
      if (--h.steps <= 0) h.from = -1;
    }
  }

  /** By our own books the friend's car was that near then. */
  private wereClose(f: StandIn, runMs: number): boolean {
    const { noteWaitMs, noteRoom } = this.tuning;
    for (let i = 0; i < f.rooms.length; i += 2) if (Math.abs(f.rooms[i] - runMs) <= noteWaitMs && f.rooms[i + 1] < noteRoom) return true;
    return false;
  }

  private felt(f: StandIn, runMs: number): boolean {
    const w = this.tuning.noteWaitMs;
    for (let i = 0; i < 2 * LOG; i += 2) if (f.log[i + 1] >= runMs - w && f.log[i] <= runMs + w) return true;
    return false;
  }
}
