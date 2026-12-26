// The indicators of the players' cars: where each car has them, in the shape of the real lamp, and how they blink. They lie on the
// bodywork as it is at each level of detail (`skin`), nothing in the models knows of them. How they are drawn: hazardLights.ts.
import * as THREE from 'three';
import { INDICATOR_OUT, type HeroLamps, type LampPlaces } from './heroCars';
import { skin } from './skin';

// ------------------------------------------------------------------ when they burn

/** Hazard lights blink this often (ms per on+off cycle). */
export const HAZARD_PERIOD_MS = 760;
/** Of that they fill for so long, from the inner end to the outer one, stay full until the half of it, and go out at once. */
export const HAZARD_FILL_MS = 230;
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

/** One cut across a lamp: its one edge and its other edge, metres. */
export type Cut = readonly [a: number, aUp: number, b: number, bUp: number];
/**
 * One lamp of the left side. `cuts` run from its inner end to its outer one, the way it fills; places are x and height over the road, as
 * seen from ahead ('front', and 'mirror' for one that faces ahead on a door mirror) or from behind ('rear'), or z and height for one that is
 * seen from the side ('side'). `leds`: so many lights one beside the other; 1: a bulb in its middle; left out: evenly lit all along.
 * `red`: it is no amber one. `on`: the part of the filling in which it comes on (left out: all of it).
 */
export interface Lamp { at: 'front' | 'rear' | 'side' | 'mirror'; cuts: readonly Cut[]; leds?: number; red?: boolean; on?: readonly [from: number, to: number] }

/** A round or oval lamp around (x, up). */
export const oval = (x: number, up: number, wide: number, high = wide): Cut[] =>
  Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * Math.PI, u = x - Math.cos(a) * wide, h = Math.sin(a) * high; return [u, up - h, u, up + h]; });

/**
 * The lamps of each car. This is the only place that says where they are: the light, the glow over it and `lampsAt` (heroCars.ts) all go
 * by it. By the name of the car, so that one can stand here before the car itself does; a car that is not here has one at the place `lampsAt` gives.
 */
export const INDICATORS: Readonly<Record<string, readonly Lamp[]>> = {
  // An orange bowl beside the headlamp, an orange one in the tail lamp under the brake light, each with a bulb; a small one on the wing.
  alto: [
    { at: 'front', leds: 1, cuts: [[0.57, 0.787, 0.57, 0.789], [0.58, 0.777, 0.58, 0.793], [0.59, 0.767, 0.59, 0.797], [0.6, 0.756, 0.6, 0.801], [0.61, 0.738, 0.61, 0.802], [0.618, 0.708, 0.618, 0.8], [0.628, 0.713, 0.628, 0.792], [0.638, 0.722, 0.638, 0.78], [0.647, 0.735, 0.647, 0.756]] },
    { at: 'rear', leds: 1, cuts: [[0.551, 0.839, 0.551, 0.846], [0.564, 0.844, 0.564, 0.88], [0.578, 0.848, 0.578, 0.9], [0.592, 0.852, 0.592, 0.912], [0.606, 0.854, 0.606, 0.92], [0.618, 0.856, 0.618, 0.924], [0.632, 0.859, 0.632, 0.928], [0.645, 0.873, 0.645, 0.928], [0.658, 0.922, 0.658, 0.928]] },
    { at: 'side', leds: 1, on: [0.85, 1], cuts: [[0.872, 0.722, 0.872, 0.732], [0.862, 0.715, 0.862, 0.739], [0.844, 0.715, 0.844, 0.739], [0.826, 0.715, 0.826, 0.738], [0.817, 0.723, 0.817, 0.73]] },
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

/** From inner to outer end (car-local, from the road), for the glow over it: the middle of its surface there. */
export interface Glowing { from: readonly number[]; to: readonly number[]; ahead: boolean; red: boolean; on: readonly number[] }
export interface IndicatorShape { mesh: THREE.BufferGeometry; glows: readonly Glowing[] }

/** Distance between two points of the shape, and how far off the bodywork it lies, metres. */
const FINE = 0.006, OFF = 0.003;
/** What lies deeper than the places round it by more than this is a gap between two parts: the light goes over it, metres. */
const GAP = 0.02;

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
  const p = body.getAttribute('position').array, all = body.index!.array, pos: number[] = [], nor: number[] = [], lamp: number[] = [], burns: number[] = [], index: number[] = [], glows: Glowing[] = [];
  for (const l of lamps) for (const side of [1, -1]) {
    const u = l.at === 'side' ? 2 : 0, out = 2 - u, dir = l.at === 'side' ? side : l.at === 'rear' ? -1 : 1, from = l.at === 'side' ? 0.5 : l.at === 'mirror' ? 0 : 1, turn = u === 0 ? side : 1;
    // Cuts at even steps along the middle, places at even steps across.
    const c = l.cuts, way = [0]; let wide = 0;
    for (let i = 0; i < c.length; i++) { wide = Math.max(wide, Math.hypot(c[i][2] - c[i][0], c[i][3] - c[i][1])); if (i > 0) way.push(way[i - 1] + Math.hypot(c[i][0] + c[i][2] - c[i - 1][0] - c[i - 1][2], c[i][1] + c[i][3] - c[i - 1][1] - c[i - 1][3]) / 2); }
    const n = Math.min(80, Math.max(8, Math.ceil(way[way.length - 1] / FINE))) + 1, m = Math.min(16, Math.max(3, Math.ceil(wide / FINE))) + 1, at: [number, number][] = [], half: number[] = [];
    for (let i = 0, k = 0; i < n; i++) {
      const s = (i / (n - 1)) * way[way.length - 1]; while (k < way.length - 2 && way[k + 1] < s) k++;
      const f = (s - way[k]) / Math.max(1e-9, way[k + 1] - way[k]), q = [0, 1, 2, 3].map((e) => c[k][e] + (c[k + 1][e] - c[k][e]) * f);
      half.push(Math.hypot(q[2] - q[0], q[3] - q[1]) / 2);
      for (let j = 0; j < m; j++) { const g = j / (m - 1); at.push([turn * (q[0] + (q[2] - q[0]) * g), q[1] + (q[3] - q[1]) * g]); }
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
      pos.push(...here.map((v, k) => v + q[k] * OFF)); nor.push(...q);
      lamp.push(along[i], (j / mid - 1) * half[i], along[n - 1], half[i]); burns.push(l.on?.[0] ?? 0, l.on?.[1] ?? 1, l.leds ?? 0, l.red ? 1 : 0);
    }
    for (let i = 0; i + 1 < n; i++) for (let j = 0; j + 1 < m; j++) { const k = first + i * m + j; index.push(...(flip ? [k, k + 1, k + m, k + 1, k + m + 1, k + m] : [k, k + m, k + 1, k + 1, k + m, k + m + 1])); }
    if (l.at === 'front' || l.at === 'rear') glows.push({ from: centre(0), to: centre(n - 1), ahead: dir > 0, red: l.red === true, on: l.on ?? [0, 1] });
  }
  const mesh = new THREE.BufferGeometry();
  for (const [name, values, size] of [['position', pos, 3], ['normal', nor, 3], ['lamp', lamp, 4], ['burns', burns, 4]] as const) mesh.setAttribute(name, new THREE.BufferAttribute(Float32Array.from(values), size));
  mesh.setIndex(new THREE.BufferAttribute(Uint16Array.from(index), 1));
  if (pos.length > 0) mesh.computeBoundingSphere();
  return { mesh, glows };
}
