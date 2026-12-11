// Everything that runs at the fixed 60 Hz physics rate, behind one step(input) call: steering
// smoothing, the player's car, traffic physics, road collision streaming and the floating origin.
// It does not import three.js, and the renderer reads only `snapshot` (plain numbers, see snapshot.ts),
// never the Rapier bodies. Moving it into a Web Worker would still need a message layer that posts
// the snapshot and receives input, but no change to the simulation itself.
import { hashInts } from '../core/prng';
import { smoothSteer } from '../input/steering';
import { PHYSICS_DT, PhysicsWorld } from '../physics/physics';
import { TrafficPhysics } from '../traffic/trafficPhysics';
import { PlayerCar, type DriveControls } from '../vehicle/playerCar';
import { ColliderStreamer } from '../world/colliderStreamer';
import { Road, ROAD } from '../world/road';
import { copyPose, createSnapshot, newPose, type SimSnapshot } from './snapshot';

/** Rebase the floating origin whenever the car is this far from it. */
export const REBASE_DISTANCE = 1000;
export const START_Z = 20;
export const START_LANE = 1;
/** Physics body origin height above the road at rest. */
export const BODY_ORIGIN_HEIGHT = 0.57;
const PLAYER_HALF_LENGTH = 2.2;

export interface SimInput {
  throttle: number;
  brake: number;
  /** Steering target -1..1 (positive = left). Keyboard targets are smoothed; analog input is used as is. */
  steer: number;
  handbrake: boolean;
  analog?: boolean;
}

export class Simulation {
  readonly physics = new PhysicsWorld();
  readonly road: Road;
  readonly car: PlayerCar;
  readonly traffic: TrafficPhysics;
  readonly snapshot: SimSnapshot;
  private readonly colliders: ColliderStreamer;
  /** Seconds since the run started (the clock shared traffic is evaluated on). */
  runTime = 0;
  trafficSeed: number;
  /** Floating-origin shift applied during the most recent step (0 if none). */
  lastShift = 0;
  /** Duration of the most recent physics step in ms (collision streaming excluded). */
  lastStepMs = 0;
  private runCount = 0;
  private readonly controls: DriveControls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  // Scratch objects for Rapier getters, so the 60 Hz step does not allocate.
  private readonly sp = { x: 0, y: 0, z: 0 };
  private readonly sv = { x: 0, y: 0, z: 0 };

  constructor(readonly seed: number) {
    this.road = new Road(seed);
    this.colliders = new ColliderStreamer(this.road, this.physics);
    const { pos, rot } = this.startPose();
    this.colliders.update(START_Z);
    this.car = new PlayerCar(this.physics, pos, rot);
    this.traffic = new TrafficPhysics(this.physics, this.road);
    this.trafficSeed = hashInts(seed, 0);
    this.snapshot = createSnapshot(this.traffic.removedIds);
    this.fillSnapshot();
  }

  /** Car's world z (physics z plus the floating origin). */
  worldZ(): number {
    return this.car.currPos.z + this.physics.originZ;
  }

  /**
   * Keep road collision around the car. Builds at most one chunk per call so the cost is spread
   * across frames; step() also calls it, so a caller that only steps stays covered.
   */
  maintain(): void {
    this.colliders.update(this.worldZ(), 1);
  }

  /**
   * Advance one fixed 1/60 s step. If the car has gone far from the floating origin, the origin is
   * shifted inside the step: after the wheel raycasts (which see a consistent world) and before
   * world.step() (which refreshes Rapier's query tree). Shifting between steps instead would leave the
   * next raycasts looking at stale collider positions, and the wheels would miss the road for a step.
   */
  step(input: SimInput): void {
    this.maintain();
    const t0 = performance.now();
    const c = this.controls;
    c.throttle = input.throttle;
    c.brake = input.brake;
    c.handbrake = input.handbrake;
    c.steer = input.analog ? input.steer : smoothSteer(c.steer, input.steer, PHYSICS_DT, this.car.speed);

    const p = this.car.body.translation(this.sp);
    const v = this.car.body.linvel(this.sv);
    this.traffic.preStep(this.trafficSeed, this.runTime + PHYSICS_DT, PHYSICS_DT, this.worldZ(), p, v, PLAYER_HALF_LENGTH);
    this.car.prePhysics(c, PHYSICS_DT);
    this.lastShift = 0;
    if (Math.abs(this.car.currPos.z) >= REBASE_DISTANCE) {
      const shift = Math.trunc(this.car.currPos.z / REBASE_DISTANCE) * REBASE_DISTANCE;
      this.physics.originZ += shift;
      this.car.shiftZ(-shift);
      this.traffic.shiftZ(-shift);
      this.colliders.rebase();
      this.lastShift = shift;
      this.snapshot.pendingShift += shift;
    }
    this.physics.step();
    this.car.postPhysics();
    this.traffic.postStep(this.car.chassis);
    this.runTime += PHYSICS_DT;
    this.lastStepMs = performance.now() - t0;
    this.fillSnapshot();
  }

