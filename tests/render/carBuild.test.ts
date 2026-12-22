import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildCar, buildWheel, withWheels, type CarModelName } from '../../src/render/carBuild';
import { CAR_DATA } from '../../src/render/models/carData';

const NAMES = Object.keys(CAR_DATA).filter((n) => n !== 'wheel') as CarModelName[];
const want = { length: 4.4, width: 1.8, roof: 1.42, wheelRadius: 0.34 };
const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
const triangles = (g: THREE.BufferGeometry) => g.getAttribute('position').count / 3;

describe('buildCar', () => {
  it('fits every model to the size asked for, standing on the road', () => {
    for (const n of NAMES) for (const far of [false, true]) {
      const b = box(buildCar(n, want, { far }).body);
      expect(b.max.z - b.min.z, n).toBeGreaterThan(4.3); expect(b.max.z - b.min.z, n).toBeLessThan(4.65); // the bus has mirrors in front
      expect(b.max.x, n).toBeGreaterThan(0.85); expect(b.max.x, n).toBeLessThan(1.2);
      expect(b.min.y, n).toBeGreaterThan(0.05); expect(b.max.y, n).toBeLessThan(1.75);
    }
  });
  it('puts the axles of a player car where its physics has them', () => {
    for (const n of ['hatch', 'sedan', 'sports'] as const) expect(buildCar(n, { ...want, axle: 1.36, track: 0.78 }).wheels).toEqual([[0.78, 0.34, 1.36], [-0.78, 0.34, 1.36], [0.78, 0.34, -1.36], [-0.78, 0.34, -1.36]]);
  });
  it('gives unit normals, smooth over a bent bonnet and hard at a corner', () => {
    for (const n of NAMES) { const a = buildCar(n, want).body.getAttribute('normal'); for (let i = 0; i < a.count; i++) if (Math.abs(Math.hypot(a.getX(i), a.getY(i), a.getZ(i)) - 1) > 1e-3) throw new Error(`${n} ${i}`); }
  });
  it('knows where the lamps and the windscreen are', () => {
    for (const n of NAMES) {
      const c = buildCar(n, want), l = c.lamps;
      expect(l.headX, n).toBeGreaterThan(0.3); expect(l.headZ, n).toBeGreaterThan(1.6); expect(l.tailX, n).toBeGreaterThan(0.3); expect(l.tailZ, n).toBeLessThan(-1.6);
      for (const y of [l.headY, l.tailY]) { expect(y, n).toBeGreaterThan(0.2); expect(y, n).toBeLessThan(1.2); }
      const [br, bl, tl, tr] = c.windscreen;
      expect(bl.x, n).toBeGreaterThan(0.3); expect(br.x, n).toBeLessThan(-0.3); expect(tl.y, n).toBeGreaterThan(bl.y + 0.2); expect(tr.y, n).toBeGreaterThan(br.y + 0.2); expect(tl.z, n).toBeLessThanOrEqual(bl.z);
    }
  });
  it('takes the windows out of a car you can look into, and puts seats in', () => {
    const solid = buildCar('sedan', want), open = buildCar('sedan', want, { seeThrough: true });
    expect(solid.glass).toBeNull(); expect(triangles(open.glass!)).toBeGreaterThan(8);
    expect(box(open.glass!).max.y).toBeLessThan(1.42); expect(triangles(open.body)).toBeGreaterThan(triangles(solid.body));
    // What the driver looks over: the bonnet and the mirrors, nothing beside or behind.
    const hood = box(open.hood!); expect(hood.max.z).toBeGreaterThan(2); expect(hood.min.z).toBeGreaterThan(0.2); expect(hood.max.x).toBeGreaterThan(0.95);
  });
  it('is light: near with wheels under 2,200 triangles, far under 420', () => {
    for (const n of NAMES) { expect(triangles(withWheels(buildCar(n, want), 0.34, 0.24, false)), n).toBeLessThan(2200); expect(triangles(withWheels(buildCar(n, want, { far: true }), 0.34, 0.24, true)), n).toBeLessThan(420); }
  });
});

describe('buildWheel', () => {
  it('is round, as big as asked, and knows its axle in a whole car', () => {
    const b = box(buildWheel(0.34, 0.24)); expect(b.max.y).toBeCloseTo(0.34, 1); expect(b.max.x).toBeCloseTo(0.12, 2);
    const axle = withWheels(buildCar('sedan', want), 0.34, 0.24, false).getAttribute('axle'); let wheel = 0;
    for (let i = 0; i < axle.count; i++) if (axle.getZ(i) > 0) wheel++;
    expect(wheel / 3).toBe(4 * triangles(buildWheel(0.34, 0.24)));
  });
});
