// Own car state for the network, filled from the simulation snapshot (no Rapier access), plus the
// small timing helpers of a multiplayer run: the 20 Hz send schedule, the countdown label and the
// filter that keeps a previous run's late frames out of the remote car trackers. All allocation-free.
import type { CarStateRecord } from '../net/contracts';
import { CAR_FLAG } from '../net/protocol';
import { PHYSICS_DT } from '../physics/physics';
import type { SimSnapshot } from './snapshot';

/** Below this forward speed (m/s) a pressed brake with no throttle means reverse in this car. */
const REVERSE_BELOW = 1.0;
const PEDAL_ON = 0.05;
/** A sample this far ahead of the local run time must belong to an earlier, longer run. */
const FUTURE_TOLERANCE_MS = 1000;

/** CAR_FLAG bits for the current snapshot. AIRBORNE is not set: the snapshot has no wheel contact. */
export function carFlags(s: SimSnapshot, handbrake: boolean): number {
  let f = 0;
  if (s.paused) f |= CAR_FLAG.PAUSED;
  if (s.ghost) f |= CAR_FLAG.GHOST;
  if (s.brake > PEDAL_ON) {
    if (s.speed < REVERSE_BELOW && s.throttle < PEDAL_ON) f |= CAR_FLAG.REVERSING;
    else f |= CAR_FLAG.BRAKING;
  }
  if (handbrake) f |= CAR_FLAG.HANDBRAKE;
  return f;
}

/**
 * Fill `out` with the car's newest physics state (carCurr, at snapshot run time) in world coordinates.
 * Angular velocity is derived from the rotation over the last step (carPrev -> carCurr), since the
 * snapshot does not carry it.
 */
export function fillCarState(s: SimSnapshot, handbrake: boolean, slot: number, out: CarStateRecord): void {
  const c = s.carCurr, p = s.carPrev;
  out.playerId = slot;
  out.flags = carFlags(s, handbrake);
  out.tick = s.tick & 0xffff;
  out.runMs = Math.max(0, Math.round(s.runTime * 1000));
  out.px = c.x;
  out.py = c.y;
  out.pz = c.z + s.originZ;
  out.qx = c.qx; out.qy = c.qy; out.qz = c.qz; out.qw = c.qw;
  out.vx = s.velocity.x; out.vy = s.velocity.y; out.vz = s.velocity.z;
  // World-frame delta rotation d = curr * conj(prev); angular velocity = axis * angle / dt.
  const dw = c.qw * p.qw + c.qx * p.qx + c.qy * p.qy + c.qz * p.qz;
  let dx = -c.qw * p.qx + c.qx * p.qw - c.qy * p.qz + c.qz * p.qy;
  let dy = -c.qw * p.qy + c.qx * p.qz + c.qy * p.qw - c.qz * p.qx;
  let dz = -c.qw * p.qz - c.qx * p.qy + c.qy * p.qx + c.qz * p.qw;
  if (dw < 0) { dx = -dx; dy = -dy; dz = -dz; } // short way round
  const sinHalf = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const scale = sinHalf > 1e-9 ? (2 * Math.atan2(sinHalf, Math.abs(dw))) / sinHalf / PHYSICS_DT : 2 / PHYSICS_DT;
  out.wx = dx * scale; out.wy = dy * scale; out.wz = dz * scale;
  out.steer = s.steer;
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
