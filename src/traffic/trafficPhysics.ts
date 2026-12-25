// Physics for traffic near the player ("bubble"). Cars are kinematic bodies moved along their lanes
// (cheap: no contacts with the road or each other). A car the player is about to hit is promoted to a
// dynamic body with real mass first, so the crash behaves like hitting a car, not a wall. Once hit it
// leaves the shared schedule ("detached") and physics takes over; it despawns after resting or when far behind.
// P4: each hit is also reported (newHits, world coordinates) so multiplayer can claim it, and a car someone
// else claimed leaves this client's schedule too (claim).
import { remember } from '../game/runEvents';
import type { BodyState } from '../net/protocol';
import { GROUP, groups, PHYSICS_DT, RAPIER, type PhysicsWorld } from '../physics/physics';
import type { Road } from '../world/road';
import { carsInRange, fastest, MODELS, OUR_LANE_INDEXES, type TrafficCar } from './conveyor';
import { carHeading } from './lanePose';
import { shouldDemote, shouldPromote } from './promotion';

const BUBBLE_BEHIND = 60;
const BUBBLE_AHEAD = 120;
const MAX_BODIES = 40;
const RIDE_HEIGHT = 0.08; // gap between box bottom and road while kinematic
/** Fastest a promoted car may move up or down to stay on the road (m/s). */
const MAX_LIFT_SPEED = 3;
/** A wreck that lies still goes after this long, but only once we are so far past it: nothing vanishes before one's eyes. */
const DESPAWN_REST_SECONDS = 6;
const DESPAWN_RESTING_BEHIND = 40;
const DESPAWN_BEHIND = 150;
/** A touch that would change a car's speed by less than this in one step, m/s, is a brush: it stays on its way. */
const BRUSH = 1;
/** For a brush nobody weighs more than this, kg: by its own weight a bus could run into us at 10 m/s and call it one. */
const BRUSH_MASS = 4000;
/**
 * Who runs into us from behind and has changed our speed by this much, m/s, brakes, however softly it came: on its way for good it
 * would push us along, our brakes held down. SHOVE_FORGOTTEN of it is forgotten every second, m/s.
 */
const SHOVE = 2.5;
const SHOVE_FORGOTTEN = 0.5;
const DRIVE_GAIN = 3;
/** A promoted car this near its place in the schedule is back in it, m. */
const IN_PLACE = 0.05;
/** closingIn: the longest car there is, how far beside us one still counts (m), and how many moments it looks at. */
const LONGEST_HALF = Math.max(...MODELS.map((m) => m.length)) / 2;
const CLOSING_MARGIN = 0.4;
const CLOSING_LOOKS = 10;
/** taken: a car moves this far within a step, m. */
const TAKEN_MARGIN = 0.6;

export type EntryMode = 'kinematic' | 'promoted' | 'hit';

export interface Pose { x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number }

export interface TrafficEntry {
  id: number;
  model: number;
  colorIndex: number;
  laneIndex: number;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  mode: EntryMode;
  seen: boolean;
  restSeconds: number;
  /** How much it has pushed us along from behind lately, m/s (SHOVE). */
  shoved: number;
  /** Speed the schedule gives it, along x and z. */
  vx: number;
  vz: number;
  /** Lateral offset now, and its indicator (conveyor.ts). */
  offset: number;
  blink: number;
  prev: Pose;
  curr: Pose;
}

/**
 * What each kind of traffic body collides with.
 * - kinematic: only the player and ragdolls (no cost against the road or other traffic).
 * - promoted: still driven along its lane, so it must not touch wrecks (it would shove them with
 *   unbounded force); it passes through them, as the plan's "traffic fades through wrecks" rule says.
 * - wreck: plain physics against the road, the player, ragdolls and other wrecks.
 */
export const TRAFFIC_FILTERS = {
  kinematic: GROUP.CAR | GROUP.RAGDOLL,
  promoted: GROUP.WORLD | GROUP.CAR | GROUP.RAGDOLL,
  wreck: GROUP.WORLD | GROUP.CAR | GROUP.TRAFFIC | GROUP.RAGDOLL,
} as const;

