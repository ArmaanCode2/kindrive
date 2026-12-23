// Where the lit parts of each car are, against where its lights are drawn. P6=lamps node node_modules/vitest/vitest.mjs run --config temp/tools/p6car.config.ts
import { it } from 'vitest';
import { LOOKS, playerCar, trafficCar } from '../../src/render/carModel';
import { skin } from '../../src/render/skin';
import { CAR_IDS } from '../../src/vehicle/cars';
it('lamps', () => {
  const rows: string[] = [];
  for (const [name, c, g] of [...CAR_IDS.map((id) => [id, playerCar(id), playerCar(id).body] as const), ...LOOKS.map((l) => [`traffic ${l}`, trafficCar(l), trafficCar(l).close ?? trafficCar(l).near] as const)]) {
    const l = c.lamps, p = g.getAttribute('position'), t = g.index?.array ?? null, z = (dir: number, x: number, y: number) => skin(p.array, t, dir, [[x, y - 0.04], [x, y], [x, y + 0.04]]).map((v) => v.toFixed(2)).join('/');
    rows.push(`${name}: stride ${p.itemSize} ${p.array.constructor.name}; head ${l.headX.toFixed(2)} ${l.headY.toFixed(2)} z ${l.headZ.toFixed(2)} skin ${z(1, l.headX, l.headY)}, side ${z(1, l.headX + 0.12, l.headY)}; tail ${l.tailX.toFixed(2)} ${l.tailY.toFixed(2)} z ${l.tailZ.toFixed(2)} skin ${z(-1, l.tailX, l.tailY)}, side ${z(-1, l.tailX + 0.08, l.tailY)}`);
  }
  process.stdout.write(rows.join('\n') + '\n');
});
