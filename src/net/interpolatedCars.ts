// Interpolated remote cars for passengers and spectators: each car is drawn at the playback run time
// (playbackClock.ts), between real samples instead of predicted from the newest one.
//
// - Samples go into a ring of BUFFER_SAMPLES, kept in increasing run time. Acceptance follows
//   RemoteCarTracker exactly: a newer u16 tick (wrapping), or the same tick with a later run time, or
//   the same tick and run time with different flags (that one replaces the sample it repeats);
//   duplicates and older ticks are dropped, and TICK_RESTART_STREAK older ticks in a row mean the
//   sender's counter restarted (the buffer starts over). A newer tick with an earlier run time (the
//   sender's clock stepped back) replaces the samples it overlaps.
// - Between the two samples around the playback time: cubic Hermite position from the samples'
//   positions and velocities (tangent = velocity x segment length), its derivative as the velocity,
//   slerp for the orientation (shorter way), steering interpolated, flags of the earlier sample. A
//   segment longer than MAX_HERMITE_GAP_MS, or whose ends disagree with their velocities by more than
//   HERMITE_TOLERANCE_M (a teleport, a restored car), is not interpolated: its first sample is held.
// - Past the newest sample (a stall, a slow link): extrapolated at full velocity for
//   EXTRAPOLATE_LIMIT_MS, then held: the velocity decays with HOLD_TAU_MS, so the car comes to rest
//   about v x HOLD_TAU_MS further instead of stopping dead in one frame, and is reported stale. A
//   PAUSED sample is held in place, velocity 0: a hidden tab runs no physics, so the car is frozen
//   where that frame put it and resumes from there (coasting it on would draw it metres ahead and
//   pull it back at the resume). The per-frame cap smooths the stop itself. Before the oldest
//   sample (a car that has just appeared), the mirror image: placed back along its velocity, at
//   full speed within EXTRAPOLATE_LIMIT_MS, at rest and picking up speed before that.
// - When new samples change the pose drawn at the current playback time (a stall releasing), the
//   change becomes a visual offset that decays (SMOOTH_TAU_MS, at most MAX_CORRECTION_SPEED), and no
//   frame moves the drawn car more than MAX_FRAME_DEVIATION_M away from where its reported velocity
//   takes it; the rest waits in the offset. It snaps instead after reset(), for a playback jump over
//   1 s, for a jump over SNAP_DISTANCE_M, and for fresh data after a hold of over
//   SNAP_AFTER_SILENCE_MS (the car was faded that long anyway).
//
// All state lives in typed arrays; nothing is allocated per push() or sample().
import type { CarStateRecord, InterpolatedCarTracker, RemotePose } from './contracts';
import { CAR_FLAG } from './protocol';
import { MAX_CORRECTION_ANGULAR, SMOOTH_TAU_MS, SNAP_AFTER_SILENCE_MS, SNAP_DISTANCE_M, TICK_RESTART_STREAK } from './remoteCars';

/** How far past its newest sample an interpolated car is extrapolated before it is held (stale). */
export const EXTRAPOLATE_LIMIT_MS = 100;
/** Time constant of the velocity decay while a car is held past its newest sample. */
export const HOLD_TAU_MS = 150;
/** Samples further apart than this are not interpolated (the sender went quiet in between). */
export const MAX_HERMITE_GAP_MS = 1000;
/** Segment ends further than this from what their velocities explain are not interpolated. */
export const HERMITE_TOLERANCE_M = 2;
/** Per frame, the drawn car never ends up further than this from its reported motion. */
export const MAX_FRAME_DEVIATION_M = 0.4;
/** Fastest the position offset is caught up, m/s. */
export const MAX_CORRECTION_SPEED = 10;
/** Samples kept per car (6.4 s at 20 Hz; playback trails the newest by at most about the 3 s delay). */
export const BUFFER_SAMPLES = 128;
/** A playback jump longer than this between sample() calls drops the offset (snap). */
const MAX_FRAME_GAP_MS = 1000;