  /** The renderer calls this once per frame to follow origin shifts; returns and clears the total. */
  takeShift(): number {
    const s = this.snapshot.pendingShift;
    this.snapshot.pendingShift = 0;
    return s;
  }

  /** Start a new run: new traffic seed, car back at the start, clock at zero. */
  restart(): void {
    this.traffic.clear();
    this.physics.originZ = 0;
    this.colliders.rebase();
    this.colliders.update(START_Z);
    const { pos, rot } = this.startPose();
    this.car.resetTo(pos, rot);
    this.controls.steer = 0;
    this.runTime = 0;
    this.runCount++;
    this.trafficSeed = hashInts(this.seed, this.runCount);
    this.snapshot.pendingShift = 0;
    this.fillSnapshot();
  }

  dispose(): void {
    this.physics.dispose();
  }

  private fillSnapshot(): void {
    const s = this.snapshot;
    const car = this.car;
    s.runTime = this.runTime;
    s.originZ = this.physics.originZ;
    const pp = car.prevPos, pr = car.prevRot, cp = car.currPos, cr = car.currRot;
    s.carPrev.x = pp.x; s.carPrev.y = pp.y; s.carPrev.z = pp.z;
    s.carPrev.qx = pr.x; s.carPrev.qy = pr.y; s.carPrev.qz = pr.z; s.carPrev.qw = pr.w;
    s.carCurr.x = cp.x; s.carCurr.y = cp.y; s.carCurr.z = cp.z;
    s.carCurr.qx = cr.x; s.carCurr.qy = cr.y; s.carCurr.qz = cr.z; s.carCurr.qw = cr.w;
    const v = car.body.linvel(this.sv);
    s.velocity.x = v.x; s.velocity.y = v.y; s.velocity.z = v.z;
    s.speed = car.speed;
    s.steer = this.controls.steer;
    const vc = car.vehicle;
    for (let i = 0; i < 4; i++) {
      const w = s.wheels[i];
      const conn = vc.wheelChassisConnectionPointCs(i);
      const len = vc.wheelSuspensionLength(i) ?? 0.3;
      if (conn) {
        w.x = conn.x; w.y = conn.y - len; w.z = conn.z;
      }
      w.spin = vc.wheelRotation(i) ?? 0;
      w.steer = vc.wheelSteering(i) ?? 0;
    }
    let n = 0;
    for (const e of this.traffic.entries.values()) {
      if (e.mode !== 'hit') continue;
      const out = s.wrecks[n] ?? (s.wrecks[n] = { id: 0, model: 0, colorIndex: 0, prev: newPose(), curr: newPose() });
      out.id = e.id;
      out.model = e.model;
      out.colorIndex = e.colorIndex;
      copyPose(e.prev, out.prev);
      copyPose(e.curr, out.curr);
      n++;
    }
    s.wreckCount = n;
  }

  private startPose(): { pos: { x: number; y: number; z: number }; rot: { x: number; y: number; z: number; w: number } } {
    const p = this.road.pointAt(START_Z, ROAD.laneOffset(START_LANE, -1));
    const t = this.road.tangent(START_Z);
    const yaw = Math.atan2(t.x, t.z);
    return {
      // Just above the resting height, so the wheel rays reach the road on the first step.
      pos: { x: p.x, y: p.y + BODY_ORIGIN_HEIGHT + 0.02, z: this.physics.localZ(p.z) },
      rot: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
    };
  }
}
