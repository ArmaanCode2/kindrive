// Ejected occupants (P4, plan section 5.5): a pool of ragdoll rigs created up front and kept disabled, so a
// crash never allocates bodies, colliders or joints (nor grows the wasm heap). One box body per
// AVATAR_PARTS entry, in that order, so a ragdoll starts exactly where its avatar sat; revolute knees and
// elbows; spherical waist, neck, shoulders and hips. Every joint's frames coincide at the seated pose and
// its limits (set through the raw-API helper in joints.ts) are relative to that pose, so nothing snaps at
// spawn. Light damping: body angular damping plus zero-velocity joint motors.
//
// Collision: ragdolls touch the road and traffic, never other ragdolls (or their own parts). Only the own
// car's occupants (eject with own = true) ever touch cars, and only after EJECT_IGNORE_CAR_MS: they spawn
// inside their own chassis. A remote crash's ragdolls are cosmetic and never touch a car, so they can't
// shove the local driver (nor be aimed at it by a hostile crash report).
//
// Known limit (measured): Rapier's sweep CCD against fixed colliders is on for every body (it keeps thin
// limbs from tunnelling through the road) and clamps a part that slides fast along the road for a step,
// so a joint can open by up to speed x 1/60 s for a frame or two (about 0.3 m at 108 km/h; mean 7 mm).
// More solver iterations, other masses, no limits or no motors don't change it; turning CCD off does. So the
// joints are closed in the poses that are drawn (P6, closeJoints): the parts keep their rotations, are put
// together from the pelvis outward, and the whole is moved so that its centre of mass stays where it was.
//
// Body tension (P6, P7C): a person is no rag. Thrown out they throw their arms up and hold on to themself, and the body
// tumbles as one. The first hard knock (or a second in the air) loosens that, and a moment later the body is limp: but
// even then its joints have weight and drag, and settle into the way a person lies, not into a seat. Every stage pulls
// toward a pose of its own (POSE), damped so that nothing swings past it, a little different for each body. The stages
// set the joint motors once each, not every step. And nobody whirls: a part never turns faster than MAX_TURN.
//
// Part frame (what the snapshot poses mean): origin at the box centre (midpoint of the part's joints a
// and b), local +Z from a to b, +X the seat's X made perpendicular to Z, +Y = Z x X (avatar.ts partBox).
import { AVATAR_PARTS, NECK_J, WAIST_J, type AvatarPart, type V3 } from '../game/body';
import { DEFAULT_CAR, type CarId } from '../vehicle/cars';
import { SHAPES } from '../vehicle/shapes';
import { hashInts, unit } from '../core/prng';
import { EJECT_IGNORE_CAR_MS, ejectLaunch, newLaunchVector, type LaunchVector } from '../game/eject';
import { copyPose, MAX_RAGDOLLS, type Pose, type RagdollState } from '../game/snapshot';
import type { CrashReport } from '../net/protocol';
import { setAngularLimit, setAngularMotor, setSphericalLimits, type Range } from './joints';
import { GROUP, groups, PHYSICS_DT, RAPIER, type PhysicsWorld } from './physics';

export const RAGDOLL_POOL_SIZE = MAX_RAGDOLLS;
/** Low quality tier keeps at most this many (the others use the whole pool). */
export const RAGDOLL_CAP_LOW = 4;
/** Steps a fresh ragdoll ignores cars (EJECT_IGNORE_CAR_MS). */
export const RAGDOLL_IGNORE_CAR_STEPS = Math.round(EJECT_IGNORE_CAR_MS / 1000 / PHYSICS_DT);
/** Collision groups: road, traffic and cars; never ragdolls. */
export const RAGDOLL_GROUPS = groups(GROUP.RAGDOLL, GROUP.WORLD | GROUP.TRAFFIC | GROUP.CAR);
/** The same without cars: the first RAGDOLL_IGNORE_CAR_STEPS of the own car's occupants, always for remote ones. */
export const RAGDOLL_FRESH_GROUPS = groups(GROUP.RAGDOLL, GROUP.WORLD | GROUP.TRAFFIC);
/** A ragdoll whose pelvis is this far below the road (it left the collision window) is released. */
export const RAGDOLL_FALL_LIMIT = 30;

