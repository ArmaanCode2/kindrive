// Remote car tracking for drivers: draw every other player's car at the present run time.
//
// - Extrapolate the newest sample with its linear and angular velocity: at full speed for the first
//   250 ms of its age, then gliding (both velocities decaying with a 400 ms time constant), so a car
//   whose samples stop coasts to a halt over about a second instead of stopping dead. Past 250 ms the
//   pose is reported stale ("connection lost", drawn faded). A PAUSED sample (the sender is braking
//   to a stop) glides from age 0.
// - When a new sample replaces the one being drawn, the jump between the old and the new prediction
//   becomes a visual error offset that decays (time constant 50 ms, so 95% is gone in 150 ms), with
//   the catch-up speed capped at 15 m/s (0.25 m per 60 Hz frame) beyond what the sample's own motion
//   explains, so even a large correction after a stall is spread over frames. It snaps only for a genuine teleport (over 50 m), for the first
//   sample after more than 2 s without any, and after reset().
// - Duplicate and late samples are ignored by tick (u16, wrapping).
//
// All state lives in typed arrays and nothing is allocated per push() or sample().
import type { CarStateRecord, RemoteCarTracker, RemotePose } from './contracts';
import { CAR_FLAG } from './protocol';

/** Full-speed extrapolation horizon; beyond it the car glides and is reported stale. */
export const MAX_EXTRAPOLATION_MS = 250;
/** Time constant of the velocity decay while gliding (past the horizon, or PAUSED). */
export const GLIDE_TAU_MS = 400;
/** Time constant of the visual error offset. */
export const SMOOTH_TAU_MS = 50;
/** Fastest the position offset is caught up, m/s (0.25 m per 60 Hz frame). */
export const MAX_CORRECTION_SPEED = 15;
/** Fastest the orientation offset is caught up, rad/s. */
export const MAX_CORRECTION_ANGULAR = 4;
/** Corrections bigger than this snap instead of smoothing (a genuine teleport). */
export const SNAP_DISTANCE_M = 50;
/** The first sample after this long without any snaps (the car has been faded that long anyway). */
export const SNAP_AFTER_SILENCE_MS = 2000;
/** This many consecutive samples with older ticks mean the sender's tick counter restarted. */
export const TICK_RESTART_STREAK = 5;
/** A gap between sample() calls longer than this drops the offset (a new run, or a stopped loop). */
const MAX_FRAME_GAP_MS = 1000;

// Field offsets of one stored sample in a Float64Array.
const RUN = 0, PX = 1, PY = 2, PZ = 3, QX = 4, QY = 5, QZ = 6, QW = 7;
const VX = 8, VY = 9, VZ = 10, WX = 11, WY = 12, WZ = 13, STEER = 14;
const FIELDS = 15;

// Field offsets of a pose (position + orientation) in a Float64Array.
const POSE = 7;

// Slots of the scalar scratch array: run time of this frame, time since the previous frame, age of
// the basis sample, run time of the previous frame, velocity factor of the last extrapolation (1 at
// full speed, less while gliding), run time of the last basis switch, and the basis sample's speed.
const NOW = 0, DT = 1, AGE = 2, LAST = 3, VK = 4, SWITCHED = 5, SPEED = 6;
const SCALARS = 7;

class Tracker implements RemoteCarTracker {
  /** Newest sample pushed. */
  private readonly pending = new Float64Array(FIELDS);
  private pendingFlags = 0;
  private pendingTick = 0;
  private pendingGen = 0;
  private hasPending = false;
  private olderStreak = 0;

  /** Sample being drawn (switched to `pending` on the first sample() after a push). */
  private readonly basis = new Float64Array(FIELDS);
  private basisFlags = 0;
  private basisGen = 0;
  private hasBasis = false;

  /** Visual error offset: position (x, y, z) and orientation error quaternion (x, y, z, w). */
  private readonly offset = new Float64Array(POSE);
  private hasLastNow = false;

  /** Scratch poses. */
  private readonly before = new Float64Array(POSE);
  private readonly after = new Float64Array(POSE);
  /**
   * Scalars shared with the helpers (slots above). Passing a double into, or returning one from, a call
   * the JIT does not inline boxes it, so the helpers read and write them here instead.
   */
  private readonly scalars = new Float64Array(SCALARS);

  constructor() {
    this.offset[6] = 1;
  }

  get lastRunMs(): number {
    return this.hasPending ? this.pending[RUN] : -Infinity;
  }

  push(s: CarStateRecord): void {
    if (this.hasPending) {
      const diff = (s.tick - this.pendingTick) & 0xffff;
      const newer = (diff !== 0 && diff < 0x8000) || (diff === 0 && s.runMs > this.pending[RUN]);
      if (!newer) {
        // Over a WebSocket (TCP) samples never arrive out of order, so a run of "older" ticks means the
        // sender's counter restarted rather than that the samples are late.
        if (++this.olderStreak < TICK_RESTART_STREAK) return;
      }
    }
    this.olderStreak = 0;
    const p = this.pending;
    p[RUN] = s.runMs;
    p[PX] = s.px; p[PY] = s.py; p[PZ] = s.pz;
    p[QX] = s.qx; p[QY] = s.qy; p[QZ] = s.qz; p[QW] = s.qw;
    p[VX] = s.vx; p[VY] = s.vy; p[VZ] = s.vz;
    p[WX] = s.wx; p[WY] = s.wy; p[WZ] = s.wz;
    p[STEER] = s.steer;
    this.pendingFlags = s.flags;
    this.pendingTick = s.tick & 0xffff;
    this.pendingGen++;
    this.hasPending = true;
  }

