// From the weather and the hour (world/conditions.ts) to light: colours and strengths for sky, sun, fog, lamps and the
// last pass. Plain numbers in linear light, no three.js objects and no allocation, worked out once a frame.
//
// The road runs toward +Z, +X is left. The sun rises ahead on the right, passes behind and sets ahead on the left, near
// enough to the road to stand in the picture: morning and evening runs drive into low light. At night the same light is the moon's.
import type { Conditions } from '../world/conditions';

export type Rgb = [number, number, number];

export interface Light {
  /** Toward the sun, or the moon at night. */
  dirX: number; dirY: number; dirZ: number;
  /** The real sun's height, degrees. */
  elevation: number;
  sun: Rgb; sunPower: number;
  /** Its disc and the glow around it in the sky, 0..1. */
  disc: number;
  skyTop: Rgb; skyLow: Rgb;
  /** Light from above and from the ground. */
  above: Rgb; below: Rgb; ambient: number;
  /** The sky at the horizon, and what far land turns into: the same in fog, darker on a clear day. */
  fog: Rgb; haze: Rgb;
  /** Fog starts and closes at these shares of the draw distance. */
  fogNear: number; fogFar: number;
  stars: number;
  /** Mist lying on the low ground, share of the view lost a metre there; and how dark the shadows of clouds are, 0..1. */
  mist: number; shade: number;
  /** Rain and fog in the light of lamps, 0..1. */
  airLit: number;
  /** Street lamps, and the lights of cars (those also in rain and fog by day), 0..1. */
  lamps: number; carLights: number;
  exposure: number;
  /** Glow and dark corners of the last pass. */
  bloom: number; vignette: number;
}

const rgb = (): Rgb => [0, 0, 0];
export function newLight(): Light {
  return {
    dirX: 0, dirY: 1, dirZ: 0, elevation: 45, sun: rgb(), sunPower: 1, disc: 1, skyTop: rgb(), skyLow: rgb(), above: rgb(), below: rgb(), ambient: 1,
    fog: rgb(), haze: rgb(), fogNear: 0.35, fogFar: 1, stars: 0, mist: 0, shade: 0, airLit: 0, lamps: 0, carLights: 0, exposure: 1, bloom: 0.4, vignette: 0.2,
  };
}

const channel = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const hex = (h: number): Rgb => [channel(h >> 16), channel((h >> 8) & 255), channel(h & 255)];

interface Key { at: number; top: Rgb; low: Rgb; sun: Rgb; power: number; above: Rgb; below: Rgb; ambient: number; exposure: number }
/** A clear sky by the sun's height in degrees. Between two entries everything is mixed. */
const KEYS: readonly Key[] = [
  { at: -13, top: hex(0x070c18), low: hex(0x16202f), sun: hex(0xa9c0e6), power: 0.5, above: hex(0x5a76a8), below: hex(0x1c2029), ambient: 1.15, exposure: 1.5 },
  { at: -5, top: hex(0x1a2a4c), low: hex(0x7a5866), sun: hex(0xff9468), power: 0, above: hex(0x7f8cb4), below: hex(0x3a3234), ambient: 1.5, exposure: 1.32 },
  { at: 1.5, top: hex(0x446aa6), low: hex(0xf6a76a), sun: hex(0xff9c52), power: 2.6, above: hex(0xb2aebf), below: hex(0x6b5442), ambient: 1.95, exposure: 1.2 },
  { at: 12, top: hex(0x4a83cc), low: hex(0xe3d9c6), sun: hex(0xffd8a2), power: 3.7, above: hex(0xc4d2e8), below: hex(0x6d624e), ambient: 2.05, exposure: 1.08 },
  { at: 34, top: hex(0x3a78c8), low: hex(0xbcd6ec), sun: hex(0xfff1da), power: 4.2, above: hex(0xcfe2ff), below: hex(0x6b6752), ambient: 2.0, exposure: 1.08 },
];

/** Share of the light that far wooded hills give back. */
const LAND: Rgb = [0.2, 0.3, 0.27];

const SUNRISE = 6, SUNSET = 19.3, NOON_HEIGHT = 52, NIGHT_DEPTH = 20;
const MOON = { height: 38, azimuth: -32 };
const RAD = Math.PI / 180;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixInto = (out: Rgb, a: Rgb, b: Rgb, t: number) => { for (let i = 0; i < 3; i++) out[i] = mix(a[i], b[i], t); };
const luma = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** Height of the sun over the horizon at `hour` (0..24), degrees. */
export function sunHeight(hour: number): number {
  if (hour >= SUNRISE && hour <= SUNSET) return NOON_HEIGHT * Math.sin(((hour - SUNRISE) / (SUNSET - SUNRISE)) * Math.PI);
  const since = hour > SUNSET ? hour - SUNSET : hour + 24 - SUNSET;
  return -NIGHT_DEPTH * Math.sin((since / (24 - SUNSET + SUNRISE)) * Math.PI);
}