const MASK = BUFFER_SAMPLES - 1;
// Field offsets of one stored sample.
const RUN = 0, PX = 1, PY = 2, PZ = 3, QX = 4, QY = 5, QZ = 6, QW = 7;
const VX = 8, VY = 9, VZ = 10, WX = 11, WY = 12, WZ = 13, STEER = 14;
const FIELDS = 15;
// A pose (position + orientation) in a Float64Array.
const POSE = 7;
// Scalar slots: playback time of this evaluation, time since the previous frame, playback time of the
// previous frame, age of the sample being held or extrapolated (negative before the oldest), effective
// extrapolation time (ms), how long the current pose has been held past its sample (0 when
// interpolating), the same for the previous frame, and the interpolated steering.
const NOW = 0, DT = 1, LAST = 2, AGE = 3, H = 4, HOLD = 5, PREV_HOLD = 6, STEER_OUT = 7;
const SCALARS = 8;

class Tracker implements InterpolatedCarTracker {
  private readonly buf = new Float64Array(BUFFER_SAMPLES * FIELDS);
  private readonly flagsBuf = new Int32Array(BUFFER_SAMPLES);
  /** Sequence numbers: samples head..tail-1 are stored at (seq & MASK). */
  private head = 0;
  private tail = 0;
  private newestTick = 0;
  private newestFlags = 0;
  private olderStreak = 0;
  /** Tail at the previous sample(); `rewritten` when a sample drawn then has been replaced since. */
  private seenTail = 0;
  private rewritten = false;
  /** newLife(): from when on the car is somewhere else, whether that has still to be drawn, and whether its first sample has still to come. */
  private cut = Number.NEGATIVE_INFINITY;
  private leaps = false;
  private first = false;

  /** Visual error offset: position (x, y, z) and orientation error quaternion (x, y, z, w). */
  private readonly offset = new Float64Array(POSE);
  /** The previous frame's drawn position and reported velocity. */
  private readonly drawn = new Float64Array(6);
  private hasDrawn = false;

  private readonly pose = new Float64Array(POSE);
  private readonly raw = new Float64Array(POSE);
  private readonly before = new Float64Array(POSE);
  /** Velocity of the last evaluation. */
  private readonly rv = new Float64Array(3);
  private rawFlags = 0;
  private rawStale = false;
  /** Scalars shared with the helpers (a double passed to or returned from a call that is not inlined is boxed). */
  private readonly sc = new Float64Array(SCALARS);

  constructor() {
    this.offset[6] = 1;
  }

  get lastRunMs(): number {
    return this.tail > this.head ? this.buf[((this.tail - 1) & MASK) * FIELDS + RUN] : -Infinity;
  }

  push(s: CarStateRecord): void {
    if (s.runMs !== s.runMs) return;
    const b = this.buf;
    if (this.tail > this.head) {
      const diff = (s.tick - this.newestTick) & 0xffff;
      const run = b[((this.tail - 1) & MASK) * FIELDS + RUN];
      const newer = (diff !== 0 && diff < 0x8000)
        || (diff === 0 && (s.runMs > run || (s.runMs === run && s.flags !== this.newestFlags)));
      // (The first one of a new life counts in any case: the page may have been opened again since, and its ticks begin anew.)
      if (!newer && !this.first) {
        // Over a WebSocket samples never arrive out of order, so a run of "older" ticks means the
        // sender's counter restarted: start over from this sample.
        if (++this.olderStreak < TICK_RESTART_STREAK) return;
        if (this.seenTail > this.head) this.rewritten = true;
        this.head = this.tail;
      }
    }
    this.olderStreak = 0;
    this.first = false;
    // Run times stay strictly increasing: the new sample replaces any it does not come after.
    while (this.tail > this.head && b[((this.tail - 1) & MASK) * FIELDS + RUN] >= s.runMs) {
      this.tail--;
      if (this.tail < this.seenTail) this.rewritten = true;
    }
    const slot = this.tail & MASK;
    const o = slot * FIELDS;
    b[o + RUN] = s.runMs;
    b[o + PX] = s.px; b[o + PY] = s.py; b[o + PZ] = s.pz;
    b[o + QX] = s.qx; b[o + QY] = s.qy; b[o + QZ] = s.qz; b[o + QW] = s.qw;
    b[o + VX] = s.vx; b[o + VY] = s.vy; b[o + VZ] = s.vz;
    b[o + WX] = s.wx; b[o + WY] = s.wy; b[o + WZ] = s.wz;
    b[o + STEER] = s.steer;
    this.flagsBuf[slot] = s.flags;
    this.tail++;
    if (this.tail - this.head > BUFFER_SAMPLES) this.head = this.tail - BUFFER_SAMPLES;
    this.newestTick = s.tick & 0xffff;
    this.newestFlags = s.flags;
  }

