// The indicators of the players' cars: where each car has them, in the shape of the real lamp, and how they blink. They lie on the
// bodywork as it is at each level of detail (`skin`), nothing in the models knows of them. How they are drawn: hazardLights.ts.
import * as THREE from 'three';
import { INDICATOR_OUT, type HeroLamps, type LampPlaces } from './heroCars';
import { skin } from './skin';

// ------------------------------------------------------------------ when they burn

/** Hazard lights blink this often (ms per on+off cycle). */
export const HAZARD_PERIOD_MS = 760;
/**
 * Of that they fill for so long, from the inner end to the outer one, stay full until the half of it, and go out at once. That is the
 * rule for running indicators on real cars, too (UN R148: outward, done after 200 ms at most, every part lit until the end, then all off).
 */
export const HAZARD_FILL_MS = 200;
/** So much of them is there with the first picture. */
const FIRST = 0.06;

/** Is a hazard light lit at time `nowMs`? All cars blink in step. (The arrows on the dashboards and the ticking go by this.) */
export function hazardLit(nowMs: number): boolean {
  return nowMs % HAZARD_PERIOD_MS < HAZARD_PERIOD_MS / 2;
}
/** How much of a hazard light burns at time `nowMs`, 0..1; more than 0 exactly while it is lit. */
export function hazardFill(nowMs: number): number {
  return hazardLit(nowMs) ? Math.min(1, FIRST + ((1 - FIRST) * (nowMs % HAZARD_PERIOD_MS)) / HAZARD_FILL_MS) : 0;
}

// ------------------------------------------------------------------ where they are

/**
 * One cut across a lamp, metres: its one edge, its other edge, and how far out it lies there. The bodywork of a level may have a hole at
 * that place, or something else in front or behind: only where it is within NEAR of `out` the light lies on it, else as far out as said here.
 */
export type Cut = readonly [a: number, aUp: number, b: number, bUp: number, out?: number];
/**
 * One lamp of the left side. `cuts` run from its inner end to its outer one, the way it fills; places are x and height over the road, as
 * seen from ahead ('front') or from behind ('rear'), with `out` along z; or z and height for one that is seen from the side ('side': on the
 * wing or the door mirror), with `out` along x. `leds`: so many lights one beside the other; 1: a bulb in its middle; left out: evenly lit
 * all along. `red`: it is no amber one. `on`: the part of the filling in which it comes on (left out: all of it).
 */
export interface Lamp { at: 'front' | 'rear' | 'side'; cuts: readonly Cut[]; leds?: number; red?: boolean; on?: readonly [from: number, to: number] }

/** A round or oval lamp around (x or z, up). */
export const oval = (x: number, up: number, wide: number, high = wide, out?: number): Cut[] =>
  Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * Math.PI, u = x - Math.cos(a) * wide, h = Math.sin(a) * high; return [u, up - h, u, up + h, out]; });
/** A line of light, `wide` all along, through these places (x or z, height, how far out). */
export const line = (wide: number, path: readonly (readonly [number, number, number])[]): Cut[] => path.map(([x, y, out], i) => {
  const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], long = Math.hypot(b[0] - a[0], b[1] - a[1]), way = b[0] < a[0] ? -1 : 1, u = (way * wide * (b[1] - a[1])) / long / 2, v = (way * wide * (b[0] - a[0])) / long / 2;
  return [x + u, y - v, x - u, y + v, out];
});
/** Mirrors and wings come on with the end of it. */
const LAST = [0.6, 1] as const;

/**
 * The lamps of each car. This is the only place that says where they are: the light, the glow over it and `lampsAt` (heroCars.ts) all go
 * by it. By the name of the car, so that one can stand here before the car itself does; a car that is not here has one at the place `lampsAt` gives.
 */
