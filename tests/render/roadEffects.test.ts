import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { WheelState } from '../../src/game/snapshot';
import { playerCar } from '../../src/render/carModel';
import { noisePixels, NOISE_SIZE } from '../../src/render/noise';
import { MAX_PUFFS, Puffs } from '../../src/render/puffs';
import { MAX_DROPS, Rain } from '../../src/render/rain';
import { RoadEffects } from '../../src/render/roadEffects';
import { MAX_MARKS, SkidMarks } from '../../src/render/skids';
import { Road } from '../../src/world/road';
import { allCars } from '../allCars';

await allCars();

const CAR = playerCar('fortuner');
const fog = new THREE.Fog(0, 100, 400);
const wheels = (slide: number): WheelState[] => [0, 1, 2, 3].map((i) => ({ x: i % 2 ? -0.78 : 0.78, y: -0.2, z: i < 2 ? 1.36 : -1.36, spin: 0, steer: 0, slide }));
const straight = new THREE.Quaternion();

describe('SkidMarks', () => {
  const setup = () => { const scene = new THREE.Scene(), marks = new SkidMarks(scene, 32); marks.clear(5000); return marks; };
  const corners = (m: SkidMarks, piece: number) => Array.from((m.mesh.geometry.getAttribute('position').array as Float32Array).slice(piece * 12, piece * 12 + 12));

  it('draws nothing for rolling wheels', () => {
    const m = setup();
    for (let z = 0; z < 50; z++) m.mark(0, 0, 0, 5000 + z, 0);
    m.update(5000, fog);
    expect(m.count).toBe(0); expect(m.mesh.visible).toBe(false);
  });

  it('lays connected pieces behind a sliding wheel, as wide as the tyre', () => {
    const m = setup();
    for (let z = 0; z <= 5; z++) m.mark(0, 2, 0.1, 5000 + z, 0.5);
    m.update(5000, fog);
    expect(m.count).toBe(5);
    const a = corners(m, 0), b = corners(m, 1);
    expect(b.slice(0, 6)).toEqual(a.slice(6)); // the second starts where the first ends
    expect(Math.abs(a[0] - a[3])).toBeCloseTo(0.24);
    expect(a[2]).toBeCloseTo(0); expect(a[8]).toBeCloseTo(1); // numbers stay small: relative to the start of the run
  });

  it('starts a new strip after the wheel rolled, or was put somewhere else', () => {
    const m = setup();
    m.mark(0, 0, 0, 5000, 0.5); m.mark(0, 0, 0, 5001, 0.5); expect(m.count).toBe(1);
    m.mark(0, 0, 0, 5002, 0); m.mark(0, 0, 0, 5003, 0.5); expect(m.count).toBe(1);
    m.mark(0, 0, 0, 5400, 0.5); expect(m.count).toBe(1);
  });

  it('reuses its oldest pieces and moves with the floating origin', () => {
    const m = setup();
    for (let z = 0; z <= MAX_MARKS + 50; z++) m.mark(0, 0, 0, 5000 + z, 0.5);
    m.update(5000, fog); expect(m.count).toBe(MAX_MARKS); expect(m.mesh.position.z).toBe(0);
    expect(corners(m, 0)[2]).toBeCloseTo(MAX_MARKS);
    m.update(6000, fog); expect(m.mesh.position.z).toBe(-1000);
  });

  it('keeps its numbers small on a long drive, and the marks where they are', () => {
    const m = setup();
    for (let z = 5000; z < 5010; z++) m.mark(0, 0, 0, z, 0.5);
    const at = (piece: number) => { m.update(0, fog); return corners(m, piece)[2] + m.mesh.position.z; };
    const first = at(0);
    for (let z = 5010; z < 40_000; z += 500) for (let k = 0; k < 4; k++) m.mark(0, 0, 0, z + k, 0.5); // a jump, then a short slide
    expect(m.count).toBeGreaterThan(100);
    expect(at(0)).toBeCloseTo(first, 1);
    expect(Math.abs(corners(m, m.count - 1)[2])).toBeLessThan(5000);
  });
});

