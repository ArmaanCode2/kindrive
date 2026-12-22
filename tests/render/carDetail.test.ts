import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { carDetails, outermost } from '../../src/render/carDetail';
import { playerCar } from '../../src/render/carModel';
import { Glows } from '../../src/render/glows';
import { RoadLights } from '../../src/render/roadLights';

/** A plain box of a car: 1.8 wide, 4.4 long, from 0.2 to 1 m. */
const box = new THREE.BoxGeometry(1.8, 0.8, 4.4).toNonIndexed().translate(0, 0.6, 0);

describe('outermost', () => {
  it('finds the back and the sides of a body, and nothing beside it', () => {
    const p = box.getAttribute('position').array;
    expect(outermost(p, 'rear', 0.3, 0.5)).toBeCloseTo(-2.2); expect(outermost(p, 'left', 1, 0.5)).toBeCloseTo(0.9); expect(outermost(p, 'right', 1, 0.5)).toBeCloseTo(-0.9);
    expect(outermost(p, 'rear', 1.2, 0.5)).toBeNaN(); expect(outermost(p, 'left', 0, 1.4)).toBeNaN();
  });
});

describe('carDetails', () => {
  it('lie just outside the body and face away from it', () => {
    const g = carDetails(box, 0.68, 0.85), p = g.getAttribute('position'), n = g.getAttribute('normal');
    expect(p.count).toBeGreaterThan(300);
    for (let i = 0; i < p.count; i++) {
      if (n.getZ(i) < -0.9) expect(p.getZ(i)).toBeCloseTo(-2.206, 4);
      else { expect(Math.abs(n.getX(i))).toBeGreaterThan(0.9); expect(p.getX(i)).toBeCloseTo(0.906 * Math.sign(n.getX(i)), 4); }
    }
  });
  it('are on the car and on its wreck, whatever the car', () => {
    for (const id of ['hatchback', 'sedan', 'sports'] as const) {
      const c = playerCar(id), black = (g: THREE.BufferGeometry) => { const p = g.getAttribute('position'), col = g.getAttribute('color'); let n = 0; for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.35 && p.getZ(i) < -1.9 && col.getX(i) < 0.03) n++; return n; };
      expect(black(c.body)).toBeGreaterThan(40); expect(black(c.whole)).toBeGreaterThan(40);
    }
  });
  it('put the third brake light on the back, where it glows only while braking', () => {
    const glows = new Glows(new THREE.Scene(), 2), lights = new RoadLights(glows), straight = new THREE.Quaternion(), at = new THREE.Vector3();
    for (const id of ['hatchback', 'sedan', 'sports'] as const) {
      const c = playerCar(id); expect(c.thirdLight!.z).toBeLessThan(-2); expect(c.thirdLight!.z).toBeGreaterThan(-2.25);
      glows.begin(); lights.level = 1; lights.car(c, at, straight, 10, 0); expect(glows.count).toBe(4);
      glows.begin(); lights.car(c, at, straight, 10, 1); expect(glows.count).toBe(7); // a bar of three small ones
    }
  });
});
