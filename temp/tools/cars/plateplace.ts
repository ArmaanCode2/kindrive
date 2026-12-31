// How far out a number plate has to be at each level to lie 3.5 mm before the bodywork: CAR=amg AT="front,0.22,0,0.42;rear,0.355,0,0.44" (end, height, lean, width), and the push bar of
// the police kit. Run like hides.ts with WHAT=plateplace.
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { bodyMap } from '../../../src/render/bodyMap';
import { PLATE } from '../../../src/render/platePicture';
import { biggerFrom, FRAME, offFrom } from '../../../src/render/plates';
import { loadCar, playerCar, showCar, type Level } from '../../../src/render/playerModels';
import { buildKit } from '../../../src/render/policeKit';
import { mapOf, placesOf, SIDES, type Maps } from '../../../src/render/policePaint';
import type { CarId } from '../../../src/vehicle/cars';
import { SHAPES } from '../../../src/vehicle/shapes';
it('plates', async () => {
  const id = (process.env.CAR ?? 'amg') as CarId, out: string[] = []; await loadCar(id, 2); showCar(id); await loadCar(id, 0); await loadCar(id, 1);
  for (const one of (process.env.AT ?? '').split(';').filter(Boolean)) {
    const [end, y0, l0, w0] = one.split(','), y = Number(y0), lean = Number(l0), wide = Number(w0), dir = end === 'front' ? 1 : -1, row: string[] = [];
    for (const level of [0, 1, 2, 3] as Level[]) {
      const { body, glass } = playerCar(id, level), m = bodyMap(body, glass, end as 'front' | 'rear', 0.005), p = body.getAttribute('position'), most = (k: number): number => { const hx = (PLATE.wide / 2 + FRAME.wide) * k, hy = (PLATE.high / 2 + FRAME.wide) * k * Math.cos(lean); let z = -9; for (let j = 0; j < m.nv; j++) for (let i = 0; i < m.nu; i++) { const x = Math.abs(m.u0 + i * 0.005), h = m.v0 + j * 0.005, q = m.out[j * m.nu + i]; if (x <= hx && Math.abs(h - y) <= hy && q === q) z = Math.max(z, q * dir + Math.tan(lean) * (h - y)); } for (let i = 0; i < p.count; i++) if (p.getZ(i) * dir > 1 && Math.abs(p.getX(i)) < hx && Math.abs(p.getY(i) - y) < hy) z = Math.max(z, p.getZ(i) * dir + Math.tan(lean) * (p.getY(i) - y)); return z; };
      const near = most(wide / PLATE.wide), far = Math.max(...[6, 7, 8, 10, 12, 16, 20, 26, 40].map((f) => most((wide / PLATE.wide) * biggerFrom(f)) - offFrom(f)));
      const beside: number[] = []; const hx = (PLATE.wide / 2 + FRAME.wide) * wide / PLATE.wide, hy = (PLATE.high / 2 + FRAME.wide) * wide / PLATE.wide; for (let j = 0; j < m.nv; j++) for (let i = 0; i < m.nu; i++) { const x = Math.abs(m.u0 + i * 0.005), h = m.v0 + j * 0.005, q = m.out[j * m.nu + i]; if (x <= hx && x > hx - 0.005 && Math.abs(h - y) <= hy) beside.push(q === q ? near - q * dir : 9); } beside.sort((a, b) => a - b);
      row.push(`${(near + 0.0035).toFixed(4)} (from afar at least ${(far + 0.0005).toFixed(4)}; beside ${beside[beside.length >> 1]?.toFixed(3)})`);
    }
    out.push(`${one}: ${row.join(' | ')}`);
  }
  const maps = Object.fromEntries(SIDES.map((s) => [s, mapOf(id, s)])) as Maps, kit = buildKit(maps, placesOf(maps, id), SHAPES[id].width), lamp = kit.lamps.find((l) => l.ahead)!; out.push(`push bar: lamp y ${lamp.y.toFixed(3)} z ${lamp.z.toFixed(4)}, so police z ${(lamp.z - 0.012 + 0.0035).toFixed(4)}`);
  writeFileSync('temp/tools/out/plateplace.txt', out.join('\n'));
});
