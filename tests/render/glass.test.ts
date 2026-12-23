// Windshield damage (P4): crack masks drawn once at load, the exterior overlays, and the glass-shard
// burst of a crash. Pure parts and three.js objects only; no WebGL.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CRACK_H, CRACK_IMPACT_U, CRACK_IMPACT_V, CRACK_W, CRACKED, drawCrackMask, GLASS_SHARDS, GLASS_SHARDS_LOW, GlassShards,
  glassTextures, INTACT, SHARD_LIFE_S, SHARD_STRIDE, SHATTERED, stepShards, WindshieldDecals, windscreenOf,
} from '../../src/render/glass';
import { PLAYER_REST_HEIGHT } from '../../src/render/ghostWreck';
import { CAR_IDS, DEFAULT_CAR } from '../../src/vehicle/cars';

const coverage = (m: Uint8Array) => m.reduce((n, a) => n + (a > 0 ? 1 : 0), 0) / m.length;
const at = (m: Uint8Array, u: number, v: number) => m[Math.floor(v * (CRACK_H - 1)) * CRACK_W + Math.floor(u * (CRACK_W - 1))];

describe('crack masks', () => {
  const cracked = drawCrackMask(CRACKED, 7, CRACK_W, CRACK_H, new Uint8Array(CRACK_W * CRACK_H));
  const shattered = drawCrackMask(SHATTERED, 7, CRACK_W, CRACK_H, new Uint8Array(CRACK_W * CRACK_H));

  it('is deterministic for a seed and differs between seeds', () => {
    const again = drawCrackMask(CRACKED, 7, CRACK_W, CRACK_H, new Uint8Array(CRACK_W * CRACK_H));
    expect(again).toEqual(cracked);
    const other = drawCrackMask(CRACKED, 8, CRACK_W, CRACK_H, new Uint8Array(CRACK_W * CRACK_H));
    expect(other).not.toEqual(cracked);
  });

  it('crack: a star round an opaque impact point on the driver side, clear glass far from it', () => {
    expect(CRACK_IMPACT_U).toBeGreaterThan(0.5); // u grows toward the car's +X (left, the driver's side)
    expect(at(cracked, CRACK_IMPACT_U, CRACK_IMPACT_V)).toBeGreaterThan(200);
    const c = coverage(cracked);
    expect(c).toBeGreaterThan(0.01);
    expect(c).toBeLessThan(0.12);
    for (const [u, v] of [[0.02, 0.05], [0.02, 0.95], [0.15, 0.5]]) expect(at(cracked, u, v)).toBe(0);
  });

  it('shatter: denser cracks over a milky haze across the whole pane', () => {
    expect(coverage(shattered)).toBeGreaterThan(0.95);
    let strong = 0, strongCracked = 0;
    for (let i = 0; i < shattered.length; i++) {
      if (shattered[i] > 120) strong++;
      if (cracked[i] > 120) strongCracked++;
    }
    expect(strong).toBeGreaterThan(strongCracked * 2);
    expect(at(shattered, CRACK_IMPACT_U, CRACK_IMPACT_V)).toBeGreaterThan(200);
  });

  it('builds the two textures once and shares them', () => {
    const a = glassTextures(), b = glassTextures();
    expect(a).toBe(b);
    expect(a.cracked).toBeInstanceOf(THREE.DataTexture);
    expect(a.cracked.image.width).toBe(CRACK_W);
    expect(a.shattered.image.height).toBe(CRACK_H);
    // RGBA: alpha carries the mask.
    const data = a.cracked.image.data as Uint8Array;
    const i = (Math.floor(CRACK_IMPACT_V * (CRACK_H - 1)) * CRACK_W + Math.floor(CRACK_IMPACT_U * (CRACK_W - 1))) * 4;
    expect(data[i + 3]).toBeGreaterThan(200);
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

  it('draws cracked and shattered cars in one instanced mesh each per kind of car, nothing when intact', () => {
    const parent = new THREE.Group();
    const decals = new WindshieldDecals(parent, 8);
    expect(parent.children).toHaveLength(2 * CAR_IDS.length);
    const pos = new THREE.Vector3(1, 0.57, 2), rot = new THREE.Quaternion();
    decals.begin();
    decals.add(pos, rot, INTACT);
    decals.add(pos, rot, CRACKED);
    decals.add(pos, rot, SHATTERED);
    decals.add(pos, rot, SHATTERED);
    decals.end();
    const [crackedMesh, shatteredMesh] = parent.children.slice(2 * CAR_IDS.indexOf(DEFAULT_CAR)) as THREE.InstancedMesh[];
    expect(crackedMesh.count).toBe(1);
    expect(shatteredMesh.count).toBe(2);
    decals.begin();
    decals.end();
    expect(crackedMesh.visible).toBe(false);
    expect(shatteredMesh.visible).toBe(false);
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