const LINEAR_DAMPING = 0.1;
/** A trunk slower than STILL_BELOW (m/s) for so many steps lies still; pushed faster than STIRRED it is limp again. */
const STILL_STEPS = 24, STILL_BELOW = 0.4, STIRRED = 1.2;
export type Tension = 'tense' | 'loose' | 'limp' | 'still';
/** Joint motors per stage: pull toward the stage's pose (1/s2), against moving (1/s, critical); and the parts' angular damping. */
const TENSION: Readonly<Record<Tension, { pull: number; damp: number; spin: number }>> = {
  tense: { pull: 160, damp: 25, spin: 0.5 },
  loose: { pull: 42, damp: 13, spin: 1.1 },
  limp: { pull: 12, damp: 7, spin: 1.6 },
  // It lies there: the muscles let go, or an arm would push against the road for ever.
  still: { pull: 0, damp: 9, spin: 4 },
};
/**
 * The poses, as turns of each joint from the seated one, rad (axes and signs as in RAGDOLL_JOINTS; z is for the left side,
 * mirrored on the right): arms before the head, then half stretched, then lying.
 */
const POSE: Readonly<Record<Exclude<Tension, 'still'>, Readonly<Record<string, readonly [x: number, z: number]>>>> = {
  tense: { waist: [-0.1, 0], neck: [0.15, 0], shoulder: [-1.25, 0.25], elbow: [-0.45, 0], hip: [0.35, 0.12], knee: [0.15, 0] },
  loose: { waist: [-0.12, 0], neck: [0.05, 0], shoulder: [-0.8, 0.5], elbow: [-0.1, 0], hip: [0.85, 0.15], knee: [-0.35, 0] },
  limp: { waist: [-0.1, 0], neck: [0, 0], shoulder: [-0.15, 0.55], elbow: [0.3, 0], hip: [1.25, 0.16], knee: [-0.85, 0] },
};
/** How far a body's own pose lies from those, rad. */
const POSE_SPREAD = 0.45;
/** No part turns faster than this, rad/s: trunk (pelvis, torso, head), limbs. */
const MAX_TURN = { trunk: 8, limb: 13 };
/** A knock: the trunk's speed changes by this much in one step, m/s. */
const KNOCK = 2;
/** Steps in the air until the tension goes by itself, and from loose to limp. */
const TENSE_STEPS = 60;
const LOOSE_STEPS = 50;

/** Masses per part kind, kg (about 78 kg in all). */
const PART_MASS: Record<string, number> = { pelvis: 11, torso: 23, head: 5.5, upperArm: 3.3, forearm: 2, thigh: 9, shin: 5 };

export interface PartFrame {
  /** Box centre, seat space. */
  x: number; y: number; z: number;
  /** Rotation from the part frame to seat space. */
  qx: number; qy: number; qz: number; qw: number;
  /** Half extents of the box (part frame). */
  hx: number; hy: number; hz: number;
  mass: number;
}

function partFrame(p: AvatarPart): PartFrame {
  let zx = p.b[0] - p.a[0], zy = p.b[1] - p.a[1], zz = p.b[2] - p.a[2];
  const len = Math.hypot(zx, zy, zz);
  zx /= len; zy /= len; zz /= len;
  // X: seat X with its Z component removed; Y = Z x X.
  let xx = 1 - zx * zx, xy = -zx * zy, xz = -zx * zz;
  const xn = Math.hypot(xx, xy, xz);
  xx /= xn; xy /= xn; xz /= xn;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  const q = quatFromBasis(xx, xy, xz, yx, yy, yz, zx, zy, zz);
  const kind = p.name.replace(/[LR]$/, '');
  const mass = PART_MASS[kind];
  if (mass === undefined) throw new Error(`no ragdoll mass for part ${p.name}`);
  return {
    x: (p.a[0] + p.b[0]) / 2, y: (p.a[1] + p.b[1]) / 2, z: (p.a[2] + p.b[2]) / 2,
    qx: q[0], qy: q[1], qz: q[2], qw: q[3],
    hx: p.w / 2, hy: p.h / 2, hz: len / 2 + p.pad, mass,
  };
}