export const INDICATORS: Readonly<Record<string, readonly Lamp[]>> = {
  // A bulb each: before the black sheet under the white L, and in the lowest clear field of the tail lamp; the mirror.
  swift: [
    { at: 'front', leds: 1, cuts: [[0.571, 0.665, 0.571, 0.667, 1.775], [0.587, 0.656, 0.587, 0.667, 1.747], [0.603, 0.652, 0.603, 0.669, 1.738], [0.635, 0.653, 0.635, 0.671, 1.718], [0.667, 0.656, 0.667, 0.674, 1.698], [0.698, 0.659, 0.698, 0.678, 1.679], [0.714, 0.66, 0.714, 0.68, 1.669], [0.73, 0.68, 0.73, 0.682, 1.661]] },
    { at: 'rear', leds: 1, cuts: [[0.569, 0.77, 0.569, 0.773, -1.82], [0.578, 0.769, 0.578, 0.782, -1.819], [0.596, 0.768, 0.596, 0.783, -1.802], [0.614, 0.767, 0.614, 0.783, -1.791], [0.654, 0.766, 0.654, 0.784, -1.782], [0.69, 0.764, 0.69, 0.785, -1.787], [0.725, 0.762, 0.725, 0.785, -1.797], [0.74, 0.76, 0.74, 0.773, -1.799]] },
    { at: 'side', on: LAST, cuts: [[0.527, 1.033, 0.527, 1.037, 0.885], [0.51, 1.022, 0.51, 1.042, 0.905], [0.493, 1.023, 0.493, 1.045, 0.923], [0.476, 1.025, 0.476, 1.047, 0.933], [0.459, 1.026, 0.459, 1.049, 0.94], [0.442, 1.027, 0.442, 1.051, 0.941], [0.425, 1.045, 0.425, 1.052, 0.939]] },
  ],
  // Rows of small lights that run on the real one, too: low in the bumper, and the clear band in the red lamp, round the corner; the mirror.
  fortuner: [
    { at: 'front', leds: 11, cuts: [[0.55, 0.534, 0.55, 0.538, 2.211], [0.576, 0.511, 0.576, 0.54, 2.202], [0.601, 0.511, 0.601, 0.541, 2.189], [0.653, 0.514, 0.653, 0.543, 2.153], [0.705, 0.516, 0.705, 0.546, 2.113], [0.757, 0.518, 0.757, 0.547, 2.067], [0.782, 0.52, 0.782, 0.549, 2.042], [0.808, 0.53, 0.808, 0.546, 2.015]] },
    { at: 'rear', leds: 18, cuts: [[0.428, 1.226, 0.428, 1.23, -2.284], [0.462, 1.22, 0.462, 1.236, -2.282], [0.497, 1.217, 0.497, 1.237, -2.274], [0.566, 1.217, 0.566, 1.239, -2.254], [0.636, 1.217, 0.636, 1.241, -2.227], [0.707, 1.218, 0.707, 1.243, -2.19], [0.776, 1.217, 0.776, 1.245, -2.135], [0.811, 1.215, 0.811, 1.246, -2.079], [0.829, 1.212, 0.829, 1.245, -2.004], [0.838, 1.211, 0.838, 1.245, -1.968], [0.845, 1.211, 0.845, 1.244, -1.933]] },
    { at: 'side', on: LAST, cuts: line(0.01, [[0.734, 1.296, 0.977], [0.719, 1.296, 1.002], [0.704, 1.297, 1.023], [0.689, 1.297, 1.038], [0.673, 1.297, 1.049], [0.658, 1.297, 1.054], [0.643, 1.299, 1.054]]) },
  ],
  // The smaller, inner bowl of the headlamp; the clear part with four round lights inside the red C. (On the car it is made after nothing blinks at the side.)
  brz: [
    { at: 'front', leds: 1, cuts: [[0.489, 0.61, 0.489, 0.624, 1.802], [0.497, 0.594, 0.497, 0.635, 1.806], [0.506, 0.594, 0.506, 0.638, 1.797], [0.523, 0.594, 0.523, 0.64, 1.772], [0.548, 0.595, 0.548, 0.642, 1.771], [0.557, 0.598, 0.557, 0.643, 1.778], [0.565, 0.599, 0.565, 0.64, 1.791], [0.574, 0.612, 0.574, 0.625, 1.784]] },
    { at: 'rear', leds: 4, cuts: [[0.465, 0.77, 0.465, 0.773, -1.931], [0.481, 0.773, 0.481, 0.804, -1.928], [0.489, 0.774, 0.489, 0.816, -1.924], [0.512, 0.776, 0.512, 0.816, -1.911], [0.543, 0.78, 0.543, 0.817, -1.895], [0.574, 0.784, 0.574, 0.817, -1.878], [0.605, 0.794, 0.605, 0.817, -1.859], [0.62, 0.811, 0.62, 0.817, -1.843]] },
  ],
  // The four blocks of light in the headlamp, white else, first the inner, then the outer ones (a thin bar in their middle would be lost between the white ones at night); the line under the red bar, bent up at its end.
  porsche: [
    ...[[0.653, 0], [0.587, 0.084]].map(([y, z]): Lamp => ({ at: 'front', on: [0, 0.5], cuts: line(0.03, [[0.647, y, 1.784 + z], [0.664, y, 1.771 + z], [0.681, y, 1.757 + z], [0.699, y, 1.73 + z]]) })),
    ...[[0.663, 0], [0.597, 0.084]].map(([y, z]): Lamp => ({ at: 'front', on: [0.5, 1], cuts: line(0.03, [[0.769, y, 1.764 + z], [0.788, y, 1.752 + z], [0.807, y, 1.738 + z], [0.825, y, 1.713 + z]]) })),
    { at: 'rear', cuts: line(0.007, [[0.472, 0.642, -2.12], [0.535, 0.639, -2.093], [0.598, 0.6375, -2.05], [0.64, 0.637, -2.011], [0.682, 0.6365, -1.96], [0.703, 0.636, -1.927], [0.724, 0.636, -1.889], [0.745, 0.639, -1.846], [0.757, 0.653, -1.8], [0.762, 0.668, -1.772], [0.766, 0.68, -1.75]]) },
  ],
  // The long line along the top of the headlamp, white else; the row of ribs over the red L, on the boot lid and the wing; a line in the mirror.
  m8: [
    { at: 'front', cuts: line(0.009, [[0.513, 0.683, 2.25], [0.539, 0.685, 2.239], [0.565, 0.69, 2.222], [0.616, 0.7, 2.187], [0.668, 0.71, 2.153], [0.72, 0.72, 2.114], [0.771, 0.73, 2.069], [0.797, 0.736, 2.031], [0.823, 0.742, 1.955]]) },
    { at: 'rear', leds: 26, on: [0, 0.72], cuts: [[0.321, 0.8725, 0.3325, 0.8825, -2.306], [0.4, 0.877, 0.4, 0.8885, -2.293], [0.5, 0.882, 0.5, 0.897, -2.266], [0.6175, 0.8875, 0.6275, 0.9075, -2.212]] },
    { at: 'rear', leds: 9, on: [0.72, 1], cuts: [[0.6325, 0.89, 0.6475, 0.911, -2.195], [0.68, 0.892, 0.696, 0.9145, -2.155], [0.7275, 0.894, 0.744, 0.918, -2.1]] },
    { at: 'side', on: LAST, cuts: line(0.009, [[0.575, 1.006, 0.919], [0.548, 1.006, 0.974], [0.521, 1.009, 1.021], [0.494, 1.011, 1.051], [0.467, 1.013, 1.064], [0.44, 1.015, 1.068], [0.413, 1.018, 1.068]]) },
  ],
  // Rows of small lights that run on the real one, too: under the round lamps (Low has a hollow there), and between the chrome bars behind; round the mirror.
  scorpio: [
    { at: 'front', leds: 18, cuts: line(0.012, [[0.583, 0.8945, 2.171], [0.616, 0.899, 2.143], [0.65, 0.904, 2.134], [0.683, 0.909, 2.119], [0.716, 0.914, 2.103], [0.75, 0.919, 2.086], [0.782, 0.9235, 2.067]]) },
    { at: 'rear', leds: 12, cuts: [[0.671, 1.1255, 0.671, 1.1415, -2.138], [0.7, 1.125, 0.7, 1.142, -2.116], [0.74, 1.124, 0.74, 1.1425, -2.085], [0.775, 1.124, 0.775, 1.143, -2.053], [0.79, 1.1235, 0.79, 1.143, -2.024], [0.8, 1.1235, 0.8, 1.143, -1.992], [0.807, 1.124, 0.806, 1.143, -1.972]] },
    { at: 'side', on: LAST, cuts: [[0.683, 1.264, 0.683, 1.279, 0.971], [0.67, 1.2665, 0.67, 1.2805, 0.995], [0.655, 1.269, 0.655, 1.283, 1.02], [0.635, 1.272, 0.635, 1.286, 1.053], [0.6, 1.272, 0.6, 1.2875, 1.068], [0.558, 1.273, 0.558, 1.289, 1.078]] },
  ],
  // An orange bowl beside the headlamp, an orange one in the tail lamp under the brake light, each with a bulb; a small one on the wing.
  alto: [
    { at: 'front', leds: 1, cuts: [[0.57, 0.787, 0.57, 0.789, 1.455], [0.58, 0.777, 0.58, 0.793, 1.441], [0.59, 0.767, 0.59, 0.797, 1.431], [0.6, 0.756, 0.6, 0.801, 1.424], [0.61, 0.738, 0.61, 0.802, 1.421], [0.618, 0.716, 0.618, 0.8, 1.42], [0.628, 0.718, 0.628, 0.792, 1.419], [0.638, 0.722, 0.638, 0.78, 1.42], [0.647, 0.735, 0.647, 0.756, 1.422]] },
    { at: 'rear', leds: 1, cuts: [[0.551, 0.839, 0.551, 0.846, -1.645], [0.564, 0.844, 0.564, 0.88, -1.592], [0.578, 0.848, 0.578, 0.9, -1.575], [0.592, 0.852, 0.592, 0.912, -1.58], [0.606, 0.854, 0.606, 0.92, -1.585], [0.618, 0.856, 0.618, 0.924, -1.58], [0.632, 0.859, 0.632, 0.928, -1.577], [0.645, 0.873, 0.645, 0.928, -1.581], [0.658, 0.922, 0.658, 0.928, -1.586]] },
    { at: 'side', leds: 1, on: LAST, cuts: [[0.872, 0.722, 0.872, 0.732, 0.73], [0.862, 0.715, 0.862, 0.739, 0.733], [0.844, 0.715, 0.844, 0.739, 0.733], [0.826, 0.715, 0.826, 0.738, 0.733], [0.817, 0.723, 0.817, 0.73, 0.73]] },
  ],
  // A round orange lamp under the headlamp and one on the arch; behind the whole red box, as in its home country, where the brake light blinks.
  wrangler: [
    { at: 'front', leds: 1, cuts: oval(0.5115, 0.8065, 0.041, 0.041, 1.828) },
    { at: 'rear', leds: 1, red: true, cuts: [[0.666, 0.997, 0.666, 1.085, -1.723], [0.673, 0.985, 0.673, 1.096, -1.723], [0.682, 0.982, 0.682, 1.1, -1.723], [0.759, 0.982, 0.759, 1.1, -1.723], [0.77, 0.988, 0.77, 1.095, -1.723], [0.776, 0.999, 0.776, 1.083, -1.723]] },
    { at: 'side', leds: 1, on: LAST, cuts: oval(1.7465, 0.905, 0.029, 0.029, 0.925).reverse() },
  ],
  // The orange top of the headlamp, the upper chamber of the clear part of the tail lamp with its six ribs, a drop on the wing.
  nano: [
    { at: 'front', leds: 1, cuts: [[0.411, 0.899, 0.411, 0.901, 1.253], [0.422, 0.902, 0.422, 0.921, 1.23], [0.444, 0.9065, 0.444, 0.941, 1.192], [0.474, 0.912, 0.474, 0.962, 1.159], [0.513, 0.919, 0.513, 0.979, 1.127], [0.55, 0.922, 0.55, 0.991, 1.103], [0.588, 0.9275, 0.588, 1.003, 1.095], [0.603, 0.943, 0.602, 1.005, 1.085]] },
    { at: 'rear', leds: 6, cuts: [[0.557, 0.9925, 0.553, 1.1035, -1.364], [0.564, 0.9925, 0.561, 1.1035, -1.35], [0.584, 0.9925, 0.577, 1.103, -1.336], [0.606, 0.9925, 0.597, 1.102, -1.35], [0.6175, 0.9925, 0.6035, 1.102, -1.365]] },
    { at: 'side', leds: 1, on: LAST, cuts: [[0.862, 0.828, 0.862, 0.83, 0.693], [0.84, 0.823, 0.84, 0.845, 0.696], [0.82, 0.817, 0.82, 0.8515, 0.698], [0.81, 0.8168, 0.81, 0.855, 0.699], [0.785, 0.816, 0.785, 0.8535, 0.7], [0.772, 0.8215, 0.772, 0.848, 0.7], [0.763, 0.826, 0.763, 0.84, 0.7]] },
  ],
  // The bent lines of light of the headlamp, red else, first the inner, then the outer one; the grey field in the red bend of the tail lamp; the strip round the mirror.
  m4: [
    { at: 'front', on: [0, 0.5], cuts: line(0.009, [[0.523, 0.578, 2.083], [0.549, 0.5672, 2.076], [0.574, 0.5682, 2.064], [0.6, 0.57, 2.051], [0.626, 0.5732, 2.038], [0.641, 0.59, 2.026], [0.652, 0.62, 2.003], [0.66, 0.632, 1.991]]) },
    { at: 'front', on: [0.5, 1], cuts: line(0.009, [[0.685, 0.5925, 1.998], [0.711, 0.582, 1.988], [0.737, 0.584, 1.971], [0.764, 0.587, 1.952], [0.79, 0.5915, 1.931], [0.805, 0.612, 1.912], [0.816, 0.643, 1.888], [0.825, 0.656, 1.873]]) },
    { at: 'rear', leds: 9, cuts: [[0.595, 0.838, 0.595, 0.849, -2.152], [0.615, 0.833, 0.615, 0.8502, -2.144], [0.646, 0.8234, 0.646, 0.852, -2.126], [0.662, 0.8165, 0.662, 0.8526, -2.117], [0.678, 0.81, 0.678, 0.853, -2.106], [0.694, 0.804, 0.694, 0.8538, -2.092], [0.71, 0.8, 0.71, 0.854, -2.072], [0.725, 0.799, 0.725, 0.854, -2.043], [0.736, 0.832, 0.736, 0.854, -2.002]] },
    { at: 'side', on: LAST, cuts: [[0.562, 0.9625, 0.562, 0.9716, 0.906], [0.546, 0.9643, 0.546, 0.9736, 0.937], [0.53, 0.9664, 0.53, 0.9754, 0.965], [0.514, 0.968, 0.514, 0.977, 0.987], [0.498, 0.9694, 0.498, 0.9781, 1.003], [0.482, 0.9703, 0.482, 0.9792, 1.012], [0.466, 0.971, 0.466, 0.98, 1.016], [0.45, 0.9716, 0.45, 0.9806, 1.018], [0.421, 0.9727, 0.421, 0.9816, 1.017]] },
  ],
  // The white strip along the front turns orange; behind the outer part of the red bar, a lamp of its own.
  ferrari: [
    { at: 'front', cuts: [[0.549, 0.414, 0.54, 0.429, 2.206], [0.62, 0.4195, 0.614, 0.434, 2.17], [0.694, 0.425, 0.688, 0.4405, 2.129], [0.742, 0.4305, 0.738, 0.4455, 2.093], [0.779, 0.435, 0.774, 0.451, 2.054], [0.817, 0.4445, 0.811, 0.459, 2], [0.852, 0.455, 0.845, 0.47, 1.925], [0.87, 0.463, 0.866, 0.478, 1.869], [0.885, 0.4695, 0.882, 0.4865, 1.822]] },
    { at: 'rear', cuts: [[0.531, 0.809, 0.531, 0.822, -2.228], [0.58, 0.809, 0.58, 0.8205, -2.214], [0.65, 0.806, 0.65, 0.819, -2.181], [0.719, 0.803, 0.719, 0.8155, -2.14], [0.77, 0.799, 0.77, 0.8115, -2.104], [0.81, 0.7965, 0.81, 0.809, -2.07], [0.856, 0.793, 0.856, 0.8055, -2.018], [0.875, 0.788, 0.876, 0.8015, -1.978], [0.889, 0.785, 0.889, 0.798, -1.933], [0.905, 0.783, 0.906, 0.7905, -1.87], [0.921, 0.782, 0.921, 0.7845, -1.765]] },
  ],
  // The bright bow round the three lenses turns amber; behind the row of glass ribs, one after the other.
  amg: [
    { at: 'front', cuts: line(0.011, [[0.5916, 0.5463, 2.009], [0.6273, 0.5665, 1.98], [0.6793, 0.5945, 1.93], [0.7345, 0.6211, 1.873], [0.7894, 0.6467, 1.804], [0.831, 0.6641, 1.744]]) },
    { at: 'front', cuts: line(0.011, [[0.5888, 0.5238, 2.018], [0.6057, 0.5111, 2.012], [0.6592, 0.5139, 1.975], [0.7155, 0.5252, 1.928], [0.7633, 0.5364, 1.878]]) },
    { at: 'rear', leds: 18, cuts: [[0.4055, 0.6915, 0.4055, 0.7071, -2.191], [0.468, 0.6938, 0.468, 0.7092, -2.169], [0.5305, 0.695, 0.5305, 0.711, -2.143], [0.5935, 0.6955, 0.5935, 0.712, -2.109], [0.6555, 0.696, 0.6555, 0.7132, -2.065], [0.698, 0.6958, 0.698, 0.7142, -2.027], [0.7395, 0.695, 0.7395, 0.714, -1.978], [0.767, 0.695, 0.767, 0.713, -1.925]] },
  ],
};

