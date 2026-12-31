// How everybody sits in one car: the lowest points of legs and feet against the floor that is drawn there (a ray down), what of the knees is over the lower edge of the
// steering wheel, and the hands against its middle. Run like hides.ts with WHAT=feet.
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { it } from 'vitest';
import { LOOK_IDS, type CharacterId } from '../../../src/game/characters';
import { seated } from '../../../src/render/avatar';
import { newPosture } from '../../../src/render/lookRound';
import { isCharacter, loadPerson, personShapes } from '../../../src/render/people';
import { cabinParts, loadCar, showCar, steeringOf } from '../../../src/render/playerModels';
import type { CarId } from '../../../src/vehicle/cars';
import { ORIGIN } from '../../../src/vehicle/shapes';
it('feet', async () => {
  const car = (process.env.CAR ?? 'amg') as CarId, out: string[] = []; await loadCar(car, 2); showCar(car); await loadCar(car, 0); const who = LOOK_IDS.filter(isCharacter) as CharacterId[]; await Promise.all(who.map(loadPerson));
  const q = cabinParts(car, 0), mesh = new THREE.Mesh(q.cabin, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster(), m = new THREE.Matrix4(), v = new THREE.Vector3(), w = steeringOf(car);
  for (const seat of [0, 1, 2, 3]) for (const id of who) {
    const g = personShapes(id, 1).full, p = g.getAttribute('position'), used = [...new Set<number>(g.index!.array as unknown as number[])]; seated(car, seat, newPosture(), m); let low = 9, sunk = 9, at = '', knee = 0; const heel = [9, 0, 0], toe = [0, 0, -9];
    for (const i of used) { const own = new THREE.Vector3().fromBufferAttribute(p, i); v.copy(own).applyMatrix4(m); v.y += ORIGIN; if (own.z > 0.3 && own.y > 0 && Math.abs(own.x) < 0.2 && own.z < 0.56 && own.y < 0.2) knee = Math.max(knee, v.y);
      if (own.y > -0.15 || own.z < 0.3) continue; if (v.y < heel[0]) { heel[0] = v.y; heel[1] = v.z; } if (v.z > toe[2]) { toe[0] = v.y; toe[2] = v.z; } low = Math.min(low, v.y);
      if (i % 3) continue; ray.set(new THREE.Vector3(v.x, 0.42, v.z), new THREE.Vector3(0, -1, 0)); const h = ray.intersectObject(mesh, false).filter((x) => x.point.y < 0.27)[0]; if (h && v.y - h.point.y < sunk) { sunk = v.y - h.point.y; at = `x ${v.x.toFixed(2)} z ${v.z.toFixed(2)} floor ${h.point.y.toFixed(3)}`; } }
    out.push(`seat ${seat} ${id.padEnd(8)} lowest ${low.toFixed(3)} at z ${heel[1].toFixed(2)}, toe ${toe[0].toFixed(3)} at z ${toe[2].toFixed(2)}, least over the floor ${(sunk * 1000).toFixed(0)} mm (${at}), knees up to ${knee.toFixed(3)} (wheel's lower edge ${(w.at[1] - w.radius).toFixed(3)})`);
  }
  writeFileSync('temp/tools/out/feet.txt', out.join('\n'));
});
