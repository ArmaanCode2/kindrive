// What the renderer is allowed to know about the simulation: plain numbers, filled after every
// physics step. Nothing here references Rapier objects, so the simulation could run in a Web Worker
// and post this (as typed arrays) instead of sharing live bodies.

export interface Pose { x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number }

export interface WheelState {
  /** Wheel centre in car-local coordinates (suspension travel included). */
  x: number;
  y: number;
  z: number;
  /** Spin angle around the axle and steering angle, radians. */
  spin: number;
  steer: number;
}

export interface WreckState { id: number; model: number; colorIndex: number; prev: Pose; curr: Pose }

export interface SimSnapshot {
  runTime: number;
  originZ: number;
  /** Floating-origin shifts applied since the renderer last called takeShift(). */
  pendingShift: number;
  carPrev: Pose;
  carCurr: Pose;
  velocity: { x: number; y: number; z: number };
  /** World-frame angular velocity of the car body, rad/s. */
  angularVelocity: { x: number; y: number; z: number };
  speed: number;
  /** Smoothed steering (-1..1, positive = left), for the cockpit wheel. */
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
  /** Handbrake actually applied this step (input, or the hold-still handbrake while paused). */
  handbrake: boolean;
  /** No wheel touching the ground. */
  airborne: boolean;
  wheels: WheelState[];
  wrecks: WreckState[];
  wreckCount: number;
  /** Ids of traffic cars removed from the shared schedule this run (hit). */
  removedIds: ReadonlySet<number>;
}

export const newPose = (): Pose => ({ x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });

export function createSnapshot(removedIds: ReadonlySet<number>): SimSnapshot {
  return {
    runTime: 0, originZ: 0, pendingShift: 0, carPrev: newPose(), carCurr: newPose(),
    velocity: { x: 0, y: 0, z: 0 }, angularVelocity: { x: 0, y: 0, z: 0 }, speed: 0, steer: 0, paused: false, ghost: false, frozen: false,
    tick: 0, throttle: 0, brake: 0, handbrake: false, airborne: false,
    wheels: [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, spin: 0, steer: 0 })),
    wrecks: [], wreckCount: 0, removedIds,
  };
}

export function copyPose(from: Pose, to: Pose): void {
  to.x = from.x; to.y = from.y; to.z = from.z;
  to.qx = from.qx; to.qy = from.qy; to.qz = from.qz; to.qw = from.qw;
}
