// Windshield damage (P4): crack masks drawn once at load, the exterior overlays, and the glass-shard
// burst of a crash. Pure parts and three.js objects only; no WebGL.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CRACK_H, CRACK_IMPACT_U, CRACK_IMPACT_V, CRACK_W, CRACKED, crackTexture, drawCracks, GLASS_SHARDS, GLASS_SHARDS_LOW, GlassShards, hitShift, HOLE,
  INTACT, SHARD_LIFE_S, SHARD_STRIDE, SHATTERED, stepShards, WindshieldDecals, windscreenOf,
} from '../../src/render/glass';
import { PLAYER_REST_HEIGHT } from '../../src/render/ghostWreck';
import { CAR_IDS, DEFAULT_CAR } from '../../src/vehicle/cars';
import { allCars } from '../allCars';

await allCars();

describe('the web of cracks', () => {
  const W = 512, H = 256, web = drawCracks(7, W, H);
  /** Channel `k` (0 few cracks, 1 all cracks, 2 number of the piece, 3 distance from the hit) at u, v. */
  const at = (u: number, v: number, k: number) => web[(Math.floor(v * (H - 1)) * W + Math.floor(u * (W - 1))) * 4 + k];
  const share = (k: number, over: number) => { let n = 0; for (let i = k; i < web.length; i += 4) if (web[i] > over) n++; return n / (W * H); };

  it('is the same for a seed and differs between seeds', () => {
    expect(drawCracks(7, 128, 64)).toEqual(drawCracks(7, 128, 64));
    expect(drawCracks(8, 128, 64)).not.toEqual(drawCracks(7, 128, 64));
  });

  it('a hard hit: a star before the driver, clear glass at the other side', () => {
    expect(CRACK_IMPACT_U).toBeGreaterThan(0.5); // u grows toward the car's +X (left, the driver's side)
    expect(at(CRACK_IMPACT_U, CRACK_IMPACT_V, 0)).toBeGreaterThan(200);
    expect(share(0, 100)).toBeGreaterThan(0.004); expect(share(0, 100)).toBeLessThan(0.1);
    for (const [u, v] of [[0.02, 0.05], [0.02, 0.95], [0.1, 0.5]]) expect(at(u, v, 0)).toBe(0);
  });

  it('a crash: many more cracks, to every edge, between many pieces', () => {
    expect(share(1, 100)).toBeGreaterThan(share(0, 100) * 2); expect(share(1, 100)).toBeLessThan(0.4);
    for (const u of [0.02, 0.3, 0.6, 0.98]) { let some = false; for (let v = 0; v < 1; v += 0.01) if (at(u, v, 1) > 100) some = true; expect(some, `cracks at ${u}`).toBe(true); }
    const numbers = new Set<number>(); for (let i = 2; i < web.length; i += 4) numbers.add(web[i]); expect(numbers.size).toBeGreaterThan(80);
  });

  it('the pieces round the hit are gone: a hole for a body, with glass left all round it', () => {
    let hole = 0, left = 0, right = 0, x0 = W, x1 = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const gone = web[(y * W + x) * 4 + 3] / 255 < HOLE; if (gone) { hole++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); } else if (x < CRACK_IMPACT_U * W) left++; else right++; }
    expect(hole / (W * H)).toBeGreaterThan(0.1); expect(hole / (W * H)).toBeLessThan(0.45); expect((x1 - x0) / W).toBeGreaterThan(0.3); expect((x1 - x0) / W).toBeLessThan(0.75); expect(left).toBeGreaterThan(0.2 * W * H); expect(right).toBeGreaterThan(0.02 * W * H);
  });

  it('is made once and shared', () => {
    const t = crackTexture(); expect(crackTexture()).toBe(t); expect(t).toBeInstanceOf(THREE.DataTexture); expect(t.image.width).toBe(CRACK_W); expect(t.image.height).toBe(CRACK_H); expect(t.generateMipmaps).toBe(true);
  });

  it('is hit a little elsewhere each time, before whoever sat there', () => {
    const at = new Set<number>(); for (let s = 0; s < 400; s++) { const u = CRACK_IMPACT_U + hitShift(s * 97); at.add(u); expect(u).toBeGreaterThan(0.6); expect(u).toBeLessThan(0.85); expect(CRACK_IMPACT_U + hitShift(s * 97, 1)).toBeLessThan(0.4); } expect(at.size).toBeGreaterThan(20);
  });
});

describe('windshield overlays (exterior)', () => {
  it('lies on the windscreen of each car, from the driver to the passenger side, leaning back', () => {
    for (const car of CAR_IDS) {
      const [br, bl, tl, tr] = windscreenOf(car);
      expect(bl.x - br.x).toBeGreaterThan(0.9); expect(bl.x - br.x).toBeLessThan(1.75);
      expect(tl.y - bl.y).toBeGreaterThan(0.25); expect(tr.y - br.y).toBeGreaterThan(0.25);
      expect(tl.z).toBeLessThan(bl.z - 0.1); expect(bl.y).toBeGreaterThan(0.1);
    }
  });

  it('draws the windscreens of all cars, whole or broken, in one instanced mesh per kind of car', () => {
    const parent = new THREE.Group(), decals = new WindshieldDecals(parent, 8); expect(parent.children).toHaveLength(CAR_IDS.length);
    const pos = new THREE.Vector3(1, 0.57, 2), rot = new THREE.Quaternion(), mesh = parent.children[CAR_IDS.indexOf(DEFAULT_CAR)] as THREE.InstancedMesh;
    decals.begin(); decals.add(pos, rot, INTACT); decals.add(pos, rot, CRACKED, DEFAULT_CAR, 0.05, 0.03); decals.add(pos, rot, SHATTERED, DEFAULT_CAR, 2, -0.04); decals.end();
    expect(mesh.count).toBe(3); expect(mesh.visible).toBe(true);
    const d = mesh.geometry.getAttribute('damage'); expect([d.getX(0), d.getX(1), d.getX(2)]).toEqual([INTACT, CRACKED, SHATTERED]); expect(d.getY(1)).toBeCloseTo(0.05, 6); expect(d.getZ(2)).toBeCloseTo(-0.04, 6);
    expect(mesh.geometry.getAttribute('uv')).toBeTruthy();
    for (let i = 0; i < 12; i++) decals.add(pos, rot, INTACT); // more than fit
    decals.begin(); decals.end(); expect(mesh.visible).toBe(false);
  });
});

