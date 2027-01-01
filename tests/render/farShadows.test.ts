// The sun's shadows far ahead (farShadows.ts): what cannot be seen going wrong in one picture.
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { PhysicsWorld } from '../../src/physics/physics';
import { lightOf, newLight } from '../../src/render/atmosphere';
import { FarShadows } from '../../src/render/farShadows';
import { CARS_LAYER, FAR_LAYER, THROWN_FROM, thrownFrom, WIDE_LAYER, type RenderContext } from '../../src/render/scene';
import { WORLD } from '../../src/render/worldShading';
import { TrafficRenderer } from '../../src/traffic/trafficRenderer';
import { ChunkManager } from '../../src/world/chunks';
import { newConditions } from '../../src/world/conditions';
import { Road } from '../../src/world/road';

const lightAt = (hour: number) => { const c = newConditions(); c.hour = hour; return lightOf(c, newLight()); };

function setup() {
  const at = { origin: 0 }, scene = new THREE.Scene(), mat = () => new THREE.MeshBasicMaterial(), road = new Road(9);
  const chunks = new ChunkManager(road, { localZ: (z: number) => z - at.origin } as unknown as PhysicsWorld, scene, mat(), mat(), mat(), mat(), mat(), mat(), true);
  chunks.setAhead(600); chunks.update(0);
  const sun = new THREE.DirectionalLight(), drawn: string[] = [];
  const shadowMap = { enabled: true, autoUpdate: true, render: vi.fn((lights: THREE.Light[], _scene: THREE.Scene, _camera: THREE.Camera) => { const s = (lights[0] as THREE.DirectionalLight).shadow; drawn.push(lights[0] === sun ? 'near' : s.camera.right > 200 ? 'wide' : 'nearer'); s.updateMatrices(lights[0]); }) };
  const ctx = { scene, sun, renderer: { shadowMap }, far: 0 } as unknown as RenderContext;
  const far = new FarShadows(ctx, chunks, new TrafficRenderer(scene, mat() as unknown as THREE.MeshLambertMaterial, 4, true), []);
  const camera = new THREE.PerspectiveCamera(), look = new THREE.Vector3(0, 0, 1);
  /** One picture with the camera at z (from the beginning of the road), the way game.ts makes it. */
  const picture = (z: number, hour = 9, spared = false, strength = 1) => {
    sun.shadow.intensity = strength; drawn.length = 0;
    camera.position.set(road.lateral(z), road.elevation(z) + 2, z - at.origin);
    far.update(lightAt(hour), camera, look, road, z + 5, at.origin, spared);
    shadowMap.render([sun], scene, camera);
    return [...drawn];
  };
  return { at, far, ctx, chunks, picture, road };
}
/** Where a place of the road lies in a map, in its pixels. */
const spot = (m: THREE.Matrix4, road: Road, z: number, origin: number, size: number) => new THREE.Vector3(road.lateral(z), road.elevation(z), z - origin).applyMatrix4(m).multiplyScalar(size);

