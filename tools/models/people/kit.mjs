// Everything a character is made with, from one place, and what most clothes need.
import { flip, noise, under } from './sculpt.mjs';
export * from './sculpt.mjs';
export { body, combed, EYE, EYEBALL, features, hands, head, J, lidEdge, onSkull, shoe, SKULL } from './human.mjs';

/** Everything higher than y, everything lower. */
export const above = (y) => under([0, y, 0], [0, -1, 0]), below = (y) => under([0, y, 0], [0, 1, 0]);
/** Folds in cloth: `k` how close together, `a` how deep (m). */
export const fold = (k, a) => (x, y, z) => a * noise(x * k + 3, y * k * 1.7, z * k);
/** A direction. */
export const n = (x, y, z) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
/** A thin shape on the left, and its mirror picture on the right. */
export const twice = (mesh, layer) => [mesh, flip(mesh)].map((m) => ({ ...layer, mesh: m }));