describe('glass shards', () => {
  /** One shard: position, velocity, a spin axis, size; floor at y = 0. */
  function shard(s: Float32Array, i: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const o = i * SHARD_STRIDE;
    s.fill(0, o, o + SHARD_STRIDE);
    s[o] = x; s[o + 1] = y; s[o + 2] = z;
    s[o + 3] = vx; s[o + 4] = vy; s[o + 5] = vz;
    s[o + 6] = 0; s[o + 7] = 1; s[o + 8] = 0; // axis
    s[o + 10] = 12; // spin
    s[o + 11] = 0; // floor
    s[o + 12] = 0.04; // size
    s[o + 13] = 0; // age
  }

  it('fly, fall onto the road and never through it, then lie still', () => {
    const s = new Float32Array(4 * SHARD_STRIDE);
    shard(s, 0, 0, 1.2, 0, 2, 3, 25);
    shard(s, 1, 0, 1.0, 0, -3, 0, 18);
    shard(s, 2, 0, 0.9, 0, 0, -6, 5);
    let lastZ = 0;
    for (let f = 0; f < 120; f++) {
      expect(stepShards(s, 3, 1 / 60)).toBe(3);
      for (let i = 0; i < 3; i++) expect(s[i * SHARD_STRIDE + 1]).toBeGreaterThanOrEqual(0);
      lastZ = s[2];
    }
    expect(lastZ).toBeGreaterThan(5); // carried forward by the car's speed
    for (let f = 0; f < 60; f++) stepShards(s, 3, 1 / 60);
    const z = s[2];
    stepShards(s, 3, 1 / 60);
    expect(s[2]).toBe(z); // at rest
    expect(s[3]).toBe(0);
    expect(s[4]).toBe(0);
  });

  it('disappear after their lifetime; a zero step changes nothing', () => {
    const s = new Float32Array(SHARD_STRIDE);
    shard(s, 0, 0, 1, 0, 0, 0, 10);
    const copy = s.slice();
    stepShards(s, 1, 0);
    expect(s).toEqual(copy);
    let alive = 1;
    for (let t = 0; t < SHARD_LIFE_S + 0.5; t += 0.1) alive = stepShards(s, 1, 0.1);
    expect(alive).toBe(0);
  });

  it('bursts Low and Mid/High counts into one instanced mesh, carried with the floating origin', () => {
    const parent = new THREE.Group();
    const shards = new GlassShards(parent);
    expect(parent.children).toHaveLength(1);
    const mesh = parent.children[0] as THREE.InstancedMesh;
    expect(mesh.visible).toBe(false);
    const pos = new THREE.Vector3(0, PLAYER_REST_HEIGHT, 100), rot = new THREE.Quaternion(), vel = new THREE.Vector3(0, 0, 20);
    shards.setPerBurst(GLASS_SHARDS_LOW);
    shards.burst(pos, rot, vel, 1);
    shards.update(1 / 60);
    expect(shards.active).toBe(GLASS_SHARDS_LOW);
    expect(mesh.visible).toBe(true);
    shards.setPerBurst(GLASS_SHARDS);
    shards.burst(pos, rot, vel, 2);
    shards.update(1 / 60);
    expect(shards.active).toBe(Math.min(shards.capacity, GLASS_SHARDS_LOW + GLASS_SHARDS));
    // Every shard starts at the windshield, ahead of the body origin, and above the road.
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      expect(p.y).toBeGreaterThan(0);
      expect(p.z).toBeGreaterThan(100);
      expect(p.z).toBeLessThan(103);
    }
    mesh.getMatrixAt(0, m);
    const before = new THREE.Vector3().setFromMatrixPosition(m);
    shards.shiftZ(-50);
    shards.update(0);
    mesh.getMatrixAt(0, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).z).toBeCloseTo(before.z - 50, 4);
    for (let t = 0; t < SHARD_LIFE_S + 1; t += 0.1) shards.update(0.1);
    expect(shards.active).toBe(0);
    expect(mesh.visible).toBe(false);
  });

  it('is the same burst for the same seed', () => {
    const run = (seed: number) => {
      const parent = new THREE.Group();
      const shards = new GlassShards(parent);
      shards.burst(new THREE.Vector3(0, 0.57, 0), new THREE.Quaternion(), new THREE.Vector3(0, 0, 15), seed);
      shards.update(0.2);
      const m = new THREE.Matrix4();
      (parent.children[0] as THREE.InstancedMesh).getMatrixAt(5, m);
      return new THREE.Vector3().setFromMatrixPosition(m);
    };
    expect(run(3).distanceTo(run(3))).toBe(0);
    expect(run(3).distanceTo(run(4))).toBeGreaterThan(0);
  });
});