const newPose = (): Pose => ({ x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });

/** Called for every contact-force event on the player's chassis (walls included), with the other collider's handle. */
export type ChassisContactListener = (ev: RAPIER.TempContactForceEvent, other: number) => void;

/** A traffic car the player's car hit: its schedule id and body state right after the hit (world coordinates). */
export interface TrafficHit { id: number; state: BodyState }

const newHit = (): TrafficHit => ({
  id: 0, state: { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 },
});

export class TrafficPhysics {
  readonly entries = new Map<number, TrafficEntry>();
  /**
   * Cars hit this run. They leave the shared schedule for good, even after the wreck despawns, so the
   * same slot never pops back in ahead. In multiplayer this is the set that traffic claims synchronise.
   */
  private readonly removed = new Set<number>();
  private readonly byCollider = new Map<number, TrafficEntry>();
  private readonly pool: RAPIER.RigidBody[] = [];
  private readonly cars: TrafficCar[] = [];
  private readonly pt = { x: 0, y: 0, z: 0 };
  /** Speed of the car poseFor was last asked about. */
  private readonly vel = { x: 0, z: 0 };
  // Reused every step so the 60 Hz loop does not allocate.
  private readonly target: Pose = newPose();
  private readonly scratch: TrafficEntry[] = [];
  private readonly sv = { x: 0, y: 0, z: 0 };
  private readonly sv2 = { x: 0, y: 0, z: 0 };
  private readonly q = { x: 0, y: 0, z: 0, w: 1 };
  private chassisHandle = -1;
  private chassis: RAPIER.Collider | null = null;
  private listener: ChassisContactListener | null = null;
  /** Cars hit during the last postStep, entries 0..newHitCount-1 (reused objects). */
  readonly newHits: TrafficHit[] = [newHit(), newHit(), newHit(), newHit()];
  newHitCount = 0;
  /** Cars touched during the last postStep, brushes as well as hits, entries 0..newTouchCount-1. */
  readonly newTouches = new Float64Array(8);
  newTouchCount = 0;
  /**
   * The player's car is a wreck: what it hits now has left the schedule on this page alone (the room takes no claims from a wreck), so
   * clearHits gives it back to the traffic.
   */
  sliding = false;
  private readonly unclaimed: number[] = [];
  /** An impact between the player's chassis and a scheduled car leaves it to physics as a hit. */
  private readonly onContact = (ev: RAPIER.TempContactForceEvent): void => {
    const a = ev.collider1(), b = ev.collider2();
    const other = a === this.chassisHandle ? b : b === this.chassisHandle ? a : -1;
    if (other < 0) return;
    this.listener?.(ev, other);
    const e = this.byCollider.get(other);
    if (!e || e.mode === 'hit') return;
    if (this.newTouchCount < this.newTouches.length) this.newTouches[this.newTouchCount++] = e.id;
    const { mass, length } = MODELS[e.model], own = this.chassis?.parent();
    let push = ev.totalForceMagnitude() * PHYSICS_DT;
    if (own) {
      const weight = own.mass(), v = Math.hypot(e.vx, e.vz), p = own.translation(this.sv), ahead = (p.x - e.curr.x) * e.vx + (p.z - e.curr.z) * e.vz;
      if (v > 0 && ahead > (length / 2) * v) { const f = ev.totalForce(this.sv2); e.shoved += (Math.abs(f.x * e.vx + f.z * e.vz) / v) * PHYSICS_DT / weight; }
      // On its schedule it does not give way at all, and the blow is as hard as against a wall: only the share between two cars counts.
      if (e.mode === 'kinematic') push *= mass / (mass + weight);
    }
    if (push < Math.min(mass, BRUSH_MASS) * BRUSH && e.shoved < SHOVE) return;
    if (e.mode === 'kinematic') {
      // Hit before the promotion rule saw it coming: it drives on at its own speed, it does not stop dead.
      // (The body can't say: Rapier reports no velocity for a position-driven one.)
      this.promote(e, e.vx, e.vz);
    }
    e.collider.setCollisionGroups(groups(GROUP.TRAFFIC, TRAFFIC_FILTERS.wreck));
    // On the road by itself from now on: its box goes down by the gap it drove with, or the drawn car would sink in by as much.
    this.sv.x = this.sv.z = 0; this.sv.y = -RIDE_HEIGHT;
    e.collider.setTranslationWrtParent(this.sv);
    e.body.setGravityScale(1, true);
    e.mode = 'hit';
    e.restSeconds = 0;
    remember(this.removed, e.id);
    if (this.sliding) this.unclaimed.push(e.id);
    this.hits++;
    this.recordHit(e);
  };
  /** Promotions and hits since creation (for stats and tests). */
  promotions = 0;
  hits = 0;

