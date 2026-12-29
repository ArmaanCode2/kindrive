// What the renderer is allowed to know about the simulation: plain numbers, filled after every
// physics step. Nothing here references Rapier objects, so the simulation could run in a Web Worker
// and post this (as typed arrays) instead of sharing live bodies.
import type { BodyMotion, BodyState, CrashReport } from '../net/protocol';
import { AVATAR_PARTS } from './body';

export interface Pose { x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number }

export interface WheelState {
  /** Wheel centre in car-local coordinates (suspension travel included). */
  x: number;
  y: number;
  z: number;
  /** Spin angle around the axle and steering angle, radians. */
  spin: number;
  steer: number;
  /** How much the tyre slides over the road, 0..1 (marks and smoke). */
  slide: number;
  /** How hard it works short of sliding, 0..1 (own car only): what one hears in a fast bend. */
  scrub?: number;
}

export interface WreckState { id: number; model: number; colorIndex: number; prev: Pose; curr: Pose }

/** Most ragdolls alive at once (the pool size; the Low tier caps it lower with setRagdollCap). */
export const MAX_RAGDOLLS = 8;

/**
 * An ejected occupant (P4). One pose per AVATAR_PARTS entry, same order, in physics coordinates like the
 * car's (world minus the floating origin), for the step just simulated (`parts`) and the one before
 * (`prev`): interpolate prev -> parts with the frame's alpha, like carPrev -> carCurr.
 * Part frame: the origin is the centre of the part's box (midpoint of its joints a and b); local +Z runs
 * from a to b, +X is the seat's X made perpendicular to that, +Y = Z x X (the basis avatar.ts's partBox
 * uses). The box is w (X) x h (Y) x (|b - a| + 2 pad) (Z).
 */
export interface RagdollState {
  /** Unique per ejection (never reused, so a recycled ragdoll gets a new id). */
  id: number;
  /** Seat 0..3 the occupant was ejected from. */
  seat: number;
  parts: Pose[];
  prev: Pose[];
}

/** A traffic car this client's car hit on the step (P4 claims): its schedule id and state after the hit (world coordinates). */
export interface HitState { id: number; state: BodyState }

export type CrashState = CrashReport & {
  /** Run time of the crash, integer milliseconds (send it with the crash; ejectSeed uses it). */
  runMs: number;
  /** How the car moves on right after the impact. */
  after: BodyMotion;
};

export interface SimSnapshot {
  runTime: number;
  /** What to add to the run time to get the time of the car's pose, ms (stepTime.ts; 0 in solo, where nobody asks). */
  poseShiftMs: number;
  originZ: number;
  /** Floating-origin shifts applied since the renderer last called takeShift(). */
  pendingShift: number;
  carPrev: Pose;
  carCurr: Pose;
  velocity: { x: number; y: number; z: number };
  /** World-frame angular velocity of the car body, rad/s. */
  angularVelocity: { x: number; y: number; z: number };
  speed: number;
  /** What the driver steers, smoothed (-1..1, positive = left). Where the front wheels stand: wheels[0].steer. */
  steer: number;
  /** Multiplayer: tab hidden or connection lost; the car brakes to a stop. */
  paused: boolean;
  /** No collisions with traffic (paused, or shortly after resuming). */
  ghost: boolean;
  /** Countdown before a run: clock held, car held. */
  frozen: boolean;
  /** Physics step counter (wraps at 2^16 in car-state frames). */
  tick: number;
  /** Throttle and brake actually applied this step (0..1), for car-state frames and brake lights. */
  throttle: number;
  brake: number;
  /** Gear (-1 reverse, 1..) and engine revs of the own car (P6), and the revs where the red starts. */
  gear: number;
  rpm: number;
  redline: number;
  /** ABS and traction control for the display: switched on (1, 2), at work in this step (4, 8). */
  helps: number;
  /** Handbrake actually applied this step (input, or the hold-still handbrake while paused). */
  handbrake: boolean;
  /** No wheel touching the ground. */
  airborne: boolean;
  wheels: WheelState[];
  wrecks: WreckState[];
  wreckCount: number;
  /**
   * Traffic cars on their way that have a body which gives way (promoted): whoever leans on one pushes it off its place in the schedule,
   * so they are drawn where their body is. Entries 0..drivenCount-1.
   */
  driven: WreckState[];
  drivenCount: number;
  /** Ids of traffic cars removed from the shared schedule this run (hit, or claimed by someone else). */
  removedIds: ReadonlySet<number>;
  /**
   * P4: set on the step the own car crashed hard and kept until the next run (restartRun): the car's
   * state just before the impact (world coordinates) and the unit direction from the car toward what it
   * hit. The car is a wreck from then on. Same object every time (copy it to keep it).
   */
  crash: CrashState | null;
  /** P4: horizontal speed change (m/s) of a hard hit on this step (4..9 m/s, at most one per 0.5 s), else 0. */
  hardHit: number;
  /** P4: active ragdolls, entries 0..ragdollCount-1 (the array is preallocated; ignore the rest). */
  ragdolls: RagdollState[];
  ragdollCount: number;
  /** P4: traffic cars this car hit on this step, entries 0..newHitCount-1 (claim them in multiplayer). */
  newHits: HitState[];
  newHitCount: number;
  /** Traffic cars it touched on this step, brushes as well as hits: their ids, entries 0..touchCount-1. */
  touches: Float64Array;
  touchCount: number;
}

export const newPose = (): Pose => ({ x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });

export const newBodyState = (): BodyState => ({
  px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
});

function newRagdollState(): RagdollState {
  return { id: -1, seat: 0, parts: AVATAR_PARTS.map(newPose), prev: AVATAR_PARTS.map(newPose) };
}

export function createSnapshot(removedIds: ReadonlySet<number>): SimSnapshot {
  return {
    runTime: 0, poseShiftMs: 0, originZ: 0, pendingShift: 0, carPrev: newPose(), carCurr: newPose(),
    velocity: { x: 0, y: 0, z: 0 }, angularVelocity: { x: 0, y: 0, z: 0 }, speed: 0, steer: 0, paused: false, ghost: false, frozen: false,
    tick: 0, throttle: 0, brake: 0, gear: 1, rpm: 0, redline: 6500, helps: 0, handbrake: false, airborne: false,
    wheels: [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, spin: 0, steer: 0, slide: 0, scrub: 0 })),
    wrecks: [], wreckCount: 0, driven: [], drivenCount: 0, removedIds,
    crash: null, hardHit: 0,
    ragdolls: Array.from({ length: MAX_RAGDOLLS }, newRagdollState), ragdollCount: 0,
    newHits: Array.from({ length: 4 }, () => ({ id: 0, state: newBodyState() })), newHitCount: 0, touches: new Float64Array(8), touchCount: 0,
  };
}

export function copyPose(from: Pose, to: Pose): void {
  to.x = from.x; to.y = from.y; to.z = from.z;
  to.qx = from.qx; to.qy = from.qy; to.qz = from.qz; to.qw = from.qw;
}
