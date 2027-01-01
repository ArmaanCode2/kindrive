// A player's car as it is drawn: two meshes, the wheels where the physics has them, and out of the picture not at all.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { playerWheel } from '../../src/render/carModel';
import { SHAPES } from '../../src/vehicle/shapes';
import { fillRemoteWheels, PlayerCarView } from '../../src/render/playerCarView';
import { loadCar, playerCar, steps } from '../../src/render/playerModels';
import { MIRRORED_LAYER, mirrored } from '../../src/render/reflection';
import { applyLight, CARS_LAYER, followWithSun, SHADOW_LAYER, type RenderContext } from '../../src/render/scene';
import { GhostWreckView } from '../../src/render/ghostWreck';
import { patchSurface, SUN_BOX } from '../../src/render/worldShading';
import { TrafficRenderer } from '../../src/traffic/trafficRenderer';
import { lightOf, newLight } from '../../src/render/atmosphere';
import { newConditions } from '../../src/world/conditions';
import { allCars } from '../allCars';

await allCars();

const wheels = [0, 1, 2, 3].map((i) => ({ x: i % 2 === 0 ? 0.78 : -0.78, y: -0.2 - i * 0.01, z: i < 2 ? 1.36 : -1.36, spin: 0.3 * i, steer: i < 2 ? 0.2 : 0, slide: 0 }));
const none = new THREE.Vector3();