  constructor(private readonly physics: PhysicsWorld, private readonly road: Road) {}

  /** Whether a scheduled car has left the schedule (it was hit) and must be drawn from physics instead. */
  isDetached(id: number): boolean {
    return this.removed.has(id);
  }

  /** Read-only view of the cars removed from the schedule this run. */
  get removedIds(): ReadonlySet<number> {
    return this.removed;
  }

  /**
   * Prepare the step that ends at time tNext: move kinematic cars, promote/demote, drive promoted cars,
   * despawn wrecks. playerZ is world z; player position/velocity are in physics coordinates.
   */
  preStep(seed: number, tNext: number, dt: number, playerWorldZ: number,
    playerPos: { x: number; y: number; z: number }, playerVel: { x: number; y: number; z: number }, playerHalfLength: number,
    promote = true): void {
    for (const e of this.entries.values()) e.seen = false;
    const n = carsInRange(seed, tNext, playerWorldZ - BUBBLE_BEHIND, playerWorldZ + BUBBLE_AHEAD, this.cars, OUR_LANE_INDEXES);

    for (let i = 0; i < n; i++) {
      const car = this.cars[i];
      if (this.removed.has(car.id)) continue;
      let e = this.entries.get(car.id);
      if (!e) {
        if (this.activeCount() >= MAX_BODIES) continue;
        e = this.spawn(car);
      }
      e.seen = true;
      const target = this.poseFor(car);
      const vx0 = this.vel.x, vz0 = this.vel.z;
      e.vx = vx0; e.vz = vz0; e.offset = car.offset; e.blink = car.blink;
      if (e.mode === 'kinematic') {
        this.sv.x = target.x; this.sv.y = target.y; this.sv.z = target.z;
        e.body.setNextKinematicTranslation(this.sv);
        this.q.x = target.qx; this.q.y = target.qy; this.q.z = target.qz; this.q.w = target.qw;
        e.body.setNextKinematicRotation(this.q);
        const ext = MODELS[e.model].length / 2 + playerHalfLength;
        if (promote && shouldPromote(target.x - playerPos.x, target.z - playerPos.z, vx0 - playerVel.x, vz0 - playerVel.z, ext)) {
          this.promote(e, vx0, vz0);
        }
      } else if (e.mode === 'promoted') {
        // Keep driving along the lane with a velocity controller until something hits it.
        const t = e.body.translation(this.sv);
        // `target` is where the car must be after this step, so the step's own travel is not an error (it
        // would settle the car that far ahead of its picture).
        const vx = vx0 + DRIVE_GAIN * (target.x - t.x - vx0 * dt);
        const vz = vz0 + DRIVE_GAIN * (target.z - t.z - vz0 * dt);
        // Height follows the road too. Keeping the solver's vertical velocity let road-mesh edge bumps
        // launch promoted cars into the air, where the player drove underneath them without a hit.
        // The road's own climb is no error: without it the box hung 0.2 m too low or too high on a slope.
        const climb = this.road.elevationSlope(car.z) * car.velocity;
        const vy = climb + Math.max(-MAX_LIFT_SPEED, Math.min(MAX_LIFT_SPEED, DRIVE_GAIN * (target.y - t.y - climb * dt)));
        const dx = t.x - playerPos.x, dz = t.z - playerPos.z; // (`t` is used again right here)
        this.sv.x = vx; this.sv.y = vy; this.sv.z = vz;
        e.body.setLinvel(this.sv, true);
        this.sv.x = this.sv.y = this.sv.z = 0;
        e.body.setAngvel(this.sv, true);
        // The heading follows the lane as drawn: held from the promotion on, a bus's corner was 0.6 m off in a curve.
        this.q.x = target.qx; this.q.y = target.qy; this.q.z = target.qz; this.q.w = target.qw;
        e.body.setRotation(this.q, true);
        const ext = MODELS[e.model].length / 2 + playerHalfLength;
        // (Back in its place first, if we have pushed it off: it would jump there before our eyes.)
        if (Math.abs(vx - vx0) + Math.abs(vz - vz0) < DRIVE_GAIN * IN_PLACE && shouldDemote(dx, dz, vx - playerVel.x, vz - playerVel.z, ext)) {
          this.demote(e, target);
        }
      }
    }

    // Copy into a reused array: releasing entries while iterating the Map would skip some.
    this.scratch.length = 0;
    for (const e of this.entries.values()) this.scratch.push(e);
    for (const e of this.scratch) {
      if (e.mode === 'hit') {
        const t = e.body.translation(this.sv);
        const lv = e.body.linvel(this.sv2);
        e.restSeconds = Math.hypot(lv.x, lv.y, lv.z) < 0.3 ? e.restSeconds + dt : 0;
        const past = playerWorldZ - (t.z + this.physics.originZ);
        if (past > (e.restSeconds > DESPAWN_REST_SECONDS ? DESPAWN_RESTING_BEHIND : DESPAWN_BEHIND)) this.release(e);
      } else if (!e.seen) {
        this.release(e);
      }
    }
  }

