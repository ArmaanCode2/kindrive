// Everything that runs at the fixed 60 Hz physics rate, behind one step() call: the player's car,
// traffic physics, road collision streaming and the floating origin. It does not import three.js,
// so it can move into a Web Worker unchanged if P1 measurements ever show the main thread is too busy.
import { hashInts } from '../core/prng';
import { PHYSICS_DT, PhysicsWorld } from '../physics/physics';
import { TrafficPhysics } from '../traffic/trafficPhysics';
import { PlayerCar, type DriveControls } from '../vehicle/playerCar';
import { ColliderStreamer } from '../world/colliderStreamer';
import { Road, ROAD } from '../world/road';

/** Rebase the floating origin whenever the car is this far from it. */
export const REBASE_DISTANCE = 1000;
export const START_Z = 20;
export const START_LANE = 1;
/** Physics body origin height above the road at rest. */
export const BODY_ORIGIN_HEIGHT = 0.57;
const PLAYER_HALF_LENGTH = 2.2;

export class Simulation {
  readonly physics = new PhysicsWorld();
  readonly road: Road;
  readonly car: PlayerCar;
  readonly traffic: TrafficPhysics;
  private readonly colliders: ColliderStreamer;
  /** Seconds since the run started (the clock shared traffic is evaluated on). */
  runTime = 0;
  trafficSeed: number;
  private runCount = 0;
  /** Duration of the most recent step() in ms. */
  lastStepMs = 0;

  constructor(readonly seed: number) {
    this.road = new Road(seed);
    this.colliders = new ColliderStreamer(this.road, this.physics);
    const { pos, rot } = this.startPose();
    this.colliders.update(START_Z);
    this.car = new PlayerCar(this.physics, pos, rot);
    this.traffic = new TrafficPhysics(this.physics, this.road);
    this.trafficSeed = hashInts(seed, 0);
  }

  /** Car's world z (physics z plus the floating origin). */
  worldZ(): number {
    return this.car.currPos.z + this.physics.originZ;
  }

  /**
   * Advance one fixed 1/60 s step. If the car has gone far from the floating origin, the origin is
   * shifted inside the step: after the wheel raycasts (which see a consistent world) and before
   * world.step() (which refreshes Rapier's query tree). Shifting between steps instead would leave the
   * next raycasts looking at stale collider positions, and the wheels would miss the road for a step.
   * The shift applied is in `lastShift` (0 if none), so the renderer can follow it.
   */
  step(controls: DriveControls): void {
    const t0 = performance.now();
    this.colliders.update(this.worldZ());
    const p = this.car.body.translation();
    this.traffic.preStep(this.trafficSeed, this.runTime + PHYSICS_DT, PHYSICS_DT, this.worldZ(), p, this.car.body.linvel(), PLAYER_HALF_LENGTH);
    this.car.prePhysics(controls, PHYSICS_DT);
    this.lastShift = 0;
    if (Math.abs(this.car.currPos.z) >= REBASE_DISTANCE) {
      const shift = Math.trunc(this.car.currPos.z / REBASE_DISTANCE) * REBASE_DISTANCE;
      this.physics.originZ += shift;
      this.car.shiftZ(-shift);
      this.traffic.shiftZ(-shift);
      this.colliders.rebase();
      this.lastShift = shift;
    }
    this.physics.step();
    this.car.postPhysics();
    this.traffic.postStep(this.car.chassis);
    this.runTime += PHYSICS_DT;
    this.lastStepMs = performance.now() - t0;
  }

  /** Floating-origin shift applied during the most recent step (0 if none). */
  lastShift = 0;

  /** Start a new run: new traffic seed, car back at the start, clock at zero. */
  restart(): void {
    this.traffic.clear();
    this.physics.originZ = 0;
    this.colliders.rebase();
    this.colliders.update(START_Z);
    const { pos, rot } = this.startPose();
    this.car.resetTo(pos, rot);
    this.runTime = 0;
    this.runCount++;
    this.trafficSeed = hashInts(this.seed, this.runCount);
  }

  dispose(): void {
    this.physics.dispose();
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
