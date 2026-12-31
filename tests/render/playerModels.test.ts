import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { AVATAR_PARTS } from '../../src/game/body';
import { seatEye } from '../../src/render/avatar';
import { cabinOf } from '../../src/render/cabinKit';
import { INSIDES } from '../../src/render/cars';
import { Glows } from '../../src/render/glows';
import { cabinParts, drawable, hasCar, isPictured, loadCar, playerCar, playerWheel, readyLevel, steps, type Level } from '../../src/render/playerModels';
import { RoadLights } from '../../src/render/roadLights';
import { CAR_IDS, type CarId } from '../../src/vehicle/cars';
import { ORIGIN, SHAPES } from '../../src/vehicle/shapes';
import { allCars } from '../allCars';

await allCars();

// Levels 0 and 1 are files of their own: until they are here level 2 stands in for them, and is not mistaken for them later.
let before: THREE.BufferGeometry, wheelBefore: THREE.BufferGeometry;
beforeAll(async () => {
  expect(CAR_IDS.some((id) => hasCar(id, 0) || hasCar(id, 1))).toBe(false);
  before = playerCar('brz', 0).body; wheelBefore = playerWheel('brz', 0);
  await Promise.all(CAR_IDS.flatMap((id) => [loadCar(id, 0), loadCar(id, 1)]));
}, 60000);

const LEVELS = [0, 1, 2, 3] as const, both = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
const triangles = (g: THREE.BufferGeometry) => g.index!.count / 3;
/** How high the first surface is that a ray straight up from (x, y, z) meets. */
function above(g: THREE.BufferGeometry, x: number, y: number, z: number): number {
  const hit = new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(0, 1, 0)).intersectObject(new THREE.Mesh(g, both))[0];
  return hit ? hit.point.y : Infinity;
}
/** What may be drawn at each level: body with inside; one wheel. */
const MOST = { body: [66000, 27000, 11000, 3400], wheel: [13500, 6500, 1300, 420] } as const;
/** Those that are exact copies of their models (skins/) may have more. */
const EXACT = { body: [82000, 38000, 15000, 6500], wheel: [20500, 8500, 2100, 520] } as const;

