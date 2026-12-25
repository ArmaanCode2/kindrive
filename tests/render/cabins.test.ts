// The hazard lights lie on the bodywork of every car: seen from outside, and not in the air.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_ORIGIN_HEIGHT } from '../../src/game/simulation';
import { HAZARD, hazardCorners } from '../../src/render/cabins';
import { playerCar } from '../../src/render/carModel';
import { CAR_IDS } from '../../src/vehicle/cars';
import { SHAPES } from '../../src/vehicle/shapes';
import { allCars } from '../allCars';

await allCars();

describe('hazard lights', () => {
  it.each(CAR_IDS)('lie on the bodywork of the %s', (id) => {
    const body = new THREE.Mesh(playerCar(id).body, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
    const corners = hazardCorners(id);
    expect(corners).toHaveLength(4);
    corners.forEach((m, i) => {
      const dir = i < 2 ? 1 : -1, at = new THREE.Vector3().setFromMatrixPosition(m);
      expect(at.x * (i % 2 === 0 ? 1 : -1), `light ${i}: its side`).toBeGreaterThan(0.4 * Math.min(1, SHAPES[id].width / 1.7)); // (a narrow car has them nearer to each other)
      expect(m.determinant()).toBeCloseTo(1, 5);
      for (const x of [-1, -0.5, 0, 0.5, 1]) for (const y of [-1, 0, 1]) {
        const over = (z: number): number => {
          const p = new THREE.Vector3(x * HAZARD.wide / 2, y * HAZARD.high / 2, dir * z * HAZARD.deep / 2).applyMatrix4(m);
          p.y += BODY_ORIGIN_HEIGHT;
          ray.set(new THREE.Vector3(p.x, p.y, dir * 5), new THREE.Vector3(0, 0, -dir));
          const hit = ray.intersectObject(body)[0];
          return hit ? (p.z - hit.point.z) * dir : Number.POSITIVE_INFINITY;
        };
        expect(over(1), `light ${i} at ${x}, ${y}: seen`).toBeGreaterThan(0);
        expect(over(-1), `light ${i} at ${x}, ${y}: not in the air`).toBeLessThan(0.05);
      }
    });
  });
});