const middle = (l: Lamp): readonly [number, number] => { const c = l.cuts[l.cuts.length >> 1]; return [(c[0] + c[2]) / 2, (c[1] + c[3]) / 2]; };
/** The middle of a car's indicators, front and rear, for its lamps; nothing if it is not in the list. */
export function indicatorPlaces(id: string): Partial<LampPlaces> {
  const front = INDICATORS[id]?.find((l) => l.at === 'front'), rear = INDICATORS[id]?.find((l) => l.at === 'rear');
  return { ...(front && { headSide: middle(front) }), ...(rear && { tailSide: middle(rear) }) };
}
/** The indicators of a car: its own, or simple ones beside its lamps. */
export const indicatorsOf = (id: string, l: HeroLamps): readonly Lamp[] => INDICATORS[id] ?? [
  { at: 'front', leds: 1, cuts: oval(l.headSideX ?? l.headX + INDICATOR_OUT.head, l.headSideY ?? l.headY, 0.05, 0.035) },
  { at: 'rear', leds: 1, cuts: oval(l.tailSideX ?? l.tailX + INDICATOR_OUT.tail, l.tailSideY ?? l.tailY, 0.05, 0.035) },
];

// ------------------------------------------------------------------ their shape on the bodywork

/** For the glow over the lamps of one side, front or rear: the middle of their surface at the inner and at the outer end (car-local, from the road), and in which part of the filling they come on. */
export interface Glowing { from: readonly number[]; to: readonly number[]; ahead: boolean; red: boolean; on: readonly number[] }
export interface IndicatorShape { mesh: THREE.BufferGeometry; glows: readonly Glowing[] }

