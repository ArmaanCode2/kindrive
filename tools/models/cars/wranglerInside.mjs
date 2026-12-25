import { MAT } from '../materials.mjs';
import { on, rect } from './wranglerCraft.mjs';
export const STEERING = { at: [0.385, 1.2, 0.235], tilt: 0.42, radius: 0.19 };
export function inside(k, L) {
  void L;
  k.block('cabin', (u, v, w = 0) => [-u, v + 1.1, 0.5 - w], 1.4, 0.36, 0.2, 0.03, MAT.trim); k.block('cabin', (u, v, w = 0) => [-u, v + 0.55, -0.4 - w], 1.4, 0.04, 2.2, 0.01, MAT.trim);
  const W = on(STEERING.at, { lean: STEERING.tilt }); k.tube('steering', (t) => W(0.177 * Math.cos(t * 2 * Math.PI), 0.177 * Math.sin(t * 2 * Math.PI)), 0.014, MAT.leather, { closed: true, n: 40, up: [0, 0, 1] }); k.plate('steering', W, rect(0.34, 0.05, 0.01), MAT.leather);
  k.sheet('shell', 4, 6, (u, v) => [0.65 - 1.3 * u, 1.76, 0.3 - 1.9 * v], MAT.leather, { face: [0, 1, 0] });
}
