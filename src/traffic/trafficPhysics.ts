// Physics for traffic near the player ("bubble"). Cars are kinematic bodies moved along their lanes
// (cheap: no contacts with the road or each other). A car the player is about to hit is promoted to a
// dynamic body with real mass first, so the crash behaves like hitting a car, not a wall. Once hit it
// leaves the shared schedule ("detached") and physics takes over; it despawns after resting or when far behind.
import { GROUP, groups, RAPIER, type PhysicsWorld } from '../physics/physics';
import type { Road } from '../world/road';
import { carsInRange, MODELS, OUR_LANE_INDEXES, type TrafficCar } from './conveyor';
import { shouldDemote, shouldPromote } from './promotion';

const BUBBLE_BEHIND = 60;
const BUBBLE_AHEAD = 120;
const MAX_BODIES = 40;
const RIDE_HEIGHT = 0.08; // gap between box bottom and road while kinematic
const DESPAWN_REST_SECONDS = 6;
const DESPAWN_BEHIND = 150;
const DRIVE_GAIN = 3;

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
  prev: Pose;
  curr: Pose;
}

const KINEMATIC_FILTER = GROUP.CAR | GROUP.RAGDOLL;
const DYNAMIC_FILTER = GROUP.WORLD | GROUP.CAR | GROUP.TRAFFIC | GROUP.RAGDOLL;

const newPose = (): Pose => ({ x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });

export class TrafficPhysics {
  readonly entries = new Map<number, TrafficEntry>();
  private readonly byCollider = new Map<number, TrafficEntry>();
  private readonly pool: RAPIER.RigidBody[] = [];
  private readonly cars: TrafficCar[] = [];
  private readonly pt = { x: 0, y: 0, z: 0 };
  private readonly tan = { x: 0, z: 0 };
  // Reused every step so the 60 Hz loop does not allocate.
  private readonly target: Pose = newPose();
  private readonly scratch: TrafficEntry[] = [];
  /** Promotions and hits since creation (for stats and tests). */
  promotions = 0;
  hits = 0;

  constructor(private readonly physics: PhysicsWorld, private readonly road: Road) {}

  /** Whether a scheduled car has left the schedule (it was hit) and must be drawn from physics instead. */
  isDetached(id: number): boolean {
    return this.entries.get(id)?.mode === 'hit';
  }

  /**
   * Prepare the step that ends at time tNext: move kinematic cars, promote/demote, drive promoted cars,
   * despawn wrecks. playerZ is world z; player position/velocity are in physics coordinates.
   */
  preStep(seed: number, tNext: number, dt: number, playerWorldZ: number,
    playerPos: { x: number; y: number; z: number }, playerVel: { x: number; y: number; z: number }, playerHalfLength: number): void {
    for (const e of this.entries.values()) e.seen = false;
    const n = carsInRange(seed, tNext, playerWorldZ - BUBBLE_BEHIND, playerWorldZ + BUBBLE_AHEAD, this.cars, OUR_LANE_INDEXES);

    for (let i = 0; i < n; i++) {
      const car = this.cars[i];
      let e = this.entries.get(car.id);
      if (e?.mode === 'hit') continue;
      if (!e) {
        if (this.activeCount() >= MAX_BODIES) continue;
        e = this.spawn(car);
      }
      e.seen = true;
      const target = this.poseFor(car);
      if (e.mode === 'kinematic') {
        e.body.setNextKinematicTranslation({ x: target.x, y: target.y, z: target.z });
        e.body.setNextKinematicRotation({ x: target.qx, y: target.qy, z: target.qz, w: target.qw });
        const ext = MODELS[e.model].length / 2 + playerHalfLength;
        const vx = this.tan.x * car.velocity, vz = this.tan.z * car.velocity;
        if (shouldPromote(target.x - playerPos.x, target.z - playerPos.z, vx - playerVel.x, vz - playerVel.z, ext)) {
          this.promote(e, vx, vz);
        }
      } else if (e.mode === 'promoted') {
        // Keep driving along the lane with a velocity controller until something hits it.
        const t = e.body.translation();
        const vx = this.tan.x * car.velocity + DRIVE_GAIN * (target.x - t.x);
        const vz = this.tan.z * car.velocity + DRIVE_GAIN * (target.z - t.z);
        const lv = e.body.linvel();
        e.body.setLinvel({ x: vx, y: lv.y, z: vz }, true);
        e.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        const ext = MODELS[e.model].length / 2 + playerHalfLength;
        if (shouldDemote(t.x - playerPos.x, t.z - playerPos.z, vx - playerVel.x, vz - playerVel.z, ext)) {
          this.demote(e, target);
        }
      }
    }

    // Copy into a reused array: releasing entries while iterating the Map would skip some.
    this.scratch.length = 0;
    for (const e of this.entries.values()) this.scratch.push(e);
    for (const e of this.scratch) {
      if (e.mode === 'hit') {
        const t = e.body.translation();
        const lv = e.body.linvel();
        e.restSeconds = Math.hypot(lv.x, lv.y, lv.z) < 0.3 ? e.restSeconds + dt : 0;
        const behind = playerWorldZ - (t.z + this.physics.originZ) > DESPAWN_BEHIND;
        if (e.restSeconds > DESPAWN_REST_SECONDS || behind) this.release(e);
      } else if (!e.seen) {
        this.release(e);
      }
    }
  }

