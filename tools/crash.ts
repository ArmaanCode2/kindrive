// Phase 4 pieces of the bot that need no network: a fallback crash detector (used only while a
// deliberate crash is under way and the simulation has no detector of its own), and the occupant and
// launch bookkeeping every bot does for a crash event. Pure; the detector allocates nothing per step.
import { ejectLaunch, ejectSeed, newLaunchVector, type LaunchVector } from '../src/game/eject';
import {
  MAX_REPORTED_COORD, MAX_REPORTED_SPEED, MAX_REPORTED_SPIN, type BodyState, type CrashReport, type RoomSnapshot,
} from '../src/net/protocol';

/** Plan 5.5: a horizontal velocity change of this much over DV_WINDOW_STEPS is a hard crash, m/s. */
export const CRASH_DV = 9;
/** 100 ms at 60 Hz. */
export const DV_WINDOW_STEPS = 6;

const FIELDS = 13; // px py pz qx qy qz qw vx vy vz wx wy wz
const RING = DV_WINDOW_STEPS + 1;

/** The car's state at one physics step, world coordinates (z includes the floating origin). */
export interface StepState {
  px: number; py: number; pz: number;
  qx: number; qy: number; qz: number; qw: number;
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
}

/**
 * Horizontal Δv over the last DV_WINDOW_STEPS steps. The crash report is the state at the start of
 * that window (the car just before the impact) with d = the unit direction opposite to the change of
 * velocity (from the car toward what pushed it back).
 */
export class CrashDetector {
  private readonly ring = new Float64Array(RING * FIELDS);
  private head = 0;
  private count = 0;

  reset(): void {
    this.head = 0;
    this.count = 0;
  }

  /** Add this step's state; returns the horizontal Δv over the window (0 until the window is full). */
  push(s: StepState): number {
    const o = this.head * FIELDS, r = this.ring;
    r[o] = s.px; r[o + 1] = s.py; r[o + 2] = s.pz;
    r[o + 3] = s.qx; r[o + 4] = s.qy; r[o + 5] = s.qz; r[o + 6] = s.qw;
    r[o + 7] = s.vx; r[o + 8] = s.vy; r[o + 9] = s.vz;
    r[o + 10] = s.wx; r[o + 11] = s.wy; r[o + 12] = s.wz;
    this.head = (this.head + 1) % RING;
    if (this.count < RING) this.count++;
    if (this.count < RING) return 0;
    const old = this.head * FIELDS; // the oldest entry is the next to be overwritten
    return Math.hypot(s.vx - r[old + 7], s.vz - r[old + 9]);
  }

  /** The report for the window just pushed (call right after push returned a crash-sized Δv). */
  report(out: CrashReport): CrashReport {
    const r = this.ring;
    const old = this.head * FIELDS;
    const now = ((this.head + RING - 1) % RING) * FIELDS;
    out.px = r[old]; out.py = r[old + 1]; out.pz = r[old + 2];
    out.qx = r[old + 3]; out.qy = r[old + 4]; out.qz = r[old + 5]; out.qw = r[old + 6];
    out.vx = r[old + 7]; out.vy = r[old + 8]; out.vz = r[old + 9];
    out.wx = r[old + 10]; out.wy = r[old + 11]; out.wz = r[old + 12];
    let dx = r[old + 7] - r[now + 7], dz = r[old + 9] - r[now + 9];
    const n = Math.hypot(dx, dz);
    if (n > 1e-6) { dx /= n; dz /= n; } else { dx = 0; dz = 1; }
    out.dx = dx; out.dy = 0; out.dz = dz;
    return out;
  }
}

export const newCrashReport = (): CrashReport => ({
  px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1,
});

/** Who is in driver `car`'s car (as the room says): the driver, then riding passengers in seat order. */
export function occupantsOf(room: RoomSnapshot | null, car: number): { occupants: number[]; seats: number[] } {
  const riders = (room?.players ?? [])
    .filter((p) => p.role === 'passenger' && p.status === 'riding' && p.seat?.car === car)
    .sort((a, b) => a.seat!.seat - b.seat!.seat);
  return { occupants: [car, ...riders.map((p) => p.id)], seats: [0, ...riders.map((p) => p.seat!.seat)] };
}

/** Every occupant's launch for a crash, as every client computes it (ejectLaunch with the seed, per seat). */
export function launchesFor(seed: number, seats: readonly number[], crash: CrashReport): LaunchVector[] {
  return seats.map((seat) => ejectLaunch(seed, seat, crash, newLaunchVector()));
}

/** The crashing client's own launches: the seed from its run seed, slot and run time (eject.ts). */
export function ownLaunches(runSeed: number, car: number, runMs: number, seats: readonly number[], crash: CrashReport):
  { seed: number; launches: LaunchVector[] } {
  const seed = ejectSeed(runSeed, car, runMs);
  return { seed, launches: launchesFor(seed, seats, crash) };
}

const LAUNCH_KEYS = ['vx', 'vy', 'vz', 'wx', 'wy', 'wz'] as const;

/** Bit-identical launch lists (same length, every number ===). */
export function sameLaunches(a: readonly LaunchVector[], b: readonly LaunchVector[]): boolean {
  return a.length === b.length && a.every((l, i) => LAUNCH_KEYS.every((k) => Object.is(l[k], b[i][k])));
}

/** A BodyState within the protocol's bounds (isBodyState), from a physics body's numbers. */
export function clampBodyState(s: BodyState): BodyState {
  const c = (v: number, lim: number) => (Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);
  const qn = Math.hypot(s.qx, s.qy, s.qz, s.qw);
  const q = qn > 1e-6 ? 1 / qn : 0;
  return {
    px: c(s.px, MAX_REPORTED_COORD), py: c(s.py, MAX_REPORTED_COORD), pz: c(s.pz, MAX_REPORTED_COORD),
    qx: q ? s.qx * q : 0, qy: q ? s.qy * q : 0, qz: q ? s.qz * q : 0, qw: q ? s.qw * q : 1,
    vx: c(s.vx, MAX_REPORTED_SPEED), vy: c(s.vy, MAX_REPORTED_SPEED), vz: c(s.vz, MAX_REPORTED_SPEED),
    wx: c(s.wx, MAX_REPORTED_SPIN), wy: c(s.wy, MAX_REPORTED_SPIN), wz: c(s.wz, MAX_REPORTED_SPIN),
  };
}