describe('Puffs', () => {
  const add = (p: Puffs, life = 1) => p.add(0, 0, 0, 0, 1, 0, life, 0.3, 1, 0.3, 1);
  it('fade away after their life, and never exceed the limit of the level', () => {
    const p = new Puffs(new THREE.Scene()); p.setLimit(50);
    for (let i = 0; i < 200; i++) add(p);
    p.update(0.01, 1, 1, 1, fog); expect(p.alive).toBe(50);
    for (let i = 0; i < 12; i++) p.update(0.1, 1, 1, 1, fog);
    expect(p.alive).toBe(0);
  });
  it('are forgotten by clear, and survive a limit of zero', () => {
    const p = new Puffs(new THREE.Scene()); add(p); p.update(0.01, 1, 1, 1, fog); expect(p.alive).toBe(1);
    p.clear(); p.update(0.01, 1, 1, 1, fog); expect(p.alive).toBe(0);
    p.setLimit(0); add(p); p.update(0.01, 1, 1, 1, fog); expect(p.alive).toBe(0);
    p.setLimit(MAX_PUFFS * 9); add(p); p.update(0.01, 1, 1, 1, fog); expect(p.alive).toBe(1);
  });
});

describe('RoadEffects', () => {
  const setup = () => { const scene = new THREE.Scene(), e = new RoadEffects(scene, new Road(4)); e.newRun(0); return e; };
  const drive = (e: RoadEffects, wet: number, slide: number, seconds: number) => {
    const pos = new THREE.Vector3(), vel = new THREE.Vector3(0, 0, 20);
    for (let t = 0; t < seconds; t += 1 / 60) {
      e.begin(1 / 60, wet, 0); pos.z = t * 20;
      e.wheels(0, pos, straight, vel, wheels(slide));
      e.spray(CAR, pos, straight, 20, 10);
      e.puffs.update(1 / 60, 1, 1, 1, fog);
    }
    e.marks.update(0, fog);
  };
  it('a rolling car on a dry road leaves nothing', () => { const e = setup(); drive(e, 0, 0, 2); expect([e.marks.count, e.puffs.alive]).toEqual([0, 0]); });
  it('a sliding car leaves marks and smoke', () => { const e = setup(); drive(e, 0, 1, 1); expect(e.marks.count).toBeGreaterThan(80); expect(e.puffs.alive).toBeGreaterThan(20); });
  it('a car on a wet road throws spray, a parked or distant one does not', () => {
    const e = setup(); drive(e, 1, 0, 1); expect(e.puffs.alive).toBeGreaterThan(10); expect(e.marks.count).toBe(0);
    const q = setup(), at = new THREE.Vector3();
    for (let i = 0; i < 300; i++) { q.begin(1 / 60, 1, 0); q.spray(CAR, at, straight, 2, 10); q.spray(CAR, at, straight, 30, 500); }
    q.puffs.update(1 / 60, 1, 1, 1, fog); expect(q.puffs.alive).toBe(0);
  });
});

describe('Rain', () => {
  it('shows more streaks in heavier rain, none in dry weather, and never more than there are', () => {
    const scene = new THREE.Scene(), rain = new Rain(scene), cam = new THREE.PerspectiveCamera(), v = new THREE.Vector3(0, 0, 1);
    const mesh = scene.children[0] as THREE.Mesh, g = mesh.geometry as THREE.InstancedBufferGeometry;
    rain.update(0, 1500, cam, v, v, 900); expect(mesh.visible).toBe(false);
    rain.update(0.4, 1500, cam, v, v, 900); const light = g.instanceCount; expect(light).toBeGreaterThan(300);
    rain.update(1, 1500, cam, v, v, 900); expect(g.instanceCount).toBeGreaterThan(light); expect(g.instanceCount).toBeLessThanOrEqual(1500);
    rain.update(1, 1e6, cam, v, v, 900); expect(g.instanceCount).toBe(MAX_DROPS);
  });
});

describe('noisePixels', () => {
  it('is the same every time, tiles without a seam, and uses its range', () => {
    const a = noisePixels(1), n = NOISE_SIZE; expect(noisePixels(1)).toEqual(a);
    let seam = 0, inside = 0, lo = 255, hi = 0;
    for (let y = 0; y < n; y++) {
      seam += Math.abs(a[y * n * 4] - a[(y * n + n - 1) * 4]); inside += Math.abs(a[(y * n + 100) * 4] - a[(y * n + 101) * 4]);
      for (let x = 0; x < n; x++) { lo = Math.min(lo, a[(y * n + x) * 4]); hi = Math.max(hi, a[(y * n + x) * 4]); }
    }
    expect(seam).toBeLessThan(inside * 2 + n); expect(lo).toBeLessThan(80); expect(hi).toBeGreaterThan(175);
  });
});