describe('PlayerCarView', () => {
  it('dims the glow of its headlamps while it indicates, and puts it out over a nose that is pushed in all the way, on the cars with pictures', () => {
    const v = new PlayerCarView(new THREE.MeshLambertMaterial(), true, 0x2244ff);
    for (const [id, broken] of [['amg', 0], ['m4', 0], ['brz', 1]] as const) {
      v.setCar(id); v.setDent(0); expect(v.white).toBe(1); v.setBlinks(true); expect(v.white).toBeLessThan(0.1); v.setBlinks(false);
      v.setDent(0.9); expect(v.white).toBe(1); v.setDent(1); expect(v.white).toBe(broken);
    }
  });
  it('draws a car as two meshes, each wheel at its place with its outside out', () => {
    const v = new PlayerCarView(new THREE.MeshLambertMaterial(), true, 0x2244ff);
    const pos = new THREE.Vector3(3, 1, 40), rot = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, 0.4);
    v.update(pos, rot, wheels, none, 1 / 60);
    const meshes = v.root.children as THREE.InstancedMesh[];
    expect(meshes).toHaveLength(2);
    expect(meshes.every((m) => m.isInstancedMesh && m.castShadow)).toBe(true);
    v.root.updateMatrixWorld(true);
    const drawn = meshes[1], m = new THREE.Matrix4(), shape = SHAPES.fortuner; v.setCar('fortuner'); v.update(pos, rot, wheels, none, 1 / 60);
    expect(drawn.count).toBe(4);
    wheels.forEach((w, i) => {
      const side = i % 2 === 0 ? 1 : -1;
      drawn.getMatrixAt(i, m);
      m.premultiply(drawn.matrixWorld);
      const at = new THREE.Vector3().setFromMatrixPosition(m);
      const s = i < 2 ? shape.front : shape.rear, want = new THREE.Vector3(side * s.x, w.y + s.radius - 0.34, s.z).applyQuaternion(rot).add(pos);
      expect(at.distanceTo(want), `wheel ${i}`).toBeLessThan(1e-5);
      const out = new THREE.Vector3(1, 0, 0).transformDirection(m), left = new THREE.Vector3(side, 0, 0).applyAxisAngle(THREE.Object3D.DEFAULT_UP, w.steer).applyQuaternion(rot);
      expect(out.dot(left)).toBeCloseTo(1, 5);
    });
  });

  it('lets a simpler model throw the shadow of one that is drawn in detail, which only the sun sees; without shadow maps none does', () => {
    const v = new PlayerCarView(new THREE.MeshLambertMaterial(), true), [body, turning] = v.root.children as THREE.InstancedMesh[], shades = [body.children[0], turning.children[0]] as THREE.InstancedMesh[];
    const casts = () => [body, turning, ...shades].map((m) => m.castShadow && m.visible);
    expect(casts()).toEqual([true, true, false, false]); // (drawn as simply as that anyway)
    const close = v as unknown as { drawn: number; dress(): void };
    close.drawn = 1; close.dress();
    expect(casts()).toEqual([false, false, true, true]);
    for (const m of shades) { expect(m.layers.mask).toBe(1 << SHADOW_LAYER); expect(m.geometry.index!.count).toBeGreaterThan(0); }
    expect(shades[1].instanceMatrix).toBe(turning.instanceMatrix);
    for (const [i, m] of [body, turning].entries()) { expect(m.instanceColor).not.toBeNull(); expect(shades[i].instanceColor).toBe(m.instanceColor); } // (or each start compiles one more shader, for nothing)
    v.setShadows(false); expect(casts()).toEqual([false, false, false, false]);
    v.setShadows(true); expect(casts()).toEqual([false, false, true, true]);
    v.setVisible(true, true); expect(shades[0].layers.mask).toBe(1 << SHADOW_LAYER); // (from the seat the sun still sees it)
    v.setVisible(true); mirrored(v.root);
    expect(body.layers.mask).toBe(1 | 1 << MIRRORED_LAYER | 1 << CARS_LAYER);
    for (const m of shades) expect(m.layers.mask).toBe(1 << SHADOW_LAYER); // a wet road does not mirror two bodies in one place
  });

  it('shows spokes as a blur only while front and rear wheels turn: the handbrake stops the rear ones', () => {
    const v = new PlayerCarView(new THREE.MeshLambertMaterial(), true), fast = new THREE.Vector3(0, 0, 20), rot = new THREE.Quaternion(), at = wheels.map((w) => ({ ...w }));
    const drive = (front: number, rear: number): THREE.BufferGeometry => {
      for (let n = 0; n < 12; n++) { at.forEach((w, i) => { w.spin += i < 2 ? front : rear; }); v.update(none, rot, at, fast, 1 / 60); }
      return (v.root.children[1] as THREE.InstancedMesh).geometry;
    };
    const blur = playerWheel(v.carId, 2, true), sharp = playerWheel(v.carId, 2);
    expect(blur).not.toBe(sharp);
    expect(drive(1, 1)).toBe(blur);
    expect(drive(1, 0)).toBe(sharp);
    expect(drive(0, 1)).toBe(sharp);
    expect(drive(1, 1)).toBe(blur);
  });

  it('a friend\'s rear wheels stand still and slide under the handbrake, straight on too; the front ones roll', () => {
    const w = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, spin: 0, steer: 0, slide: 0 }));
    fillRemoteWheels(w, 0, 20, 1 / 60, 0, true);
    expect(w.map((x) => x.spin > 0)).toEqual([true, true, false, false]);
    expect(w.map((x) => x.slide)).toEqual([0, 0, 1, 1]);
    fillRemoteWheels(w, 0, 20, 1 / 60);
    expect(w.map((x) => x.spin > 0)).toEqual([true, true, true, true]);
    expect(w[2].slide).toBe(0);
  });

  it('with the camera in its seat it is there for the shadow map only, and comes back as it was', () => {
    const v = new PlayerCarView(new THREE.MeshLambertMaterial(), true), masks = () => v.root.children.map((m) => m.layers.mask);
    v.root.traverse((o) => o.layers.enable(3));
    const before = masks();
    v.setVisible(false, true);
    expect([v.seen, v.root.visible]).toEqual([false, true]);
    expect(masks()).toEqual([1 << SHADOW_LAYER, 1 << SHADOW_LAYER]);
    v.setVisible(false, true); v.setVisible(true);
    expect([v.seen, v.root.visible]).toEqual([true, true]);
    expect(masks()).toEqual(before);
    v.setVisible(false);
    expect([v.seen, v.root.visible]).toEqual([false, false]);
  });

  it('is never simpler close by than further off while the finest model is on its way, and does not change all the time at an edge', async () => {
    const id = 'brz', v = new PlayerCarView(new THREE.MeshLambertMaterial(), true); v.setCar(id);
    const level = (): number => [3, 2, 1, 0].find((l) => playerCar(id, l).body === (v.root.children[0] as THREE.InstancedMesh).geometry) ?? -1; // (from the simplest on: it stands in for a finer one that is not here)
    const at = (far: number): number => { v.setDistance(far); return level(); };
    const changes = (edge: number): number => { let n = 0, last = at(edge - 0.1); for (let k = 0; k < 40; k++) { const now = at(edge + (k % 2 ? -0.1 : 0.1)); if (now !== last) n++; last = now; } return n; };
    await loadCar(id, 1); for (const make of steps(id, 1)) make();
    v.setDetail(0); expect([5, 15, 20, 40, 60, 120].map(at)).toEqual([1, 1, 1, 1, 2, 3]); // (only the one of Medium is here)
    v.setDetail(1); for (const edge of [34, 110]) expect(changes(edge), `Medium, ${edge} m`).toBeLessThanOrEqual(1);
    await loadCar(id, 0); for (const make of steps(id, 0)) make();
    v.setDetail(0); expect([5, 15, 20, 40, 60, 120].map(at)).toEqual([0, 0, 1, 1, 2, 3]);
    for (const edge of [16, 45, 110]) expect(changes(edge), `High, ${edge} m`).toBeLessThanOrEqual(1);
  });

  it('leaves out a car behind the camera, never one in the picture', () => {
    const v = new PlayerCarView(new THREE.MeshLambertMaterial(), true), cam = new THREE.PerspectiveCamera(60, 1.7, 0.5, 600);
    cam.lookAt(0, 0, 10); // along +Z
    cam.updateMatrixWorld();
    const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const seen = (x: number, z: number) => {
      v.update(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), wheels, none, 1 / 60);
      v.root.updateMatrixWorld(true);
      return v.root.children.map((m) => f.intersectsObject(m));
    };
    expect(seen(0, 12)).toEqual([true, true]);
    expect(seen(0, 1)).toEqual([true, true]); // partly behind the lens
    expect(seen(0, -20)).toEqual([false, false]);
  });
});