  /**
   * After the physics step: record poses for interpolation and react to contact-force events (this is
   * the step's only drain of them). `listener` also gets every chassis event, walls included.
   */
  postStep(playerChassis: RAPIER.Collider, listener: ChassisContactListener | null = null): void {
    for (const e of this.entries.values()) {
      copyPose(e.curr, e.prev);
      readPose(e.body, e.curr);
      e.shoved = Math.max(0, e.shoved - SHOVE_FORGOTTEN * PHYSICS_DT);
    }
    this.chassisHandle = playerChassis.handle;
    this.chassis = playerChassis;
    this.newHitCount = this.newTouchCount = 0;
    this.listener = listener;
    this.physics.events.drainContactForceEvents(this.onContact);
    this.listener = null;
  }

  /**
   * Someone else claimed scheduled car `id` (P4): it leaves this client's schedule for the rest of the
   * run, and its body (scheduled, promoted or even a local wreck) is released.
   */
  claim(id: number): void {
    remember(this.removed, id);
    const at = this.unclaimed.indexOf(id);
    if (at >= 0) this.unclaimed.splice(at, 1);
    const e = this.entries.get(id);
    if (e) this.release(e);
  }

  /**
   * Release every body, wrecks included, keeping the set of removed cars (viewers host ragdolls with no
   * traffic bodies: theirs would stand frozen where they were).
   */
  releaseBodies(): void {
    this.scratch.length = 0;
    for (const e of this.entries.values()) this.scratch.push(e);
    for (const e of this.scratch) this.release(e);
  }

  /** The player is back on the road: the wrecks of what they hit are gone, before they run into them again. The cars stay off the schedule. */
  clearHits(): void {
    this.scratch.length = 0;
    for (const e of this.entries.values()) if (e.mode === 'hit') this.scratch.push(e);
    for (const e of this.scratch) this.release(e);
    for (const id of this.unclaimed) this.removed.delete(id);
    this.unclaimed.length = 0;
    this.sliding = false;
  }