  sample(playbackRunMs: number, out: RemotePose): boolean {
    if (this.tail === this.head || playbackRunMs !== playbackRunMs) return false;
    const sc = this.sc;
    const o = this.offset;
    sc[NOW] = playbackRunMs;
    // A snap this frame (no previous frame, a long jump, a long hold, a teleport) is not capped.
    let snapped = !this.hasDrawn;
    if (this.hasDrawn) {
      const dt = playbackRunMs - sc[LAST];
      sc[DT] = dt;
      if (dt > MAX_FRAME_GAP_MS || dt < -MAX_FRAME_GAP_MS) {
        this.clearOffset();
        snapped = true;
      } else if (dt > 0) {
        this.decayOffset();
      }
    }
    if (this.leaps && playbackRunMs >= this.cut && this.lastRunMs >= this.cut) {
      this.leaps = false;
      this.clearOffset();
      snapped = true;
    }

    const pose = this.pose;
    if (this.tail !== this.seenTail || this.rewritten) {
      // New samples: what was drawn with the old ones stays drawn; the change goes into the offset.
      const blend = !snapped && !this.rewritten && this.seenTail > this.head && sc[PREV_HOLD] <= SNAP_AFTER_SILENCE_MS;
      if (blend) {
        this.evaluate(this.seenTail, this.before);
        this.applyOffset(this.before);
      }
      this.evaluate(this.tail, pose);
      if (blend) {
        const b = this.before;
        const dx = b[0] - pose[0], dy = b[1] - pose[1], dz = b[2] - pose[2];
        if (dx * dx + dy * dy + dz * dz > SNAP_DISTANCE_M * SNAP_DISTANCE_M) {
          this.clearOffset();
          snapped = true;
        } else {
          o[0] = dx; o[1] = dy; o[2] = dz;
          // Orientation error e = before * conj(pose), so that e * pose = before.
          const bx = b[3], by = b[4], bz = b[5], bw = b[6];
          const ax = -pose[3], ay = -pose[4], az = -pose[5], aw = pose[6];
          let ex = bw * ax + bx * aw + by * az - bz * ay;
          let ey = bw * ay - bx * az + by * aw + bz * ax;
          let ez = bw * az + bx * ay - by * ax + bz * aw;
          let ew = bw * aw - bx * ax - by * ay - bz * az;
          if (ew < 0) { ex = -ex; ey = -ey; ez = -ez; ew = -ew; }
          const n = Math.sqrt(ex * ex + ey * ey + ez * ez + ew * ew);
          if (n > 1e-12) { o[3] = ex / n; o[4] = ey / n; o[5] = ez / n; o[6] = ew / n; }
        }
      }
      this.seenTail = this.tail;
      this.rewritten = false;
    } else {
      this.evaluate(this.tail, pose);
    }
    // Fresh data after a long hold: the car has been faded for a while, take the new pose as it is.
    if (!snapped && sc[PREV_HOLD] > SNAP_AFTER_SILENCE_MS && sc[HOLD] < sc[PREV_HOLD]) {
      this.clearOffset();
      snapped = true;
    }
    sc[PREV_HOLD] = sc[HOLD];
    const raw = this.raw;
    for (let i = 0; i < POSE; i++) raw[i] = pose[i];
    this.applyOffset(pose);

    // Per-frame cap: where the previous drawn position and the reported velocity (averaged over the
    // frame) say the car is now. A larger move is cut to MAX_FRAME_DEVIATION_M and the remainder goes
    // back into the offset; a move over SNAP_DISTANCE_M (a teleport crossed on the timeline) snaps.
    const rv = this.rv;
    const d = this.drawn;
    if (!snapped) {
      const half = 0.5 * (playbackRunMs - sc[LAST]) / 1000;
      const ex = d[0] + (d[3] + rv[0]) * half - pose[0];
      const ey = d[1] + (d[4] + rv[1]) * half - pose[1];
      const ez = d[2] + (d[5] + rv[2]) * half - pose[2];
      const dev = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (dev > SNAP_DISTANCE_M) {
        this.clearOffset();
        for (let i = 0; i < POSE; i++) pose[i] = raw[i];
      } else if (dev > MAX_FRAME_DEVIATION_M) {
        const k = 1 - MAX_FRAME_DEVIATION_M / dev;
        const cx = ex * k, cy = ey * k, cz = ez * k;
        pose[0] += cx; pose[1] += cy; pose[2] += cz;
        o[0] += cx; o[1] += cy; o[2] += cz;
      }
    }
    d[0] = pose[0]; d[1] = pose[1]; d[2] = pose[2];
    d[3] = rv[0]; d[4] = rv[1]; d[5] = rv[2];
    sc[LAST] = playbackRunMs;
    this.hasDrawn = true;

    out.px = pose[0]; out.py = pose[1]; out.pz = pose[2];
    out.qx = pose[3]; out.qy = pose[4]; out.qz = pose[5]; out.qw = pose[6];
    out.vx = rv[0]; out.vy = rv[1]; out.vz = rv[2];
    out.steer = sc[STEER_OUT];
    out.flags = this.rawFlags;
    out.stale = this.rawStale;
    return true;
  }

