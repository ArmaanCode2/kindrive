// Remote car tracking for drivers: draw every other player's car at the present run time.
//
// - Extrapolate the newest sample with its linear and angular velocity: at full speed for the first
//   250 ms of its age (or up to the age it arrived at, or the next one will if the direct link just
//   died (fallbackAgeMs), at most 1 s), then
//   gliding (both velocities decaying with a 400 ms time constant), so a car whose samples stop
//   coasts to a halt over about a second instead of stopping dead. Past 250 ms of age the pose is
//   reported stale ("connection lost", drawn faded). A PAUSED sample (the sender is braking to a
//   stop) glides from age 0.
// - When a new sample replaces the one being drawn, the jump between the old and the new prediction
//   becomes a visual error offset that decays (time constant 50 ms, so 95% is gone in 150 ms), with
//   the catch-up speed capped at 15 m/s (0.25 m per 60 Hz frame) beyond what the sample's own motion
//   explains, so even a large correction after a stall is spread over frames. On top of that, no
//   single frame moves the drawn car more than 0.9 m away from where its own reported velocity takes
//   it, however long the frame (15 fps, a hitch); the rest of the correction waits in the offset. It
//   snaps only for a genuine teleport (over 50 m), for the first sample after more than 2 s without
//   any, when sample() has not been called for over 1 s, and after reset().
// - Duplicate and late samples are ignored by tick (u16, wrapping); a sample with the same tick and
//   run time but different flags (the PAUSED frame a hiding tab sends in the same step) is taken.
// - predict() is the same extrapolation for physics (friends' cars one can bump into): the newest sample at once,
//   without the offset, and without touching what is drawn.
//
// All state lives in typed arrays and nothing is allocated per push() or sample().
import type { CarStateRecord, PredictedCar, RemoteCarTracker, RemotePose } from './contracts';
import { CAR_FLAG } from './protocol';

/** Full-speed extrapolation horizon; beyond it the car glides and is reported stale. */
export const MAX_EXTRAPOLATION_MS = 250;
/**
 * A sample that arrives already older than MAX_EXTRAPOLATION_MS (a high-latency link) runs at full
 * speed up to the age it arrived at, capped here, before it glides. Otherwise, with every sample past
 * the horizon on arrival, the prediction would crawl between samples and lurch at each one.
 */
export const MAX_FULL_SPEED_AGE_MS = 1000;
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
/**
 * Hard cap per sample() call, whatever the frame interval: the drawn position never ends up further
 * than this from (previous drawn position + reported velocity x dt). Any correction beyond it stays in
 * the offset and is applied over the next frames (delayed, never lost). Snaps are exempt. (The session's clock
 * may move by a few milliseconds in a frame as well, at 40 m/s another 0.25 m: together under a metre.)
 */
export const MAX_FRAME_DEVIATION_M = 0.7;
/** This many consecutive samples with older ticks mean the sender's tick counter restarted. */
export const TICK_RESTART_STREAK = 5;
/** A gap between sample() calls longer than this drops the offset (a new run, or a stopped loop). */
const MAX_FRAME_GAP_MS = 1000;
/** Tyres can do this much, m/s2, and so much more per (m/s)2 (the air presses the car down); far more than that was a hit. */
const MAX_ACCEL = 15;
const MAX_ACCEL_AIR = 0.003;
const HIT_ACCEL = 1.5;
/** Samples further apart than this say nothing about how the car is driven now, ms. */
const MAX_ACCEL_GAP_MS = 250;

// Field offsets of one stored sample in a Float64Array.
const RUN = 0, PX = 1, PY = 2, PZ = 3, QX = 4, QY = 5, QZ = 6, QW = 7;
const VX = 8, VY = 9, VZ = 10, WX = 11, WY = 12, WZ = 13, STEER = 14, THROTTLE = 15, BRAKE = 16;
const FIELDS = 17;

// Field offsets of a pose (position + orientation) in a Float64Array.
const POSE = 7;