/** Distance between two points of the shape, and how far off the bodywork it lies, metres. */
const FINE = 0.006, OFF = 0.003;
/** What lies deeper than the places round it by more than this is a gap between two parts: the light goes over it, metres. */
const GAP = 0.02;
/** The bodywork of a level is at most this much elsewhere than the list says, or it is something else that one sees there, metres. */
const NEAR = 0.03;

/** Smooth over the bodywork: no holes, no gaps, never under it. */
function laid(z: Float64Array, dir: number, n: number, m: number): boolean {
  const near: number[] = [], round = (i: number, j: number): void => { near.length = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = i + a, l = j + b; if ((a || b) && k >= 0 && l >= 0 && k < n && l < m) { const v = z[k * m + l] * dir; if (v > -100) near.push(v); } } };
  for (let pass = 0, open = 1; open > 0; pass++) {
    if (pass > n + m) return false; // (no bodywork at all)
    open = 0; const was = z.slice();
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) if (was[i * m + j] * dir < -100) { round(i, j); if (near.length > 0) was[i * m + j] = (dir * near.reduce((s, v) => s + v, 0)) / near.length; else open++; }
    z.set(was);
  }
  const deep = z.slice(); for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { round(i, j); const usual = near.sort((a, b) => a - b)[near.length >> 1]; if (deep[i * m + j] * dir < usual - GAP) deep[i * m + j] = usual * dir; }
  z.set(deep);
  const soft = z.slice(); for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { round(i, j); soft[i * m + j] = dir * Math.max(z[i * m + j] * dir, (near.reduce((s, v) => s + v, 0) + z[i * m + j] * dir) / (near.length + 1)); }
  z.set(soft);
  return true;
}