  newLife(runMs: number): void {
    this.cut = runMs;
    this.leaps = this.first = true;
  }

  reset(): void {
    this.cut = Number.NEGATIVE_INFINITY;
    this.leaps = this.first = false;
    this.head = 0;
    this.tail = 0;
    this.seenTail = 0;
    this.rewritten = false;
    this.olderStreak = 0;
    this.hasDrawn = false;
    this.sc[HOLD] = 0;
    this.sc[PREV_HOLD] = 0;
    this.clearOffset();
  }

  /**
   * Pose at playback time sc[NOW] from samples head..end-1 into `dst`; velocity into rv, steering into
   * sc[STEER_OUT], flags and staleness into rawFlags and rawStale, hold time into sc[HOLD].
   */
  private evaluate(end: number, dst: Float64Array): void {
    const b = this.buf;
    const sc = this.sc;
    const now = sc[NOW];
    const newest = end - 1;
    const on = (newest & MASK) * FIELDS;
    if (now >= b[on + RUN]) {
      sc[AGE] = now - b[on + RUN];
      this.hold(newest, dst);
      return;
    }
    const oo = (this.head & MASK) * FIELDS;
    if (now < b[oo + RUN]) {
      sc[AGE] = now - b[oo + RUN];
      this.backwards(this.head, dst);
      return;
    }
    let i = newest - 1;
    while (i > this.head && b[(i & MASK) * FIELDS + RUN] > now) i--;
    const o0 = (i & MASK) * FIELDS;
    const o1 = ((i + 1) & MASK) * FIELDS;
    if (now >= this.cut && b[o0 + RUN] < this.cut) {
      // A new life has begun, and its first sample is a moment later.
      sc[AGE] = now - b[o1 + RUN];
      this.backwards(i + 1, dst);
      return;
    }
    const h = b[o1 + RUN] - b[o0 + RUN];
    const hs = h / 1000;
    const gx = b[o1 + PX] - b[o0 + PX], gy = b[o1 + PY] - b[o0 + PY], gz = b[o1 + PZ] - b[o0 + PZ];
    const mx = gx - 0.5 * (b[o0 + VX] + b[o1 + VX]) * hs;
    const my = gy - 0.5 * (b[o0 + VY] + b[o1 + VY]) * hs;
    const mz = gz - 0.5 * (b[o0 + VZ] + b[o1 + VZ]) * hs;
    if (h > MAX_HERMITE_GAP_MS || mx * mx + my * my + mz * mz > HERMITE_TOLERANCE_M * HERMITE_TOLERANCE_M) {
      sc[AGE] = now - b[o0 + RUN];
      this.hold(i, dst);
      return;
    }
    const u = (now - b[o0 + RUN]) / h;
    const u2 = u * u, u3 = u2 * u;
    // Hermite basis (h00 = 1 - h01) and derivatives (d/du; d00 = -d01).
    const h10 = u3 - 2 * u2 + u, h01 = 3 * u2 - 2 * u3, h11 = u3 - u2;
    const d10 = 3 * u2 - 4 * u + 1, d01 = 6 * u - 6 * u2, d11 = 3 * u2 - 2 * u;
    const rv = this.rv;
    dst[0] = b[o0 + PX] + h01 * gx + hs * (h10 * b[o0 + VX] + h11 * b[o1 + VX]);
    dst[1] = b[o0 + PY] + h01 * gy + hs * (h10 * b[o0 + VY] + h11 * b[o1 + VY]);
    dst[2] = b[o0 + PZ] + h01 * gz + hs * (h10 * b[o0 + VZ] + h11 * b[o1 + VZ]);
    rv[0] = d01 * gx / hs + d10 * b[o0 + VX] + d11 * b[o1 + VX];
    rv[1] = d01 * gy / hs + d10 * b[o0 + VY] + d11 * b[o1 + VY];
    rv[2] = d01 * gz / hs + d10 * b[o0 + VZ] + d11 * b[o1 + VZ];
    // Slerp, the shorter way round.
    const ax = b[o0 + QX], ay = b[o0 + QY], az = b[o0 + QZ], aw = b[o0 + QW];
    let bx = b[o1 + QX], by = b[o1 + QY], bz = b[o1 + QZ], bw = b[o1 + QW];
    let dot = ax * bx + ay * by + az * bz + aw * bw;
    if (dot < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; dot = -dot; }
    let s0 = 1 - u, s1 = u;
    if (dot < 0.9995) {
      const th = Math.acos(dot);
      const sn = Math.sin(th);
      s0 = Math.sin((1 - u) * th) / sn;
      s1 = Math.sin(u * th) / sn;
    }
    dst[3] = s0 * ax + s1 * bx; dst[4] = s0 * ay + s1 * by; dst[5] = s0 * az + s1 * bz; dst[6] = s0 * aw + s1 * bw;
    normalizeQuat(dst);
    sc[STEER_OUT] = b[o0 + STEER] + (b[o1 + STEER] - b[o0 + STEER]) * u;
    this.rawFlags = this.flagsBuf[i & MASK];
    this.rawStale = false;
    sc[HOLD] = 0;
  }