  /**
   * Floating-origin shift: teleport every body along z. Kinematic cars keep the target already set for
   * this step (shifted too), so they keep moving instead of pausing for a step.
   */
  shiftZ(dz: number): void {
    for (const e of this.entries.values()) {
      if (e.mode === 'kinematic') {
        const next = e.body.nextTranslation();
        const t = e.body.translation();
        e.body.setTranslation({ x: t.x, y: t.y, z: t.z + dz }, true);
        e.body.setNextKinematicTranslation({ x: next.x, y: next.y, z: next.z + dz });
      } else {
        const t = e.body.translation();
        e.body.setTranslation({ x: t.x, y: t.y, z: t.z + dz }, true);
      }
      e.prev.z += dz;
      e.curr.z += dz;
    }
  }

  /**
   * Release every scheduled (non-wreck) body so it is re-created at its current pose next step. Used
   * when the run clock jumps: moving a kinematic body across the jump would give it a huge velocity.
   * Wrecks and the set of removed cars are kept.
   */
  resetBubble(): void {
    this.scratch.length = 0;
    for (const e of this.entries.values()) if (e.mode !== 'hit') this.scratch.push(e);
    for (const e of this.scratch) this.release(e);
  }

  /**
   * Whether any traffic body's footprint box, grown by `marginLong` front and back and `marginLat` on
   * both sides (its own frame: lane-aligned while it drives), overlaps a box centred at
   * (x, z) (physics coordinates) whose forward axis is (fx, fz), with the given half length and half
   * width. 2D separating-axis test on both boxes' axes; a body tumbled onto its nose counts as a circle
   * of half its length.
   */
  overlapsBox(x: number, z: number, fx: number, fz: number, halfLength: number, halfWidth: number,
    marginLong: number, marginLat: number): boolean {
    let n = Math.hypot(fx, fz);
    if (!(n > 1e-6)) { fx = 0; fz = 1; n = 1; }
    fx /= n; fz /= n;
    const lx = fz, lz = -fx;
    for (const e of this.entries.values()) {
      const m = MODELS[e.model];
      const c = e.curr;
      const dx = c.x - x, dz = c.z - z;
      let ex = 2 * (c.qx * c.qz + c.qw * c.qy), ez = 1 - 2 * (c.qx * c.qx + c.qy * c.qy);
      const en = Math.hypot(ex, ez);
      const a = m.length / 2 + marginLong;
      if (!(en > 0.2)) {
        // Standing on end: no meaningful footprint axis; use a circle around it.
        const r = a + Math.hypot(halfLength, halfWidth);
        if (dx * dx + dz * dz < r * r) return true;
        continue;
      }
      ex /= en; ez /= en;
      const b = m.width / 2 + marginLat;
      const elx = ez, elz = -ex;
      if (!separated(dx, dz, ex, ez, a, b, ex, ez, elx, elz, halfLength, halfWidth, fx, fz, lx, lz)
        && !separated(dx, dz, elx, elz, a, b, ex, ez, elx, elz, halfLength, halfWidth, fx, fz, lx, lz)
        && !separated(dx, dz, fx, fz, a, b, ex, ez, elx, elz, halfLength, halfWidth, fx, fz, lx, lz)
        && !separated(dx, dz, lx, lz, a, b, ex, ez, elx, elz, halfLength, halfWidth, fx, fz, lx, lz)) return true;
    }
    return false;
  }

