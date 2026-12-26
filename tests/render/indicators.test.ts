// The indicators of the players' cars: in the real lamps of each car, lying on its bodywork at every level of detail, not in the air and
// not under it; they fill from the inner to the outer end, hold, and go out at once.
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Glows } from '../../src/render/glows';
import { HazardLights } from '../../src/render/hazardLights';
import { HAZARD_FILL_MS, HAZARD_PERIOD_MS, hazardFill, hazardLit, INDICATORS, indicatorShape, indicatorsOf, type IndicatorShape } from '../../src/render/indicators';
import { loadCar, playerCar, type Level } from '../../src/render/playerModels';
import { CAR_IDS, type CarId } from '../../src/vehicle/cars';
import { ORIGIN, SHAPES } from '../../src/vehicle/shapes';
import { allCars } from '../allCars';
import { measureAllocations } from '../net/alloc';

await allCars();
beforeAll(async () => { await Promise.all(CAR_IDS.flatMap((id) => [loadCar(id, 0), loadCar(id, 1)])); }, 60000);

describe('how they blink', () => {
  it('fills like a progress bar, holds until the half of the period, and is cut', () => {
    expect(HAZARD_FILL_MS).toBeGreaterThanOrEqual(200); expect(HAZARD_FILL_MS).toBeLessThanOrEqual(250);
    for (const start of [0, 7 * HAZARD_PERIOD_MS, 100_003 * HAZARD_PERIOD_MS]) {
      const at = (ms: number): number => hazardFill(start + ms), half = HAZARD_PERIOD_MS / 2;
      expect(at(0)).toBeGreaterThan(0); expect(at(0)).toBeLessThan(0.1); // (something of it is there at once, with the tick)
      for (let ms = 1; ms <= HAZARD_FILL_MS; ms++) { const by = at(ms) - at(ms - 1); expect(by).toBeGreaterThan(0); expect(by).toBeLessThan(0.006); } // evenly, without a jump
      for (let ms = HAZARD_FILL_MS; ms < half; ms++) expect(at(ms)).toBe(1);
      expect(at(half - 0.01)).toBe(1); for (let ms = half; ms < HAZARD_PERIOD_MS; ms++) expect(at(ms)).toBe(0);
    }
  });
  it('and the arrows on the dashboard and the ticking are in step with it', () => {
    for (let ms = 0; ms < 5 * HAZARD_PERIOD_MS; ms += 0.5) expect(hazardLit(ms)).toBe(hazardFill(ms) > 0);
  });
});

const both = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
/** How far the points of the light are off the bodywork under them, metres, the way out: less than 0 is under it. */
function gaps(body: THREE.BufferGeometry, s: IndicatorShape, every: number): number[] {
  const p = s.mesh.getAttribute('position'), n = s.mesh.getAttribute('normal'), mesh = new THREE.Mesh(body, both), ray = new THREE.Raycaster(), out: number[] = [];
  for (let i = 0; i < p.count; i += every) {
    const at = new THREE.Vector3().fromBufferAttribute(p, i), side = Math.abs(at.z) < 1 && Math.abs(n.getX(i)) > Math.abs(n.getZ(i)), dir = side ? new THREE.Vector3(Math.sign(at.x), 0, 0) : new THREE.Vector3(0, 0, at.z > 0 ? 1 : -1);
    ray.set(at.clone().addScaledVector(dir, 1), dir.clone().negate()); // (from a metre outside)
    const hit = ray.intersectObject(mesh)[0];
    out.push(hit ? at.sub(hit.point).dot(dir) : Number.NaN);
  }
  return out;
}

