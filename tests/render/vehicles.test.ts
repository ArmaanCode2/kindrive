// Vans, trucks, buses, off-roaders, pickups and taxis (P7C): shaped in code, so their shapes are checked here.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LOOKS, lookOf, trafficCar } from '../../src/render/carModel';
import { MODELS } from '../../src/traffic/conveyor';

const OWN = ['suv', 'van', 'truck', 'bus', 'pickup', 'taxi', 'crossover'] as const, SLOT = { suv: 2, van: 3, truck: 4, bus: 5, pickup: 2, taxi: 1, crossover: 2 } as const;
const box = (g: THREE.BufferGeometry) => new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute);

describe('the other traffic', () => {
  it('is as big as the box that collides, stands on the road, near and far', () => {
    for (const look of OWN) { const c = trafficCar(look), m = MODELS[SLOT[look]]; expect(c.length).toBe(m.length); expect(c.width).toBe(m.width);
      for (const g of [c.near, c.far]) { const b = box(g); expect(Math.abs(b.max.z - b.min.z - m.length), `${look} length`).toBeLessThan(0.45); expect(b.max.y, `${look} height`).toBeGreaterThan(m.height - 0.25); expect(b.max.y, look).toBeLessThan(m.height + 0.25); expect(b.min.y, look).toBeGreaterThan(-0.02); expect(b.min.y, look).toBeLessThan(0.06); expect(b.max.x - b.min.x, look).toBeGreaterThan(m.width - 0.1); expect(b.max.x - b.min.x, look).toBeLessThan(m.width + 0.6); } }
  });
  it('gets much lighter far away', () => {
    for (const look of OWN) { const { near, far } = trafficCar(look), n = near.index!.count / 3, f = far.index!.count / 3; expect(n, look).toBeLessThan(6500); expect(f, look).toBeLessThan(1700); expect(f * 1.6, look).toBeLessThan(n); }
  });
  it('has sound meshes that look outward, with the paint\'s attributes and wheels that know their axle', () => {
    for (const look of OWN) for (const g of [trafficCar(look).near, trafficCar(look).far]) {
      const p = g.getAttribute('position'), n = g.getAttribute('normal'), t = g.index!.array; let wheel = 0;
      for (const a of ['surface', 'finish', 'color', 'axle']) expect(g.getAttribute(a).count).toBe(p.count);
      for (let i = 0; i < p.count; i++) { if (![p.getX(i), p.getY(i), p.getZ(i)].every(Number.isFinite)) throw new Error(look); if (Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) > 0.03) throw new Error(`${look} normal ${i}`); if (g.getAttribute('axle').getZ(i) > 0) wheel++; }
      expect(wheel, look).toBeGreaterThan(80);
      // A face and the light on it look the same way.
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3(); let wrong = 0;
      for (let i = 0; i < t.length; i += 3) { a.fromBufferAttribute(p, t[i]); b.fromBufferAttribute(p, t[i + 1]).sub(a); c.fromBufferAttribute(p, t[i + 2]).sub(a); d.fromBufferAttribute(n, t[i]); if (b.cross(c).dot(d) < -1e-6) wrong++; }
      if (look !== 'taxi' && look !== 'crossover') expect(wrong / (t.length / 3), `${look}: inside out`).toBeLessThan(0.08); // (those two, and the wheels, are detailed cars simplified)
    }
  });
  it('is solid from the side: a ray at belt height meets the outside first, not the far wall from within', () => {
    for (const look of ['suv', 'van', 'truck', 'bus', 'pickup'] as const) { const mesh = new THREE.Mesh(trafficCar(look).near, new THREE.MeshBasicMaterial()), half = MODELS[SLOT[look]].width / 2;
      for (const z of [0, 0.5, -0.45]) { const hit = new THREE.Raycaster(new THREE.Vector3(4, 1.0, z), new THREE.Vector3(-1, 0, 0)).intersectObject(mesh)[0]; expect(hit, look).toBeDefined(); expect(hit.point.x, `${look} at ${z}`).toBeGreaterThan(half * 0.8); } }
  });
  it('has its lamps at the front and the back, and every look can turn up', () => {
    for (const look of OWN) { const c = trafficCar(look); expect(c.lamps.headZ).toBeGreaterThan(c.length * 0.42); expect(c.lamps.tailZ).toBeLessThan(-c.length * 0.42); expect(c.lamps.headX).toBeGreaterThan(0.4); expect(c.lamps.tailX).toBeGreaterThan(0.4); }
    const seen = new Set<string>(); for (let id = 0; id < 400; id++) for (let m = 0; m < MODELS.length; m++) seen.add(LOOKS[lookOf(m, id)]); expect(seen.size).toBe(LOOKS.length);
  });
  it('a taxi is yellow whatever the colour of its slot', () => {
    const g = trafficCar('taxi').near, c = g.getAttribute('color'), s = g.getAttribute('surface'); let yellow = 0;
    for (let i = 0; i < c.count; i++) { expect(s.getW(i)).toBe(0); if (c.getX(i) > 2 * c.getZ(i) && c.getX(i) > 0.3) yellow++; } expect(yellow).toBeGreaterThan(300);
  });
});
