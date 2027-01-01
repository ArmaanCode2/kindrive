import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { PhysicsWorld } from '../src/physics/physics';
import { LiveMirror, sees } from '../src/render/liveMirror';
import { WORLD } from '../src/render/worldShading';
import { TrafficRenderer } from '../src/traffic/trafficRenderer';
import { ChunkManager } from '../src/world/chunks';
import { Road } from '../src/world/road';

/** The live picture over a real road, with a renderer that only counts. */
function setup() {
  const scene = new THREE.Scene(), mat = () => new THREE.MeshBasicMaterial(), road = new Road(9), drawn = { faces: 0 };
  const chunks = new ChunkManager(road, { localZ: (z: number) => z } as unknown as PhysicsWorld, scene, mat(), mat(), mat(), mat(), mat(), mat(), true);
  chunks.setAhead(400); chunks.update(0);
  const renderer = { shadowMap: { autoUpdate: true }, getRenderTarget: () => null, setRenderTarget: () => {}, getClearAlpha: () => 1, setClearAlpha: () => {}, render: () => { drawn.faces++; } } as unknown as THREE.WebGLRenderer;
  const live = new LiveMirror(renderer, { scene, chunks, traffic: new TrafficRenderer(scene, mat() as unknown as THREE.MeshLambertMaterial, 4, true), friends: [], built: [], sea: new THREE.Mesh() });
  live.setOn(true);
  let now = 1000;
  /** One picture with the car at z, 20 ms after the last. */
  const picture = (z = 5) => { drawn.faces = 0; live.update(new THREE.Vector3(road.lateral(z), road.elevation(z) + 0.5, z), 0, road.elevation(z), 0, 1, (now += 20), 600); return drawn.faces; };
  const plants = () => (live as unknown as { plants: { mesh: THREE.InstancedMesh }[] }).plants.map(({ mesh }) => `${mesh.count}:${[...mesh.instanceMatrix.array.slice(0, mesh.count * 16)].reduce((a, x) => a + x, 0).toFixed(2)}`).join();
  return { live, road, chunks, picture, plants };
}

describe('what cars mirror of the world', () => {
  const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

  it('a car is drawn in every face it can be seen in', () => {
    let seed = 7;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
    for (let n = 0; n < 3000; n++) {
      const x = random() * 60, y = random() * 6, z = random() * 60, reach = 1 + 2.5 * (random() + 0.5);
      // Some place of the car: the face it falls into has to have the car.
      const d = [random(), random(), random()], k = (reach * (random() + 0.5)) / Math.max(1e-6, Math.hypot(...d)), p = [x + d[0] * k, y + d[1] * k, z + d[2] * k];
      const most = Math.max(...p.map(Math.abs)), face = FACES.findIndex((f) => f[0] * p[0] + f[1] * p[1] + f[2] * p[2] >= most - 1e-9);
      expect(sees(FACES[face], x, y, z, reach)).toBe(true);
    }
  });

  it('and not in the ones it is far from', () => {
    expect(sees(FACES[4], 0, 0, -20, 2.5)).toBe(false);
    expect(sees(FACES[0], 3, 0, 30, 2.5)).toBe(false);
    expect(sees(FACES[2], 4, -0.5, 30, 2.5)).toBe(false);
  });

  it('another run from the same place has the trees of its own road in it, before anybody moves', () => {
    const a = setup(); a.picture(); const before = a.plants();
    a.road.reseed(4711); a.chunks.clear(); for (let i = 0; i < 25; i++) { a.chunks.update(0); a.picture(); }
    const fresh = setup(); fresh.road.reseed(4711); fresh.chunks.clear(); for (let i = 0; i < 25; i++) { fresh.chunks.update(0); fresh.picture(); }
    expect(a.plants()).not.toBe(before); expect(a.plants()).toBe(fresh.plants());
  });

  it('the side that looks down is empty from where the car is now, wherever that is', () => {
    const a = setup(); for (const z of [5, 60, 300]) { a.picture(z); expect(WORLD.kdLiveFrom.value[3].z).toBe(z); }
  });

  it('nothing more is drawn for it as soon as it is switched off; it goes by degrees', () => {
    const a = setup(); for (let i = 0; i < 60; i++) a.picture(); expect(a.picture()).toBeGreaterThan(0); expect(WORLD.kdLiveMid.value.w).toBe(1);
    a.live.setOn(false); expect(a.picture()).toBe(0); expect(WORLD.kdLiveMid.value.w).toBeGreaterThan(0.5);
    for (let i = 0; i < 40; i++) a.picture(); expect(WORLD.kdLiveMid.value.w).toBe(0); expect(WORLD.kdLive.value).toBeNull();
  });
});