describe.each(CAR_IDS)('the indicators of the %s', (id: CarId) => {
  it.each([0, 1, 2] as Level[])('lie on its bodywork at level %i', (level) => {
    const c = playerCar(id, level), all = gaps(c.body, c.indicators, 7).filter((g) => !Number.isNaN(g)), sorted = [...all].sort((a, b) => a - b);
    expect(all.length).toBeGreaterThan(gaps(c.body, c.indicators, 7).length * 0.97); // (a crack in the bodywork here and there)
    expect(sorted[0], 'not under it').toBeGreaterThan(-0.001);
    expect(sorted[sorted.length >> 1], 'most of it right on it').toBeLessThan(0.012);
    expect(sorted[Math.floor(sorted.length * 0.97)], 'none of it in the air').toBeLessThan(0.035);
  });
  it('are on both sides at the front and at the back, and fill outward', () => {
    for (const level of [0, 1, 2] as Level[]) {
      const { glows, mesh } = playerCar(id, level).indicators, half = SHAPES[id].length / 2;
      for (const ahead of [true, false]) for (const side of [1, -1]) {
        const g = glows.filter((q) => q.ahead === ahead && Math.sign(q.to[0]) === side); expect(g.length, `${ahead ? 'front' : 'rear'} ${side}`).toBeGreaterThan(0);
        for (const q of g) { expect(Math.abs(q.to[0])).toBeGreaterThanOrEqual(Math.abs(q.from[0]) - 0.02); expect(Math.abs(q.to[2])).toBeGreaterThan(half - 0.9); expect(Math.abs(q.to[2])).toBeLessThan(half + 0.05); expect(Math.sign(q.to[2])).toBe(ahead ? 1 : -1); }
      }
      // For the shader: along it from 0 to its length, and never further off its middle than its rim.
      const l = mesh.getAttribute('lamp'), b = mesh.getAttribute('burns'), n = mesh.getAttribute('normal');
      for (let i = 0; i < l.count; i++) {
        expect(l.getX(i)).toBeGreaterThanOrEqual(0); expect(l.getX(i)).toBeLessThanOrEqual(l.getZ(i) + 1e-6); expect(Math.abs(l.getY(i))).toBeLessThanOrEqual(l.getW(i) + 1e-6);
        expect(b.getX(i)).toBeGreaterThanOrEqual(0); expect(b.getY(i)).toBeLessThanOrEqual(1); expect(b.getY(i)).toBeGreaterThan(b.getX(i));
        expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4);
      }
      expect(mesh.index!.count / 3).toBeLessThan(9000);
    }
  });
  it('face outward: one sees them from outside, and not through the car', () => {
    const { mesh } = playerCar(id).indicators, p = mesh.getAttribute('position'), n = mesh.getAttribute('normal'), t = mesh.index!.array, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let wrong = 0, all = 0;
    for (let i = 0; i < t.length; i += 3) {
      a.fromBufferAttribute(p, t[i]); b.fromBufferAttribute(p, t[i + 1]).sub(a); c.fromBufferAttribute(p, t[i + 2]).sub(a); b.cross(c);
      if (b.lengthSq() < 1e-16) continue;
      all++; if (b.dot(c.fromBufferAttribute(n, t[i])) < 0) wrong++;
    }
    expect(wrong / all).toBeLessThan(0.02);
  });
  it('have their places for the lamps from the same list as the light', () => {
    const own = INDICATORS[id], l = playerCar(id).lamps;
    expect(own, 'it is in the list').toBeDefined();
    for (const [at, x, y] of [['front', l.headSideX!, l.headSideY!], ['rear', l.tailSideX!, l.tailSideY!]] as const) {
      const cuts = own.find((q) => q.at === at)!.cuts, xs = cuts.flatMap((c) => [c[0], c[2]]), ys = cuts.flatMap((c) => [c[1], c[3]]);
      expect(x).toBeGreaterThan(Math.min(...xs)); expect(x).toBeLessThan(Math.max(...xs)); expect(y).toBeGreaterThan(Math.min(...ys)); expect(y).toBeLessThan(Math.max(...ys));
    }
  });
});