describe.each(CAR_IDS)('the model of the %s', (id: CarId) => {
  it('is as big as physics thinks, stands on the road, and has its wheels in their places', () => {
    const s = SHAPES[id];
    for (const level of LEVELS) {
      const b = box(playerCar(id, level).body), slack = level === 3 ? 0.12 : 0.05;
      // (A wing may stand out behind; mirrors stand out at the sides, the aerial and rails on top.)
      expect(b.max.z, `nose at level ${level}`).toBeGreaterThan(s.length / 2 - slack - 0.05); expect(b.max.z).toBeLessThan(s.length / 2 + 0.1);
      expect(b.min.z).toBeLessThan(-s.length / 2 + slack + 0.05); expect(b.min.z).toBeGreaterThan(-s.length / 2 - 0.2);
      expect(b.min.y).toBeGreaterThan(-0.01); expect(b.max.y).toBeGreaterThan(s.height - 0.08); expect(b.max.y).toBeLessThan(s.height + 0.25);
      expect(b.max.x).toBeGreaterThan(s.width / 2 - slack); expect(b.max.x).toBeLessThan(s.width / 2 + 0.16);
      const w = box(playerWheel(id, level)); expect(Math.abs(w.max.y - s.front.radius)).toBeLessThan(0.012); expect(Math.abs(s.front.radius + w.min.y)).toBeLessThan(0.016); expect(w.max.x - w.min.x).toBeLessThan(s.front.width + 0.08);
    }
  });
  it('gets lighter from level to level', () => {
    const body = LEVELS.map((l) => triangles(playerCar(id, l).body)), wheel = LEVELS.map((l) => triangles(playerWheel(id, l))), most = isPictured(id) ? EXACT : MOST;
    for (const l of LEVELS) { expect(body[l], `body ${l}`).toBeLessThan(most.body[l]); expect(wheel[l], `wheel ${l}`).toBeLessThan(most.wheel[l]); if (l > 0) { expect(body[l]).toBeLessThan(body[l - 1]); expect(wheel[l]).toBeLessThan(wheel[l - 1]); } }
  });
  it('gives its parts out as they are, whatever was made of them before', () => {
    for (const level of LEVELS) {
      // (The wheel at speed is made after the standing one, and the steering wheel after the body it shows in.)
      const at = (g: THREE.BufferGeometry): number => { const p = g.getAttribute('position'), c = g.getAttribute('color'); let far = 0, light = 0; for (let i = 0; i < p.count; i++) if (c.getX(i) > 0.02) { far = Math.max(far, Math.hypot(p.getY(i), p.getZ(i))); light++; } return light ? far : 0; };
      const stands = at(playerWheel(id, level)), turns = at(playerWheel(id, level, true)); expect(turns, `lit part of the wheel at speed, level ${level}`).toBeGreaterThan(0.7 * stands);
      void playerCar(id, level).body; const rim = cabinParts(id, level).rim; if (rim) { const b = box(rim); expect(b.max.x - b.min.x, `steering wheel, level ${level}`).toBeGreaterThan(1.6); expect(Math.abs(b.max.x + b.min.x)).toBeLessThan(0.3); }
    }
  });
  it('has sound meshes: every index in range, unit normals, all attributes of the paint', () => {
    for (const level of LEVELS) { const c = playerCar(id, level), inside = cabinParts(id, level);
      for (const g of [c.body, c.hood, c.windows, c.screen, playerWheel(id, level), playerWheel(id, level, true), c.whole, inside.cabin, inside.shell, inside.rim]) {
        if (!g) continue;
        const n = g.getAttribute('normal'), count = g.getAttribute('position').count; let worst = 0;
        for (const i of g.index!.array) worst = Math.max(worst, i); expect(worst).toBeLessThan(count); expect(count).toBeGreaterThan(0);
        for (let i = 0; i < count; i += 11) expect(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1)).toBeLessThan(0.03);
        for (const a of ['surface', 'finish', 'color', 'axle']) expect(g.getAttribute(a).count).toBe(count);
      } }
  });
  it('has room for four heads under the roof', () => {
    const head = AVATAR_PARTS.find((p) => p.name === 'head')!, c = playerCar(id), shell = [c.body, c.glass];
    for (const hip of SHAPES[id].seats) { const x = hip[0], z = hip[2] + head.b[2], crown = hip[1] + ORIGIN + 0.75, roof = Math.min(...shell.map((g) => above(g, x, crown - 0.02, z))); expect(roof, `seat at ${hip}`).toBeGreaterThan(crown - 0.03); expect(roof).toBeLessThan(SHAPES[id].height + 0.05); }
  });
  it('has the windscreen before the driver\'s eyes, with a picture on it that runs to the driver\'s side and up', () => {
    const { screen, windscreen } = playerCar(id), uv = screen.getAttribute('uv'), p = screen.getAttribute('position'), eye = seatEye(id, 0, new THREE.Vector3());
    const hit = new THREE.Raycaster(new THREE.Vector3(eye.x, eye.y + ORIGIN, eye.z), new THREE.Vector3(0, -0.03, 1).normalize()).intersectObject(new THREE.Mesh(screen, both))[0];
    expect(hit).toBeDefined(); expect(hit.distance).toBeGreaterThan(0.3); expect(hit.distance).toBeLessThan(1.8); expect(hit.uv!.x).toBeGreaterThan(0.6);
    for (let i = 0; i < p.count; i++) { expect(uv.getX(i)).toBeGreaterThan(-0.01); expect(uv.getX(i)).toBeLessThan(1.01); if (p.getX(i) > 0.05) expect(uv.getX(i)).toBeGreaterThan(0.5); }
    expect(windscreen[2].y).toBeGreaterThan(windscreen[1].y + 0.2);
  });
  it('carries its lamps where the lights glow, and a third brake light that burns only while braking', () => {
    const glows = new Glows(new THREE.Scene(), 2), lights = new RoadLights(glows), straight = new THREE.Quaternion(), at = new THREE.Vector3(), c = playerCar(id), end = SHAPES[id].length / 2;
    expect(c.lamps.headZ).toBeGreaterThan(end - 0.75); expect(c.lamps.tailZ).toBeLessThan(-end + 0.6); expect(c.lamps.headX).toBeGreaterThan(0.4); expect(c.lamps.headY).toBeGreaterThan(0.5); expect(c.lamps.tailY).toBeLessThan(1.25);
    glows.begin(); lights.level = 1; lights.car(c, at, straight, 10, 0); const lamps = c.rows ? (2 * ((c.rows.head?.at.length ?? 0) + c.rows.tail.at.length + (c.rows.day?.at.length ?? 0))) / 3 : 4; expect(glows.count).toBe(lamps); // (a row of lamps: a glow for each)
    glows.begin(); lights.car(c, at, straight, 10, 1); expect(glows.count).toBe(lamps + (c.thirdLight.dots ?? 3));
    glows.begin(); lights.car(c, at, straight, 60, 1); expect(glows.count).toBe(5); // (from far away each is one light, at every car)
  });
  it('from the driver\'s seat leaves the road in view, and the displays are seen past the wheel', () => {
    const eye = seatEye(id, 0, new THREE.Vector3()), o = INSIDES[id];
    eye.y += o.raise; eye.z += 0.04;
    for (const level of [0, 1, 2]) {
      const c = cabinOf(id, level), all = [c.fixed, c.frame].filter((g) => g.getAttribute('position').count > 0).map((g) => new THREE.Mesh(g, both));
      const free = (dir: THREE.Vector3) => new THREE.Raycaster(eye, dir.normalize(), 0.05).intersectObjects(all).length === 0;
      for (const x of [-0.25, 0, 0.1]) for (const y of [-0.075, -0.03, 0.05]) expect(free(new THREE.Vector3(x, y, 1)), `level ${level}: ${x} ${y}`).toBe(true);
      expect(c.up.z).toBeLessThan(-0.4); expect(c.screen.getAttribute('onGlass').count).toBe(c.screen.getAttribute('position').count);
    }
    for (const s of o.screens) { expect(s.shows[0] + s.shows[2]).toBeLessThanOrEqual(o.picture[0]); expect(s.shows[1] + s.shows[3]).toBeLessThanOrEqual(o.picture[1]); expect(s.at[2]).toBeGreaterThan(eye.z + 0.3); }
  });
});

describe('the levels of detail', () => {
  it('stand in for one another until the finer ones have come', () => {
    expect(before).toBe(playerCar('brz', 2).body); expect(wheelBefore).toBe(playerWheel('brz', 2));
    expect(triangles(playerCar('brz', 0).body)).toBeGreaterThan(triangles(before) * 3); expect(drawable('brz', 0)).toBe(0); expect(drawable('brz', 7)).toBe(3);
  });
  it('can be made in pieces ahead of time, and are the same afterwards', () => {
    const id: CarId = 'swift', level: Level = 1, all = steps(id, level); expect(readyLevel(id, level)).toBe(2); // (its file is here, its meshes are not)
    for (const s of all) { expect(readyLevel(id, level)).toBe(2); s(); }
    expect(readyLevel(id, level)).toBe(1); expect(readyLevel(id, 0)).toBe(2); expect(readyLevel(id, 3)).toBe(3);
    expect(playerCar(id, level).body).toBe(playerCar(id, level).body);
  });
});
