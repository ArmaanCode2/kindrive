// Deterministic ejection launch (P4, plan section 5.5): every client derives each occupant's initial
// motion from the crash event's seed, so the ragdolls start identically on every screen and only drift
// apart afterwards (accepted, as with Valve's client-side ragdolls). Pure arithmetic on integer hashes
// plus a few Math.cos/sin calls; no allocation (writes into `out`).
import { hashInts, unit } from '../core/prng';
import type { CrashReport } from '../net/protocol';

/** Kick speed added to the car's pre-impact velocity, m/s. */
export const EJECT_KICK_MIN = 3.5;
export const EJECT_KICK_MAX = 7;
/**
 * A car going forward throws people out through the windscreen, wherever it was hit: this much of the kick's direction is
 * the car's nose, the rest the impact's. Slower than EJECT_AHEAD_FROM (m/s) the impact alone decides.
 */
export const EJECT_AHEAD = 0.72;
export const EJECT_AHEAD_FROM = 8;
/** Half-angle of the cone around the impact direction the kick is drawn from, radians. */
export const EJECT_CONE = 0.6;
/** Added to the kick direction's up component before normalising (nobody is launched into the road). */
export const EJECT_UP_BIAS = 0.45;
/** Largest spin on each axis, rad/s: a slow turn in the air. (At 6 the owner found it extreme.) */
export const EJECT_SPIN_MAX = 2.4;
/** Ragdolls ignore their own car for this long after the ejection. */
export const EJECT_IGNORE_CAR_MS = 300;

export interface LaunchVector {
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
}

export function newLaunchVector(): LaunchVector {
  return { vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 };
}

/** The crash event's seed, as the room computes it (exported so tests and bots can check it). */
export function ejectSeed(runSeed: number, car: number, runMs: number): number {
  return hashInts(runSeed | 0, car, Math.round(runMs));
}

/**
 * Launch of the occupant in `seat` (0 = driver .. 3) of `crash`: the car's pre-impact velocity plus a
 * seeded kick of EJECT_KICK_MIN..MAX m/s inside a cone of EJECT_CONE around the impact direction (mostly the
 * car's nose while it goes forward), biased upward, plus a seeded spin. The same seed, seat and crash always give the same result.
 */
export function ejectLaunch(seed: number, seat: number, crash: CrashReport, out: LaunchVector): LaunchVector {
  const r = (k: number) => unit(hashInts(seed | 0, seat, k));
  // Impact direction, normalised; a degenerate one falls back to the direction of travel, then +Z.
  let dx = crash.dx, dy = crash.dy, dz = crash.dz;
  let n = Math.hypot(dx, dy, dz);
  if (!(n > 1e-6) || Math.abs(dy / n) > 0.95) {
    dx = crash.vx; dy = 0; dz = crash.vz;
    n = Math.hypot(dx, dz);
    if (!(n > 1e-6)) { dx = 0; dz = 1; n = 1; }
  }
  dx /= n; dy /= n; dz /= n;
  // The car's nose (its +Z), level.
  const q = Math.hypot(crash.qx, crash.qy, crash.qz, crash.qw) || 1, qx = crash.qx / q, qy = crash.qy / q, qz = crash.qz / q, qw = crash.qw / q;
  const fx = 2 * (qx * qz + qw * qy), fz = 1 - 2 * (qx * qx + qy * qy), fn = Math.hypot(fx, fz);
  if (fn > 0.3 && (crash.vx * fx + crash.vz * fz) / fn > EJECT_AHEAD_FROM) {
    const ax = dx * (1 - EJECT_AHEAD) + (fx / fn) * EJECT_AHEAD, ay = dy * (1 - EJECT_AHEAD), az = dz * (1 - EJECT_AHEAD) + (fz / fn) * EJECT_AHEAD, an = Math.hypot(ax, ay, az);
    if (an > 1e-3) { dx = ax / an; dy = ay / an; dz = az / an; }
  }
  // Basis around d: b1 = normalize(d x up), b2 = b1 x d.
  let b1x = dz, b1y = 0, b1z = -dx; // d x (0,1,0)
  let bn = Math.hypot(b1x, b1y, b1z);
  if (!(bn > 1e-6)) { b1x = 1; b1y = 0; b1z = 0; bn = 1; }
  b1x /= bn; b1y /= bn; b1z /= bn;
  const b2x = b1y * dz - b1z * dy, b2y = b1z * dx - b1x * dz, b2z = b1x * dy - b1y * dx;
  // Direction inside the cone (uniform over the cap's area), then the upward bias.
  const theta = EJECT_CONE * Math.sqrt(r(1));
  const phi = 2 * Math.PI * r(2);
  const st = Math.sin(theta), ct = Math.cos(theta), cp = Math.cos(phi), sp = Math.sin(phi);
  let kx = dx * ct + (b1x * cp + b2x * sp) * st;
  let ky = dy * ct + (b1y * cp + b2y * sp) * st + EJECT_UP_BIAS;
  let kz = dz * ct + (b1z * cp + b2z * sp) * st;
  if (ky < 0.1) ky = 0.1;
  const kn = Math.hypot(kx, ky, kz);
  const speed = EJECT_KICK_MIN + (EJECT_KICK_MAX - EJECT_KICK_MIN) * r(3);
  kx = (kx / kn) * speed; ky = (ky / kn) * speed; kz = (kz / kn) * speed;
  out.vx = crash.vx + kx;
  out.vy = crash.vy + ky;
  out.vz = crash.vz + kz;
  out.wx = (2 * r(4) - 1) * EJECT_SPIN_MAX;
  out.wy = (2 * r(5) - 1) * EJECT_SPIN_MAX;
  out.wz = (2 * r(6) - 1) * EJECT_SPIN_MAX;
  return out;
}