  /** Sample `seq` extrapolated by sc[AGE] ms (>= 0): full speed up to the limit, then held. */
  private hold(seq: number, dst: Float64Array): void {
    const sc = this.sc;
    const age = sc[AGE];
    const flags = this.flagsBuf[seq & MASK];
    let vk = 1;
    if ((flags & CAR_FLAG.PAUSED) !== 0) {
      // A hidden tab runs no physics: the car stays where its PAUSED frame put it, whatever velocity
      // that frame still carries, and resumes from there.
      vk = 0;
      sc[H] = 0;
    } else if (age <= EXTRAPOLATE_LIMIT_MS) {
      sc[H] = age;
    } else {
      vk = Math.exp(-(age - EXTRAPOLATE_LIMIT_MS) / HOLD_TAU_MS);
      sc[H] = EXTRAPOLATE_LIMIT_MS + HOLD_TAU_MS * (1 - vk);
    }
    const o = (seq & MASK) * FIELDS;
    this.integrate(o, dst);
    const b = this.buf;
    const rv = this.rv;
    if (vk === 0) {
      rv[0] = 0; rv[1] = 0; rv[2] = 0;
    } else {
      rv[0] = b[o + VX] * vk; rv[1] = b[o + VY] * vk; rv[2] = b[o + VZ] * vk;
    }
    sc[STEER_OUT] = b[o + STEER];
    this.rawFlags = flags;
    this.rawStale = age > EXTRAPOLATE_LIMIT_MS;
    sc[HOLD] = age;
  }

