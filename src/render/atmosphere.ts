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
  /** Where the fire along the horizon is: with the sun, and after sunset where it went down (the light itself comes from the moon then). */
  fireX: number; fireY: number; fireZ: number;
  /** What the clouds are lit from, along the ground: goes over from the fire to the moon while the fire dies. */
  cloudX: number; cloudZ: number;
  /** The real sun's height, degrees. */
  elevation: number;
  sun: Rgb; sunPower: number;
  /** Its disc and the glow around it in the sky, 0..1. */
  disc: number;
  /** The clear sky overhead, half way down and at the horizon; and what a low sun adds along the horizon on its side. */
  skyTop: Rgb; skyMid: Rgb; skyLow: Rgb; fire: Rgb;
  /** How much of the sky the clouds cover, 0..1. */
  clouds: number;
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
  /** Street lamps, and the lights of cars (those also in rain and fog by day), 0..1; and how much of a beam is left of the headlights against the daylight. */
  lamps: number; carLights: number; beam: number;
  /** Colour of the street lamps' light here. */
  lamp: Rgb;
  exposure: number;
  /** How much of their colour things keep in the finished picture (tone.ts): 1 as they are, less in rain, more at dusk and dawn. */
  colour: number;
  /** Glow and dark corners of the last pass. */
  bloom: number; vignette: number;
}

const rgb = (): Rgb => [0, 0, 0];
export function newLight(): Light {
  return {
    dirX: 0, dirY: 1, dirZ: 0, fireX: 0, fireY: 0, fireZ: 1, cloudX: 0, cloudZ: 0, elevation: 45, sun: rgb(), sunPower: 1, disc: 1, skyTop: rgb(), skyMid: rgb(), skyLow: rgb(), fire: rgb(), clouds: 0.43, above: rgb(), below: rgb(), ambient: 1,
    fog: rgb(), haze: rgb(), fogNear: 0.35, fogFar: 1, stars: 0, mist: 0, shade: 0, airLit: 0, lamps: 0, carLights: 0, beam: 0, lamp: rgb(), exposure: 1, colour: 1, bloom: 0.4, vignette: 0.2,
  };
}

const channel = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const hex = (h: number): Rgb => [channel(h >> 16), channel((h >> 8) & 255), channel(h & 255)];

interface Key { at: number; top: Rgb; mid: Rgb; low: Rgb; fire: Rgb; sun: Rgb; power: number; above: Rgb; below: Rgb; ambient: number; exposure: number; colour: number }
type Hexes = [top: number, mid: number, low: number, sun: number, above: number, below: number];
/**
 * `fire`: linear light, so it can be brighter than any colour of a screen. `colour`: over 1 at dusk and dawn, when sky and land have more of it than they are. (Not what is strong already,
 * tone.ts: with more colour for everything an orange car was harder to tell from a red one.)
 */
const key = (at: number, [top, mid, low, sun, above, below]: Hexes, fire: Rgb, power: number, ambient: number, exposure: number, colour = 1): Key =>
  ({ at, top: hex(top), mid: hex(mid), low: hex(low), fire, sun: hex(sun), power, above: hex(above), below: hex(below), ambient, exposure, colour });
