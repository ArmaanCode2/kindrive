// For cars that are to look exactly like their model, paint and pictures too (sheets.mjs): the materials of the file as the game's.
import { OWN } from './materials.mjs';

const byte = (v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));
/** A colour of a file (its numbers are light, not what a screen is told) as the game writes colours. */
export const hex = ([r, g, b]) => (byte(r) << 16) | (byte(g) << 8) | byte(b);
/**
 * What a material of the file looks like in the game. `factor` its colour, `metal`, `rough`, `coat` (0..1) as in the file; `more`: what else the look says: `picture`, `weave`, `over`, `bump`, `lamp` [head, tail], `paint`: the
 * police paints it over, as the paint of every other car.
 */
export const look = (factor, metal, rough, coat, { lamp = [0, 0], paint = false, ...more } = {}) => ({ color: hex(factor), surface: [coat, lamp[0], lamp[1], paint ? 1 : 0], metal, rough, ...more });
/** Names to the numbers of a recipe's looks. */
export const numbers = (looks) => Object.fromEntries(Object.keys(looks).map((k, i) => [k, OWN + i]));
