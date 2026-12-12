import { describe, expect, it } from 'vitest';
import { headFromLook, scaleLook, smoothAngle, wrapAngle } from '../../src/game/look';

describe('head direction from free-look', () => {
  const out = { yaw: 0, pitch: 0 };

  it('sends the cockpit free-look angles (yaw positive = left, pitch positive = up)', () => {
    headFromLook('cockpit', 0.8, -0.3, out);
    expect(out.yaw).toBeCloseTo(0.8, 9);
    expect(out.pitch).toBeCloseTo(-0.3, 9);
  });

  it('looks straight ahead in the chase views (free-look there orbits the camera, not the head)', () => {
    headFromLook('chase', 1.2, 0.4, out);
    expect(out).toEqual({ yaw: 0, pitch: 0 });
    headFromLook('wide', -1, 0.2, out);
    expect(out).toEqual({ yaw: 0, pitch: 0 });
  });

  it('clamps to what the head-direction frame can carry', () => {
    headFromLook('cockpit', 9, 3, out);
    expect(out.yaw).toBeCloseTo(Math.PI, 9);
    expect(out.pitch).toBeCloseTo(Math.PI / 2, 9);
    headFromLook('cockpit', Number.NaN, Number.NaN, out);
    expect(out).toEqual({ yaw: 0, pitch: 0 });
  });
});

describe('angle smoothing', () => {
  it('wraps angles into (-PI, PI]', () => {
    expect(wrapAngle(3 * Math.PI / 2)).toBeCloseTo(-Math.PI / 2, 9);
    expect(wrapAngle(-3 * Math.PI / 2)).toBeCloseTo(Math.PI / 2, 9);
    expect(wrapAngle(0.5)).toBeCloseTo(0.5, 9);
  });

  it('approaches the received direction smoothly, the short way round', () => {
    const a = smoothAngle(0, 1, 1 / 60);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(1);
    // From just left of behind to just right of behind: through PI, not through 0.
    const b = smoothAngle(3.0, -3.0, 1 / 60);
    expect(Math.abs(b)).toBeGreaterThan(3.0);
    // Converges.
    let c = 0;
    for (let i = 0; i < 120; i++) c = smoothAngle(c, 1, 1 / 60);
    expect(c).toBeCloseTo(1, 3);
    // No time, no change; a long frame lands on the target.
    expect(smoothAngle(0.2, 1, 0)).toBe(0.2);
    expect(smoothAngle(0.2, 1, 10)).toBeCloseTo(1, 6);
  });
});

describe('mouse look settings', () => {
  it('scales both axes by the sensitivity and inverts the vertical one only', () => {
    const out = { x: 0, y: 0 };
    scaleLook(0.01, 0.02, 2, false, out);
    expect(out.x).toBeCloseTo(0.02, 9);
    expect(out.y).toBeCloseTo(0.04, 9);
    scaleLook(0.01, 0.02, 1, true, out);
    expect(out.x).toBeCloseTo(0.01, 9);
    expect(out.y).toBeCloseTo(-0.02, 9);
  });
});