const NONE: Rgb = [0, 0, 0];
// A clear sky by the sun's height in degrees. Between two entries everything is mixed. Morning and evening have their own,
// the same ones by night and by day, where one takes over from the other.
// (The night is lighter toward the horizon: hills, trees and cars stand out against it.)
const NIGHT = key(-13, [0x03060f, 0x09162f, 0x172c55, 0x9db9ff, 0x3a5aa0, 0x0e131f], NONE, 0.42, 0.95, 1.4);
const HIGH = key(20, [0x3a78c8, 0x86aeda, 0xccd9e2, 0xffe8c4, 0xc8dbf6, 0x6b6450], NONE, 4.3, 1.9, 1.08);
const NOON = key(34, [0x3373c6, 0x82abdc, 0xb8d4ec, 0xfff1da, 0xcfe2ff, 0x6b6752], NONE, 4.4, 1.9, 1.08);
/** Purple overhead, fire at the horizon, the land going dark; then the blue quarter of an hour. */
const EVENING: readonly Key[] = [
  NIGHT,
  key(-8, [0x0a1436, 0x162758, 0x2c3a70, 0x9db9ff, 0x4766b4, 0x181c2c], [0.03, 0.012, 0.014], 0.1, 1.15, 1.38),
  key(-5, [0x121d56, 0x2a3a88, 0x55508f, 0xff7a58, 0x5a72c4, 0x262838], [0.24, 0.07, 0.05], 0, 1.35, 1.32, 1.05),
  key(-1.5, [0x1c2160, 0x583c8a, 0xc05868, 0xff6a3c, 0x7a74bc, 0x3a3040], [0.9, 0.24, 0.05], 1.3, 1.4, 1.25, 1.1),
  key(1.5, [0x23296c, 0x7e4690, 0xee7448, 0xff7030, 0x8b7cb8, 0x4a363c], [1.35, 0.4, 0.05], 3.2, 1.45, 1.18, 1.14),
  key(5, [0x2e4390, 0x8a5c9c, 0xf89a58, 0xff8a3a, 0x9c93c4, 0x59463e], [0.95, 0.36, 0.07], 4.4, 1.55, 1.12, 1.12),
  key(12, [0x4279c6, 0xa9a5c2, 0xf3cf9e, 0xffc079, 0xb8c0e0, 0x6a5a46], [0.26, 0.13, 0.03], 4.4, 1.75, 1.08, 1.04),
  HIGH, NOON,
];
/** Clean and pale: rose, then gold in the mist. */
const MORNING: readonly Key[] = [
  NIGHT,
  key(-8, [0x0a1838, 0x18305e, 0x30486f, 0x9db9ff, 0x4a6eb0, 0x181e2a], [0.02, 0.012, 0.014], 0.1, 1.15, 1.38),
  key(-5, [0x1a3468, 0x46629c, 0x8a7f9c, 0xffa080, 0x6482be, 0x282c38], [0.14, 0.06, 0.05], 0, 1.35, 1.32),
  key(-1.5, [0x35589c, 0x8f8cb8, 0xe59f94, 0xff9464, 0x8797c6, 0x3e3a42], [0.5, 0.2, 0.09], 1.3, 1.5, 1.22, 1.04),
  key(1.5, [0x4875b4, 0xb0a8c4, 0xf4bfa0, 0xff9a54, 0x9aa8cc, 0x53483f], [0.55, 0.25, 0.09], 3.2, 1.55, 1.16, 1.06),
  key(5, [0x4e86c8, 0xb4bacc, 0xf6d3aa, 0xffb664, 0xa8b6d8, 0x605344], [0.32, 0.18, 0.06], 4.2, 1.6, 1.08, 1.05),
  key(12, [0x4a86ce, 0xa4bcd8, 0xf0e0c4, 0xffd49a, 0xbccbe6, 0x6b5f4a], [0.1, 0.065, 0.025], 4.3, 1.8, 1.06, 1.02),
  HIGH, NOON,
];

/** Share of the light that far wooded hills give back. */
const LAND: Rgb = [0.2, 0.3, 0.27];

/** Street lamps: amber along the country road, against the cold blue of the night; cool white in a town. Both as bright. */
export const AMBER: Rgb = [1.13, 0.66, 0.3], WHITE: Rgb = [0.67, 0.76, 0.86];

/** Rain takes the warmth out of the light. */
const GREY: Rgb = [0.95, 1, 1.1], COLD: Rgb = [0.76, 0.99, 1.3];

const SUNRISE = 6, SUNSET = 19.3, MIDDAY = 12.6, NOON_HEIGHT = 52, NIGHT_DEPTH = 20;
/** Over 1: the sun stays low for longer after it has risen. */
const LINGER = 1.2;
const MOON = { height: 38, azimuth: -32 };
const RAD = Math.PI / 180;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixInto = (out: Rgb, a: Rgb, b: Rgb, t: number) => { for (let i = 0; i < 3; i++) out[i] = mix(a[i], b[i], t); };
const luma = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** Height of the sun over the horizon at `hour` (0..24), degrees. */
export function sunHeight(hour: number): number {
  if (hour >= SUNRISE && hour <= SUNSET) return NOON_HEIGHT * Math.max(0, Math.sin(((hour - SUNRISE) / (SUNSET - SUNRISE)) * Math.PI)) ** (hour < MIDDAY ? LINGER : 1);
  const since = hour > SUNSET ? hour - SUNSET : hour + 24 - SUNSET;
  return -NIGHT_DEPTH * Math.sin((since / (24 - SUNSET + SUNRISE)) * Math.PI);
}

/**
 * What fogNear and fogFar are a share of, metres. On a clear day the land ends where the quality level stops drawing it. In fog everybody sees equally far, or a race in fog would be
 * won by the better graphics card: it goes over to one distance for all, the one High has.
 */