/** Quaternion [x, y, z, w] of the rotation whose matrix columns are the given axes. */
function quatFromBasis(m00: number, m10: number, m20: number, m01: number, m11: number, m21: number, m02: number, m12: number, m22: number): [number, number, number, number] {
  const tr = m00 + m11 + m22;
  let x: number, y: number, z: number, w: number;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = s / 4; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    w = (m21 - m12) / s; x = s / 4; y = (m01 + m10) / s; z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    w = (m02 - m20) / s; x = (m01 + m10) / s; y = s / 4; z = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = s / 4;
  }
  return [x, y, z, w];
}

/** Rest frame of every part in seat space (index = AVATAR_PARTS index). */
export const RAGDOLL_PARTS: readonly PartFrame[] = AVATAR_PARTS.map(partFrame);

function part(name: string): number {
  const i = AVATAR_PARTS.findIndex((p) => p.name === name);
  if (i < 0) throw new Error(`no body part ${name}`);
  return i;
}

export interface RagdollJointSpec {
  name: string;
  parent: number;
  child: number;
  /** Joint centre, seat space. */
  at: V3;
  revolute: boolean;
  /**
   * Limits (rad) relative to the seated pose, about the seat axes: X (left), Y (up), Z (forward); a
   * positive angle turns the child about that axis by the right-hand rule. Revolute joints turn about X.
   */
  x: Range;
  y?: Range;
  z?: Range;
}

const P = {
  pelvis: part('pelvis'), torso: part('torso'), head: part('head'),
  upperArmL: part('upperArmL'), upperArmR: part('upperArmR'), forearmL: part('forearmL'), forearmR: part('forearmR'),
  thighL: part('thighL'), thighR: part('thighR'), shinL: part('shinL'), shinR: part('shinR'),
};

/**
 * Seated rest pose: thighs forward, shins down, upper arms down and forward, forearms forward. So +X on a
 * hip lowers the thigh toward standing (extension), -X on a knee straightens the leg, +X on an elbow
 * straightens the arm, +Z abducts the left limbs (-Z the right ones).
 */
export const RAGDOLL_JOINTS: readonly RagdollJointSpec[] = [
  { name: 'waist', parent: P.pelvis, child: P.torso, at: WAIST_J, revolute: false, x: [-0.5, 0.8], y: [-0.6, 0.6], z: [-0.5, 0.5] },
  { name: 'neck', parent: P.torso, child: P.head, at: NECK_J, revolute: false, x: [-0.7, 0.8], y: [-1.0, 1.0], z: [-0.5, 0.5] },
  { name: 'shoulderL', parent: P.torso, child: P.upperArmL, at: AVATAR_PARTS[P.upperArmL].a, revolute: false, x: [-2.4, 1.2], y: [-1.0, 1.0], z: [-0.3, 2.0] },
  { name: 'shoulderR', parent: P.torso, child: P.upperArmR, at: AVATAR_PARTS[P.upperArmR].a, revolute: false, x: [-2.4, 1.2], y: [-1.0, 1.0], z: [-2.0, 0.3] },
  { name: 'elbowL', parent: P.upperArmL, child: P.forearmL, at: AVATAR_PARTS[P.forearmL].a, revolute: true, x: [-1.8, 0.7] },
  { name: 'elbowR', parent: P.upperArmR, child: P.forearmR, at: AVATAR_PARTS[P.forearmR].a, revolute: true, x: [-1.8, 0.7] },
  { name: 'hipL', parent: P.pelvis, child: P.thighL, at: AVATAR_PARTS[P.thighL].a, revolute: false, x: [-0.6, 1.9], y: [-0.3, 0.8], z: [-0.5, 0.5] },
  { name: 'hipR', parent: P.pelvis, child: P.thighR, at: AVATAR_PARTS[P.thighR].a, revolute: false, x: [-0.6, 1.9], y: [-0.8, 0.3], z: [-0.5, 0.5] },
  { name: 'kneeL', parent: P.thighL, child: P.shinL, at: AVATAR_PARTS[P.shinL].a, revolute: true, x: [-1.4, 0.8] },
  { name: 'kneeR', parent: P.thighR, child: P.shinR, at: AVATAR_PARTS[P.shinR].a, revolute: true, x: [-1.4, 0.8] },
];

