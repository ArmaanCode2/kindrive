// The stand-in ghost-wreck model used until workstream E's is merged: coasts to rest along its velocity
// and follows the road height.
import { describe, expect, it } from 'vitest';
import { newWorldPose } from '../../src/game/crashPorts';
import { coastingWreckPose } from '../../src/game/crashRenderFallback';
import type { BodyState } from '../../src/net/protocol';

const s: BodyState = { px: 2, py: 0.6, pz: 1000, qx: 0, qy: 0.6, qz: 0, qw: 0.8, vx: 1, vy: -3, vz: 12, wx: 0, wy: 4, wz: 0 };

describe('coastingWreckPose', () => {
  it('starts at the state and comes to rest a bounded distance on', () => {
    const flat = () => 0;
    const at0 = coastingWreckPose(s, 0, flat, newWorldPose());
    expect([at0.px, at0.py, at0.pz]).toEqual([2, 0.6, 1000]);
    const late = coastingWreckPose(s, 60, flat, newWorldPose());
    expect(late.pz).toBeCloseTo(1000 + 12 / 1.2, 3);
    expect(late.py).toBe(0.6); // no falling through the road
    expect([late.qy, late.qw]).toEqual([0.6, 0.8]);
  });

  it('keeps its height above a sloping road', () => {
    const slope = (z: number) => z * 0.05;
    const p = coastingWreckPose(s, 1, slope, newWorldPose());
    expect(p.py - slope(p.pz)).toBeCloseTo(0.6 - slope(1000), 9);
  });
});
