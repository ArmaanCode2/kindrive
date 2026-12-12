// Test-only stand-ins for workstream B's passenger/spectator timeline (src/net/phase3.ts throws until B
// is merged): a playback clock and an interpolating car tracker that follow the contracts in
// src/net/contracts.ts closely enough for the fake-room scenario to exercise riders and spectators.
// They are not the game's implementation; the real scenario (tools/room.bots.ts) uses src/net.
// Allocation-free after construction, like the real ones must be.
import type { CarStateRecord, InterpolatedCarTracker, PlaybackClock, RemotePose } from '../../src/net/contracts';
import { newCarStateRecord } from '../../src/net/index';
import { EXTRAPOLATE_LIMIT_MS, MAX_PLAYBACK_DELAY_MS, MIN_PLAYBACK_DELAY_MS } from '../../src/net/phase3';

const LATE_WINDOW = 128;
/** Lateness that sets the delay is the worst seen in this window (longer than the stall period), plus one sample period. */
const LATE_SPAN_MS = 6000;
const SAMPLE_PERIOD_MS = 50;
const MAX_RATE_CHANGE = 0.02;
/** Delay error (ms) at which the clock runs at the full 2% rate change. */
const FULL_RATE_ERROR_MS = 200;
/** Longest delay: the contract's 80-1000 ms (contracts.ts), whatever phase3.ts says before workstream B is merged. */
export const STAND_IN_MAX_DELAY_MS = Math.max(MAX_PLAYBACK_DELAY_MS, 1000);
/** Delay the playback starts at. */
const START_DELAY_MS = Math.max(MIN_PLAYBACK_DELAY_MS, 250);

/** Delay = worst recent lateness + one sample period, clamped; playback slews at most 2%; never backwards. */
export class StandInPlaybackClock implements PlaybackClock {
  delayMs = START_DELAY_MS;
  private playback = Number.NaN;
  private readonly lateAt = new Float64Array(LATE_WINDOW);
  private readonly late = new Float64Array(LATE_WINDOW);
  private count = 0;
  private head = 0;

  observe(sampleRunMs: number, presentRunMs: number): void {
    this.lateAt[this.head] = presentRunMs;
    this.late[this.head] = presentRunMs - sampleRunMs;
    this.head = (this.head + 1) % LATE_WINDOW;
    if (this.count < LATE_WINDOW) this.count++;
  }

  advance(presentRunMs: number, frameMs: number): number {
    let worst = 0;
    for (let i = 0; i < this.count; i++) {
      if (presentRunMs - this.lateAt[i] <= LATE_SPAN_MS && this.late[i] > worst) worst = this.late[i];
    }
    this.delayMs = Math.min(STAND_IN_MAX_DELAY_MS, Math.max(MIN_PLAYBACK_DELAY_MS, worst + SAMPLE_PERIOD_MS));
    const want = presentRunMs - this.delayMs;
    if (Number.isNaN(this.playback)) {
      // Start long: playback may slow down or speed up by 2% but never step back, so starting short
      // would leave it running past the samples for seconds.
      this.playback = presentRunMs - START_DELAY_MS;
    } else if (want - this.playback > 1000) {
      this.playback = want;
    } else {
      const err = want - this.playback;
      const rate = 1 + Math.max(-MAX_RATE_CHANGE, Math.min(MAX_RATE_CHANGE, (err / FULL_RATE_ERROR_MS) * MAX_RATE_CHANGE));
      this.playback += Math.max(0, frameMs) * rate;
    }
    return this.playback;
  }

  reset(): void {
    this.playback = Number.NaN;
    this.count = 0;
    this.head = 0;
    this.delayMs = START_DELAY_MS;
  }
}

const CAPACITY = 32;
/** Two samples further apart than this are not interpolated across (a long silence): the older one is held. */
const MAX_GAP_MS = 1000;
/** Discontinuities of the raw interpolation are absorbed and caught up at most this fast, m/s. */
const MAX_CATCH_UP = 24;
const CATCH_UP_TAU_S = 0.1;
const SNAP_OFFSET_M = 30;

/**
 * Hermite between the two samples around the playback time (slerp for rotation), the newest sample
 * extrapolated for up to EXTRAPOLATE_LIMIT_MS and then held (stale, zero velocity). Sudden changes of
 * that raw pose (a stall releasing) are absorbed into an offset that decays at a bounded speed, so the
 * drawn car never jumps. Duplicates (same tick and run time, same flags) are dropped.
 */
export class StandInInterpolatedTracker implements InterpolatedCarTracker {
  private readonly buf: CarStateRecord[] = Array.from({ length: CAPACITY }, () => newCarStateRecord());
  private count = 0;
  private hasPrev = false;
  private prevT = 0;
  private prevX = 0; private prevY = 0; private prevZ = 0;
  private prevVX = 0; private prevVY = 0; private prevVZ = 0;
  private offX = 0; private offY = 0; private offZ = 0;

  get lastRunMs(): number {
    return this.count > 0 ? this.buf[this.count - 1].runMs : -Infinity;
  }

  push(s: CarStateRecord): void {
    let i = this.count;
    while (i > 0 && this.buf[i - 1].runMs > s.runMs) i--;
    if (i > 0) {
      const prev = this.buf[i - 1];
      if (prev.runMs === s.runMs) {
        if (prev.tick === s.tick && prev.flags === s.flags) return; // duplicate
        Object.assign(prev, s); // same time, new flags (a PAUSED frame): replace
        return;
      }
    }
    if (this.count === CAPACITY) {
      if (i === 0) return; // older than everything kept
      const first = this.buf[0];
      for (let k = 1; k < CAPACITY; k++) this.buf[k - 1] = this.buf[k];
      this.buf[CAPACITY - 1] = first;
      this.count--;
      i--;
    }
    const slot = this.buf[this.count];
    for (let k = this.count; k > i; k--) this.buf[k] = this.buf[k - 1];
    this.buf[i] = slot;
    Object.assign(slot, s);
    this.count++;
  }