// Slots of the scalar scratch array: run time of this frame, time since the previous frame, age of
// the basis sample, run time of the previous frame, velocity factor of the last extrapolation (1 at
// full speed, less while gliding), silence (run time drawn since the last new sample, counting only
// ordinary frames), the basis sample's speed, and its full-speed horizon (ms of age).
const NOW = 0, DT = 1, AGE = 2, LAST = 3, VK = 4, SILENCE = 5, SPEED = 6, FULL = 7;
const SCALARS = 8;

class Tracker implements RemoteCarTracker {
  fallbackAgeMs = 0;
  /** Newest sample pushed. */
  private readonly pending = new Float64Array(FIELDS);
  private pendingFlags = 0;
  private pendingTick = 0;
  private pendingGen = 0;
  private hasPending = false;
  private olderStreak = 0;
  /** How the speed changed between the last two samples, and what of it the gap before them agrees with, m/s2 (predict). */
  private readonly lastAccel = new Float64Array(3);
  private readonly accel = new Float64Array(3);

  /** Sample being drawn (switched to `pending` on the first sample() after a push). */
  private readonly basis = new Float64Array(FIELDS);
  private basisFlags = 0;
  private basisGen = 0;
  private hasBasis = false;

  /** Visual error offset: position (x, y, z) and orientation error quaternion (x, y, z, w). */
  private readonly offset = new Float64Array(POSE);
  private hasLastNow = false;

  /** The previous frame's drawn position, reported velocity and run time (for the per-frame cap). */
  private readonly drawn = new Float64Array(7);
  private hasDrawn = false;

  /** Largest move beyond the reported motion a frame asked for (before the cap; snaps not counted), m. */
  private largest = Number.NaN;

