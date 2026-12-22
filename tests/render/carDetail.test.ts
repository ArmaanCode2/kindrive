import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { carDetails, outermost } from '../../src/render/carDetail';
import { playerCar } from '../../src/render/carModel';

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
  it('give every player car a third brake light in the middle that burns with the others', () => {
    for (const id of ['hatchback', 'sedan', 'sports'] as const) {
      const g = playerCar(id).body, p = g.getAttribute('position'), s = g.getAttribute('surface'); let lit = 0;
      for (let i = 0; i < p.count; i++) if (s.getZ(i) > 0.9 && Math.abs(p.getX(i)) < 0.16 && p.getZ(i) < -1.9) lit++;
      expect(lit).toBeGreaterThan(5);
    }
  });
});