  /** After the physics step: record poses for interpolation and react to contact-force events. */
  postStep(playerChassis: RAPIER.Collider): void {
    for (const e of this.entries.values()) {
      copyPose(e.curr, e.prev);
      readPose(e.body, e.curr);
    }
    this.physics.events.drainContactForceEvents((ev) => {
      const a = ev.collider1(), b = ev.collider2();
      const other = a === playerChassis.handle ? b : b === playerChassis.handle ? a : -1;
      if (other < 0) return;
      const e = this.byCollider.get(other);
      if (e && e.mode !== 'hit') {
        if (e.mode === 'kinematic') this.promote(e, 0, 0);
        e.mode = 'hit';
        e.restSeconds = 0;
        this.hits++;
      }
    });
  }

  /** Floating-origin shift: teleport every body along z. */
  shiftZ(dz: number): void {
    for (const e of this.entries.values()) {
      const t = e.body.translation();
      e.body.setTranslation({ x: t.x, y: t.y, z: t.z + dz }, true);
      if (e.mode === 'kinematic') e.body.setNextKinematicTranslation({ x: t.x, y: t.y, z: t.z + dz });
      e.prev.z += dz;
      e.curr.z += dz;
    }
  }

  clear(): void {
    this.scratch.length = 0;
    for (const e of this.entries.values()) this.scratch.push(e);
    for (const e of this.scratch) this.release(e);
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
        .setCollisionGroups(groups(GROUP.TRAFFIC, KINEMATIC_FILTER)),
      body,
    );
    const e: TrafficEntry = {
      id: car.id, model: car.model, colorIndex: car.colorIndex, laneIndex: car.laneIndex, body, collider,
      mode: 'kinematic', seen: true, restSeconds: 0, prev: newPose(), curr: newPose(),
    };
    readPose(body, e.curr);
    copyPose(e.curr, e.prev);
    this.entries.set(car.id, e);
    this.byCollider.set(collider.handle, e);
    return e;
  }

  private promote(e: TrafficEntry, vx: number, vz: number): void {
    e.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    e.collider.setCollisionGroups(groups(GROUP.TRAFFIC, DYNAMIC_FILTER));
    e.body.setLinvel({ x: vx, y: 0, z: vz }, true);
    e.mode = 'promoted';
    this.promotions++;
  }

  private demote(e: TrafficEntry, target: Pose): void {
    e.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    e.collider.setCollisionGroups(groups(GROUP.TRAFFIC, KINEMATIC_FILTER));
    e.body.setTranslation({ x: target.x, y: target.y, z: target.z }, true);
    e.body.setRotation({ x: target.qx, y: target.qy, z: target.qz, w: target.qw }, true);
    e.mode = 'kinematic';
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
   * Physics pose of a scheduled car: on the road, yawed along the lane, box resting just above the
   * surface. Writes into a shared object (valid until the next call) and leaves the lane direction in this.tan.
   */
  private poseFor(car: TrafficCar): Pose {
    const m = MODELS[car.model];
    this.road.pointAt(car.z, car.offset, this.pt);
    this.road.tangent(car.z, this.tan);
    const yaw = Math.atan2(this.tan.x, this.tan.z) + (car.velocity < 0 ? Math.PI : 0);
    const p = this.target;
    p.x = this.pt.x;
    p.y = this.pt.y + m.height / 2 + RIDE_HEIGHT;
    p.z = this.physics.localZ(this.pt.z);
    p.qx = 0; p.qy = Math.sin(yaw / 2); p.qz = 0; p.qw = Math.cos(yaw / 2);
    return p;
  }
}

function readPose(body: RAPIER.RigidBody, out: Pose): void {
  const t = body.translation();
  const r = body.rotation();
  out.x = t.x; out.y = t.y; out.z = t.z;
  out.qx = r.x; out.qy = r.y; out.qz = r.z; out.qw = r.w;
}

function copyPose(from: Pose, to: Pose): void {
  to.x = from.x; to.y = from.y; to.z = from.z;
  to.qx = from.qx; to.qy = from.qy; to.qz = from.qz; to.qw = from.qw;
}