  sample(t: number, out: RemotePose): boolean {
    const n = this.count;
    if (n === 0) return false;
    const b = this.buf;
    const newest = b[n - 1];
    if (t >= newest.runMs) {
      const ahead = t - newest.runMs;
      const dt = Math.min(ahead, EXTRAPOLATE_LIMIT_MS) / 1000;
      this.copy(newest, out);
      out.px += newest.vx * dt; out.py += newest.vy * dt; out.pz += newest.vz * dt;
      out.stale = ahead > EXTRAPOLATE_LIMIT_MS;
      if (out.stale) { out.vx = 0; out.vy = 0; out.vz = 0; }
    } else if (t <= b[0].runMs) {
      this.copy(b[0], out);
      out.stale = false;
    } else {
      let i = n - 2;
      while (i > 0 && b[i].runMs > t) i--;
      const a = b[i], c = b[i + 1];
      if (c.runMs - a.runMs > MAX_GAP_MS) {
        this.copy(a, out);
        out.vx = 0; out.vy = 0; out.vz = 0;
        out.stale = true;
      } else {
        this.hermite(a, c, t, out);
        out.stale = false;
      }
    }
    this.smooth(t, out);
    return true;
  }

  reset(): void {
    this.count = 0;
    this.hasPrev = false;
    this.offX = 0; this.offY = 0; this.offZ = 0;
  }

  private copy(s: CarStateRecord, out: RemotePose): void {
    out.px = s.px; out.py = s.py; out.pz = s.pz;
    out.qx = s.qx; out.qy = s.qy; out.qz = s.qz; out.qw = s.qw;
    out.vx = s.vx; out.vy = s.vy; out.vz = s.vz;
    out.steer = s.steer;
    out.flags = s.flags;
  }

  private hermite(a: CarStateRecord, c: CarStateRecord, t: number, out: RemotePose): void {
    const h = (c.runMs - a.runMs) / 1000;
    const s = (t - a.runMs) / (c.runMs - a.runMs);
    const s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    const d00 = 6 * s2 - 6 * s, d10 = 3 * s2 - 4 * s + 1, d01 = -6 * s2 + 6 * s, d11 = 3 * s2 - 2 * s;
    out.px = h00 * a.px + h10 * h * a.vx + h01 * c.px + h11 * h * c.vx;
    out.py = h00 * a.py + h10 * h * a.vy + h01 * c.py + h11 * h * c.vy;
    out.pz = h00 * a.pz + h10 * h * a.vz + h01 * c.pz + h11 * h * c.vz;
    out.vx = (d00 * a.px + d01 * c.px) / h + d10 * a.vx + d11 * c.vx;
    out.vy = (d00 * a.py + d01 * c.py) / h + d10 * a.vy + d11 * c.vy;
    out.vz = (d00 * a.pz + d01 * c.pz) / h + d10 * a.vz + d11 * c.vz;
    // Slerp (shortest arc).
    let bx = c.qx, by = c.qy, bz = c.qz, bw = c.qw;
    let dot = a.qx * bx + a.qy * by + a.qz * bz + a.qw * bw;
    if (dot < 0) { dot = -dot; bx = -bx; by = -by; bz = -bz; bw = -bw; }
    let wa = 1 - s, wb = s;
    if (dot < 0.9995) {
      const th = Math.acos(dot), sin = Math.sin(th);
      wa = Math.sin((1 - s) * th) / sin;
      wb = Math.sin(s * th) / sin;
    }
    const qx = wa * a.qx + wb * bx, qy = wa * a.qy + wb * by, qz = wa * a.qz + wb * bz, qw = wa * a.qw + wb * bw;
    const inv = 1 / (Math.hypot(qx, qy, qz, qw) || 1);
    out.qx = qx * inv; out.qy = qy * inv; out.qz = qz * inv; out.qw = qw * inv;
    out.steer = a.steer + (c.steer - a.steer) * s;
    out.flags = a.flags;
  }

  /** Keep the drawn car continuous: absorb raw discontinuities and decay them at a bounded speed. */
  private smooth(t: number, out: RemotePose): void {
    const rx = out.px, ry = out.py, rz = out.pz;
    if (this.hasPrev) {
      const dt = Math.max(0, t - this.prevT) / 1000;
      const dx = rx - (this.prevX + 0.5 * (this.prevVX + out.vx) * dt);
      const dy = ry - (this.prevY + 0.5 * (this.prevVY + out.vy) * dt);
      const dz = rz - (this.prevZ + 0.5 * (this.prevVZ + out.vz) * dt);
      if (dx * dx + dy * dy + dz * dz > 1e-4) {
        this.offX -= dx; this.offY -= dy; this.offZ -= dz;
      }
      const len = Math.hypot(this.offX, this.offY, this.offZ);
      if (len > SNAP_OFFSET_M) {
        this.offX = 0; this.offY = 0; this.offZ = 0;
      } else if (len > 0) {
        const cut = Math.min(len * (1 - Math.exp(-dt / CATCH_UP_TAU_S)), MAX_CATCH_UP * dt);
        const k = (len - cut) / len;
        this.offX *= k; this.offY *= k; this.offZ *= k;
      }
    }
    this.hasPrev = true;
    this.prevT = t;
    this.prevX = rx; this.prevY = ry; this.prevZ = rz;
    this.prevVX = out.vx; this.prevVY = out.vy; this.prevVZ = out.vz;
    out.px = rx + this.offX; out.py = ry + this.offY; out.pz = rz + this.offZ;
  }
}
