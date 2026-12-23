import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { playerWheel } from '../../src/render/carModel';
import { geometry, HERO_WHEEL, heroWheel, heroWhole, loadHeroFine, MAT, type Raw } from '../../src/render/heroCars';
import { tyre, well } from '../../src/render/tyres';

beforeAll(async () => { await loadHeroFine(); });

const CARS = ['hatchback', 'sedan', 'sports'] as const, LEVELS = [0, 1, 2, 3];
/** Every triangle looks the way its normals point. */
function backward(r: Raw): number {
  let wrong = 0; const v = (i: number) => new THREE.Vector3(r.p[i * 3], r.p[i * 3 + 1], r.p[i * 3 + 2]), n = (i: number) => new THREE.Vector3(r.n[i * 3], r.n[i * 3 + 1], r.n[i * 3 + 2]);
  for (let t = 0; t < r.t.length; t += 3) {
    const [a, b, c] = [r.t[t], r.t[t + 1], r.t[t + 2]], face = v(b).sub(v(a)).cross(v(c).sub(v(a)));
    if (face.length() > 1e-9 && face.dot(n(a).add(n(b)).add(n(c))) < 0) wrong++;
  }
  return wrong;
}

describe('the tyres', () => {
  it('have the size the car needs, round and never larger', () => {
    for (const id of CARS) for (const level of LEVELS) for (const fast of [false, true]) {
      const w = HERO_WHEEL[id], r = tyre(w, level, fast); let far = 0, wide = 0;
      for (let i = 0; i < r.p.length; i += 3) { far = Math.max(far, Math.hypot(r.p[i + 1], r.p[i + 2])); wide = Math.max(wide, Math.abs(r.p[i])); }
      expect(far).toBeLessThanOrEqual(w.radius + 1e-6); expect(far).toBeGreaterThan(w.radius - (level > 1 ? 0.01 : 0.002)); expect(wide).toBeCloseTo(w.width / 2, 2);
      expect(Math.max(...r.t)).toBeLessThan(r.m.length); expect(r.m.length).toBeLessThan(65536);
    }
  });
  it('are seen from outside, not from within', () => {
    for (const level of LEVELS) for (const fast of [false, true]) { expect(backward(tyre(HERO_WHEEL.sports, level, fast))).toBe(0); expect(backward(well(HERO_WHEEL.sports, level))).toBe(0); }
  });
  it('have blocks with dark grooves between them near by, and only the grooves that run round at speed', () => {
    const count = (r: Raw) => r.t.length / 3, still = tyre(HERO_WHEEL.sports, 0), fast = tyre(HERO_WHEEL.sports, 0, true);
    expect(count(still)).toBeGreaterThan(count(fast) * 1.2);
    for (const r of [still, fast]) { const tread = [...r.a].filter((_, i) => r.m[i] === MAT.tread); expect(Math.max(...tread)).toBeGreaterThan(200); expect(Math.min(...tread)).toBeLessThan(50); }
  });
});

describe('a wheel', () => {
  it('gets lighter from level to level', () => {
    for (const id of CARS) {
      const n = LEVELS.map((l) => heroWheel(id, l).index!.count / 3);
      expect(n[0], id).toBeLessThan(13000); expect(n[1], id).toBeLessThan(5000); expect(n[2], id).toBeLessThan(700); expect(n[3], id).toBeLessThan(190);
    }
  });
  it('has a caliper that stays behind when the wheel turns, and none in the blur', () => {
    const still = (g: THREE.BufferGeometry) => { const a = g.getAttribute('axle'); let n = 0; for (let i = 0; i < a.count; i++) if (a.getZ(i) < 0) n++; return n; };
    expect(still(playerWheel('sports', 1))).toBeGreaterThan(50); expect(still(playerWheel('hatchback', 1))).toBeGreaterThan(50);
    expect(still(playerWheel('sports', 1, true))).toBe(0); expect(still(heroWhole('sports', 2))).toBe(0);
  });
  it('is as big at speed as standing, and lighter to draw', () => {
    for (const id of CARS) for (const level of [0, 1]) {
      const [a, b] = [false, true].map((fast) => { const g = heroWheel(id, level, fast); g.computeBoundingBox(); return g; });
      expect(b.boundingBox!.max.y).toBeCloseTo(a.boundingBox!.max.y, 2); expect(b.boundingBox!.max.x).toBeLessThan(a.boundingBox!.max.x + 0.02); expect(b.index!.count).toBeLessThan(a.index!.count);
    }
    expect(geometry(tyre(HERO_WHEEL.sedan, 3)).getAttribute('axle').count).toBeGreaterThan(0);
  });
});