  sample(nowRunMs: number, out: RemotePose): boolean {
    if (!this.hasPending) return false;
    const o = this.offset;

    // Decay the offset over the time since the previous frame.
    if (this.hasLastNow) {
      const dt = nowRunMs - this.scalars[LAST];
      if (dt > MAX_FRAME_GAP_MS || dt < -MAX_FRAME_GAP_MS) this.clearOffset();
      else if (dt > 0) {
        this.scalars[DT] = dt;
        this.decayOffset();
      }
    }
    this.scalars[LAST] = nowRunMs;
    this.hasLastNow = true;
    this.scalars[NOW] = nowRunMs;

    if (this.basisGen !== this.pendingGen) {
      // After a long silence the car has been faded for a while: take the new sample as it is.
      const sinceSwitch = nowRunMs - this.scalars[SWITCHED];
      const hadBasis = this.hasBasis && sinceSwitch <= SNAP_AFTER_SILENCE_MS && sinceSwitch >= -SNAP_AFTER_SILENCE_MS;
      if (!hadBasis) this.clearOffset();
      this.scalars[SWITCHED] = nowRunMs;
      // What would have been drawn now without the new sample...
      if (hadBasis) {
        this.extrapolate(this.before);
        this.applyOffset(this.before);
      }
      for (let i = 0; i < FIELDS; i++) this.basis[i] = this.pending[i];
      const bv = this.basis;
      this.scalars[SPEED] = Math.sqrt(bv[VX] * bv[VX] + bv[VY] * bv[VY] + bv[VZ] * bv[VZ]);
      this.basisFlags = this.pendingFlags;
      this.basisGen = this.pendingGen;
      this.hasBasis = true;
      // ...becomes the offset from the new prediction, so the drawn car does not jump.
      if (hadBasis) {
        const a = this.after;
        this.extrapolate(a);
        const b = this.before;
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
        if (dx * dx + dy * dy + dz * dz > SNAP_DISTANCE_M * SNAP_DISTANCE_M) {
          this.clearOffset();
        } else {
          o[0] = dx; o[1] = dy; o[2] = dz;
          // Orientation error e = before * conj(after), so that e * after = before.
          const bx = b[3], by = b[4], bz = b[5], bw = b[6];
          const ax = -a[3], ay = -a[4], az = -a[5], aw = a[6];
          let ex = bw * ax + bx * aw + by * az - bz * ay;
          let ey = bw * ay - bx * az + by * aw + bz * ax;
          let ez = bw * az + bx * ay - by * ax + bz * aw;
          let ew = bw * aw - bx * ax - by * ay - bz * az;
          if (ew < 0) { ex = -ex; ey = -ey; ez = -ez; ew = -ew; }
          const n = Math.sqrt(ex * ex + ey * ey + ez * ez + ew * ew);
          o[3] = ex / n; o[4] = ey / n; o[5] = ez / n; o[6] = ew / n;
        }
      }
    }

    const pose = this.after;
    this.extrapolate(pose);
    this.applyOffset(pose);
    const bs = this.basis;
    out.px = pose[0]; out.py = pose[1]; out.pz = pose[2];
    out.qx = pose[3]; out.qy = pose[4]; out.qz = pose[5]; out.qw = pose[6];
    const vk = this.scalars[VK];
    out.vx = bs[VX] * vk; out.vy = bs[VY] * vk; out.vz = bs[VZ] * vk;
    out.steer = bs[STEER];
    out.flags = this.basisFlags;
    out.stale = this.scalars[AGE] > MAX_EXTRAPOLATION_MS;
    return true;
  }

  reset(): void {
    this.hasPending = false;
    this.hasBasis = false;
    this.hasLastNow = false;
    this.olderStreak = 0;
    this.pendingGen = 0;
    this.basisGen = 0;
    this.clearOffset();
  }

