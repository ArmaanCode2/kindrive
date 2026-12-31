// The glow of lamps that are a row or a line (roadLights.ts): what is least left of it goes with the lamp, over a pushed-in nose and beside an indicator.
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Glows } from '../../src/render/glows';
import type { Look } from '../../src/render/models/pack';
import { loadCar, packOf, playerCar } from '../../src/render/playerModels';
import { RoadLights } from '../../src/render/roadLights';
import { PICTURED } from '../../src/render/skins';
import type { CarId } from '../../src/vehicle/cars';

beforeAll(async () => { for (const id of [...PICTURED, 'swift'] as CarId[]) await loadCar(id, 2); });
const at = new THREE.Vector3(), straight = new THREE.Quaternion();
/** How much light stands before the car and behind it, by day, `far` metres off. */
function seen(id: CarId, white: number, far = 8, brake = 0): { ahead: number; behind: number } {
  const sum = { ahead: 0, behind: 0 }, glows = { add: (_x: number, _y: number, z: number, _s: number, r: number, g: number, b: number) => { sum[z > 0 ? 'ahead' : 'behind'] += r + g + b; }, addPool() {}, addStreak() {} } as unknown as Glows;
  new RoadLights(glows).car(playerCar(id, 2), at, straight, far, brake, false, white);
  return sum;
}

describe('lamps that glow by day', () => {
  for (const id of PICTURED) it(`${id}: glow ahead and behind, more behind while braking`, () => {
    const s = seen(id, 1); expect(s.ahead).toBeGreaterThan(0.5); expect(s.behind).toBeGreaterThan(0.1); expect(seen(id, 1, 8, 1).behind).toBeGreaterThan(s.behind);
  });
  for (const id of PICTURED) it(`${id}: nothing hangs over a nose that is pushed in, and an indicator beside them is not outshone`, () => {
    expect(seen(id, 0).ahead).toBe(0); expect(seen(id, 0.05).ahead).toBeLessThan(0.1 * seen(id, 1).ahead); expect(seen(id, 0).behind).toBeCloseTo(seen(id, 1).behind);
  });
  for (const id of PICTURED) it(`${id}: they fade with the distance, not at once`, () => {
    const near = seen(id, 1, 12), mid = seen(id, 1, 30), far = seen(id, 1, 41);
    for (const k of ['ahead', 'behind'] as const) { expect(mid[k]).toBeLessThan(0.6 * near[k]); expect(far[k]).toBeLessThan(0.1 * near[k]); }
  });
  it('m4: has no white lamps: what it throws ahead is red from everywhere, by night, too; every other car\'s is white', () => {
    for (const id of ['m4', 'swift'] as CarId[]) for (const far of [3, 10, 25, 41, 60, 120, 200]) {
      const sum = [0, 0, 0], glows = { add: (_x: number, _y: number, z: number, _s: number, r: number, g: number, b: number) => { if (z > 0) { sum[0] += r; sum[1] += g; sum[2] += b; } }, addPool() {}, addStreak() {} } as unknown as Glows;
      const lights = new RoadLights(glows); lights.level = 1; lights.dark = 1; lights.car(playerCar(id, 2), at, straight, far, 0);
      expect(sum[0], `${id} ${far}`).toBeGreaterThan(0.3); if (id === 'm4') { expect(sum[1]).toBeLessThan(0.05 * sum[0]); expect(sum[2]).toBeLessThan(0.05 * sum[0]); } else expect(sum[1]).toBeGreaterThan(0.8 * sum[0]);
    }
    expect((packOf('m4').looks as readonly Look[]).every((l) => l.surface[1] === 0)).toBe(true); // (nor does a part of the model itself burn white)
  });
  it('no other car has any by day', () => { expect(seen('swift', 1)).toEqual({ ahead: 0, behind: 0 }); });
});
