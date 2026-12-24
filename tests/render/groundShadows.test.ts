import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LOOKS, playerCar, trafficCar } from '../../src/render/carModel';
import { GroundShadows } from '../../src/render/groundShadows';
import { CAR_IDS } from '../../src/vehicle/cars';
import { Road } from '../../src/world/road';
import { allCars } from '../allCars';

await allCars();

const road = new Road(5), ORIGIN = 3000, scene = () => new THREE.Scene(), UP = new THREE.Vector3(0, 1, 0), ACROSS = new THREE.Vector3(1, 0, 0);
/** A car standing on the road at z, turned with it. */
function standing(z: number, offset: number): { pos: THREE.Vector3; rot: THREE.Quaternion } {
  const p = road.pointAt(z, offset);
  const rot = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan(road.lateralSlope(p.z))).multiply(new THREE.Quaternion().setFromAxisAngle(ACROSS, -Math.atan(road.elevationSlope(p.z))));
  return { pos: new THREE.Vector3(p.x, p.y, p.z - ORIGIN), rot };
}
const names = ['x', 'y', 'z', 'climb', 'fx', 'fz', 'low', 'top', 'wide', 'long', 'cabin', 'stands', 'track', 'front', 'rear', 'rearHalf'] as const;
const read = (s: GroundShadows, i = 0) => { const a = s.of(i); return Object.fromEntries(names.map((n, k) => [n, a[k]])) as Record<(typeof names)[number], number>; };

describe('the shadow under a car', () => {
  it('knows where every kind of car has its wheels: inside its outline, and lower than its roof', () => {
    for (const s of [...LOOKS.map((l) => trafficCar(l).stand), ...(CAR_IDS).map((id) => playerCar(id).stand)]) {
      expect(s.track + 0.05).toBeLessThan(s.width / 2); expect(s.track).toBeGreaterThan(s.width * 0.38);
      expect(s.front).toBeLessThan(s.length / 2 - 0.3); expect(s.rear - s.rearHalf).toBeGreaterThan(-s.length / 2 + 0.3); expect(s.tall).toBeGreaterThan(s.low + 0.8);
    }
  });
  it('lies on the road, as steep as it, for a car that stands on its wheels', () => {
    const s = new GroundShadows(scene(), 4), stand = playerCar('brz').stand;
    for (const z of [3100, 4870, 7311]) {
      const { pos, rot } = standing(z, -7); s.begin(road, ORIGIN); s.add(stand, pos, rot); s.add(stand, pos, rot, true); s.end();
      for (const i of [0, 1]) { const g = read(s, i); expect(Math.abs(g.y - pos.y)).toBeLessThan(0.05); expect(g.climb).toBeCloseTo(road.elevationSlope(z), 2); expect(g.stands).toBeGreaterThan(0.95); expect(g.low).toBeCloseTo(stand.low, 1); expect(g.long).toBeCloseTo(stand.length / 2, 1); expect(g.wide).toBeCloseTo(0.9, 1); }
    }
  });
  it('stays on the road under a car that flies, without its tyres, and goes when that is high up', () => {
    const s = new GroundShadows(scene(), 4), stand = playerCar('fortuner').stand, { pos, rot } = standing(3100, -7), ground = pos.y;
    s.begin(road, ORIGIN); pos.y = ground + 1.5; s.add(stand, pos, rot); pos.y = ground + 9; s.add(stand, pos, rot); s.end();
    expect(s.count).toBe(1); const g = read(s); expect(Math.abs(g.y - ground)).toBeLessThan(0.05); expect(g.low).toBeGreaterThan(1.4); expect(g.stands).toBe(0);
  });
  it('takes the outline of a car that lies on its side, or stands on its nose', () => {
    const s = new GroundShadows(scene(), 4), stand = playerCar('swift').stand, { pos, rot } = standing(3100, -7), at = pos.clone().addScaledVector(UP, 0.9);
    s.begin(road, ORIGIN);
    s.add(stand, at, rot.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)));
    s.add(stand, at.addScaledVector(UP, 1.4), rot.clone().multiply(new THREE.Quaternion().setFromAxisAngle(ACROSS, Math.PI / 2)));
    s.end();
    const side = read(s, 0), nose = read(s, 1);
    expect(side.wide).toBeLessThan(0.8); expect(side.long).toBeCloseTo(stand.length / 2, 1); expect(side.stands).toBe(0); expect(side.cabin).toBe(0);
    expect(nose.long).toBeLessThan(0.8); expect(nose.top - nose.low).toBeGreaterThan(3.6); for (const g of [side, nose]) expect(Math.hypot(g.fx, g.fz)).toBeCloseTo(1, 5);
  });
  it('never takes more cars than it has room for, and draws nothing without any', () => {
    const s = new GroundShadows(scene(), 2), stand = playerCar('brz').stand, { pos, rot } = standing(3100, -7);
    s.begin(road, ORIGIN); for (let i = 0; i < 5; i++) s.add(stand, pos, rot, true); s.end(); expect(s.count).toBe(2); expect(s.mesh.visible).toBe(true);
    s.begin(road, ORIGIN); s.end(); expect(s.count).toBe(0); expect(s.mesh.visible).toBe(false);
  });
});
