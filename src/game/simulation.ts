// Everything that runs at the fixed 60 Hz physics rate, behind one step(input) call: steering
// smoothing, the player's car, traffic physics, road collision streaming and the floating origin.
// It does not import three.js, and the renderer reads only `snapshot` (plain numbers, see snapshot.ts),
// never the Rapier bodies. Moving it into a Web Worker would still need a message layer that posts
// the snapshot and receives input, but no change to the simulation itself.
//
// Multiplayer hooks: restartRun(seed, slot) starts a shared run; setClockFrozen holds the clock during
// the countdown; syncRunTime keeps run time on the shared server clock (so every player's traffic
// matches); setPaused brakes the car and makes it a ghost while the tab is hidden or offline.
import { hashInts } from '../core/prng';
import { smoothSteer } from '../input/steering';
import { RESUME_GHOST_MS, RUN_START_Z, spawnSlot } from '../net/protocol';
import { PHYSICS_DT, PhysicsWorld } from '../physics/physics';
import { TrafficPhysics } from '../traffic/trafficPhysics';
import { PlayerCar, type DriveControls } from '../vehicle/playerCar';
import { ColliderStreamer } from '../world/colliderStreamer';
import { Road, ROAD } from '../world/road';
import { copyPose, createSnapshot, newPose, type SimSnapshot } from './snapshot';

/** Rebase the floating origin whenever the car is this far from it. */
export const REBASE_DISTANCE = 1000;
export const START_Z = RUN_START_Z;
export const START_LANE = 1;
/** Physics body origin height above the road at rest. */
export const BODY_ORIGIN_HEIGHT = 0.57;
const PLAYER_HALF_LENGTH = 2.2;
/**
 * Physics steps the game may run in one frame to catch up. 5 keeps the run clock on the shared clock
 * down to 12 fps (a 30 fps laptop halved by Energy Saver is 15 fps); a step costs about 0.2-0.4 ms.
 */
export const MAX_STEPS_PER_FRAME = 5;
/** Run-clock drift larger than this is snapped; smaller drift is slewed. */
const CLOCK_SNAP_SECONDS = 0.25;
/** Smallest slew allowed per syncRunTime call (about 0.12 s per second at 60 calls a second). */
const CLOCK_SLEW_SECONDS = 0.002;
/**
 * Slew per call as a share of the run time stepped since the previous call: traffic then runs at most
 * 10% fast or slow while the clock catches up, whatever the frame rate.
 */