/** POSE for each joint of RAGDOLL_JOINTS: x, z, and its side (1 left, -1 right, 0 the trunk). */
const POSES = Object.fromEntries((['tense', 'loose', 'limp'] as const).map((t) => [t, RAGDOLL_JOINTS.map((j) => { const side = j.name.endsWith('L') ? 1 : j.name.endsWith('R') ? -1 : 0, [x, z] = POSE[t][side ? j.name.slice(0, -1) : j.name]; return [x, z, side] as const; })])) as Record<Exclude<Tension, 'still'>, (readonly [number, number, number])[]>;

interface Rig {
  readonly bodies: RAPIER.RigidBody[];
  readonly colliders: RAPIER.Collider[];
  active: boolean;
  id: number;
  seat: number;
  /** Physics steps since the ejection. */
  age: number;
  /** The own car's occupant (collides with cars after the ignore time). */
  own: boolean;
  readonly joints: RAPIER.ImpulseJoint[];
  tension: Tension;
  /** Step (age) the next stage starts at; and the pelvis' velocity after the last step. */
  nextStage: number;
  readonly last: V;
  readonly prev: Pose[];
  readonly curr: Pose[];
}

// ---- small quaternion helpers on scratch objects (no allocation)
interface Q4 { x: number; y: number; z: number; w: number }
interface V { x: number; y: number; z: number }

function rotate(q: Q4, x: number, y: number, z: number, out: V): V {
  // v + 2w(q x v) + 2 q x (q x v)
  const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
  out.x = x + q.w * tx + (q.y * tz - q.z * ty);
  out.y = y + q.w * ty + (q.z * tx - q.x * tz);
  out.z = z + q.w * tz + (q.x * ty - q.y * tx);
  return out;
}

function mulInto(a: Q4, bx: number, by: number, bz: number, bw: number, out: Q4): Q4 {
  out.w = a.w * bw - a.x * bx - a.y * by - a.z * bz;
  out.x = a.w * bx + a.x * bw + a.y * bz - a.z * by;
  out.y = a.w * by - a.x * bz + a.y * bw + a.z * bx;
  out.z = a.w * bz + a.x * by - a.y * bx + a.z * bw;
  return out;
}

/** Joint centre in the part's own frame: conj(q) * (at - centre). */
function anchorOn(f: PartFrame, at: V3): V {
  return rotate({ x: -f.qx, y: -f.qy, z: -f.qz, w: f.qw }, at[0] - f.x, at[1] - f.y, at[2] - f.z, { x: 0, y: 0, z: 0 });
}

const JOINT_ANCHORS = RAGDOLL_JOINTS.map((j) => ({ parent: j.parent, child: j.child, onParent: anchorOn(RAGDOLL_PARTS[j.parent], j.at), onChild: anchorOn(RAGDOLL_PARTS[j.child], j.at) }));

export interface FloorHeight { elevation(worldZ: number): number }

export class RagdollPool {
  private readonly rigs: Rig[] = [];
  private readonly ragdollColliders = new Set<number>();
  private nextId = 1;
  private capValue = RAGDOLL_POOL_SIZE;
  /** Ragdoll a camera follows: never recycled (-1: none). */
  followed = -1;
  private readonly launch = newLaunchVector();
  private readonly carQ: Q4 = { x: 0, y: 0, z: 0, w: 1 };
  private readonly partQ: Q4 = { x: 0, y: 0, z: 0, w: 1 };
  private readonly pt: V = { x: 0, y: 0, z: 0 };
  private readonly pelvisPt: V = { x: 0, y: 0, z: 0 };
  private readonly sv = { x: 0, y: 0, z: 0 };
  private readonly sq = { x: 0, y: 0, z: 0, w: 1 };

  constructor(private readonly physics: PhysicsWorld, private readonly floor: FloorHeight | null = null) {
    for (let r = 0; r < RAGDOLL_POOL_SIZE; r++) this.rigs.push(this.buildRig(r));
  }

  get cap(): number {
    return this.capValue;
  }

