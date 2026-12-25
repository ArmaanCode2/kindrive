// What one sees of the road ahead: the sums of the shaders (light, air, tone curve) for a road, its lines, a car and the land behind it, as they are on the screen. For the tests that ask
// whether a driver can see enough; moods.test.ts checks that the sums are still those of the shaders.
import { AMBER, fogEnds, lightOf, newLight, type Light, type Rgb } from '../../src/render/atmosphere';
import { AT_NIGHT, LAMP } from '../../src/render/worldShading';
import { conditionsAt, newConditions, type Conditions, type Weather } from '../../src/world/conditions';

export type Lab = [number, number, number];
export const each = (f: (k: number) => number): Rgb => [f(0), f(1), f(2)];
export const lum = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
export const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const apart = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The tone curve of tone.ts, and from there to Lab. */
export function shown(c: Rgb, l: Light): Lab {
  const film = (x: number) => Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)));
  const v = each((k) => c[k] * l.exposure * 0.72), peak = Math.max(...v, 1e-5), whole = film(peak);
  const o = each((k) => 0.5 * film(v[k]) + 0.5 * (v[k] / peak) * whole), grey = lum(o), most = Math.max(...o), strong = (most - Math.min(...o)) / Math.max(most, 0.001);
  const colour = 1.09 - (1 - l.colour) * (1 - smooth(0.45, 0.75, strong)), [r, g, b] = each((k) => Math.max(0, grey + (o[k] - grey) * colour));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export const ASPHALT = 0.105, PAINT = 0.81;
/** What a car shows from behind: glass and tyres are dark on every one, its paint is dark, grey or white. */
export const DARK = 0.03, PAINTS = [0.03, 0.2, 0.65];
/** Darkest place of a road in the light of its lamps: half way between two of them, in the lane before the outermost. */
export const BETWEEN = { dz: 25, dx: 4.1 };
export const lampPart = (dx: number, dz: number) => (9.8 / Math.sqrt(9.8 ** 2 + 0.3 * dx * dx + 0.4 * dz * dz)) ** 3;
export const reach = (dx: number, d: number) => lampPart(dx, d) * Math.max(0, 1 - (d / LAMP.spacing) ** 4);
export const lampAt = (dx: number, dz: number) => reach(dx, dz) + reach(dx, LAMP.spacing - dz);
/** The headlights' beam `d` metres ahead, on something that looks up (0) or back at them (1). */
export const beam = (d: number, back: number) => (0.45 + 0.55 * (back + (1 - back) * (0.7 / d))) * smooth(1, 17, d) / (1 + d * d * 0.0008);
export const LAMPLIGHT: Rgb = AMBER, HEADLIGHT: Rgb = [1, 0.94, 0.82];

/** Drawn how far, and whether mist lies on the land: High, and Low. */
export interface Level { far: number; mist: boolean }
export const HIGH: Level = { far: 600, mist: true }, MEDIUM: Level = { far: 420, mist: true }, LOW: Level = { far: 250, mist: false };
export const LEVELS: readonly Level[] = [HIGH, LOW];
export interface Seen { road: Lab; line: Lab; behind: Lab; car: (paint: number) => Lab; tail: Lab }
/**
 * What stands `d` metres ahead, as it is on the screen. `lit`: the street lamps burn here; 0: between two that are off. `bank`: what the banks of fog on the way add, `thin`: how much
 * clearer the air is between them (airVolume.ts); Low has neither.
 */
export function seen(l: Light, c: Readonly<Conditions>, d: number, { far: drawn, mist }: Level, lit = 1, bank = 0, thin = 0): Seen {
  const head = 5.5 * l.carLights * l.beam, lamp = lampAt(BETWEEN.dx, BETWEEN.dz) * LAMP.light * l.lamps * lit;
  const up = (back_: number) => each((k) => (l.above[k] * l.ambient + l.sun[k] * l.sunPower * l.dirY) / Math.PI + (LAMPLIGHT[k] * lamp + HEADLIGHT[k] * head * beam(d, 0)) * back_);
  const back = each((k) => (0.5 * (l.above[k] + l.below[k]) * l.ambient + l.sun[k] * l.sunPower * Math.max(-l.dirZ, 0)) / Math.PI + LAMPLIGHT[k] * lamp * 0.5 + HEADLIGHT[k] * head * beam(d, 1));
  const wet = 1 - c.wet * 0.55, flat = (1 - 1.4 / d) ** 4, mirror = Math.min(0.92, (0.03 + 0.97 * (1 - 1.4 / d) ** 5) * c.wet * (0.42 + AT_NIGHT.damp * Math.min(1, 1.6 * l.lamps) * (1 - c.wet) ** 3) * 1.25);
  // The air in between: fog by the distance, mist by its thickness.
  const thick = mist ? l.mist * Math.exp(-3 * 0.12) * d : 0, ends = { near: 0, far: 0 };
  fogEnds(ends, l, c.fog, drawn, !mist);
  const air = 1 - (Math.exp(-thick) * (1 - smooth(ends.near, ends.far, d))) ** (1 - thin) * Math.exp(-bank);
  const on = (v: Rgb): Lab => shown(each((k) => v[k] * (1 - air) + l.haze[k] * air), l);
  const ground = (albedo: number, lit_: Rgb) => on(each((k) => (albedo * wet * lit_[k] + (1 - c.wet) * flat * 0.12 * Math.min(l.skyLow[k], 0.9)) * (1 - mirror) + l.skyLow[k] * mirror));
  const car = (albedo: number) => on(each((k) => albedo * back[k] + 0.05 * l.skyLow[k]));
  const burns = 0.5 * Math.max(l.carLights, 0.22);
  return { road: ground(ASPHALT, up(0.72)), line: ground(PAINT, up(0.72 + AT_NIGHT.beads)), behind: shown(l.haze, l), car, tail: on([2.6 * burns, 0.05 * burns, 0.06 * burns]) };
}
/** How far the best seen part of the worst painted car stands out from the road below it and from the land behind it. */
export const carApart = (s: Seen, tails: boolean) => Math.min(...PAINTS.map((paint) => Math.max(...[s.car(DARK), s.car(paint), ...(tails ? [s.tail] : [])].map((part) => Math.min(apart(part, s.road), apart(part, s.behind))))));

/** The light and the weather of this hour. */
export const at = (weather: Weather, hour: number): [Light, Conditions] => { const c = conditionsAt(1, { weather, time: 'day' }, 0, newConditions()); c.hour = hour; c.flash = 0; return [lightOf(c, newLight()), c]; };
/** How well one makes out a car without lights: the part of it that stands out best, from the road below it or from the land behind it. The worst of a dark, a grey and a white one. */
export const wreckApart = (s: Seen): number => Math.min(...PAINTS.map((paint) => Math.max(...[s.car(DARK), s.car(paint)].map((part) => Math.max(apart(part, s.road), apart(part, s.behind))))));
