import { describe, expect, it } from 'vitest';
import {
  EJECT_CONE, EJECT_KICK_MAX, EJECT_KICK_MIN, EJECT_SPIN_MAX, ejectLaunch, ejectSeed, newLaunchVector,
} from '../../src/game/eject';
import type { CrashReport } from '../../src/net/protocol';

const crash = (over: Partial<CrashReport> = {}): CrashReport => ({
  px: 1, py: 0.6, pz: 500, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0.5, vy: 0, vz: 30, wx: 0, wy: 0, wz: 0,
  dx: 0, dy: 0, dz: 1, ...over,
});

describe('ejectLaunch', () => {
  it('is deterministic: the same crash, seed and seat give bit-identical launches', () => {
    const a = ejectLaunch(123456, 2, crash(), newLaunchVector());
    const b = ejectLaunch(123456, 2, crash(), newLaunchVector());
    expect(b).toEqual(a);
  });

  it('gives each seat and each seed its own launch', () => {
    const s0 = ejectLaunch(99, 0, crash(), newLaunchVector());
    const s1 = ejectLaunch(99, 1, crash(), newLaunchVector());
    const other = ejectLaunch(100, 0, crash(), newLaunchVector());
    expect(s1).not.toEqual(s0);
    expect(other).not.toEqual(s0);
  });

  it('adds a kick of 3-7 m/s, mostly along the impact direction and upward, to the car velocity, with bounded spin', () => {
    const c = crash();
    for (let seed = 1; seed < 400; seed++) {
      for (let seat = 0; seat < 4; seat++) {
        const l = ejectLaunch(seed, seat, c, newLaunchVector());
        const kx = l.vx - c.vx, ky = l.vy - c.vy, kz = l.vz - c.vz;
        const k = Math.hypot(kx, ky, kz);
        expect(k).toBeGreaterThanOrEqual(EJECT_KICK_MIN - 1e-9);
        expect(k).toBeLessThanOrEqual(EJECT_KICK_MAX + 1e-9);
        expect(ky).toBeGreaterThan(0); // biased upward: nobody is launched into the road
        expect(kz / k).toBeGreaterThan(Math.cos(EJECT_CONE + 0.5)); // within the cone plus the up bias
        for (const w of [l.wx, l.wy, l.wz]) expect(Math.abs(w)).toBeLessThanOrEqual(EJECT_SPIN_MAX);
      }
    }
  });

  it('a car that goes forward throws people out ahead, wherever it was hit; one that stands throws them where the hit came from', () => {
    for (let seed = 1; seed < 200; seed++) {
      const side = crash({ dx: 1, dy: 0, dz: 0 }), l = ejectLaunch(seed, 0, side, newLaunchVector()), k = Math.hypot(l.vx - side.vx, l.vy - side.vy, l.vz - side.vz);
      expect((l.vz - side.vz) / k, 'ahead').toBeGreaterThan(0.25); expect(l.vz).toBeGreaterThan(side.vz + 0.9);
      const slow = crash({ dx: 1, dy: 0, dz: 0, vx: 0, vy: 0, vz: 2 }), m = ejectLaunch(seed, 0, slow, newLaunchVector()); expect(m.vx - slow.vx).toBeGreaterThan(Math.abs(m.vz - slow.vz) * 0.6);
    }
  });

  it('never produces NaN, even for a degenerate impact direction', () => {
    const l = ejectLaunch(5, 1, crash({ dx: 0, dy: 1, dz: 0 }), newLaunchVector());
    for (const v of Object.values(l)) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('ejectSeed', () => {
  it('derives one u32 seed from the run seed, the car and the crash time, the same everywhere', () => {
    const s = ejectSeed(0xdeadbeef, 3, 41_250);
    expect(s).toBe(ejectSeed(0xdeadbeef, 3, 41_250));
    expect(s).not.toBe(ejectSeed(0xdeadbeef, 4, 41_250));
    expect(Number.isInteger(s) && s >= 0 && s <= 0xffffffff).toBe(true);
  });
});