  /** At most `n` ragdolls at once (0..RAGDOLL_POOL_SIZE); extra ones go now, oldest unfollowed first. */
  setCap(n: number): void {
    this.capValue = Math.max(0, Math.min(RAGDOLL_POOL_SIZE, Math.floor(Number.isFinite(n) ? n : RAGDOLL_POOL_SIZE)));
    while (this.activeCount() > this.capValue) {
      const victim = this.oldestUnfollowed(Infinity);
      if (!victim) break;
      this.deactivate(victim);
    }
  }

  /** Whether a collider belongs to a ragdoll (the crash detector ignores ragdoll contacts). */
  isRagdollCollider(handle: number): boolean {
    return this.ragdollColliders.has(handle);
  }

  activeCount(): number {
    let n = 0;
    for (const r of this.rigs) if (r.active) n++;
    return n;
  }

  /**
   * One ragdoll per seat (seats[i] for occupant i), posed in the seat of the car as it was at the crash
   * (crash: world coordinates) and launched with ejectLaunch(seed, seat, crash). Over the cap, the oldest
   * unfollowed ragdoll from before this call is recycled; when none is left, the remaining occupants are
   * skipped, so `out` lists ids for a prefix of `seats` (out[i] is seats[i]'s ragdoll). Stops at an
   * invalid seat. `own`: the local player's car crashed (its occupants may touch cars later); false for a
   * remote crash (never touches cars). `car`: whose seats they are. Fills and returns `out`.
   */
  eject(crash: CrashReport, seed: number, seats: readonly number[], out: number[], own = false, car: CarId = DEFAULT_CAR): number[] {
    out.length = 0;
    const firstId = this.nextId;
    for (let i = 0; i < seats.length; i++) {
      const seat = seats[i];
      if (!Number.isInteger(seat) || seat < 0 || seat >= SHAPES[car].seats.length) break;
      ejectLaunch(seed, seat, crash, this.launch);
      const id = this.spawnOne(crash, seat, this.launch, firstId, own, car);
      if (id < 0) break;
      out.push(id);
    }
    return out;
  }

  /**
   * Spawn one ragdoll in `seat` of the car at the crash pose with a given launch (every part moves with
   * the launch's linear velocity at the pelvis and spins with its angular velocity, as one rigid body).
   * Ragdolls with ids >= protectFrom are never recycled to make room. `own` as in eject(). Returns the
   * id, or -1 if no room.
   */
  spawnOne(crash: CrashReport, seat: number, launch: LaunchVector, protectFrom = this.nextId, own = false, car: CarId = DEFAULT_CAR): number {
    while (this.activeCount() >= this.capValue) {
      const victim = this.oldestUnfollowed(protectFrom);
      if (!victim) return -1;
      this.deactivate(victim);
    }
    let rig: Rig | null = null;
    for (const r of this.rigs) if (!r.active) { rig = r; break; }
    if (!rig) return -1;

    const n = Math.hypot(crash.qx, crash.qy, crash.qz, crash.qw) || 1;
    const cq = this.carQ;
    cq.x = crash.qx / n; cq.y = crash.qy / n; cq.z = crash.qz / n; cq.w = crash.qw / n;
    const hip = SHAPES[car].seats[seat];
    const cz = crash.pz - this.physics.originZ;
    const pel = RAGDOLL_PARTS[P.pelvis];
    rotate(cq, hip[0] + pel.x, hip[1] + pel.y, hip[2] + pel.z, this.pelvisPt);
    this.pelvisPt.x += crash.px; this.pelvisPt.y += crash.py; this.pelvisPt.z += cz;
    for (let i = 0; i < RAGDOLL_PARTS.length; i++) {
      const f = RAGDOLL_PARTS[i];
      const p = rotate(cq, hip[0] + f.x, hip[1] + f.y, hip[2] + f.z, this.pt);
      p.x += crash.px; p.y += crash.py; p.z += cz;
      const q = mulInto(cq, f.qx, f.qy, f.qz, f.qw, this.partQ);
      const body = rig.bodies[i];
      body.setTranslation(p, false);
      body.setRotation(q, false);
      body.setEnabled(true);
      // Rigid motion about the pelvis: v = v0 + w x r.
      const rx = p.x - this.pelvisPt.x, ry = p.y - this.pelvisPt.y, rz = p.z - this.pelvisPt.z;
      const w = launch;
      this.sv.x = w.vx + (w.wy * rz - w.wz * ry);
      this.sv.y = w.vy + (w.wz * rx - w.wx * rz);
      this.sv.z = w.vz + (w.wx * ry - w.wy * rx);
      body.setLinvel(this.sv, true);
      this.sv.x = w.wx; this.sv.y = w.wy; this.sv.z = w.wz;
      body.setAngvel(this.sv, true);
      rig.colliders[i].setCollisionGroups(RAGDOLL_FRESH_GROUPS);
      const c = rig.curr[i];
      c.x = p.x; c.y = p.y; c.z = p.z; c.qx = q.x; c.qy = q.y; c.qz = q.z; c.qw = q.w;
      copyPose(c, rig.prev[i]);
    }
    rig.active = true;
    rig.id = this.nextId++;
    rig.seat = seat;
    rig.age = 0;
    rig.own = own;
    rig.last.x = launch.vx; rig.last.y = launch.vy; rig.last.z = launch.vz;
    rig.nextStage = TENSE_STEPS;
    this.setTension(rig, 'tense');
    return rig.id;
  }