  /**
   * Whether a faster car of the schedule reaches a box within `seconds`, if the box goes on as it does. The box: centre at world z
   * `worldZ`, `offset` metres beside the middle of the road, doing `speed` m/s along it. Looked up in the schedule, moment by moment,
   * so a car that changes lanes on the way counts too. (The bodies begin 60 m behind: the fast lane covers that in less than two seconds.)
   * `ahead`: a slower car that the box reaches within so many seconds counts as well.
   */
  closingIn(seed: number, t: number, worldZ: number, offset: number, speed: number, halfLength: number, halfWidth: number, seconds: number, ahead = 0): boolean {
    const dt = seconds / CLOSING_LOOKS, back = halfLength + LONGEST_HALF + Math.max(0, fastest() - speed) * dt;
    for (let k = 1; k <= CLOSING_LOOKS; k++) {
      const z = worldZ + speed * k * dt, n = carsInRange(seed, t + k * dt, z - back, z + halfLength + LONGEST_HALF, this.cars, OUR_LANE_INDEXES);
      for (let i = 0; i < n; i++) {
        const c = this.cars[i], m = MODELS[c.model], closing = c.velocity - speed, long = m.length / 2 + halfLength;
        // Between the last look and this one it came through where we are.
        const reached = closing > 0 ? c.z > z - long && c.z - closing * dt < z + long : k * dt <= ahead && c.z < z + long && c.z - closing * dt > z - long;
        if (reached && !this.removed.has(c.id) && Math.abs(c.offset - offset) < m.width / 2 + halfWidth + CLOSING_MARGIN) return true;
      }
    }
    return false;
  }

  /** Whether a car of the schedule stands in a box now (centre at `at` along the road, `offset` metres beside the middle of the road), asked before it has a body. */
  taken(seed: number, t: number, at: number, offset: number, halfLength: number, halfWidth: number): boolean {
    const n = carsInRange(seed, t, at - halfLength - LONGEST_HALF - TAKEN_MARGIN, at + halfLength + LONGEST_HALF + TAKEN_MARGIN, this.cars, OUR_LANE_INDEXES);
    for (let i = 0; i < n; i++) {
      const c = this.cars[i], m = MODELS[c.model];
      if (!this.removed.has(c.id) && Math.abs(c.z - at) < m.length / 2 + halfLength + TAKEN_MARGIN && Math.abs(c.offset - offset) < m.width / 2 + halfWidth) return true;
    }
    return false;
  }

  /** Whether any traffic body is within `radius` metres (horizontally) of the point. */
  anyNear(x: number, z: number, radius: number): boolean {
    for (const e of this.entries.values()) {
      const dx = e.curr.x - x, dz = e.curr.z - z;
      if (dx * dx + dz * dz < radius * radius) return true;
    }
    return false;
  }

  /** New run: release every body and forget which cars were hit. */
  clear(): void {
    this.releaseBodies();
    this.removed.clear();
    this.unclaimed.length = 0;
    this.sliding = false;
    this.newHitCount = this.newTouchCount = 0;
  }

  activeCount(): number {
    return this.entries.size;
  }

