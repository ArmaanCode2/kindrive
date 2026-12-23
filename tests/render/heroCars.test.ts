import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { AVATAR_PARTS, SEAT_HIP_POINTS } from '../../src/game/body';
import { DRIVER_EYE } from '../../src/render/cameras';
import { playerCar, playerWheel, trafficCar, wheelPlace } from '../../src/render/carModel';
import { Glows } from '../../src/render/glows';
import { HERO_WHEEL, heroBody, heroFineReady, loadHeroFine, heroSeat, heroSteering, heroWhole } from '../../src/render/heroCars';
import { RoadLights } from '../../src/render/roadLights';

// Level 0 comes after the menu: until then level 1 stands in for it, and is not mistaken for it later.
let before: THREE.BufferGeometry, wheelBefore: THREE.BufferGeometry;
beforeAll(async () => {
  expect(heroFineReady()).toBe(false);
  before = playerCar('sports', 0).body; wheelBefore = playerWheel('sports', 0);
  await loadHeroFine();
});

const CARS = ['hatchback', 'sedan', 'sports'] as const, ORIGIN = 0.57;
const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
const triangles = (g: THREE.BufferGeometry) => g.index!.count / 3;
/** How high the first surface is that a ray straight up from (x, y, z) meets. */
function above(g: THREE.BufferGeometry, x: number, y: number, z: number): number {
  const hit = new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(0, 1, 0)).intersectObject(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })))[0];
  return hit ? hit.point.y : Infinity;
}

describe('the detailed cars', () => {
  it('are as long as physics thinks, stand on the road, and are not much wider', () => {
    for (const id of CARS) for (const level of [0, 1, 2]) {
      const b = box(heroBody(id, level).body); expect(b.max.z - b.min.z, id).toBeGreaterThan(4.3); expect(b.max.z - b.min.z, id).toBeLessThan(4.55);
      expect(b.min.y, id).toBeGreaterThan(0.04); expect(b.max.y, id).toBeLessThan(1.45); expect(b.max.x, id).toBeLessThan(1.12);
      const w = box(playerWheel(id, level)), at = wheelPlace(id); expect(at.up + 0.34 + w.min.y, `${id} touches the road`).toBeLessThan(0.016); expect(at.up + 0.34 + w.min.y).toBeGreaterThan(-0.016); expect(0.78 + at.out + w.max.x, id).toBeLessThan(0.98);
    }
  });
  it('get lighter from level to level', () => {
    for (const id of CARS) {
      const whole = [0, 1, 2].map((l) => triangles(heroBody(id, l).body)); expect(whole[0]).toBeLessThan(42000); expect(whole[1]).toBeLessThan(24000); expect(whole[2]).toBeLessThan(5500);
      expect(triangles(heroWhole(id, 2))).toBeLessThan(5500); expect(triangles(heroWhole(id, 3))).toBeLessThan(1250); expect(triangles(playerWheel(id, 1))).toBeLessThan(5000);
    }
  });
  it('have sound meshes: every index in range, unit normals, both attributes of the paint', () => {
    for (const id of CARS) for (const g of [heroBody(id, 1).body, heroBody(id, 1).glass, heroWhole(id, 3), heroSeat(id, 1), heroSteering(id).rim]) {
      const n = g.getAttribute('normal'), count = g.getAttribute('position').count; let worst = 0;
      for (const i of g.index!.array) worst = Math.max(worst, i); expect(worst).toBeLessThan(count);
      for (let i = 0; i < count; i += 7) expect(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1)).toBeLessThan(0.03);
      for (const a of ['surface', 'finish', 'color', 'axle']) expect(g.getAttribute(a).count).toBe(count);
    }
  });
  it('have room for four heads under the roof', () => {
    const head = AVATAR_PARTS.find((p) => p.name === 'head')!;
    for (const id of CARS) { const c = heroBody(id, 1), shell = [c.body, c.glass];
      for (const hip of SEAT_HIP_POINTS) { const x = hip[0], z = hip[2] + head.b[2], crown = hip[1] + ORIGIN + 0.75, roof = Math.min(...shell.map((g) => above(g, x, crown - 0.02, z))); expect(roof, `${id} seat at ${hip}`).toBeGreaterThan(crown - 0.005); expect(roof).toBeLessThan(1.45); } }
  });
  it('have the windscreen before the driver\'s eyes, with a picture on it that runs to the driver\'s side and up', () => {
    for (const id of CARS) { const { screen, windscreen } = heroBody(id, 1), uv = screen.getAttribute('uv'), p = screen.getAttribute('position');
      const hit = new THREE.Raycaster(new THREE.Vector3(DRIVER_EYE.x, DRIVER_EYE.y + ORIGIN, DRIVER_EYE.z), new THREE.Vector3(0, -0.03, 1).normalize()).intersectObject(new THREE.Mesh(screen, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })))[0];
      expect(hit, id).toBeDefined(); expect(hit.distance).toBeGreaterThan(0.5); expect(hit.distance).toBeLessThan(1.8); expect(hit.uv!.x).toBeGreaterThan(0.6);
      for (let i = 0; i < p.count; i++) { expect(uv.getX(i)).toBeGreaterThan(-0.01); expect(uv.getX(i)).toBeLessThan(1.01); if (p.getX(i) > 0.05) expect(uv.getX(i)).toBeGreaterThan(0.5); }
      expect(windscreen[2].y).toBeGreaterThan(windscreen[1].y + 0.2); }
  });
  it('are drawn in less detail until the finest level has come', () => {
    expect(heroFineReady()).toBe(true);
    expect(before).toBe(playerCar('sports', 1).body); expect(wheelBefore).toBe(playerWheel('sports', 1));
    expect(triangles(playerCar('sports', 0).body)).toBeGreaterThan(triangles(before) * 1.4); expect(triangles(playerWheel('sports', 0))).toBeGreaterThan(triangles(wheelBefore));
  });
  it('carry their lamps where the lights glow, and a third brake light that burns only while braking', () => {
    const glows = new Glows(new THREE.Scene(), 2), lights = new RoadLights(glows), straight = new THREE.Quaternion(), at = new THREE.Vector3();
    for (const id of CARS) {
      const c = playerCar(id); expect(c.lamps.headZ).toBeGreaterThan(1.75); expect(c.lamps.tailZ).toBeLessThan(-1.7); expect(c.lamps.headX).toBeGreaterThan(0.4); expect(c.lamps.headY).toBeGreaterThan(0.5); expect(c.lamps.tailY).toBeLessThan(1.15);
      glows.begin(); lights.level = 1; lights.car(c, at, straight, 10, 0); expect(glows.count).toBe(4);
      glows.begin(); lights.car(c, at, straight, 10, 1); expect(glows.count).toBe(7);
    }
  });
  it('drive in the traffic too, as big as the box that collides', () => {
    for (const [look, length] of [['hatch', 3.9], ['sedan', 4.6], ['roadster', 4.6]] as const) { const c = trafficCar(look); for (const g of [c.near, c.far]) { const b = box(g); expect(Math.abs(b.max.z - b.min.z - length), look).toBeLessThan(0.2); expect(b.min.y).toBeGreaterThan(-0.02); expect(b.min.y).toBeLessThan(0.06); let turning = 0; const a = g.getAttribute('axle'); for (let i = 0; i < a.count; i++) if (a.getZ(i) > 0) turning++; expect(turning).toBeGreaterThan(80); } }
    expect(HERO_WHEEL.sedan.radius).toBeGreaterThan(0.34);
  });
});