  /** Remove a ragdoll now. False if no active ragdoll has that id. */
  release(id: number): boolean {
    for (const r of this.rigs) {
      if (r.active && r.id === id) {
        this.deactivate(r);
        return true;
      }
    }
    return false;
  }

  releaseAll(): void {
    for (const r of this.rigs) if (r.active) this.deactivate(r);
  }

  /** Before each physics step: count ages; ragdolls old enough collide with cars again. */
  preStep(): void {
    for (const r of this.rigs) {
      if (!r.active) continue;
      if (r.own && r.age === RAGDOLL_IGNORE_CAR_STEPS) for (const c of r.colliders) c.setCollisionGroups(RAGDOLL_GROUPS);
      r.age++;
    }
  }

  /** After each physics step: record poses for interpolation; release ragdolls that fell out of the world. */
  postStep(): void {
    for (const r of this.rigs) {
      if (!r.active) continue;
      for (let i = 0; i < r.bodies.length; i++) {
        copyPose(r.curr[i], r.prev[i]);
        const b = r.bodies[i];
        const t = b.translation(this.sv);
        const q = b.rotation(this.sq);
        const c = r.curr[i];
        c.x = t.x; c.y = t.y; c.z = t.z; c.qx = q.x; c.qy = q.y; c.qz = q.z; c.qw = q.w;
      }
      this.relax(r);
      this.calm(r);
      this.closeJoints(r.curr);
      const pel = r.curr[P.pelvis];
      const floorY = this.floor ? this.floor.elevation(pel.z + this.physics.originZ) : 0;
      if (!(pel.y > floorY - RAGDOLL_FALL_LIMIT)) this.deactivate(r);
    }
  }

  /** Next stage of the body tension when its time has come or the body took a knock. */
  private relax(r: Rig): void {
    const v = r.bodies[P.pelvis].linvel(this.sv), l = r.last;
    if (r.tension === 'limp' || r.tension === 'still') {
      const speed = v.x * v.x + v.y * v.y + v.z * v.z;
      if (r.tension === 'still') {
        if (speed > STIRRED * STIRRED) { this.setTension(r, 'limp'); r.nextStage = r.age + STILL_STEPS; }
        else if (r.age >= r.nextStage) { // to sleep: an arm wedged under the body would tremble for ever. A car that touches it wakes it.
          r.nextStage = r.age + STILL_STEPS;
          for (const b of r.bodies) b.sleep();
        }
      }
      else if (speed > STILL_BELOW * STILL_BELOW) r.nextStage = r.age + STILL_STEPS;
      else if (r.age >= r.nextStage) { this.setTension(r, 'still'); r.nextStage = r.age + STILL_STEPS; }
      return;
    }
    const dx = v.x - l.x, dy = v.y - l.y, dz = v.z - l.z;
    l.x = v.x; l.y = v.y; l.z = v.z;
    const knocked = r.tension === 'tense' && dx * dx + dy * dy + dz * dz > KNOCK * KNOCK;
    if (!knocked && r.age < r.nextStage) return;
    this.setTension(r, r.tension === 'tense' ? 'loose' : 'limp');
    r.nextStage = r.age + LOOSE_STEPS;
  }