  private spawn(car: TrafficCar): TrafficEntry {
    const m = MODELS[car.model];
    const pose = this.poseFor(car);
    let body = this.pool.pop();
    if (!body) body = this.physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, false);
    body.setEnabled(true);
    body.setTranslation({ x: pose.x, y: pose.y, z: pose.z }, false);
    body.setRotation({ x: pose.qx, y: pose.qy, z: pose.qz, w: pose.qw }, false);
    body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    const collider = this.physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(m.width / 2, m.height / 2, m.length / 2)
        .setDensity(m.mass / (m.width * m.height * m.length))
        .setFriction(0.8)
        .setCollisionGroups(groups(GROUP.TRAFFIC, TRAFFIC_FILTERS.kinematic)),
      body,
    );
    const e: TrafficEntry = {
      id: car.id, model: car.model, colorIndex: car.colorIndex, laneIndex: car.laneIndex, body, collider,
      mode: 'kinematic', seen: true, restSeconds: 0, shoved: 0, vx: this.vel.x, vz: this.vel.z, offset: car.offset, blink: car.blink, prev: newPose(), curr: newPose(),
    };
    readPose(body, e.curr);
    copyPose(e.curr, e.prev);
    this.entries.set(car.id, e);
    this.byCollider.set(collider.handle, e);
    return e;
  }

  private promote(e: TrafficEntry, vx: number, vz: number): void {
    e.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    e.collider.setCollisionGroups(groups(GROUP.TRAFFIC, TRAFFIC_FILTERS.promoted));
    e.body.setLinvel({ x: vx, y: 0, z: vz }, true);
    e.body.setGravityScale(0, true); // (its height is steered: with its weight it hung 5 cm too low, and stood that deep in the road as a wreck)
    e.mode = 'promoted';
    this.promotions++;
  }

  private demote(e: TrafficEntry, target: Pose): void {
    e.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    e.collider.setCollisionGroups(groups(GROUP.TRAFFIC, TRAFFIC_FILTERS.kinematic));
    e.body.setTranslation({ x: target.x, y: target.y, z: target.z }, true);
    e.body.setRotation({ x: target.qx, y: target.qy, z: target.qz, w: target.qw }, true);
    e.mode = 'kinematic';
  }

  private recordHit(e: TrafficEntry): void {
    const h = this.newHits[this.newHitCount] ?? (this.newHits[this.newHitCount] = newHit());
    this.newHitCount++;
    h.id = e.id;
    const s = h.state;
    const t = e.body.translation(this.sv);
    s.px = t.x; s.py = t.y; s.pz = t.z + this.physics.originZ;
    const q = e.body.rotation(this.q);
    s.qx = q.x; s.qy = q.y; s.qz = q.z; s.qw = q.w;
    const v = e.body.linvel(this.sv);
    s.vx = v.x; s.vy = v.y; s.vz = v.z;
    const w = e.body.angvel(this.sv);
    s.wx = w.x; s.wy = w.y; s.wz = w.z;
  }

  private release(e: TrafficEntry): void {
    this.byCollider.delete(e.collider.handle);
    this.physics.world.removeCollider(e.collider, false);
    e.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, false);
    e.body.setEnabled(false);
    this.pool.push(e.body);
    this.entries.delete(e.id);
  }

  /**
   * Physics pose of a scheduled car: on the road, facing where it goes, box resting just above the
   * surface. Writes into a shared object (valid until the next call) and leaves the car's speed in this.vel.
   */
  private poseFor(car: TrafficCar): Pose {
    const m = MODELS[car.model];
    this.road.pointAt(car.z, car.offset, this.pt);
    // Pitch with the grade, so long vehicles do not dip into the road on slopes.
    carHeading(this.road, car, this.vel, this.q);
    const p = this.target;
    p.x = this.pt.x;
    p.y = this.pt.y + m.height / 2 + RIDE_HEIGHT;
    p.z = this.physics.localZ(this.pt.z);
    p.qx = this.q.x; p.qy = this.q.y; p.qz = this.q.z; p.qw = this.q.w;
    return p;
  }
}

const readV = { x: 0, y: 0, z: 0 };
const readQ = { x: 0, y: 0, z: 0, w: 1 };

function readPose(body: RAPIER.RigidBody, out: Pose): void {
  const t = body.translation(readV);
  const r = body.rotation(readQ);
  out.x = t.x; out.y = t.y; out.z = t.z;
  out.qx = r.x; out.qy = r.y; out.qz = r.z; out.qw = r.w;
}

/**
 * Separating-axis check along (ux, uz) for two 2D boxes `d` apart: box A (axes ea, la; half extents a, b)
 * and box B (axes fb, lb; half extents hl, hw).
 */
function separated(dx: number, dz: number, ux: number, uz: number,
  a: number, b: number, eax: number, eaz: number, lax: number, laz: number,
  hl: number, hw: number, fbx: number, fbz: number, lbx: number, lbz: number): boolean {
  const ra = a * Math.abs(eax * ux + eaz * uz) + b * Math.abs(lax * ux + laz * uz);
  const rb = hl * Math.abs(fbx * ux + fbz * uz) + hw * Math.abs(lbx * ux + lbz * uz);
  return Math.abs(dx * ux + dz * uz) > ra + rb;
}

function copyPose(from: Pose, to: Pose): void {
  to.x = from.x; to.y = from.y; to.z = from.z;
  to.qx = from.qx; to.qy = from.qy; to.qz = from.qz; to.qw = from.qw;
}
