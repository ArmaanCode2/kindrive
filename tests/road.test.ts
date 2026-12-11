import { describe, expect, it } from 'vitest';
import { Road, ROAD } from '../src/world/road';

describe('Road shape', () => {
  it('is identical for the same seed and different for another seed', () => {
    const a = new Road(7);
    const b = new Road(7);
    const c = new Road(8);
    for (const z of [-500, 0, 123.4, 4000, 98765]) {
      expect(a.lateral(z)).toBe(b.lateral(z));
      expect(a.elevation(z)).toBe(b.elevation(z));
    }
    expect(a.lateral(5000)).not.toBe(c.lateral(5000));
  });

  it('is continuous across knot boundaries', () => {
    const r = new Road(3);
    for (const k of [400, 1600, 3200, -800]) {
      expect(Math.abs(r.lateral(k - 1e-6) - r.lateral(k + 1e-6))).toBeLessThan(1e-4);
      expect(Math.abs(r.elevation(k - 1e-6) - r.elevation(k + 1e-6))).toBeLessThan(1e-4);
    }
  });

  it('never curves tighter than a 600 m radius', () => {
    const r = new Road(11);
    const h = 0.5;
    let maxCurv = 0;
    for (let z = 0; z < 20000; z += 3.7) {
      const f2 = (r.lateral(z + h) - 2 * r.lateral(z) + r.lateral(z - h)) / (h * h);
      maxCurv = Math.max(maxCurv, Math.abs(f2));
    }
    expect(1 / maxCurv).toBeGreaterThanOrEqual(600);
  });

  it('keeps grades under 6%', () => {
    const r = new Road(5);
    for (let z = 0; z < 20000; z += 5) {
      expect(Math.abs(r.elevationSlope(z))).toBeLessThan(0.06);
    }
  });

  it('reports slopes that match finite differences', () => {
    const r = new Road(9);
    for (const z of [10, 777, 2500.5]) {
      const fd = (r.lateral(z + 0.01) - r.lateral(z - 0.01)) / 0.02;
      expect(r.lateralSlope(z)).toBeCloseTo(fd, 4);
    }
  });
});

describe('Lanes', () => {
  it('puts our carriageway on the right of the median (negative offsets) and the fast lane nearest the median', () => {
    expect(ROAD.laneOffset(3, -1)).toBeLessThan(0);
    expect(Math.abs(ROAD.laneOffset(3, -1))).toBeLessThan(Math.abs(ROAD.laneOffset(0, -1)));
  });

  it('spaces lane centres one lane width apart', () => {
    expect(ROAD.laneOffset(2, -1) - ROAD.laneOffset(3, -1)).toBeCloseTo(-ROAD.laneWidth, 9);
  });

  it('mirrors the oncoming carriageway', () => {
    for (let lane = 0; lane < ROAD.lanes; lane++) {
      expect(ROAD.laneOffset(lane, 1)).toBeCloseTo(-ROAD.laneOffset(lane, -1), 9);
    }
  });
});

describe('Road.pointAt', () => {
  it('offsets perpendicular to the road direction', () => {
    const r = new Road(21);
    const z = 1234;
    const centre = r.pointAt(z, 0);
    const side = r.pointAt(z, 5);
    const t = r.tangent(z);
    const dx = side.x - centre.x;
    const dz = side.z - centre.z;
    expect(dx * t.x + dz * t.z).toBeCloseTo(0, 6);
    expect(Math.hypot(dx, dz)).toBeCloseTo(5, 6);
  });

  it('puts positive offsets on the left of a car driving toward +Z', () => {
    const r = new Road(1);
    // Facing +Z with +Y up, the driver's left is +X.
    expect(r.pointAt(0, 5).x).toBeGreaterThan(r.pointAt(0, 0).x);
  });

  it('follows the road elevation', () => {
    const r = new Road(4);
    expect(r.pointAt(900, -3.3).y).toBeCloseTo(r.elevation(900), 9);
  });
});
