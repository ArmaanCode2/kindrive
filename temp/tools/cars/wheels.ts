// How big each car's wheel is, standing and at speed, at every level (tests/render/tyres.test.ts). Run like hides.ts with WHAT=wheels.
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { loadCar, playerWheel, showCar } from '../../../src/render/playerModels';
import { CAR_IDS, type CarId } from '../../../src/vehicle/cars';
import { SHAPES } from '../../../src/vehicle/shapes';
it('wheels', async () => {
  const out: string[] = [];
  for (const id of (process.env.CAR?.split(',') ?? CAR_IDS) as CarId[]) { await loadCar(id, 2); showCar(id); for (const l of [0, 1, 2, 3]) { if (l < 2) await loadCar(id, l as 0 | 1); out.push(`${id} ${l} radius ${SHAPES[id].front.radius} wide ${SHAPES[id].front.width}: ` + [false, true].map((f) => { const g = playerWheel(id, l, f); g.computeBoundingBox(); const b = g.boundingBox!; return `${f ? 'fast' : 'still'} y ${b.min.y.toFixed(4)}..${b.max.y.toFixed(4)} z ${b.max.z.toFixed(4)} x ${b.min.x.toFixed(4)}..${b.max.x.toFixed(4)} ${g.index!.count / 3}`; }).join(' | ')); } }
  writeFileSync('temp/tools/out/wheels.txt', out.join('\n'));
});