  private setTension(r: Rig, to: Tension): void {
    r.tension = to;
    const { pull, damp, spin } = TENSION[to];
    const world = this.physics.world;
    for (let i = 0; i < r.joints.length; i++) {
      const [x, z, side] = POSES[to === 'still' ? 'limp' : to][i], own = (unit(hashInts(r.id, i, to.length)) - 0.5) * 2 * POSE_SPREAD, limits = RAGDOLL_JOINTS[i];
      const within = (v: number, [lo, hi]: Range) => Math.min(hi - 0.05, Math.max(lo + 0.05, v));
      // (A trunk hardly differs from body to body; arms and legs do.)
      setAngularMotor(world, r.joints[i], RAPIER.JointAxis.AngX, pull, damp, within(x + (side ? own : own * 0.2), limits.x));
      if (limits.revolute) continue;
      setAngularMotor(world, r.joints[i], RAPIER.JointAxis.AngY, pull, damp);
      setAngularMotor(world, r.joints[i], RAPIER.JointAxis.AngZ, pull, damp, within((side || 1) * z + own * 0.25, limits.z ?? [0, 0]));
    }
    for (const b of r.bodies) { b.setAngularDamping(spin); b.setLinearDamping(to === 'still' ? 1.5 : LINEAR_DAMPING); }
  }

  /** Take the whip out of a part that turns too fast. */
  private calm(r: Rig): void {
    for (let i = 0; i < r.bodies.length; i++) {
      const w = r.bodies[i].angvel(this.sv), most = i <= P.head ? MAX_TURN.trunk : MAX_TURN.limb, n = w.x * w.x + w.y * w.y + w.z * w.z;
      if (!(n > most * most)) continue;
      const k = most / Math.sqrt(n);
      w.x *= k; w.y *= k; w.z *= k;
      r.bodies[i].setAngvel(w, false);
    }
  }

  /** Stage of an active ragdoll's body tension, for tests and tools. */
  tension(id: number): Tension | null {
    for (const r of this.rigs) if (r.active && r.id === id) return r.tension;
    return null;
  }

  /** Put the drawn parts together at their joints (see the top of the file). Rotations stay; nothing is simulated. */
  private closeJoints(poses: Pose[]): void {
    let mx = 0, my = 0, mz = 0, mass = 0;
    for (let i = 0; i < poses.length; i++) {
      const m = RAGDOLL_PARTS[i].mass, p = poses[i];
      mx += m * p.x; my += m * p.y; mz += m * p.z; mass += m;
    }
    for (const j of JOINT_ANCHORS) { // (every parent comes before its children)
      const a = poses[j.parent], b = poses[j.child];
      this.setQ(a);
      rotate(this.partQ, j.onParent.x, j.onParent.y, j.onParent.z, this.pt);
      const x = a.x + this.pt.x, y = a.y + this.pt.y, z = a.z + this.pt.z;
      this.setQ(b);
      rotate(this.partQ, j.onChild.x, j.onChild.y, j.onChild.z, this.pt);
      b.x = x - this.pt.x; b.y = y - this.pt.y; b.z = z - this.pt.z;
    }
    for (let i = 0; i < poses.length; i++) {
      const m = RAGDOLL_PARTS[i].mass, p = poses[i];
      mx -= m * p.x; my -= m * p.y; mz -= m * p.z;
    }
    mx /= mass; my /= mass; mz /= mass;
    for (const p of poses) { p.x += mx; p.y += my; p.z += mz; }
  }

  private setQ(p: Pose): void {
    this.partQ.x = p.qx; this.partQ.y = p.qy; this.partQ.z = p.qz; this.partQ.w = p.qw;
  }

  /** Floating-origin shift: move every active ragdoll along z (velocities and poses kept). */
  shiftZ(dz: number): void {
    for (const r of this.rigs) {
      if (!r.active) continue;
      for (let i = 0; i < r.bodies.length; i++) {
        const b = r.bodies[i];
        const t = b.translation(this.sv);
        t.z += dz;
        b.setTranslation(t, false);
        r.prev[i].z += dz;
        r.curr[i].z += dz;
      }
    }
  }

