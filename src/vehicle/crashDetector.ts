// Hard-crash and hard-hit detection for the player's car (plan section 5.5, research-physics section 5).
// Pure arithmetic on what the simulation feeds it each physics step, so it is tested without Rapier:
// - contact(dirY): a chassis contact-force event this step (dirY = y of the event's force direction);
// - push(state): the car's state after the step (world coordinates);
// - evaluate(enabled, upDot, airborneSeconds): 'crash', 'hit' or 'none' for this step.
// The decision is the change of the horizontal velocity vector over the last 100 ms, counted only when
// a mostly horizontal contact (wall, barrier, car) happened inside that window. Per-step g-force is
// useless here: a rigid contact resolves in one or two steps, so even a 29 km/h wall hit reads ~50 g.
// No allocation: the history is a ring in one typed array and the report object is reused.
import type { CrashReport } from '../net/protocol';

/** Horizontal speed change over the window at or above which the occupants are ejected, m/s. */
export const CRASH_DV = 9;
/** At or above this (and below CRASH_DV): a hard hit (shake, sound, cracked windshield), m/s. */
export const HARD_HIT_DV = 4;
/** The window, in 60 Hz steps (100 ms). */
export const DV_WINDOW_STEPS = 6;
/** A contact counts only if its force direction is mostly horizontal (not the road surface). */
export const IMPACT_MAX_DIR_Y = 0.7;
/** At most one hard hit per this many steps (0.5 s); crashes are never rate-limited. */
export const HARD_HIT_COOLDOWN_STEPS = 30;
/** Rollover: the car's up axis below this (on its side or roof)... */
export const ROLLOVER_UP_DOT = 0.2;
/** ...while moving faster than this horizontally (m/s)... */
export const ROLLOVER_SPEED = 15;
/** ...with no wheel on the ground for longer than this (s). */
export const ROLLOVER_AIR_SECONDS = 0.3;

export type CrashVerdict = 'none' | 'hit' | 'crash';

const FIELDS = 13; // px py pz qx qy qz qw vx vy vz wx wy wz
const RING = DV_WINDOW_STEPS + 2;

export class CrashDetector {
  /** Horizontal velocity change over the window, as measured by the latest evaluate(). */
  dv = 0;
  /** Filled when evaluate() returns 'crash': the state just before the impact and the impact direction. */
  readonly report: CrashReport = {
    px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1,
  };
  private readonly ring = new Float64Array(RING * FIELDS);
  /** Index of the next sample (the step being processed). */
  private tick = 0;
  /** Samples recorded since the last reset (capped at RING). */
  private count = 0;
  private lastContactTick = -Infinity;
  /** First contact tick of the current impact (contacts closer than the window belong to one impact). */
  private impactStartTick = -Infinity;
  private lastHitTick = -Infinity;

  /** Forget the history (new run, teleport, resume): nothing before this counts. */
  reset(): void {
    this.count = 0;
    this.dv = 0;
    this.lastContactTick = -Infinity;
    this.impactStartTick = -Infinity;
    this.lastHitTick = -Infinity;
  }

  /** A chassis contact-force event during the current step; dirY is its force direction's y. */
  contact(dirY: number): void {
    if (!(Math.abs(dirY) < IMPACT_MAX_DIR_Y)) return;
    if (this.tick - this.lastContactTick > DV_WINDOW_STEPS) this.impactStartTick = this.tick;
    this.lastContactTick = this.tick;
  }

  /** The car's state after the current step: world position (m), rotation, velocity (m/s), spin (rad/s). */
  push(px: number, py: number, pz: number, qx: number, qy: number, qz: number, qw: number,
    vx: number, vy: number, vz: number, wx: number, wy: number, wz: number): void {
    const o = (this.tick % RING) * FIELDS;
    const r = this.ring;
    r[o] = px; r[o + 1] = py; r[o + 2] = pz;
    r[o + 3] = qx; r[o + 4] = qy; r[o + 5] = qz; r[o + 6] = qw;
    r[o + 7] = vx; r[o + 8] = vy; r[o + 9] = vz;
    r[o + 10] = wx; r[o + 11] = wy; r[o + 12] = wz;
    this.tick++;
    if (this.count < RING) this.count++;
  }

  /**
   * Classify the step just pushed. `enabled` is false during the start grace, while paused, ghost or
   * frozen, and after a crash. `upDot`: the car's up axis dotted with world up; `airborneSeconds`: time
   * with no wheel on the ground.
   */
  evaluate(enabled: boolean, upDot: number, airborneSeconds: number): CrashVerdict {
    this.dv = 0;
    if (this.count === 0) return 'none';
    const latest = this.tick - 1;
    const oldest = this.tick - this.count;
    const before = Math.max(latest - DV_WINDOW_STEPS, oldest);
    const r = this.ring;
    const a = (latest % RING) * FIELDS, b = (before % RING) * FIELDS;
    const dvx = r[a + 7] - r[b + 7], dvz = r[a + 9] - r[b + 9];
    this.dv = Math.hypot(dvx, dvz);
    if (!enabled) return 'none';

    if (latest - this.lastContactTick <= DV_WINDOW_STEPS) {
      if (this.dv >= CRASH_DV) {
        // The state after the step before the impact began: the car as it was just before hitting.
        this.fillReport(Math.max(this.impactStartTick - 1, oldest), -dvx, -dvz);
        return 'crash';
      }
      if (this.dv >= HARD_HIT_DV && latest - this.lastHitTick >= HARD_HIT_COOLDOWN_STEPS) {
        this.lastHitTick = latest;
        return 'hit';
      }
    }
    const vx = r[a + 7], vz = r[a + 9];
    if (upDot < ROLLOVER_UP_DOT && airborneSeconds > ROLLOVER_AIR_SECONDS && Math.hypot(vx, vz) > ROLLOVER_SPEED) {
      this.fillReport(latest, vx, vz);
      return 'crash';
    }
    return 'none';
  }

  /** Copy sample `tick` into the report with the horizontal direction (dx, dz), normalised. */
  private fillReport(tick: number, dx: number, dz: number): void {
    const r = this.ring, o = (tick % RING) * FIELDS, out = this.report;
    out.px = r[o]; out.py = r[o + 1]; out.pz = r[o + 2];
    out.qx = r[o + 3]; out.qy = r[o + 4]; out.qz = r[o + 5]; out.qw = r[o + 6];
    out.vx = r[o + 7]; out.vy = r[o + 8]; out.vz = r[o + 9];
    out.wx = r[o + 10]; out.wy = r[o + 11]; out.wz = r[o + 12];
    let n = Math.hypot(dx, dz);
    if (!(n > 1e-6)) {
      // No usable direction: the way the car was travelling, else its forward axis.
      dx = out.vx; dz = out.vz; n = Math.hypot(dx, dz);
      if (!(n > 1e-6)) {
        const q = out;
        dx = 2 * (q.qx * q.qz + q.qw * q.qy); dz = 1 - 2 * (q.qx * q.qx + q.qy * q.qy);
        n = Math.hypot(dx, dz);
        if (!(n > 1e-6)) { dx = 0; dz = 1; n = 1; }
      }
    }
    out.dx = dx / n; out.dy = 0; out.dz = dz / n;
  }
}
