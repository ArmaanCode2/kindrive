import { describe, expect, it } from 'vitest';
import {
  CRASH_DV, CrashDetector, DV_WINDOW_STEPS, HARD_HIT_COOLDOWN_STEPS, HARD_HIT_DV, IMPACT_MAX_DIR_Y,
  ROLLOVER_AIR_SECONDS, ROLLOVER_SPEED, ROLLOVER_UP_DOT,
} from '../../src/vehicle/crashDetector';

const DT = 1 / 60;

/** A car driving along +Z at `speed`, z advancing each step; returns a step function. */
function drive(det: CrashDetector, start = { z: 1000, speed: 20 }) {
  let z = start.z;
  return (vz: number, vx = 0, opts: { contactY?: number; up?: number; air?: number; enabled?: boolean } = {}) => {
    if (opts.contactY !== undefined) det.contact(opts.contactY);
    z += vz * DT;
    det.push(1, 0.6, z, 0, 0, 0, 1, vx, 0, vz, 0, 0.5, 0);
    return det.evaluate(opts.enabled ?? true, opts.up ?? 1, opts.air ?? 0);
  };
}

describe('crash detector (pure)', () => {
  it('uses the plan thresholds: 9 m/s crash, 4 m/s hard hit, 100 ms window, |dir.y| < 0.7', () => {
    expect(CRASH_DV).toBe(9);
    expect(HARD_HIT_DV).toBe(4);
    expect(DV_WINDOW_STEPS).toBe(6);
    expect(IMPACT_MAX_DIR_Y).toBe(0.7);
    expect(ROLLOVER_UP_DOT).toBe(0.2);
    expect(ROLLOVER_SPEED).toBe(15);
    expect(ROLLOVER_AIR_SECONDS).toBe(0.3);
  });

  it('a big speed change with no chassis contact (hard braking, a landing) is nothing', () => {
    const det = new CrashDetector();
    const step = drive(det);
    for (let i = 0; i < 20; i++) expect(step(20)).toBe('none');
    expect(step(5)).toBe('none'); // 15 m/s lost in one step, but nothing was hit
    expect(det.dv).toBeGreaterThan(14);
  });

  it('a horizontal contact with 4-9 m/s lost is a hard hit, rate-limited, never a crash', () => {
    const det = new CrashDetector();
    const step = drive(det);
    for (let i = 0; i < 20; i++) step(20);
    expect(step(14, 0, { contactY: 0.1 })).toBe('hit');
    expect(det.dv).toBeCloseTo(6, 6);
    // The same impact keeps reading over 4 m/s for the rest of the window: reported once.
    for (let i = 0; i < HARD_HIT_COOLDOWN_STEPS - 2; i++) expect(step(14, 0, { contactY: 0.1 })).toBe('none');
  });

  it('a hit that crosses 9 m/s a step later is still a crash (crashes are never rate-limited)', () => {
    const det = new CrashDetector();
    const step = drive(det);
    for (let i = 0; i < 20; i++) step(15);
    expect(step(9, 0, { contactY: 0 })).toBe('hit'); // 6 m/s on the first contact step
    expect(step(2, 0, { contactY: 0 })).toBe('crash'); // 13 m/s over the window
    expect(det.dv).toBeCloseTo(13, 6);
  });

  it('a vertical contact (road surface, landing on the chassis) never counts', () => {
    const det = new CrashDetector();
    const step = drive(det);
    for (let i = 0; i < 20; i++) step(20);
    expect(step(2, 0, { contactY: 0.95 })).toBe('none');
    expect(step(2, 0, { contactY: -0.75 })).toBe('none');
  });

  it('a contact older than the window does not qualify a later speed change', () => {
    const det = new CrashDetector();
    const step = drive(det);
    for (let i = 0; i < 20; i++) step(20);
    step(20, 0, { contactY: 0 });
    for (let i = 0; i < DV_WINDOW_STEPS + 1; i++) step(20);
    expect(step(5)).toBe('none');
  });

  it('measures the change of the horizontal velocity vector, not of speed', () => {
    const det = new CrashDetector();
    const step = drive(det);
    for (let i = 0; i < 20; i++) step(20);
    // Same speed, direction turned by 30 degrees: |dv| = 2 * 20 * sin(15 deg) = 10.35 m/s.
    const a = (30 * Math.PI) / 180;
    expect(step(20 * Math.cos(a), 20 * Math.sin(a), { contactY: 0.2 })).toBe('crash');
    expect(det.dv).toBeCloseTo(2 * 20 * Math.sin(a / 2), 4);
  });

  it('is off while disabled (grace, paused, ghost, frozen, already crashed)', () => {
    const det = new CrashDetector();
    const step = drive(det);
    for (let i = 0; i < 20; i++) step(20);
    expect(step(2, 0, { contactY: 0, enabled: false })).toBe('none');
  });

  it('reports the state from the step before the first contact, the impact direction toward the obstacle', () => {
    const det = new CrashDetector();
    let z = 500;
    for (let i = 0; i < 20; i++) {
      z += 20 * DT;
      det.push(3, 0.6, z, 0, 0, 0, 1, 0, 0, 20, 0, 0.25, 0);
      det.evaluate(true, 1, 0);
    }
    const zBefore = z;
    det.contact(0.1);
    det.push(3, 0.6, z + 0.05, 0, 0, 0, 1, 0, 0, 12, 0, 0, 0);
    expect(det.evaluate(true, 1, 0)).toBe('hit');
    det.contact(0.1);
    det.push(3, 0.6, z + 0.07, 0, 0, 0, 1, -1, 0, 1, 0, 0, 0);
    expect(det.evaluate(true, 1, 0)).toBe('crash');
    const r = det.report;
    expect(r.pz).toBe(zBefore);
    expect(r.vz).toBe(20);
    expect(r.wy).toBe(0.25);
    // Velocity went from +Z (20) to about (-1, 1): the obstacle is ahead.
    expect(r.dz).toBeGreaterThan(0.99);
    expect(Math.hypot(r.dx, r.dy, r.dz)).toBeCloseTo(1, 9);
  });

  it('rolling over at speed is a crash (upside down or on the side, airborne, fast)', () => {
    const det = new CrashDetector();
    const step = drive(det);
    for (let i = 0; i < 20; i++) step(20);
    expect(step(20, 0, { up: 0.1, air: ROLLOVER_AIR_SECONDS - 0.01 })).toBe('none');
    expect(step(20, 0, { up: 0.3, air: 1 })).toBe('none');
    expect(step(20, 0, { up: 0.1, air: ROLLOVER_AIR_SECONDS + 0.01 })).toBe('crash');
    expect(det.report.dz).toBeCloseTo(1, 9); // along the direction of travel
  });

  it('a slow rollover (under 15 m/s) is not a crash', () => {
    const det = new CrashDetector();
    const step = drive(det, { z: 0, speed: 10 });
    for (let i = 0; i < 20; i++) step(10);
    expect(step(10, 0, { up: -1, air: 2 })).toBe('none');
  });

  it('reset forgets the history (a teleport is not an impact)', () => {
    const det = new CrashDetector();
    const step = drive(det);
    for (let i = 0; i < 20; i++) step(30);
    det.reset();
    expect(step(0, 0, { contactY: 0 })).toBe('none');
  });
});