  /** Copy the active ragdolls into snapshot entries; returns how many. */
  fill(out: RagdollState[]): number {
    let n = 0;
    for (const r of this.rigs) {
      if (!r.active) continue;
      const s = out[n++];
      s.id = r.id;
      s.seat = r.seat;
      for (let i = 0; i < r.curr.length; i++) {
        copyPose(r.curr[i], s.parts[i]);
        copyPose(r.prev[i], s.prev[i]);
      }
    }
    return n;
  }

  /** The bodies of an active ragdoll (AVATAR_PARTS order), for tests and tools; null if not active. */
  bodies(id: number): readonly RAPIER.RigidBody[] | null {
    for (const r of this.rigs) if (r.active && r.id === id) return r.bodies;
    return null;
  }

  private oldestUnfollowed(protectFrom: number): Rig | null {
    let best: Rig | null = null;
    for (const r of this.rigs) {
      if (!r.active || r.id === this.followed || r.id >= protectFrom) continue;
      if (!best || r.id < best.id) best = r;
    }
    return best;
  }

  private deactivate(r: Rig): void {
    for (const b of r.bodies) b.setEnabled(false);
    r.active = false;
  }

  private buildRig(index: number): Rig {
    const world = this.physics.world;
    const bodies: RAPIER.RigidBody[] = [];
    const colliders: RAPIER.Collider[] = [];
    for (let i = 0; i < RAGDOLL_PARTS.length; i++) {
      const f = RAGDOLL_PARTS[i];
      const desc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(0, -1000 - index * 10, i)
        .setRotation({ x: f.qx, y: f.qy, z: f.qz, w: f.qw })
        .setLinearDamping(LINEAR_DAMPING)
        .setAngularDamping(TENSION.limp.spin)
        .setEnabled(false);
      const body = world.createRigidBody(desc);
      const volume = 8 * f.hx * f.hy * f.hz;
      const collider = world.createCollider(
        RAPIER.ColliderDesc.cuboid(f.hx, f.hy, f.hz)
          .setDensity(f.mass / volume)
          .setFriction(1.05)
          .setRestitution(0.05)
          .setCollisionGroups(RAGDOLL_GROUPS),
        body,
      );
      bodies.push(body);
      colliders.push(collider);
      this.ragdollColliders.add(collider.handle);
    }
    const joints = RAGDOLL_JOINTS.map((j) => this.buildJoint(j, bodies));
    return {
      bodies, colliders, joints, active: false, id: -1, seat: 0, age: 0, own: false, tension: 'limp', nextStage: 0, last: { x: 0, y: 0, z: 0 },
      prev: RAGDOLL_PARTS.map(() => ({ x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 })),
      curr: RAGDOLL_PARTS.map(() => ({ x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 })),
    };
  }

  /** A joint whose two frames coincide (seat axes) at the seated pose, with limits; its motors: setTension. */
  private buildJoint(spec: RagdollJointSpec, bodies: RAPIER.RigidBody[]): RAPIER.ImpulseJoint {
    const world = this.physics.world;
    const a = RAGDOLL_PARTS[spec.parent], b = RAGDOLL_PARTS[spec.child];
    const a1 = anchorOn(a, spec.at), a2 = anchorOn(b, spec.at);
    const data = spec.revolute
      ? RAPIER.JointData.revolute(a1, a2, { x: 1, y: 0, z: 0 })
      : RAPIER.JointData.spherical(a1, a2);
    const joint = world.createImpulseJoint(data, bodies[spec.parent], bodies[spec.child], false);
    // Frame rotation in each body = conj(part rotation): both frames are the seat axes at rest.
    joint.setLocalFrame1(a1, { x: -a.qx, y: -a.qy, z: -a.qz, w: a.qw });
    joint.setLocalFrame2(a2, { x: -b.qx, y: -b.qy, z: -b.qz, w: b.qw });
    if (spec.revolute) {
      setAngularLimit(world, joint, RAPIER.JointAxis.AngX, spec.x[0], spec.x[1]);
    } else {
      setSphericalLimits(world, joint, { x: spec.x, y: spec.y ?? [0, 0], z: spec.z ?? [0, 0] });
    }
    return joint;
  }
}
