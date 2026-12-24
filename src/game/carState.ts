// Own car state for the network, filled from the simulation snapshot (no Rapier access), plus the
// small timing helpers of a multiplayer run: the 20 Hz send schedule, the countdown label and the
// filter that keeps a previous run's late frames out of the remote car trackers. All allocation-free.
import type { CarStateRecord } from '../net/contracts';
import { CAR_FLAG } from '../net/protocol';
import { steerToWire } from '../vehicle/handling';
import type { SimSnapshot } from './snapshot';

const PEDAL_ON = 0.05;
/** A sample this far ahead of the local run time must belong to an earlier, longer run. */
const FUTURE_TOLERANCE_MS = 1000;

/**
 * CAR_FLAG bits for the current snapshot. The brake pedal means reverse when the car says so (PlayerCar.prePhysics puts
 * it in reverse gear); otherwise a pressed brake is BRAKING.
 */
export function carFlags(s: SimSnapshot): number {
  let f = 0;
  if (s.paused) f |= CAR_FLAG.PAUSED;
  if (s.ghost) f |= CAR_FLAG.GHOST;
  if (s.brake > PEDAL_ON) {
    f |= s.gear < 0 ? CAR_FLAG.REVERSING : CAR_FLAG.BRAKING;
  }
  if (s.handbrake) f |= CAR_FLAG.HANDBRAKE;
  if (s.airborne) f |= CAR_FLAG.AIRBORNE;
  return f;
}

/** The run time of the car's newest physics state (carCurr), ms: of its step, not of the picture (stepTime.ts). */
export function poseRunMs(s: SimSnapshot): number {
  return s.runTime * 1000 + s.poseShiftMs;
}

/**
 * Fill `out` with the car's newest physics state (carCurr, at poseRunMs) in world coordinates.
 * The game and the headless bots both send through this, so bots test exactly what players send.
 */
export function fillCarState(s: SimSnapshot, slot: number, out: CarStateRecord): void {
  const c = s.carCurr;
  out.playerId = slot;
  out.flags = carFlags(s);
  out.tick = s.tick & 0xffff;
  out.runMs = Math.max(0, Math.round(poseRunMs(s)));
  out.px = c.x;
  out.py = c.y;
  out.pz = c.z + s.originZ;
  out.qx = c.qx; out.qy = c.qy; out.qz = c.qz; out.qw = c.qw;
  out.vx = s.velocity.x; out.vy = s.velocity.y; out.vz = s.velocity.z;
  const w = s.angularVelocity;
  out.wx = w.x; out.wy = w.y; out.wz = w.z;
  // The front wheels as they stand (the steering help may turn them less than asked, or against a slide).
  out.steer = steerToWire(s.wheels[0].steer);
  out.throttle = s.throttle;
  out.brake = s.brake;
}

/**
 * Fixed-rate schedule on a frame clock: due() at most once per call, `hz` on average whatever the
 * frame rate (60, 30 or 144 fps), with no burst to catch up after a stall or a hidden tab.
 */
export class SendSchedule {
  private next = -Infinity;
  private readonly period: number;

  constructor(hz: number) {
    this.period = 1000 / hz;
  }

  due(nowMs: number): boolean {
    // 1 ms of slack, so frames that land a hair before the boundary (timestamp rounding) still count.
    if (nowMs < this.next - 1) return false;
    this.next = nowMs - this.next > this.period ? nowMs + this.period : this.next + this.period;
    return true;
  }

  reset(): void {
    this.next = -Infinity;
  }
}

const COUNTDOWN = ['', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
const GO = 'Go!';

/** "3", "2", "1" before run time 0, "Go!" for the first second, then "". Constant strings only. */
export function countdownLabel(runMs: number): string {
  if (Number.isNaN(runMs)) return ''; // no run clock yet
  if (runMs < 0) return COUNTDOWN[Math.min(COUNTDOWN.length - 1, Math.ceil(-runMs / 1000))];
  return runMs < 1000 ? GO : '';
}

/** Should a remote sample with run time `sampleRunMs` be used, with the local run at `localRunMs`? */
export function acceptSample(sampleRunMs: number, localRunMs: number): boolean {
  return sampleRunMs <= Math.max(0, localRunMs) + FUTURE_TOLERANCE_MS;
}