describe('the list', () => {
  it('has sound shapes, also for cars that are not in the game yet', () => {
    for (const [id, lamps] of Object.entries(INDICATORS)) {
      expect(lamps.some((l) => l.at === 'front') && lamps.some((l) => l.at === 'rear'), id).toBe(true);
      for (const l of lamps) {
        expect(l.cuts.length, id).toBeGreaterThan(1);
        for (const c of l.cuts) { expect(c.every(Number.isFinite)).toBe(true); expect(c[1]).toBeGreaterThan(0.2); expect(c[3]).toBeLessThan(1.7); if (l.at !== 'side') { expect(c[0]).toBeGreaterThan(0.1); expect(c[2]).toBeLessThan(1.2); } }
        const wide = Math.max(...l.cuts.map((c) => Math.hypot(c[2] - c[0], c[3] - c[1]))), a = l.cuts[0], b = l.cuts[l.cuts.length - 1], long = Math.hypot(b[0] + b[2] - a[0] - a[2], b[1] + b[3] - a[1] - a[3]) / 2;
        expect(wide, `${id} ${l.at}`).toBeGreaterThan(0.004); expect(wide).toBeLessThan(0.25); expect(long).toBeGreaterThan(0.015); expect(long).toBeLessThan(0.7);
      }
    }
  });
  it('a car that is not in it has simple ones beside its lamps', () => {
    for (const id of CAR_IDS) {
      const c = playerCar(id), s = indicatorShape(c.body, indicatorsOf('nobody', c.lamps)), all = gaps(c.body, s, 5).filter((g) => !Number.isNaN(g));
      expect(s.glows).toHaveLength(4); expect(Math.min(...all)).toBeGreaterThan(-0.001);
    }
  });
});

describe('drawing them', () => {
  const eye = new THREE.Vector3(0, 2, -12), at = new THREE.Matrix4().makeTranslation(3, ORIGIN, 40);
  const setup = (): { hazards: HazardLights; glows: Glows; seen: () => THREE.InstancedMesh[] } => {
    const scene = new THREE.Scene(), hazards = new HazardLights(scene), glows = new Glows(new THREE.Scene(), 2);
    return { hazards, glows, seen: () => scene.children.filter((o): o is THREE.InstancedMesh => (o as THREE.InstancedMesh).isInstancedMesh && o.visible) };
  };
  it('takes one draw for each kind of car that has them on, and none else', () => {
    const { hazards, glows, seen } = setup();
    expect(seen()).toHaveLength(0);
    hazards.begin(1, 0); hazards.end(); expect(seen()).toHaveLength(0);
    glows.begin(); hazards.begin(0.5, 0); for (const kind of [0, 0, 2]) hazards.add(kind, at, 0, false, glows, eye); hazards.end();
    expect(seen().map((m) => m.count)).toEqual([2, 1]); expect(glows.count).toBe([0, 0, 2].reduce((s, k) => s + playerCar(CAR_IDS[k]).indicators.glows.length, 0));
    hazards.begin(0, 0); hazards.add(0, at, 0, false, glows, eye); hazards.end(); expect(seen()).toHaveLength(0); // (the dark half of the period)
  });
  it('follows a dented front, and goes out there when it is broken', () => {
    const { hazards, glows, seen } = setup(), colour = (): number[] => [...seen()[0].instanceColor!.array.slice(0, 3)];
    glows.begin(); hazards.begin(1, 1); hazards.add(1, at, 0.3, false, glows, eye); hazards.end();
    expect(colour()[0]).toBeGreaterThan(1); expect(colour().slice(1)).toEqual([1, 1]); const whole = glows.count;
    glows.begin(); hazards.begin(1, 1); hazards.add(1, at, 1, false, glows, eye); hazards.end();
    expect(colour()[2]).toBe(0); expect(glows.count).toBe(playerCar(CAR_IDS[1]).indicators.glows.filter((g) => !g.ahead).length); expect(glows.count).toBeLessThan(whole);
    glows.begin(); hazards.begin(1, 1); hazards.add(1, at, 0, true, glows, eye); hazards.end(); expect(colour()[1]).toBeLessThan(0.6); // half there
  });
  it('allocates nothing', () => {
    const { hazards, glows } = setup(); let ms = 0;
    const frame = (): void => { ms += 16.7; glows.begin(); hazards.begin(hazardFill(ms), 0.5); for (let kind = 0; kind < 4; kind++) hazards.add(kind, at, 0, false, glows, eye); hazards.end(); };
    const r = measureAllocations(frame, 100_000, 30_000);
    expect(r.gcEvents).toBe(0); expect(r.heapDeltaBytes).toBeLessThan(64 * 1024);
  });
});