describe('shadows', () => {
  it('fall on every car, whoever drives it, and take the sun\'s shine from its paint, too', () => {
    // (three.js leaves them out unless it is told so for each mesh, and says nothing: no car caught any until the end of 2026.)
    const scene = new THREE.Scene(), m = new THREE.MeshLambertMaterial(), own = new PlayerCarView(m, true), traffic = new TrafficRenderer(scene, m, 4, true), wrecks = new GhostWreckView(scene, 1);
    const catches = () => [...own.root.children, ...traffic.bodies, ...wrecks.meshes].map((o) => o.receiveShadow);
    wrecks.setShadows(true); expect(new Set(catches())).toEqual(new Set([true]));
    for (const v of [own, traffic, wrecks]) v.setShadows(false);
    expect(new Set(catches())).toEqual(new Set([false]));
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
    patchSurface(new THREE.MeshLambertMaterial(), 'paint').onBeforeCompile(shader as never, null as never);
    expect(shader.fragmentShader).toContain('return kdInSun = mix('); expect(shader.fragmentShader).toMatch(/vec3 kdSunHere = kdSun \* \([^;]*kdInSun/);
  });
  it('are drawn only while somebody can see them', () => {
    const ctx = { scene: new THREE.Scene(), sun: new THREE.DirectionalLight(), ambient: new THREE.HemisphereLight(), sky: { update: () => {} }, renderer: {} } as unknown as RenderContext;
    ctx.scene.background = new THREE.Color();
    ctx.scene.fog = new THREE.Fog(0, 1, 2);
    ctx.sun.shadow.map = {} as THREE.WebGLRenderTarget; // drawn before
    const at = (over: Partial<ReturnType<typeof newConditions>>) => {
      const c = { ...newConditions(), ...over };
      applyLight(ctx, lightOf(c, newLight()), c, 600, true);
      return ctx.sun.shadow;
    };
    expect(at({ hour: 13 })).toMatchObject({ autoUpdate: true, intensity: 1 });
    expect(at({ hour: 13, cloud: 1, storm: 0 }).autoUpdate).toBe(true); // an overcast day keeps them
    expect(at({ hour: 0, cloud: 1, storm: 1, rain: 1 })).toMatchObject({ autoUpdate: false, intensity: 0 });
    // They go by degrees while the light goes, and only then is the map no longer drawn: nobody sees them switched off. And back the same way.
    let last = at({ hour: 0, cloud: 0.18 }).intensity;
    expect(last).toBe(1); // (a clear night: the moon)
    for (let fog = 0; fog <= 1.0001; fog += 0.01) {
      const s = at({ hour: 0, cloud: 0.18 + 0.42 * fog, fog });
      expect(last - s.intensity).toBeLessThan(0.12);
      expect(s.autoUpdate).toBe(s.intensity > 0);
      last = s.intensity;
    }
    expect(last).toBe(0); // fog at night: a whole pass over cars and trees less
    ctx.sun.shadow.map = null; // never drawn yet: once, so that there is one
    expect(at({ hour: 0, cloud: 1, storm: 1, rain: 1 }).autoUpdate).toBe(true);
  });

  it('lie ahead of the car where one looks, and their map moves by whole pixels: no edge crawls', () => {
    const sun = new THREE.DirectionalLight(), ctx = { sun } as unknown as RenderContext, l = lightOf({ ...newConditions(), hour: 16 }, newLight()), cam = new THREE.Object3D(), a = new THREE.Vector3(), b = new THREE.Vector3();
    sun.shadow.mapSize.set(2048, 2048);
    const pixel = (2 * SUN_BOX.half) / 2048, look = new THREE.Vector3(0.1, -0.2, 1), car = new THREE.Vector3(3, 1, 400);
    const place = (to: THREE.Vector3): THREE.Vector3 => {
      followWithSun(ctx, car, look, l);
      cam.position.set(0, 0, 0); cam.up.set(0, 1, 0); cam.lookAt(sun.position.clone().sub(sun.target.position)); cam.updateMatrixWorld(); // (as three.js turns that camera)
      return to.copy(sun.target.position).applyQuaternion(cam.quaternion.clone().invert());
    };
    place(a);
    expect(sun.target.position.z - car.z).toBeGreaterThan(8);
    for (let i = 0; i < 40; i++) {
      car.z += 0.77; car.x += 0.031; place(b);
      for (const by of [(b.x - a.x) / pixel, (b.y - a.y) / pixel]) expect(Math.abs(by - Math.round(by))).toBeLessThan(0.01);
      expect(sun.target.position.distanceTo(car)).toBeLessThan(10.1);
    }
    look.z = -1; place(b);
    expect(sun.target.position.z).toBeLessThan(car.z);
  });
});
