import { describe, expect, it } from 'vitest';
import { ROAD_SEED } from '../src/net/protocol';
import { intoPass } from '../src/world/regions';
import { Road, ROAD, ROAD_LINE, roadLineAt, roadLineFrom, roadSeedOf } from '../src/world/road';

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

  /** Radius of the bend at z, from the slopes (exact enough: the road is a cubic spline). */
  const radius = (r: Road, z: number) => { const h = 0.5, s = r.lateralSlope(z), k = (r.lateralSlope(z + h) - r.lateralSlope(z - h)) / (2 * h); return Math.pow(1 + s * s, 1.5) / Math.max(1e-9, Math.abs(k)); };

  it('really bends, both ways, but never tighter than 300 m (190 in the mountains) and never far off its direction', () => {
    for (const seed of [ROAD_SEED, 11, 12, 13]) {
      const r = new Road(seed); let n = 0, tight = 0, left = 0, right = 0, straight = 0, min = Infinity, high = Infinity, slope = 0;
      for (let z = 0; z < 60000; z += 7) {
        const R = radius(r, z); n++; if (intoPass(seed, z) > 0) high = Math.min(high, R); else min = Math.min(min, R); slope = Math.max(slope, Math.abs(r.lateralSlope(z)));
        if (R < 700) { tight++; if (r.lateralSlope(z + 1) > r.lateralSlope(z - 1)) left++; else right++; }
        if (R > 2000) straight++;
      }
      expect(min).toBeGreaterThan(300); expect(high).toBeGreaterThan(190); expect(slope).toBeLessThan(0.6);
      expect(tight / n).toBeGreaterThan(0.3); expect(straight / n).toBeGreaterThan(0.08); expect(straight / n).toBeLessThan(0.4);
      expect(left / tight).toBeGreaterThan(0.35); expect(right / tight).toBeGreaterThan(0.35);
    }
  });

  it('turns in and out of a bend smoothly: the sharpness never jumps', () => {
    const r = new Road(11); let before = Number.NaN;
    for (let z = 0; z < 20000; z += 1) {
      const k = (r.lateralSlope(z + 0.5) - r.lateralSlope(z - 0.5)); // 1 / m
      if (!Number.isNaN(before)) expect(Math.abs(k - before)).toBeLessThan(1 / 25000);
      before = k;
    }
  });

  it('every run has a road of its own, fit to drive: a bend soon, some to the left and some to the right first, no steep hill at the start', () => {
    let soon = 0, left = 0; const places = new Set<string>(), RUNS = 300;
    for (let run = 1; run <= RUNS; run++) {
      const r = new Road(roadSeedOf(run * 104729)); let first = Infinity;
      for (let z = 20; z < 800; z += 5) if (radius(r, z) < 700) { first = z; break; }
      if (first < 400) soon++; if (r.lateralBend(first) > 0) left++;
      places.add(`${r.lateral(1000).toFixed(1)} ${r.elevation(1000).toFixed(1)}`);
      for (let z = -400; z < 6000; z += 20) { expect(radius(r, z)).toBeGreaterThan(z < 1500 ? 300 : 190); expect(Math.abs(r.elevationSlope(z))).toBeLessThan(0.07); expect(Math.abs(r.lateralSlope(z))).toBeLessThan(0.6); }
    }
    expect(places.size).toBe(RUNS); expect(soon / RUNS).toBeGreaterThan(0.7); expect(left / RUNS).toBeGreaterThan(0.35); expect(left / RUNS).toBeLessThan(0.65);
  });

  it('a road that gets another number is the same as a new one with it', () => {
    const a = new Road(5), b = new Road(6); for (const z of [0, 500, 1234]) a.lateral(z);
    a.reseed(6); expect(a.seed).toBe(6);
    for (const z of [-300, 0, 499, 500, 1234, 9000]) expect([a.lateral(z), a.lateralSlope(z), a.lateralBend(z), a.elevation(z), a.elevationSlope(z)]).toEqual([b.lateral(z), b.lateralSlope(z), b.lateralBend(z), b.elevation(z), b.elevationSlope(z)]);
  });

  it('keeps grades under 7%, and has real hills', () => {
    const r = new Road(ROAD_SEED); let worst = 0, lo = Infinity, hi = -Infinity;
    for (let z = 0; z < 20000; z += 5) { worst = Math.max(worst, Math.abs(r.elevationSlope(z))); lo = Math.min(lo, r.elevation(z)); hi = Math.max(hi, r.elevation(z)); }
    expect(worst).toBeLessThan(0.07); expect(worst).toBeGreaterThan(0.03); expect(hi - lo).toBeGreaterThan(15);
  });

  it('gives the same values whatever was asked before', () => {
    const a = new Road(5), b = new Road(5), zs = [10, 9000, 11, -700, 424, 9001, 12];
    const once = zs.map((z) => [new Road(5).lateral(z), new Road(5).lateralSlope(z), new Road(5).elevation(z)]);
    zs.forEach((z, i) => expect([a.lateral(z), a.lateralSlope(z), a.elevation(z)]).toEqual(once[i]));
    for (const z of [...zs].reverse()) b.elevation(z);
    expect(b.lateral(9000)).toBe(a.lateral(9000));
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
    expect(ROAD.lanes).toBe(3);
    expect(ROAD.laneOffset(2, -1)).toBeLessThan(0);
    expect(Math.abs(ROAD.laneOffset(2, -1))).toBeLessThan(Math.abs(ROAD.laneOffset(0, -1)));
  });

  it('spaces lane centres one lane width apart', () => {
    expect(ROAD.laneOffset(1, -1) - ROAD.laneOffset(2, -1)).toBeCloseTo(-ROAD.laneWidth, 9);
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

describe('Road.levelAt', () => {
  it('gives the place in a lane exactly at a world distance', () => {
    const r = new Road(ROAD_SEED);
    for (let z = -40; z < 9000; z += 61) { const p = r.levelAt(z, -9.5); expect(p.z).toBe(z); expect(Math.abs(r.offsetAt(p.x, p.z) + 9.5)).toBeLessThan(0.03); }
  });
});

describe('Road.offsetAt', () => {
  it('is the other way round of pointAt, all over both carriageways', () => {
    const r = new Road(ROAD_SEED);
    for (let z = 0; z < 9000; z += 61) for (const off of [-12, -4, 0, 7, 13]) { const p = r.pointAt(z, off); expect(Math.abs(r.offsetAt(p.x, p.z) - off)).toBeLessThan(0.03); }
  });
});

describe('Road.landAt', () => {
  it('is the same as pointAt near the road, and never folds the land over itself inside a bend', () => {
    const r = new Road(11), a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 };
    for (let z = 0; z < 12000; z += 5) {
      r.landAt(z, 30, a); r.pointAt(z, 30, b); expect(a).toEqual(b);
      for (const off of [-390, -250, -140, 140, 250, 390]) { const near = r.landAt(z, off, a).z, next = r.landAt(z + 5, off, b).z; if (next - near < 1.5) throw new Error(`rows ${next - near} m apart at ${z}, ${off} m out`); }
    }
  });
});

describe('the line the shaders follow', () => {
  it('is within 0.6 m of the road from 600 m behind the camera to 1100 m ahead', () => {
    const r = new Road(ROAD_SEED); let worst = 0;
    for (let cam = 0; cam < 12000; cam += 137) {
      const from = roadLineFrom(cam), at = Float32Array.from({ length: ROAD_LINE.points }, (_, i) => r.lateral(from + i * ROAD_LINE.step));
      for (let z = cam - 600; z < cam + 1100; z += 11) worst = Math.max(worst, Math.abs(roadLineAt(at, from, z) - r.lateral(z)));
    }
    expect(worst).toBeLessThan(0.6);
  });
});

describe('Road.lateralBend', () => {
  it('is how fast the slope changes', () => {
    const r = new Road(9);
    for (const z of [10, 777, 2500.5]) expect(r.lateralBend(z)).toBeCloseTo((r.lateralSlope(z + 0.05) - r.lateralSlope(z - 0.05)) / 0.1, 6);
  });
});