  /**
   * Basis pose at run time scalars[NOW] (no offset) into `dst`. The sample's age goes to scalars[AGE]
   * and the velocity factor to scalars[VK].
   */
  private extrapolate(dst: Float64Array): void {
    const b = this.basis;
    const age = this.scalars[NOW] - b[RUN];
    this.scalars[AGE] = age;
    // Effective extrapolation time in ms: the integral of the velocity factor over the sample's age.
    let h: number;
    let vk = 1;
    if (age <= 0) {
      // A sample stamped slightly ahead of our clock: step back along its velocity (bounded).
      h = age < -MAX_EXTRAPOLATION_MS ? -MAX_EXTRAPOLATION_MS : age;
    } else if ((this.basisFlags & CAR_FLAG.PAUSED) !== 0) {
      vk = Math.exp(-age / GLIDE_TAU_MS);
      h = GLIDE_TAU_MS * (1 - vk);
    } else if (age <= MAX_EXTRAPOLATION_MS) {
      h = age;
    } else {
      vk = Math.exp(-(age - MAX_EXTRAPOLATION_MS) / GLIDE_TAU_MS);
      h = MAX_EXTRAPOLATION_MS + GLIDE_TAU_MS * (1 - vk);
    }
    this.scalars[VK] = vk;
    const sec = h / 1000;
    dst[0] = b[PX] + b[VX] * sec;
    dst[1] = b[PY] + b[VY] * sec;
    dst[2] = b[PZ] + b[VZ] * sec;
    // World-frame angular velocity: q(t) = exp(w t / 2) * q0.
    const wx = b[WX], wy = b[WY], wz = b[WZ];
    const qx = b[QX], qy = b[QY], qz = b[QZ], qw = b[QW];
    const w = Math.sqrt(wx * wx + wy * wy + wz * wz);
    const half = 0.5 * w * sec;
    if (w < 1e-9 || half === 0) {
      dst[3] = qx; dst[4] = qy; dst[5] = qz; dst[6] = qw;
    } else {
      const s = Math.sin(half) / w;
      const rx = wx * s, ry = wy * s, rz = wz * s, rw = Math.cos(half);
      dst[3] = rw * qx + rx * qw + ry * qz - rz * qy;
      dst[4] = rw * qy - rx * qz + ry * qw + rz * qx;
      dst[5] = rw * qz + rx * qy - ry * qx + rz * qw;
      dst[6] = rw * qw - rx * qx - ry * qy - rz * qz;
    }
  }

  /** dst = dst + offset (position), e * dst (orientation). */
  private applyOffset(dst: Float64Array): void {
    const o = this.offset;
    dst[0] += o[0]; dst[1] += o[1]; dst[2] += o[2];
    const ex = o[3], ey = o[4], ez = o[5], ew = o[6];
    const qx = dst[3], qy = dst[4], qz = dst[5], qw = dst[6];
    let x = ew * qx + ex * qw + ey * qz - ez * qy;
    let y = ew * qy - ex * qz + ey * qw + ez * qx;
    let z = ew * qz + ex * qy - ey * qx + ez * qw;
    let w = ew * qw - ex * qx - ey * qy - ez * qz;
    const n = Math.sqrt(x * x + y * y + z * z + w * w);
    if (n > 0) { x /= n; y /= n; z /= n; w /= n; }
    dst[3] = x; dst[4] = y; dst[5] = z; dst[6] = w;
  }

  /** Exponential decay over scalars[DT] ms, with the catch-up speed capped. */
  private decayOffset(): void {
    const o = this.offset;
    const dt = this.scalars[DT];
    const k = 1 - Math.exp(-dt / SMOOTH_TAU_MS);
    const mag = Math.sqrt(o[0] * o[0] + o[1] * o[1] + o[2] * o[2]);
    if (mag > 1e-6) {
      let reduce = mag * k;
      // Catch-up is capped at MAX_CORRECTION_SPEED. When the drawn car is behind its prediction along
      // the direction of travel, and the prediction is gliding (running slower than the sample's
      // velocity by |v| (1 - factor)), that difference is allowed on top: the drawn car still never
      // moves more than MAX_CORRECTION_SPEED faster than the sample says. Without it, samples that are
      // always past the horizon (high latency) would push the offset further behind at every arrival
      // than the catch-up could recover. A drawn car ahead of its prediction gets no extra, so it is
      // never pulled backwards faster than before.
      const sc = this.scalars;
      const bv = this.basis;
      let speed = MAX_CORRECTION_SPEED;
      if (o[0] * bv[VX] + o[1] * bv[VY] + o[2] * bv[VZ] < 0) speed += sc[SPEED] * (1 - sc[VK]);
      const cap = speed * dt / 1000;
      if (reduce > cap) reduce = cap;
      const scale = (mag - reduce) / mag;
      o[0] *= scale; o[1] *= scale; o[2] *= scale;
    } else {
      o[0] = 0; o[1] = 0; o[2] = 0;
    }
    // Orientation: shrink the error rotation's angle the same way.
    const s = Math.sqrt(o[3] * o[3] + o[4] * o[4] + o[5] * o[5]);
    if (s > 1e-9) {
      const angle = 2 * Math.atan2(s, o[6]);
      let reduce = angle * k;
      const cap = MAX_CORRECTION_ANGULAR * dt / 1000;
      if (reduce > cap) reduce = cap;
      const half = 0.5 * (angle - reduce);
      const f = Math.sin(half) / s;
      o[3] *= f; o[4] *= f; o[5] *= f; o[6] = Math.cos(half);
    } else {
      o[3] = 0; o[4] = 0; o[5] = 0; o[6] = 1;
    }
  }

  private clearOffset(): void {
    const o = this.offset;
    o[0] = 0; o[1] = 0; o[2] = 0; o[3] = 0; o[4] = 0; o[5] = 0; o[6] = 1;
  }
}

export function createRemoteCarTracker(): RemoteCarTracker {
  return new Tracker();
}