export const FOG_OVER = 600;
export const fogOver = (fog: number, drawDistance: number): number => mix(drawDistance, FOG_OVER, smooth(0, 1, fog));
/** Where thick fog begins and ends on Low (`plain`), metres: it has neither the mist nor the banks of the others in it, and is to hide as much as those on the whole. */
const PLAIN = { near: 0, far: 245 };
/** Where the fog begins and where it hides everything, never beyond the last trees. */
export function fogEnds(out: { near: number; far: number }, l: Readonly<Light>, fog: number, drawDistance: number, plain: boolean): void {
  const over = fogOver(fog, drawDistance), much = plain ? smooth(0, 1, fog) : 0;
  out.far = Math.min(drawDistance, mix(over * l.fogFar, PLAIN.far, much));
  out.near = Math.min(mix(over * l.fogNear, PLAIN.near, much), 0.5 * out.far);
}

/** Write the light of `c` into `out` and return it. `town` 0..1: how much of a town it is here. */
export function lightOf(c: Readonly<Conditions>, out: Light, town = 0): Light {
  const e = (out.elevation = sunHeight(c.hour));
  const keys = c.hour < MIDDAY ? MORNING : EVENING;
  let i = 0;
  while (i < keys.length - 2 && e > keys[i + 1].at) i++;
  const a = keys[i], b = keys[i + 1], t = clamp01((e - a.at) / (b.at - a.at));

  // Direction. The change from sun to moon happens while neither shines (power 0 at -5 degrees).
  const height = Math.max(e, 0.5) * RAD, h = c.hour < SUNRISE ? SUNRISE : c.hour > SUNSET ? SUNSET : c.hour;
  const azimuth = (h < MIDDAY ? mix(-18, -110, (h - SUNRISE) / (MIDDAY - SUNRISE)) : mix(-344, -110, ((SUNSET - h) / (SUNSET - MIDDAY)) ** 1.35)) * RAD;
  out.dirX = out.fireX = Math.cos(height) * Math.sin(azimuth);
  out.dirY = out.fireY = Math.sin(height);
  out.dirZ = out.fireZ = Math.cos(height) * Math.cos(azimuth);
  if (e <= -5) {
    out.dirX = Math.cos(MOON.height * RAD) * Math.sin(MOON.azimuth * RAD);
    out.dirY = Math.sin(MOON.height * RAD);
    out.dirZ = Math.cos(MOON.height * RAD) * Math.cos(MOON.azimuth * RAD);
  }
  const moonlit = smooth(-5, -12, e);
  out.cloudX = mix(out.fireX, out.dirX, moonlit);
  out.cloudZ = mix(out.fireZ, out.dirZ, moonlit);

  mixInto(out.skyTop, a.top, b.top, t);
  mixInto(out.skyMid, a.mid, b.mid, t);
  mixInto(out.skyLow, a.low, b.low, t);
  mixInto(out.fire, a.fire, b.fire, t);
  mixInto(out.sun, a.sun, b.sun, t);
  mixInto(out.above, a.above, b.above, t);
  mixInto(out.below, a.below, b.below, t);

  // Clouds take the colour out of the sky and the sharpness out of the light; rain makes it cold and dark, a storm darker still (evening and night are dark as they are).
  const cover = smooth(0.3, 1, c.cloud), rain = smooth(0, 0.5, c.rain), dark = 1 - (0.28 * rain + 0.26 * c.storm) * (1 - 0.7 * smooth(12, -7, e));
  const grey = (0.4 * luma(out.skyLow) + 0.3 * luma(out.skyMid) + 0.3 * luma(out.skyTop)) * dark;
  // (Under dry clouds some of the evening is left in the sky.)
  const over = mix(cover * 0.86, 1, rain), under = luma(out.above), ground = luma(out.below), shine = luma(out.sun);
  for (let k = 0; k < 3; k++) {
    const tint = mix(GREY[k], COLD[k], rain);
    out.skyTop[k] = mix(out.skyTop[k], grey * 0.6 * tint, over);
    out.skyMid[k] = mix(out.skyMid[k], grey * 0.8 * tint, over);
    out.skyLow[k] = mix(out.skyLow[k], grey * 1.08 * tint, over);
    out.above[k] = mix(out.above[k], under * tint, cover * mix(0.7, 0.95, rain));
    out.below[k] = mix(out.below[k], ground * tint, cover * mix(0.4, 0.95, rain));
    // What breaks through at the horizon under the clouds.
    out.fire[k] *= (1 - 0.75 * cover) * (1 - 0.9 * rain) * (1 - 0.85 * c.fog);
    out.sun[k] = mix(out.sun[k], shine * tint, cover * rain);
  }
  out.colour = mix(a.colour, b.colour, t) * (1 - 0.06 * cover - (0.4 - 0.15 * smooth(0, -8, e)) * rain) * (1 - 0.16 * c.fog); // (by lamplight there is little of it as it is)
  const low = smooth(-6, 0, e) * (1 - smooth(8, 20, e));
  out.clouds = Math.max(c.cloud, 0.43 + 0.13 * low); // (a clear day has its white clouds as well; a low sun more of them, to light from below)
  out.sunPower = mix(a.power, b.power, t) * (1 - 0.94 * cover) * (1 - 0.75 * c.fog);
  // The sun is gone, and the moon not yet there, when the direction changes from one to the other.
  out.disc = (1 - smooth(0.35, 0.8, c.cloud)) * (1 - smooth(0.1, 0.6, c.fog)) * (e > -5 ? smooth(-4.9, -2.5, e) : smooth(-5.1, -7.5, e));
  // At night the clouds hold the light of the lamps and towns below them: a storm sky is dark blue-grey, not black.
  const night = smooth(-4, -10, e) * cover;
  for (let k = 0; k < 3; k++) { const glow = k === 0 ? 0.013 : k === 1 ? 0.024 : 0.045; out.skyTop[k] += glow * 0.35 * night; out.skyMid[k] += glow * 0.6 * night; out.skyLow[k] += glow * 1.35 * night; }
  out.ambient = mix(a.ambient, b.ambient, t) * (1 + 0.12 * cover) * dark;
  out.stars = smooth(-3, -12, e) * (1 - smooth(0.2, 0.7, c.cloud)) * (1 - c.fog);

  // Fog has the colour of the low sky, a little lighter by day.
  for (let k = 0; k < 3; k++) out.fog[k] = mix(out.skyLow[k], luma(out.skyLow) * (k === 2 ? 1.05 : 1), 0.6 * c.fog);
  const land = 0.42 * (1 - smooth(0, 0.55, c.fog));
  for (let k = 0; k < 3; k++) {
    const hill = LAND[k] * (out.fog[k] + 0.25 * out.sun[k] * Math.min(1, out.sunPower));
    out.haze[k] = mix(out.fog[k], hill * 0.8 + out.skyLow[k] * 0.2, land);
  }
  // Under a low sun mist lies in the hollows, more in the morning than in the evening. (Low has only the haze of it.)
  const dew = c.hour < MIDDAY ? low : 0;
  out.fogNear = mix(mix(0.35, 0.18, dew), 0.13, smooth(0, 0.9, c.fog));
  out.fogFar = mix(mix(1, 0.9, dew), 0.34, smooth(0, 1, c.fog));
  out.mist = 0.0004 + 0.0008 * low + 0.0011 * dew + 0.002 * c.fog + 0.0008 * c.rain;
  out.shade = 0.5 * out.disc * mix(0.4, 1, smooth(-1, 2, e));

  // The lamps come on with the sunset and are what one sees by when the blue is gone. Cars have their lights on before.
  out.lamps = smooth(2, -9, e);
  // The lamps along the road light the fog around them, those too far off to be worked out one by one as well.
  const lit = out.lamps * (0.035 * c.fog * c.fog + 0.006 * c.rain);
  mixInto(out.lamp, AMBER, WHITE, town);
  for (let k = 0; k < 3; k++) { out.fog[k] += lit * out.lamp[k]; out.haze[k] += lit * out.lamp[k]; }
  // (Much of it in fog. In rain little: the night stays cold and dark beside the lamps.)
  out.airLit = out.lamps * Math.min(1, 0.85 * c.fog * mix(0.3, 1, c.fog) + 0.15 * c.rain);
  out.carLights = Math.max(smooth(14, 6, e), smooth(0.15, 0.4, c.rain), smooth(0.4, 0.8, c.fog));
  out.beam = Math.max(1.25 * out.lamps, 0.12 + 0.18 * low * (1 - 0.6 * dew) + 0.12 * rain + 0.1 * c.storm);
  out.exposure = mix(a.exposure, b.exposure, t) * (1 + 0.06 * c.storm);
  out.bloom = mix(0.35 - 0.12 * low, 0.95, out.lamps) + 0.2 * c.fog;
  // Dark corners: with a low sun, in rain and at night.
  out.vignette = Math.max(0.16 + 0.24 * low, mix(0.16, 0.5, out.lamps), 0.42 * rain);

  // Lightning: the sky lights up for a moment, most of it low down (the bolt stands out against it), and shows the land.
  if (c.flash > 0) {
    for (let k = 0; k < 3; k++) {
      const f = c.flash * (k === 0 ? 0.75 : k === 1 ? 0.85 : 1);
      out.skyTop[k] += f * 0.12;
      out.skyMid[k] += f * 0.2;
      out.skyLow[k] += f * 0.42;
      out.fog[k] += f * 0.3;
      out.haze[k] += f * 0.17;
      // (Added to what the sky gives already, whose strength is `ambient`: the land lies there as by day, without its colours.)
      out.above[k] += (f * 1.9) / out.ambient;
      out.below[k] += (f * 0.5) / out.ambient;
    }
  }
  return out;
}
