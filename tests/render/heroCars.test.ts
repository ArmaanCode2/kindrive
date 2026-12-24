import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { trafficCar } from '../../src/render/carModel';
import { HERO_WHEEL, heroWhole } from '../../src/render/heroCars';

const CARS = ['hatchback', 'sedan', 'sports'] as const;
const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
const triangles = (g: THREE.BufferGeometry) => g.index!.count / 3;

describe('the detailed cars of the traffic', () => {
  it('get lighter from level to level, with sound meshes', () => {
    for (const id of CARS) {
      expect(triangles(heroWhole(id, 2))).toBeLessThan(5500); expect(triangles(heroWhole(id, 3))).toBeLessThan(1250);
      const g = heroWhole(id, 3), n = g.getAttribute('normal'), count = g.getAttribute('position').count; let worst = 0;
      for (const i of g.index!.array) worst = Math.max(worst, i); expect(worst).toBeLessThan(count);
      for (let i = 0; i < count; i += 7) expect(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1)).toBeLessThan(0.03);
    }
  });
  it('drive in the traffic too, as big as the box that collides', () => {
    for (const [look, length] of [['hatch', 3.9], ['sedan', 4.6], ['roadster', 4.6]] as const) { const c = trafficCar(look); for (const g of [c.near, c.far]) { const b = box(g); expect(Math.abs(b.max.z - b.min.z - length), look).toBeLessThan(0.2); expect(b.min.y).toBeGreaterThan(-0.02); expect(b.min.y).toBeLessThan(0.06); let turning = 0; const a = g.getAttribute('axle'); for (let i = 0; i < a.count; i++) if (a.getZ(i) > 0) turning++; expect(turning).toBeGreaterThan(80); } }
    expect(HERO_WHEEL.sedan.radius).toBeGreaterThan(0.34);
  });
});