  /**
   * The oldest sample placed back along its velocity by -sc[AGE] ms: the mirror of hold(), full speed
   * within the limit, and before that a car at rest that picks up speed (time constant HOLD_TAU_MS)
   * as playback approaches, so its velocity never jumps (a car that has just appeared).
   */
  private backwards(seq: number, dst: Float64Array): void {
    const sc = this.sc;
    const age = sc[AGE];
    let vk = 1;
    if (age >= -EXTRAPOLATE_LIMIT_MS) {
      sc[H] = age;
    } else {
      vk = Math.exp((age + EXTRAPOLATE_LIMIT_MS) / HOLD_TAU_MS);
      sc[H] = -EXTRAPOLATE_LIMIT_MS - HOLD_TAU_MS * (1 - vk);
    }
    const o = (seq & MASK) * FIELDS;
    this.integrate(o, dst);
    const b = this.buf;
    const rv = this.rv;
    rv[0] = b[o + VX] * vk; rv[1] = b[o + VY] * vk; rv[2] = b[o + VZ] * vk;
    sc[STEER_OUT] = b[o + STEER];
    this.rawFlags = this.flagsBuf[seq & MASK];
    this.rawStale = false;
    sc[HOLD] = 0;
  }

  /** Sample at offset o moved along its linear and angular velocity for sc[H] ms, into dst. */
  private integrate(o: number, dst: Float64Array): void {
    const b = this.buf;
    const sec = this.sc[H] / 1000;
    dst[0] = b[o + PX] + b[o + VX] * sec;
    dst[1] = b[o + PY] + b[o + VY] * sec;
    dst[2] = b[o + PZ] + b[o + VZ] * sec;
    // World-frame angular velocity: q(t) = exp(w t / 2) * q0.
    const wx = b[o + WX], wy = b[o + WY], wz = b[o + WZ];
    const qx = b[o + QX], qy = b[o + QY], qz = b[o + QZ], qw = b[o + QW];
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
    normalizeQuat(dst);
  }

  /** dst = dst + offset (position), e * dst (orientation). */
  private applyOffset(dst: Float64Array): void {
    const o = this.offset;
    dst[0] += o[0]; dst[1] += o[1]; dst[2] += o[2];
    const ex = o[3], ey = o[4], ez = o[5], ew = o[6];
    const qx = dst[3], qy = dst[4], qz = dst[5], qw = dst[6];
    dst[3] = ew * qx + ex * qw + ey * qz - ez * qy;
    dst[4] = ew * qy - ex * qz + ey * qw + ez * qx;
    dst[5] = ew * qz + ex * qy - ey * qx + ez * qw;
    dst[6] = ew * qw - ex * qx - ey * qy - ez * qz;
    normalizeQuat(dst);
  }

  /** Exponential decay over sc[DT] ms, with the catch-up speed capped. */
  private decayOffset(): void {
    const o = this.offset;
    const dt = this.sc[DT];
    const k = 1 - Math.exp(-dt / SMOOTH_TAU_MS);
    const mag = Math.sqrt(o[0] * o[0] + o[1] * o[1] + o[2] * o[2]);
    if (mag > 1e-6) {
      let reduce = mag * k;
      const cap = MAX_CORRECTION_SPEED * dt / 1000;
      if (reduce > cap) reduce = cap;
      const scale = (mag - reduce) / mag;
      o[0] *= scale; o[1] *= scale; o[2] *= scale;
    } else {
      o[0] = 0; o[1] = 0; o[2] = 0;
    }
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

/** Normalize the quaternion in q[3..6]; a degenerate one (zero, NaN) becomes the identity. */
function normalizeQuat(q: Float64Array): void {
  const n = Math.sqrt(q[3] * q[3] + q[4] * q[4] + q[5] * q[5] + q[6] * q[6]);
  if (n > 1e-12) {
    q[3] /= n; q[4] /= n; q[5] /= n; q[6] /= n;
  } else {
    q[3] = 0; q[4] = 0; q[5] = 0; q[6] = 1;
  }
}

export function createInterpolatedCarTracker(): InterpolatedCarTracker {
  return new Tracker();
}