/** Write the light of `c` into `out` and return it. */
export function lightOf(c: Readonly<Conditions>, out: Light): Light {
  const e = (out.elevation = sunHeight(c.hour));
  let i = 0;
  while (i < KEYS.length - 2 && e > KEYS[i + 1].at) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = clamp01((e - a.at) / (b.at - a.at));

  // Direction. The change from sun to moon happens while neither shines (power 0 at -5 degrees).
  let height: number, azimuth: number;
  if (e > -5) {
    height = Math.max(e, 0.5);
    const h = c.hour < 12 && c.hour < SUNRISE ? SUNRISE : c.hour > SUNSET ? SUNSET : c.hour;
    azimuth = h < 12.6 ? mix(-18, -110, (h - SUNRISE) / (12.6 - SUNRISE)) : mix(-110, -345, (h - 12.6) / (SUNSET - 12.6));
  } else {
    height = MOON.height;
    azimuth = MOON.azimuth;
  }
  out.dirX = Math.cos(height * RAD) * Math.sin(azimuth * RAD);
  out.dirY = Math.sin(height * RAD);
  out.dirZ = Math.cos(height * RAD) * Math.cos(azimuth * RAD);

  mixInto(out.skyTop, a.top, b.top, t);
  mixInto(out.skyLow, a.low, b.low, t);
  mixInto(out.sun, a.sun, b.sun, t);
  mixInto(out.above, a.above, b.above, t);
  mixInto(out.below, a.below, b.below, t);

  // Clouds take the colour out of the sky and the sharpness out of the light; a storm darkens all of it.
  const cover = smooth(0.3, 1, c.cloud), dark = 1 - 0.5 * c.storm;
  const grey = (0.55 * luma(out.skyLow) + 0.45 * luma(out.skyTop)) * dark;
  for (let k = 0; k < 3; k++) {
    const tint = k === 2 ? 1.1 : k === 0 ? 0.95 : 1;
    out.skyTop[k] = mix(out.skyTop[k], grey * 0.62 * tint, cover * 0.94);
    out.skyLow[k] = mix(out.skyLow[k], grey * 1.02 * tint, cover * 0.86);
    out.above[k] = mix(out.above[k], luma(out.above) * tint, cover * 0.7);
  }
  out.sunPower = mix(a.power, b.power, t) * (1 - 0.94 * cover) * (1 - 0.75 * c.fog);
  // The sun is gone, and the moon not yet there, when the direction changes from one to the other.
  out.disc = (1 - smooth(0.35, 0.8, c.cloud)) * (1 - smooth(0.1, 0.6, c.fog)) * (e > -5 ? smooth(-4.9, -2.5, e) : smooth(-5.1, -7.5, e));
  // At night the clouds hold the light of the lamps and towns below them: a storm sky is dark blue-grey, not black.
  const night = smooth(-4, -10, e) * cover;
  for (let k = 0; k < 3; k++) { const glow = k === 0 ? 0.02 : k === 1 ? 0.025 : 0.035; out.skyTop[k] += glow * 0.55 * night; out.skyLow[k] += glow * 1.25 * night; }
  out.ambient = mix(a.ambient, b.ambient, t) * (1 + 0.12 * cover) * dark;
  out.stars = smooth(-3, -12, e) * (1 - smooth(0.2, 0.7, c.cloud)) * (1 - c.fog);

  // Fog has the colour of the low sky, a little lighter by day.
  for (let k = 0; k < 3; k++) out.fog[k] = mix(out.skyLow[k], luma(out.skyLow) * (k === 2 ? 1.05 : 1), 0.4 * c.fog);
  const land = 0.42 * (1 - smooth(0, 0.55, c.fog));
  for (let k = 0; k < 3; k++) {
    const hill = LAND[k] * (out.fog[k] + 0.25 * out.sun[k] * Math.min(1, out.sunPower));
    out.haze[k] = mix(out.fog[k], hill * 0.8 + out.skyLow[k] * 0.2, land);
  }
  out.fogNear = mix(0.35, 0.02, smooth(0, 0.9, c.fog));
  out.fogFar = mix(1, 0.34, smooth(0, 1, c.fog));
  // Under a low sun mist lies in the hollows, more in the morning than in the evening.
  const low = smooth(-6, 0, e) * (1 - smooth(8, 20, e));
  out.mist = 0.0004 + low * (c.hour < 12 ? 0.0016 : 0.0008) + 0.002 * c.fog + 0.0008 * c.rain;
  out.shade = 0.5 * out.disc * (e > 0 ? 1 : 0.4);

  out.lamps = smooth(4, -2, e);
  // The lamps along the road light the fog around them, those too far off to be worked out one by one as well.
  const lit = out.lamps * (0.05 * c.fog + 0.012 * c.rain);
  out.fog[0] += lit; out.fog[1] += 0.7 * lit; out.fog[2] += 0.42 * lit;
  out.haze[0] += lit; out.haze[1] += 0.7 * lit; out.haze[2] += 0.42 * lit;
  out.airLit = out.lamps * Math.min(1, c.fog + 0.3 * c.rain);
  out.carLights = Math.max(out.lamps, smooth(0.15, 0.4, c.rain), smooth(0.4, 0.8, c.fog));
  out.exposure = mix(a.exposure, b.exposure, t) * (1 + 0.18 * c.storm);
  out.bloom = mix(0.35, 0.8, out.lamps) + 0.2 * c.fog;
  out.vignette = mix(0.16, 0.4, out.lamps);

  // Lightning: the whole sky lights up for a moment.
  if (c.flash > 0) {
    for (let k = 0; k < 3; k++) {
      const f = c.flash * (k === 0 ? 0.75 : k === 1 ? 0.85 : 1);
      out.skyTop[k] += f * 0.35;
      out.skyLow[k] += f * 0.5;
      out.fog[k] += f * 0.3;
      out.haze[k] += f * 0.26;
    }
    out.ambient += c.flash * 1.6;
  }
  return out;
}
