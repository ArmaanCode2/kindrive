// Sparks where a car rubs along a wall (P7C).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RoadEffects } from '../../src/render/roadEffects';
import { SPARKS, Sparks } from '../../src/render/sparks';
import { BARRIER_WALLS } from '../../src/world/chunkGeometry';
import { Road } from '../../src/world/road';

describe('sparks', () => {
  it('fly, fall, never through the road, and are gone within a second; no more than fit', () => {
    const parent = new THREE.Group(), s = new Sparks(parent), m = new THREE.Matrix4(), mesh = parent.children[0] as THREE.InstancedMesh; expect(mesh.visible).toBe(false);
    s.burst(new THREE.Vector3(1, 0.5, 2), new THREE.Vector3(0, 0, 20), 400, 10, 0.1); s.update(1 / 60); expect(s.active).toBe(SPARKS); expect(mesh.count).toBe(SPARKS); expect(mesh.visible).toBe(true);
    for (let f = 0; f < 60; f++) { s.update(1 / 60); for (let i = 0; i < mesh.count; i += 9) { mesh.getMatrixAt(i, m); expect(m.elements[13]).toBeGreaterThan(0.1); } }
    expect(s.active).toBe(0); expect(mesh.visible).toBe(false);
  });
  it('are fewer on Low, and stay in place when the origin moves', () => {
    const parent = new THREE.Group(), s = new Sparks(parent), mesh = parent.children[0] as THREE.InstancedMesh, m = new THREE.Matrix4(); s.setLimit(80); s.burst(new THREE.Vector3(0, 1, 500), new THREE.Vector3(), 300, 1, 0); s.update(0.001); expect(s.active).toBe(80);
    s.shiftZ(-1000); s.update(0); mesh.getMatrixAt(0, m); expect(m.elements[14]).toBeCloseTo(-500, 0); s.clear(); expect(s.active).toBe(0);
  });
  it('come from a car that rubs along the rail or the concrete at speed, on that side; not from one in its lane or standing', () => {
    const road = new Road(7), e = new RoadEffects(new THREE.Group() as unknown as THREE.Scene, road), z = 400, straight = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan(road.lateralSlope(z)));
    const run = (offset: number, speed: number) => { e.sparks.clear(); const q = road.pointAt(z, offset), v = new THREE.Vector3(0, 0, speed).applyQuaternion(straight); for (let i = 0; i < 6; i++) { e.begin(1 / 60, 0, 0); e.scrape(new THREE.Vector3(q.x, road.elevation(z) + 0.57, q.z), straight, v); e.sparks.update(1 / 60); } return e.sparks.active; };
    const rail = BARRIER_WALLS[2].offset - BARRIER_WALLS[2].halfWidth;
    expect(run(-(rail - 0.93), 30)).toBeGreaterThan(8); expect(run(-(BARRIER_WALLS[0].halfWidth + 0.93), 30)).toBeGreaterThan(8); expect(run(-7, 30)).toBe(0); expect(run(-(rail - 0.93), 3)).toBe(0);
  });
});