  /** Scratch poses. */
  private readonly before = new Float64Array(POSE);
  private readonly after = new Float64Array(POSE);
  private readonly predicted = new Float64Array(POSE);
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
      const newer = (diff !== 0 && diff < 0x8000)
        || (diff === 0 && (s.runMs > this.pending[RUN] || (s.runMs === this.pending[RUN] && s.flags !== this.pendingFlags)));
      if (!newer) {
        // Over a WebSocket (TCP) samples never arrive out of order, so a run of "older" ticks means the
        // sender's counter restarted rather than that the samples are late.
        if (++this.olderStreak < TICK_RESTART_STREAK) return;
      }
    }
    this.olderStreak = 0;
    const p = this.pending;
    this.noteAccel(s);
    p[RUN] = s.runMs;
    p[PX] = s.px; p[PY] = s.py; p[PZ] = s.pz;
    p[QX] = s.qx; p[QY] = s.qy; p[QZ] = s.qz; p[QW] = s.qw;
    p[VX] = s.vx; p[VY] = s.vy; p[VZ] = s.vz;
    p[WX] = s.wx; p[WY] = s.wy; p[WZ] = s.wz;
    p[STEER] = s.steer; p[THROTTLE] = s.throttle; p[BRAKE] = s.brake;
    this.pendingFlags = s.flags;
    this.pendingTick = s.tick & 0xffff;
    this.pendingGen++;
    this.hasPending = true;
  }

  sample(nowRunMs: number, out: RemotePose): boolean {
    if (!this.hasPending) return false;
    const o = this.offset;
    // A snap this frame (no previous frame, a long gap, a long silence, a teleport) is not capped.
    let snapped = !this.hasDrawn;

    // Decay the offset over the time since the previous frame.
    if (this.hasLastNow) {
      const dt = nowRunMs - this.scalars[LAST];
      if (dt > MAX_FRAME_GAP_MS || dt < -MAX_FRAME_GAP_MS) {
        this.clearOffset();
        snapped = true;
      } else if (dt > 0) {
        this.scalars[DT] = dt;
        this.scalars[SILENCE] += dt;
        this.decayOffset();
      }
    }
    this.scalars[LAST] = nowRunMs;
    this.hasLastNow = true;
    this.scalars[NOW] = nowRunMs;

    if (this.basisGen !== this.pendingGen) {
      // After a long silence the car has been faded for a while: take the new sample as it is. The
      // silence counts only ordinary frames, so a jump of the viewer's own clock (its tab was hidden)
      // does not make a car that kept sending look silent: that jump snaps once, on its own frame.
      const hadBasis = this.hasBasis && this.scalars[SILENCE] <= SNAP_AFTER_SILENCE_MS;
      if (!hadBasis) {
        this.clearOffset();
        snapped = true;
      }
      this.scalars[SILENCE] = 0;
      // What would have been drawn now without the new sample...
      if (hadBasis) {
        this.extrapolate(this.before);
        this.applyOffset(this.before);
      }
      for (let i = 0; i < FIELDS; i++) this.basis[i] = this.pending[i];
      const bv = this.basis;
      this.scalars[SPEED] = Math.sqrt(bv[VX] * bv[VX] + bv[VY] * bv[VY] + bv[VZ] * bv[VZ]);
      const arrivedAge = Math.max(nowRunMs - bv[RUN], this.fallbackAgeMs);
      this.scalars[FULL] = arrivedAge < MAX_EXTRAPOLATION_MS ? MAX_EXTRAPOLATION_MS
        : arrivedAge > MAX_FULL_SPEED_AGE_MS ? MAX_FULL_SPEED_AGE_MS : arrivedAge;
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
          snapped = true;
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
    const vk = this.scalars[VK];
    const vx = bs[VX] * vk, vy = bs[VY] * vk, vz = bs[VZ] * vk;

    // Per-frame cap: where the previous drawn position and the reported velocity (averaged over the
    // frame) say the car is now. A larger move is cut to MAX_FRAME_DEVIATION_M; the remainder goes
    // back into the offset, to be worked off over the next frames.
    const d = this.drawn;
    if (!snapped) {
      const half = 0.5 * (nowRunMs - d[6]) / 1000;
      const ex = d[0] + (d[3] + vx) * half - pose[0];
      const ey = d[1] + (d[4] + vy) * half - pose[1];
      const ez = d[2] + (d[5] + vz) * half - pose[2];
      const dev = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (!(dev <= this.largest)) this.largest = dev;
      if (dev > MAX_FRAME_DEVIATION_M) {
        const k = 1 - MAX_FRAME_DEVIATION_M / dev;
        const cx = ex * k, cy = ey * k, cz = ez * k;
        pose[0] += cx; pose[1] += cy; pose[2] += cz;
        o[0] += cx; o[1] += cy; o[2] += cz;
      }
    }
    d[0] = pose[0]; d[1] = pose[1]; d[2] = pose[2];
    d[3] = vx; d[4] = vy; d[5] = vz; d[6] = nowRunMs;
    this.hasDrawn = true;

    out.px = pose[0]; out.py = pose[1]; out.pz = pose[2];
    out.qx = pose[3]; out.qy = pose[4]; out.qz = pose[5]; out.qw = pose[6];
    out.vx = vx; out.vy = vy; out.vz = vz;
    out.steer = bs[STEER];
    out.flags = this.basisFlags;
    out.stale = this.scalars[AGE] > MAX_EXTRAPOLATION_MS;
    return true;
  }

  predict(nowRunMs: number, out: PredictedCar): boolean {
    if (!this.hasPending) return false;
    const p = this.pending, sc = this.scalars, pose = this.predicted;
    // sample() works with the same scalars, and carries some of them to the next frame: put them back afterwards.
    const now = sc[NOW], age = sc[AGE], vk = sc[VK], full = sc[FULL];
    if (this.basisGen !== this.pendingGen) {
      const arrivedAge = Math.max(nowRunMs - p[RUN], this.fallbackAgeMs);
      sc[FULL] = arrivedAge < MAX_EXTRAPOLATION_MS ? MAX_EXTRAPOLATION_MS
        : arrivedAge > MAX_FULL_SPEED_AGE_MS ? MAX_FULL_SPEED_AGE_MS : arrivedAge;
    }
    sc[NOW] = nowRunMs;
    this.extrapolate(pose, p, this.pendingFlags);
    const k = sc[VK], a = this.accel;
    out.runMs = p[RUN];
    out.px = pose[0]; out.py = pose[1]; out.pz = pose[2];
    out.qx = pose[3]; out.qy = pose[4]; out.qz = pose[5]; out.qw = pose[6];
    out.vx = p[VX] * k; out.vy = p[VY] * k; out.vz = p[VZ] * k;
    out.ax = a[0]; out.ay = a[1]; out.az = a[2];
    out.wx = p[WX] * k; out.wy = p[WY] * k; out.wz = p[WZ] * k;
    out.throttle = p[THROTTLE]; out.brake = p[BRAKE];
    out.flags = this.pendingFlags;
    sc[NOW] = now; sc[AGE] = age; sc[VK] = vk; sc[FULL] = full;
    return true;
  }

  get largestCorrectionM(): number {
    return this.largest;
  }

  reset(): void {
    this.largest = Number.NaN;
    this.hasPending = false;
    this.hasBasis = false;
    this.hasLastNow = false;
    this.hasDrawn = false;
    this.olderStreak = 0;
    this.pendingGen = 0;
    this.basisGen = 0;
    this.lastAccel.fill(0);
    this.accel.fill(0);
    this.clearOffset();
  }

  /** Before `s` replaces the newest sample: how the speed changed in between (0 where that was no driving). */
  private noteAccel(s: CarStateRecord): void {
    const p = this.pending, a = this.accel, b = this.lastAccel, dt = s.runMs - p[RUN];
    if (this.hasPending && dt === 0) return; // the same moment with other flags
    let x = 0, y = 0, z = 0;
    if (this.hasPending && dt > 0 && dt <= MAX_ACCEL_GAP_MS) {
      x = (s.vx - p[VX]) * 1000 / dt; y = (s.vy - p[VY]) * 1000 / dt; z = (s.vz - p[VZ]) * 1000 / dt;
      const size = Math.sqrt(x * x + y * y + z * z), most = MAX_ACCEL + MAX_ACCEL_AIR * (s.vx * s.vx + s.vz * s.vz);
      const k = size <= most ? 1 : size < HIT_ACCEL * most ? most / size : 0;
      x *= k; y *= k; z *= k;
    }
    // The smaller of this gap and the one before it, and nothing if they point apart.
    const agree = x * b[0] + y * b[1] + z * b[2] > 0, older = b[0] * b[0] + b[1] * b[1] + b[2] * b[2] < x * x + y * y + z * z;
    a[0] = agree ? (older ? b[0] : x) : 0;
    a[1] = agree ? (older ? b[1] : y) : 0;
    a[2] = agree ? (older ? b[2] : z) : 0;
    b[0] = x; b[1] = y; b[2] = z;
  }

  /**
   * Pose of sample `b` (the one being drawn) at run time scalars[NOW] (no offset) into `dst`. The sample's age goes to
   * scalars[AGE] and the velocity factor to scalars[VK].
   */
  private extrapolate(dst: Float64Array, b = this.basis, flags = this.basisFlags): void {
    const age = this.scalars[NOW] - b[RUN];
    this.scalars[AGE] = age;
    // Effective extrapolation time in ms: the integral of the velocity factor over the sample's age.
    let h: number;
    let vk = 1;
    if (age <= 0) {
      // A sample stamped slightly ahead of our clock: step back along its velocity (bounded).
      h = age < -MAX_EXTRAPOLATION_MS ? -MAX_EXTRAPOLATION_MS : age;
    } else if ((flags & CAR_FLAG.PAUSED) !== 0) {
      vk = Math.exp(-age / GLIDE_TAU_MS);
      h = GLIDE_TAU_MS * (1 - vk);
    } else {
      const full = this.scalars[FULL];
      if (age <= full) {
        h = age;
      } else {
        vk = Math.exp(-(age - full) / GLIDE_TAU_MS);
        h = full + GLIDE_TAU_MS * (1 - vk);
      }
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