/**
 * All indicators of a car in one mesh, both sides, laid on `body` (car-local, from the road). For the shader every point carries
 * `lamp`: metres from the inner end along the middle, metres off the middle, how long the lamp is and half its width there; and
 * `burns`: from where to where of the filling it comes on, its `leds`, and 1 if it is red.
 */
export function indicatorShape(body: THREE.BufferGeometry, lamps: readonly Lamp[]): IndicatorShape {
  const p = body.getAttribute('position').array, all = body.index!.array, pos: number[] = [], nor: number[] = [], lamp: number[] = [], burns: number[] = [], index: number[] = [], ends: Glowing[] = [], glows: Glowing[] = [];
  for (const l of lamps) for (const side of [1, -1]) {
    const u = l.at === 'side' ? 2 : 0, out = 2 - u, dir = l.at === 'side' ? side : l.at === 'rear' ? -1 : 1, from = l.at === 'side' ? 0.5 : 1, turn = u === 0 ? side : 1;
    // Cuts at even steps along the middle, places at even steps across.
    const c = l.cuts, way = [0], said: number[] = []; let wide = 0;
    for (let i = 0; i < c.length; i++) { wide = Math.max(wide, Math.hypot(c[i][2] - c[i][0], c[i][3] - c[i][1])); if (i > 0) way.push(way[i - 1] + Math.hypot(c[i][0] + c[i][2] - c[i - 1][0] - c[i - 1][2], c[i][1] + c[i][3] - c[i - 1][1] - c[i - 1][3]) / 2); }
    const n = Math.min(80, Math.max(8, Math.ceil(way[way.length - 1] / FINE))) + 1, m = Math.min(16, Math.max(3, Math.ceil(wide / FINE))) + 1, at: [number, number][] = [], half: number[] = [];
    for (let i = 0, k = 0; i < n; i++) {
      const s = (i / (n - 1)) * way[way.length - 1]; while (k < way.length - 2 && way[k + 1] < s) k++;
      const f = (s - way[k]) / Math.max(1e-9, way[k + 1] - way[k]), q = ([0, 1, 2, 3] as const).map((e) => c[k][e] + (c[k + 1][e] - c[k][e]) * f);
      half.push(Math.hypot(q[2] - q[0], q[3] - q[1]) / 2);
      const outAt = (c[k][4] ?? Number.NaN) + ((c[k + 1][4] ?? Number.NaN) - (c[k][4] ?? Number.NaN)) * f;
      for (let j = 0; j < m; j++) { const g = j / (m - 1); said.push(l.at === 'side' ? outAt * side : outAt); at.push([turn * (q[0] + (q[2] - q[0]) * g), q[1] + (q[3] - q[1]) * g]); }
    }
    // The bodywork near by, and how far out it is under each place.
    const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity], near: number[] = [];
    for (const q of at) for (const k of [0, 1]) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); }
    for (let i = 0; i < all.length; i += 3) {
      const a = all[i] * 3, b = all[i + 1] * 3, d = all[i + 2] * 3;
      if (p[a + out] * dir < from || (p[a + u] < lo[0] && p[b + u] < lo[0] && p[d + u] < lo[0]) || (p[a + u] > hi[0] && p[b + u] > hi[0] && p[d + u] > hi[0]) || (p[a + 1] < lo[1] && p[b + 1] < lo[1] && p[d + 1] < lo[1]) || (p[a + 1] > hi[1] && p[b + 1] > hi[1] && p[d + 1] > hi[1])) continue;
      near.push(all[i], all[i + 1], all[i + 2]);
    }
    const z = Float64Array.from(skin(p, near, dir, at, undefined, { across: u, from }));
    for (let k = 0; k < z.length; k++) if (Math.abs(z[k] - said[k]) > NEAR) z[k] = said[k]; // (nothing said: as it is)
    if (!laid(z, dir, n, m)) continue;
    const first = pos.length / 3, P = (i: number, j: number): number[] => { const k = Math.min(n - 1, Math.max(0, i)) * m + Math.min(m - 1, Math.max(0, j)), v = [0, at[k][1], 0]; v[u] = at[k][0]; v[out] = z[k]; return v; };
    // How long it is over the bodywork.
    const mid = (m - 1) / 2, centre = (i: number): number[] => { const a = P(i, Math.floor(mid)), b = P(i, Math.ceil(mid)); return a.map((v, k) => (v + b[k]) / 2); }, along = [0];
    for (let i = 1; i < n; i++) { const a = centre(i - 1), b = centre(i); along.push(along[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])); }
    let flip = false;
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const a = P(i + 1, j), b = P(i - 1, j), d = P(i, j + 1), e = P(i, j - 1), x = a.map((v, k) => v - b[k]), y = d.map((v, k) => v - e[k]), here = P(i, j);
      let q = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]; const long = Math.hypot(...q);
      if (long < 1e-12) { q = [0, 0, 0]; q[out] = dir; } else { const sign = q[out] * dir < 0 ? -1 : 1; if (i === n >> 1 && j === m >> 1) flip = sign < 0; q = q.map((v) => (v * sign) / long); }
      here[out] += (dir * OFF) / Math.max(0.35, q[out] * dir); // (straight out: pushed sideways a point would come under the rim of its lamp)
      pos.push(...here); nor.push(...q);
      lamp.push(along[i], (j / mid - 1) * half[i], along[n - 1], half[i]); burns.push(l.on?.[0] ?? 0, l.on?.[1] ?? 1, l.leds ?? 0, l.red ? 1 : 0);
    }
    for (let i = 0; i + 1 < n; i++) for (let j = 0; j + 1 < m; j++) { const k = first + i * m + j; index.push(...(flip ? [k, k + 1, k + m, k + 1, k + m + 1, k + m] : [k, k + m, k + 1, k + 1, k + m, k + m + 1])); }
    if (l.at !== 'side') ends.push({ from: centre(0), to: centre(n - 1), ahead: dir > 0, red: l.red === true, on: l.on ?? [0, 1] });
  }
  // One glow for all lamps of an end and a side: from where the first come on to where the last do.
  for (const ahead of [true, false]) for (const side of [1, -1]) {
    const all = ends.filter((g) => g.ahead === ahead && Math.sign(g.to[0]) === side); if (all.length === 0) continue;
    const start = Math.min(...all.map((g) => g.on[0])), end = Math.max(...all.map((g) => g.on[1])), mean = (of: readonly (readonly number[])[]): number[] => [0, 1, 2].map((k) => of.reduce((s, v) => s + v[k], 0) / of.length);
    glows.push({ from: mean(all.filter((g) => g.on[0] === start).map((g) => g.from)), to: mean(all.filter((g) => g.on[1] === end).map((g) => g.to)), ahead, red: all.every((g) => g.red), on: [start, end] });
  }
  const mesh = new THREE.BufferGeometry();
  for (const [name, values, size] of [['position', pos, 3], ['normal', nor, 3], ['lamp', lamp, 4], ['burns', burns, 4]] as const) mesh.setAttribute(name, new THREE.BufferAttribute(Float32Array.from(values), size));
  mesh.setIndex(new THREE.BufferAttribute(Uint16Array.from(index), 1));
  if (pos.length > 0) mesh.computeBoundingSphere();
  return { mesh, glows };
}
