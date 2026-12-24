// How far the corners of the boxes that collide stand out over the cars as they are drawn. Prints numbers, judges nothing.
import { appendFileSync } from 'node:fs';
import * as THREE from 'three';
import { it } from 'vitest';
import { LOOKS, trafficCar } from '../../src/render/carModel';
import { loadCar, playerCar } from '../../src/render/playerModels';
import { MODELS } from '../../src/traffic/conveyor';
import { CAR_IDS } from '../../src/vehicle/cars';
import { SHAPES } from '../../src/vehicle/shapes';
import { allCars } from '../allCars';

await allCars();
const OUT = process.env.OUT ?? 'probe-out.txt', say = (l: string): void => { appendFileSync(OUT, `${l}\n`); process.stdout.write(`${l}\n`); };
const f = (v: number): string => v.toFixed(2);

/** Of the points between two heights: how far the body reaches ahead, back and to the side, and how far each corner of the box lies outside it (along the diagonal). */
function measure(name: string, g: THREE.BufferGeometry, W: number, L: number, low: number, high: number, box: string): void {
  const p = g.getAttribute('position'), n = p.count, far = { front: -9, back: -9, side: -9, fc: -9, bc: -9 };
  for (let i = 0; i < n; i++) {
    const x = Math.abs(p.getX(i)), y = p.getY(i), z = p.getZ(i);
    if (y < low || y > high) continue;
    if (x > W / 2 + 0.03 && Math.abs(z) < L / 2 - 0.9) continue; // (mirrors)
    far.front = Math.max(far.front, z); far.back = Math.max(far.back, -z); far.side = Math.max(far.side, x);
    far.fc = Math.max(far.fc, (x + z) * Math.SQRT1_2); far.bc = Math.max(far.bc, (x - z) * Math.SQRT1_2);
  }
  const c = (W / 2 + L / 2) * Math.SQRT1_2;
  say(`shape ${name}: ${box}; box over the drawn car: front ${f(L / 2 - far.front)} back ${f(L / 2 - far.back)} side ${f(W / 2 - far.side)} front corner ${f(c - far.fc)} back corner ${f(c - far.bc)}`);
}
it('shape', async () => {
  await Promise.all(CAR_IDS.map((id) => loadCar(id, 1)));
  for (const id of CAR_IDS) { const s = SHAPES[id]; measure(id, playerCar(id, 1).body, s.width, s.length, s.low, s.high, `${f(s.width)} x ${f(s.length)}, ${f(s.low)} to ${f(s.high)} high`); }
  LOOKS.forEach((look) => { const c = trafficCar(look), m = MODELS.find((q) => Math.abs(q.length - c.length) < 0.01 && Math.abs(q.width - c.width) < 0.05)!; measure(look, c.near, m.width, m.length, 0.3, Math.min(1.1, m.height), `${f(m.width)} x ${f(m.length)}`); });
}, 120_000);