describe('the far maps', () => {
  it('a low sun throws shadows as if it stood higher, a high one as it stands', () => {
    const v = new THREE.Vector3(), low = lightAt(7), high = lightAt(12);
    expect(thrownFrom(low, 1, v).y).toBeCloseTo(THROWN_FROM, 6); expect(v.length()).toBeCloseTo(1, 9); expect(v.x / v.z).toBeCloseTo(low.dirX / low.dirZ, 6);
    expect(thrownFrom(low, 0, v).y).toBeCloseTo(low.dirY, 6); expect(thrownFrom(high, 1, v).y).toBeCloseTo(high.dirY, 6);
  });
  it('the nearer one is drawn in every picture, for the cars in it, the wide one now and then; while the frame rate suffers both more seldom', () => {
    const { far, picture } = setup(); far.setLevel('high', true);
    expect(picture(0)).toEqual(['near', 'nearer', 'wide']); for (let i = 0; i < 50; i++) picture(0);
    const calm = Array.from({ length: 48 }, (_, i) => picture(1 + i)).flat(); expect(calm.filter((d) => d === 'nearer')).toHaveLength(48); expect(calm.filter((d) => d === 'wide').length).toBeLessThanOrEqual(3);
    const spared = Array.from({ length: 48 }, (_, i) => picture(50 + i, 9, true)).flat(); expect(spared.filter((d) => d === 'nearer')).toHaveLength(16); expect(spared.filter((d) => d === 'wide').length).toBeLessThanOrEqual(3);
    expect(WORLD.kdFarCars.value).toBe(0); picture(99); expect(WORLD.kdFarCars.value).toBe(1);
  });
  it('the wide one is drawn soon after a new piece of the road is there, standing still or not', () => {
    const { far, chunks, picture } = setup(); far.setLevel('high', true); for (let i = 0; i < 60; i++) picture(0);
    chunks.update(120); chunks.update(120);
    expect(Array.from({ length: 30 }, () => picture(0)).flat().filter((d) => d === 'wide')).toHaveLength(1);
  });
  it('their pixels stay where they are on the land while the car drives: no edge crawls', () => {
    const { far, picture, road } = setup(); far.setLevel('high', true); picture(0);
    const part = (x: number) => x - Math.floor(x), was = spot(WORLD.kdFarAt.value, road, 120, 0, 2048);
    for (const z of [0.37, 3.1, 11.77]) { picture(z); const now = spot(WORLD.kdFarAt.value, road, 120, 0, 2048); for (const k of ['x', 'y'] as const) expect(Math.abs(part(now[k] - was[k] + 0.5) - 0.5)).toBeLessThan(0.01); }
  });
  it('a map that was drawn before the floating origin moved is right after it, too', () => {
    const { at, far, picture, road } = setup(); far.setLevel('high', true); picture(0);
    const before = [WORLD.kdFarAt, WORLD.kdWideAt].map((m) => spot(m.value, road, 90, 0, 1));
    at.origin = 1000; far.update(lightAt(9), new THREE.PerspectiveCamera(), new THREE.Vector3(0, 0, 1), road, 5, 1000, false);
    for (const [i, m] of [WORLD.kdFarAt, WORLD.kdWideAt].entries()) expect(spot(m.value, road, 90, 1000, 1).distanceTo(before[i])).toBeLessThan(1e-4);
  });
  it('they are drawn once in the dark as well, so that no shader is made when the sun comes up; and on High only, never without shadows', () => {
    const { far, ctx, picture } = setup(); far.setLevel('high', true);
    expect(picture(0, 20.5, false, 0)).toEqual(['near', 'nearer', 'wide']); expect(picture(1, 20.5, false, 0)).toEqual(['near']);
    far.setLevel('low', true); expect(picture(2)).toEqual(['near']); expect(ctx.far).toBe(0); expect(WORLD.kdFarOn.value.x + WORLD.kdFarOn.value.y).toBe(0);
    far.setLevel('high', false); expect(picture(3)).toEqual(['near']);
    far.setLevel('mid', true); expect(picture(4)).toEqual(['near']); // (too dear for a chip without memory of its own)
  });
  it('houses are lower in them while the sun is low, so that it reaches the road of a town, and high land is, always', () => {
    const { ctx, far, picture, road } = setup(); far.setLevel('high', true);
    const own = new Map<string, Record<string, THREE.IUniform>>();
    for (const o of ctx.scene.children.at(-1)!.children as THREE.Mesh[]) {
      const depth = o.customDepthMaterial!, shader = { uniforms: {}, vertexShader: THREE.ShaderLib.depth.vertexShader, fragmentShader: '' };
      depth.onBeforeCompile(shader as never, null as never);
      if (shader.vertexShader !== THREE.ShaderLib.depth.vertexShader) own.set(depth.uuid, shader.uniforms);
    }
    expect(own.size).toBe(2);
    const lower = [...own.values()].find((u) => u.kdLower)!.kdLower;
    for (let i = 0; i < 60; i++) picture(0, 7); // (until they are all there)
    expect(lower.value).toBeGreaterThan(0.4); expect(lower.value).toBeLessThan(0.7);
    picture(0, 12); expect(lower.value).toBe(1);
    // (Land is measured from the road beside it: the same hill is as high from wherever it is seen.)
    const hills = [...own.values()].find((u) => u.kdHeights)!, high = (z: number) => { const i = (z - hills.kdHeightsFrom.value) / 50; return (hills.kdHeights.value as Float32Array)[i]; };
    picture(0, 12); road.reseed(4711); picture(0, 12); expect(high(200)).toBeCloseTo(road.elevation(200), 4); // (another run from the same place, on another road)
    picture(333); expect(high(200)).toBeCloseTo(road.elevation(200), 4);
  });
  it('a picture that is drawn before a run begins makes their shaders, and is not taken for one of the sun', () => {
    const { ctx, far } = setup(), pass = ctx.renderer.shadowMap as unknown as { render(l: THREE.Light[], s: THREE.Scene, c: THREE.Camera): void }; far.setLevel('high', true);
    const before = pass.render, count = () => { let n = 0; for (const m of [WORLD.kdFarMap, WORLD.kdWideMap]) if (m.value) n++; return n; };
    pass.render([ctx.sun], ctx.scene, new THREE.PerspectiveCamera()); expect(count()).toBe(0); expect(pass.render).toBe(before);
    expect((far as unknown as { warm: boolean }).warm).toBe(true);
  });
  it('their stand-ins throw shadows and are never seen', () => {
    const { ctx, far } = setup(); far.setLevel('high', true);
    const seen = new THREE.Layers(), group = ctx.scene.children.at(-1)!; seen.enable(1); // (what the main camera sees: 0 and DECOR_LAYER)
    expect(group.children.length).toBeGreaterThan(40);
    for (const o of group.children) { expect(o.castShadow).toBe(true); expect(o.layers.test(seen)).toBe(false); }
    expect(new Set(group.children.flatMap((o) => [FAR_LAYER, WIDE_LAYER, CARS_LAYER].filter((l) => o.layers.isEnabled(l))))).toEqual(new Set([FAR_LAYER, WIDE_LAYER, CARS_LAYER]));
  });
});