const CLOCK_SLEW_SHARE = 0.1;
/** A ghost only turns solid again once no traffic body is this close (metres). */
const GHOST_CLEARANCE = 6;
/** Physics steps a resumed car stays a ghost (RESUME_GHOST_MS). Counted in steps, so clock snaps can't shorten it. */
const RESUME_GHOST_STEPS = Math.round(RESUME_GHOST_MS / 1000 / PHYSICS_DT);
/** Braking applied on resume for paused time that was never simulated (hidden tab: no steps run). */
const MISSED_PAUSE_DECEL = 8;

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
  private tick = 0;
  /** Clock snaps (drift over CLOCK_SNAP_SECONDS) since the simulation was created. */
  clockSnaps = 0;
  private clockFrozen = false;
  private paused = false;
  private ghost = false;
  /** Physics steps the car stays a ghost after resuming. */
  private ghostSteps = 0;
  /** Physics steps run since the car was paused (paused time that was actually simulated). */
  private pausedSteps = 0;
  /** Run time right after the previous syncRunTime call (NaN: none since the run started). */
  private lastSyncRunTime = Number.NaN;
  private readonly controls: DriveControls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  // Scratch objects for Rapier getters, so the 60 Hz step does not allocate.
  private readonly sp = { x: 0, y: 0, z: 0 };
  private readonly sv = { x: 0, y: 0, z: 0 };

  constructor(readonly seed: number) {
    this.road = new Road(seed);
    this.colliders = new ColliderStreamer(this.road, this.physics);
    const { pos, rot } = this.startPose(0);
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

  /** Countdown: while frozen, steps do not advance the run clock and the car is held. */
  setClockFrozen(frozen: boolean): void {
    this.clockFrozen = frozen;
    this.snapshot.frozen = frozen;
  }

  /**
   * Keep the run clock on the shared session clock (seconds since the run's t0). Drift under
   * CLOCK_SNAP_SECONDS is slewed each call by up to CLOCK_SLEW_SHARE of the run time stepped since
   * the previous call (at least CLOCK_SLEW_SECONDS); larger drift snaps, and scheduled traffic bodies
   * are re-created at their new poses (moving kinematic bodies across a jump would fling them).
   * Ignored while the clock is frozen.
   */
  syncRunTime(targetSeconds: number): void {
    if (this.clockFrozen || !Number.isFinite(targetSeconds)) return;
    const diff = targetSeconds - this.runTime;
    if (Math.abs(diff) > CLOCK_SNAP_SECONDS) {
      this.runTime = targetSeconds;
      this.traffic.resetBubble();
      this.clockSnaps++;
    } else {
      const stepped = this.runTime - this.lastSyncRunTime; // NaN on the first call of a run
      const limit = stepped > 0 ? Math.max(CLOCK_SLEW_SECONDS, Math.min(CLOCK_SNAP_SECONDS, stepped) * CLOCK_SLEW_SHARE) : CLOCK_SLEW_SECONDS;
      this.runTime += Math.max(-limit, Math.min(limit, diff));
    }
    this.lastSyncRunTime = this.runTime;
    // Car state is stamped from the snapshot: it must not keep the pre-sync time until the next step.
    this.snapshot.runTime = this.runTime;
  }

  /**
   * Paused (tab hidden or connection lost): the car brakes to a stop whatever the input and is a ghost
   * to traffic. After resuming it stays a ghost for RESUME_GHOST_MS of physics steps, and until no
   * traffic is near.
   *
   * `pausedForSeconds` (on resume): how long the pause lasted in real time. A hidden tab runs no steps,
   * so the braking it missed is applied now: the speed drops by MISSED_PAUSE_DECEL x the paused time
   * that was not simulated (to zero after a long hide), angular velocity in proportion. Without it
   * (bots, which keep stepping) nothing extra is braked.
   */
  setPaused(paused: boolean, pausedForSeconds = 0): void {
    if (paused === this.paused) return;
    this.paused = paused;
    if (paused) {
      this.pausedSteps = 0;
    } else {
      this.ghostSteps = RESUME_GHOST_STEPS;
      const missed = pausedForSeconds - this.pausedSteps * PHYSICS_DT;
      if (missed > 0) this.brakeInstantly(MISSED_PAUSE_DECEL * missed);
    }
    this.updateGhost();
    this.snapshot.paused = paused;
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
    if (this.clockFrozen || this.paused) {
      // Held: brake while moving; below 1 m/s use the handbrake instead, because pressing brake that
      // slowly means reverse in this car. The car's own hold-still brake does the rest.
      c.throttle = 0;
      const moving = this.car.speed > 1;
      c.brake = moving ? 1 : 0;
      c.handbrake = !moving;
      c.steer = smoothSteer(c.steer, 0, PHYSICS_DT, this.car.speed);
    } else {
      c.throttle = input.throttle;
      c.brake = input.brake;
      c.handbrake = input.handbrake;
      c.steer = input.analog ? input.steer : smoothSteer(c.steer, input.steer, PHYSICS_DT, this.car.speed);
    }
    const tNext = this.clockFrozen ? this.runTime : this.runTime + PHYSICS_DT;

    const p = this.car.body.translation(this.sp);
    const v = this.car.body.linvel(this.sv);
    this.traffic.preStep(this.trafficSeed, tNext, PHYSICS_DT, this.worldZ(), p, v, PLAYER_HALF_LENGTH, !this.ghost);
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
    this.runTime = tNext;
    this.tick = (this.tick + 1) & 0xffff;
    if (this.paused) this.pausedSteps++;
    else if (this.ghostSteps > 0) this.ghostSteps--;
    this.updateGhost();
    this.lastStepMs = performance.now() - t0;
    this.fillSnapshot();
  }

  /** The renderer calls this once per frame to follow origin shifts; returns and clears the total. */
  takeShift(): number {
    const s = this.snapshot.pendingShift;
    this.snapshot.pendingShift = 0;
    return s;
  }

  /** Solo: start a new run with a fresh traffic seed, from the first spawn slot. */
  restart(): void {
    this.runCount++;
    this.restartRun(hashInts(this.seed, this.runCount), 0);
  }

  /**
   * Put the car at a world pose with a velocity, keeping the run clock and traffic seed: used when a
   * driver rejoins mid-run and the room sends back their last car state. Moves the floating origin to
   * the car, shifts every traffic body with it, and lets scheduled traffic be re-created around the new
   * position. The renderer must rebuild its view afterwards (Game's afterRestart).
   */
  restoreCar(s: {
    px: number; py: number; pz: number; qx: number; qy: number; qz: number; qw: number;
    vx: number; vy: number; vz: number; wx: number; wy: number; wz: number;
  }): void {
    if (![s.px, s.py, s.pz, s.qx, s.qy, s.qz, s.qw].every(Number.isFinite)) return;
    const origin = Math.trunc(s.pz / REBASE_DISTANCE) * REBASE_DISTANCE;
    const delta = origin - this.physics.originZ;
    if (delta !== 0) this.traffic.shiftZ(-delta);
    this.traffic.resetBubble();
    this.physics.originZ = origin;
    this.colliders.rebase();
    this.colliders.update(s.pz);
    const n = Math.hypot(s.qx, s.qy, s.qz, s.qw) || 1;
    this.car.resetTo({ x: s.px, y: s.py, z: s.pz - origin }, { x: s.qx / n, y: s.qy / n, z: s.qz / n, w: s.qw / n });
    const fin = (v: number) => (Number.isFinite(v) ? v : 0);
    this.car.body.setLinvel({ x: fin(s.vx), y: fin(s.vy), z: fin(s.vz) }, true);
    this.car.body.setAngvel({ x: fin(s.wx), y: fin(s.wy), z: fin(s.wz) }, true);
    this.snapshot.pendingShift = 0;
    this.fillSnapshot();
  }

  /** Start a run with a given traffic seed from spawn slot 0..7 (multiplayer: from the server's run). */
  restartRun(trafficSeed: number, slot: number): void {
    this.traffic.clear();
    this.physics.originZ = 0;
    this.colliders.rebase();
    this.colliders.update(START_Z);
    const { pos, rot } = this.startPose(slot);
    this.car.resetTo(pos, rot);
    this.controls.steer = 0;
    this.runTime = 0;
    this.lastSyncRunTime = Number.NaN;
    this.trafficSeed = trafficSeed >>> 0;
    this.paused = false;
    this.ghostSteps = 0;
    this.pausedSteps = 0;
    this.updateGhost();
    this.snapshot.paused = false;
    this.snapshot.pendingShift = 0;
    this.fillSnapshot();
  }

  dispose(): void {
    this.physics.dispose();
  }

  /** Take `dv` m/s off the car's speed at once (linear and angular velocity scaled alike). */
  private brakeInstantly(dv: number): void {
    const body = this.car.body;
    const v = body.linvel(this.sv);
    const speed = Math.hypot(v.x, v.y, v.z);
    const k = speed > dv ? (speed - dv) / speed : 0;
    v.x *= k; v.y *= k; v.z *= k;
    body.setLinvel(v, true);
    const w = body.angvel(this.sv);
    w.x *= k; w.y *= k; w.z *= k;
    body.setAngvel(w, true);
    this.car.speed *= k;
    this.fillSnapshot();
  }

  private updateGhost(): void {
    let ghost = this.paused || this.ghostSteps > 0;
    if (!ghost && this.ghost) {
      // Turning solid inside a traffic car would fling both apart: wait until the way is clear.
      const t = this.car.currPos;
      ghost = this.traffic.anyNear(t.x, t.z, GHOST_CLEARANCE);
    }
    if (ghost !== this.ghost) {
      this.ghost = ghost;
      this.car.setGhost(ghost);
    }
    this.snapshot.ghost = ghost;
  }

  private fillSnapshot(): void {
    const s = this.snapshot;
    const car = this.car;
    s.runTime = this.runTime;
    s.originZ = this.physics.originZ;
    s.tick = this.tick;
    s.throttle = this.controls.throttle;
    s.brake = this.controls.brake;
    s.handbrake = this.controls.handbrake;
    s.airborne = car.airborneSeconds > 0;
    const pp = car.prevPos, pr = car.prevRot, cp = car.currPos, cr = car.currRot;
    s.carPrev.x = pp.x; s.carPrev.y = pp.y; s.carPrev.z = pp.z;
    s.carPrev.qx = pr.x; s.carPrev.qy = pr.y; s.carPrev.qz = pr.z; s.carPrev.qw = pr.w;
    s.carCurr.x = cp.x; s.carCurr.y = cp.y; s.carCurr.z = cp.z;
    s.carCurr.qx = cr.x; s.carCurr.qy = cr.y; s.carCurr.qz = cr.z; s.carCurr.qw = cr.w;
    const v = car.body.linvel(this.sv);
    s.velocity.x = v.x; s.velocity.y = v.y; s.velocity.z = v.z;
    const w = car.body.angvel(this.sv);
    s.angularVelocity.x = w.x; s.angularVelocity.y = w.y; s.angularVelocity.z = w.z;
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

  private startPose(slot: number): { pos: { x: number; y: number; z: number }; rot: { x: number; y: number; z: number; w: number } } {
    const { lane, zOffset } = slot === 0 ? { lane: START_LANE, zOffset: 0 } : spawnSlot(slot);
    const z = START_Z + zOffset;
    const p = this.road.pointAt(z, ROAD.laneOffset(lane, -1));
    const t = this.road.tangent(z);
    const yaw = Math.atan2(t.x, t.z);
    return {
      // Just above the resting height, so the wheel rays reach the road on the first step.
      pos: { x: p.x, y: p.y + BODY_ORIGIN_HEIGHT + 0.02, z: this.physics.localZ(p.z) },
      rot: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
    };
  }
}
