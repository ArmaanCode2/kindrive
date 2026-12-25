// How well one sees the road in every light: the light of atmosphere.ts carried through the sums of the shaders (worldShading.ts,
// tone.ts) to the colour on the screen, for road, markings and a car ahead. No graphics card needed. The numbers are steps of
// brightness (CIE L*, 0 black to 100 white) or of colour (CIE Lab): 2 can just be told apart side by side, 10 at a glance.
import { slotColor } from '../../src/render/playerColors';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AMBER, lightOf, newLight, WHITE, type Light, type Rgb } from '../../src/render/atmosphere';
import '../../src/render/tone';
import { SLOT_COLORS } from '../../src/render/playerColors';
import { AT_NIGHT, LAMP, PARS } from '../../src/render/worldShading';
import { conditionsAt, newConditions, WEATHERS, type Conditions, type Weather } from '../../src/world/conditions';

type Lab = [number, number, number];
const each = (f: (k: number) => number): Rgb => [f(0), f(1), f(2)];
const lum = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const apart = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The tone curve of tone.ts, and from there to Lab. */
function shown(c: Rgb, l: Light): Lab {
  const film = (x: number) => Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)));
  const v = each((k) => c[k] * l.exposure * 0.72), peak = Math.max(...v, 1e-5), whole = film(peak);
  const o = each((k) => 0.5 * film(v[k]) + 0.5 * (v[k] / peak) * whole), grey = lum(o), most = Math.max(...o), strong = (most - Math.min(...o)) / Math.max(most, 0.001);
  const colour = 1.09 - (1 - l.colour) * (1 - smooth(0.45, 0.75, strong)), [r, g, b] = each((k) => Math.max(0, grey + (o[k] - grey) * colour));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const ASPHALT = 0.105, PAINT = 0.81;
/** What a car shows from behind: glass and tyres are dark on every one, its paint is dark, grey or white. */
const DARK = 0.03, PAINTS = [0.03, 0.2, 0.65];
/** Darkest place of a road in the light of its lamps: half way between two of them, in the lane before the outermost. */
const BETWEEN = { dz: 25, dx: 4.1 };
const lampPart = (dx: number, dz: number) => (9.8 / Math.sqrt(9.8 ** 2 + 0.3 * dx * dx + 0.4 * dz * dz)) ** 3;
const reach = (dx: number, d: number) => lampPart(dx, d) * Math.max(0, 1 - (d / LAMP.spacing) ** 4);
const lampAt = (dx: number, dz: number) => reach(dx, dz) + reach(dx, LAMP.spacing - dz);
/** The headlights' beam `d` metres ahead, on something that looks up (0) or back at them (1). */
const beam = (d: number, back: number) => (0.45 + 0.55 * (back + (1 - back) * (0.7 / d))) * smooth(1, 17, d) / (1 + d * d * 0.0008);
const LAMPLIGHT: Rgb = AMBER, HEADLIGHT: Rgb = [1, 0.94, 0.82];

/** Drawn how far, and whether mist lies on the land: High, and Low. */
const LEVELS = [{ far: 600, mist: true }, { far: 250, mist: false }] as const;
interface Seen { road: Lab; line: Lab; behind: Lab; car: (paint: number) => Lab; tail: Lab }
/** What stands `d` metres ahead, as it is on the screen. `lit`: the street lamps burn here; 0: between two that are off. */
function seen(l: Light, c: Readonly<Conditions>, d: number, { far, mist }: (typeof LEVELS)[number], lit = 1): Seen {
  const head = 5.5 * l.carLights * l.beam, lamp = lampAt(BETWEEN.dx, BETWEEN.dz) * LAMP.light * l.lamps * lit;
  const up = (back_: number) => each((k) => (l.above[k] * l.ambient + l.sun[k] * l.sunPower * l.dirY) / Math.PI + (LAMPLIGHT[k] * lamp + HEADLIGHT[k] * head * beam(d, 0)) * back_);
  const back = each((k) => (0.5 * (l.above[k] + l.below[k]) * l.ambient + l.sun[k] * l.sunPower * Math.max(-l.dirZ, 0)) / Math.PI + LAMPLIGHT[k] * lamp * 0.5 + HEADLIGHT[k] * head * beam(d, 1));
  const wet = 1 - c.wet * 0.55, flat = (1 - 1.4 / d) ** 4, mirror = Math.min(0.92, (0.03 + 0.97 * (1 - 1.4 / d) ** 5) * c.wet * (0.42 + AT_NIGHT.damp * Math.min(1, 1.6 * l.lamps) * (1 - c.wet) ** 3) * 1.25);
  // The air in between: fog by the distance, mist by its thickness.
  const thick = mist ? l.mist * Math.exp(-3 * 0.12) * d : 0, air = 1 - Math.exp(-thick) * (1 - smooth(far * l.fogNear, far * l.fogFar, d));
  const on = (v: Rgb): Lab => shown(each((k) => v[k] * (1 - air) + l.haze[k] * air), l);
  const ground = (albedo: number, lit_: Rgb) => on(each((k) => (albedo * wet * lit_[k] + (1 - c.wet) * flat * 0.12 * Math.min(l.skyLow[k], 0.9)) * (1 - mirror) + l.skyLow[k] * mirror));
  const car = (albedo: number) => on(each((k) => albedo * back[k] + 0.05 * l.skyLow[k]));
  const burns = 0.5 * Math.max(l.carLights, 0.22);
  return { road: ground(ASPHALT, up(0.72)), line: ground(PAINT, up(0.72 + AT_NIGHT.beads)), behind: shown(l.haze, l), car, tail: on([2.6 * burns, 0.05 * burns, 0.06 * burns]) };
}
/** How far the best seen part of the worst painted car stands out from the road below it and from the land behind it. */
const carApart = (s: Seen, tails: boolean) => Math.min(...PAINTS.map((paint) => Math.max(...[s.car(DARK), s.car(paint), ...(tails ? [s.tail] : [])].map((part) => Math.min(apart(part, s.road), apart(part, s.behind))))));

const at = (weather: Weather, hour: number): [Light, Conditions] => { const c = conditionsAt(1, { weather, time: 'day' }, 0, newConditions()); c.hour = hour; c.flash = 0; return [lightOf(c, newLight()), c]; };
/** The lowest value over the whole day on High and Low, between lamps that burn and between two that are off. */
function lowest(weather: Weather, f: (l: Light, c: Conditions, level: (typeof LEVELS)[number], lit: number) => number): number {
  let low = Infinity;
  for (const level of LEVELS) for (const lit of [1, 0]) for (let hour = 0; hour < 24; hour += 0.1) low = Math.min(low, f(...at(weather, hour), level, lit));
  return low;
}

describe('the sums of this test', () => {
  it('are those of the shaders', () => {
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toContain('( x * ( 2.51 * x + 0.03 ) ) / ( x * ( 2.43 * x + 0.59 ) + 0.14 )');
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toContain('toneMappingExposure * 0.72');
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toContain('much -= kdPale * smoothstep( 0.75, 0.45, ( peak - min( color.r, min( color.g, color.b ) ) ) / max( peak, 0.001 ) )');
    expect(PARS).toContain('drop * drop + dx * dx * 0.3 + dz * dz * 0.4');
    expect(PARS).toContain('return kdLampPart( drop, dx, d ) * max( 1.0 - q * q, 0.0 );');
    expect(PARS).toContain('smoothstep( 1.0, 17.0, d ) / ( 1.0 + d * d * 0.0008 )');
  });
});

describe('the paler colours of rain', () => {
  it('spare the eight colours of the players, and turn road, grass and sky pale', () => {
    // (What the tone curve makes paler, 0..1, from how strong a colour is on the screen.)
    const paler = (hex: number): number => { const c = [hex >> 16, (hex >> 8) & 255, hex & 255].map((v) => (v / 255) ** 2.2), top = Math.max(...c), x = Math.min(1, Math.max(0, ((top - Math.min(...c)) / top - 0.75) / (0.45 - 0.75))); return x * x * (3 - 2 * x); };
    for (let slot = 0; slot < 8; slot++) expect(paler(slotColor(slot)), slotColor(slot).toString(16)).toBeLessThan(0.35);
    for (const [name, hex] of [['wet road', 0x2b2e33], ['sky', 0x9aa4ad], ['wall', 0x8f9490]] as const) expect(paler(hex), name).toBe(1);
  });
});

describe('in every light, at every hour', () => {
  // At 180 km/h 25 m are half a second, 60 m a good second.
  // (Before the light had its moods the lowest values of the markings were 31, 33, 15, 11 and 20.)
  const LINES: Record<Weather, number> = { clear: 30, cloudy: 30, rain: 16, storm: 15, fog: 17 };
  it('the markings stand out from the road', () => {
    for (const w of WEATHERS) expect([w, lowest(w, (l, c, level, lit) => { const s = seen(l, c, 25, level, lit); return s.line[0] - s.road[0]; }) >= LINES[w]]).toEqual([w, true]);
  });

  it('a car ahead stands out from the road and from what lies behind it, its lights on', () => {
    for (const w of WEATHERS) for (const [d, least] of [[30, w === 'fog' ? 14 : 16], [60, w === 'fog' ? 9 : 14]] as const) {
      const low = lowest(w, (l, c, level, lit) => carApart(seen(l, c, d, level, lit), l.carLights > 0.3));
      expect([w, d, low >= least ? 'seen' : low]).toEqual([w, d, 'seen']);
    }
  });

  it('a wreck without lights is seen from far enough away in the dark, between the lamps and without any', () => {
    // (75 m: from 180 km/h a second and a half to steer round it.)
    for (const w of ['clear', 'cloudy', 'rain', 'storm'] as const) for (const level of LEVELS) for (const lit of [1, 0]) for (const hour of [19.7, 20.3, 21, 23, 2, 5]) {
      const [l, c] = at(w, hour), s = seen(l, c, 75, level, lit), low = Math.min(...PAINTS.map((p) => Math.max(...[s.car(DARK), s.car(p)].map((part) => Math.max(apart(part, s.road), apart(part, s.behind))))));
      expect([w, hour, lit, low >= 5 ? 'seen' : low]).toEqual([w, hour, lit, 'seen']);
    }
  });
});

describe('the moods', () => {
  const chroma = (c: Rgb, l: Light) => { const [, a, b] = shown(c, l); return Math.hypot(a, b); };
  it('sunset: purple overhead, fire at the horizon, the road darker than by day, the lights of the cars on', () => {
    const [l] = at('clear', 18.9), [day] = at('clear', 13);
    expect(l.skyMid[0]).toBeGreaterThan(l.skyMid[1] * 1.5); expect(l.skyMid[2]).toBeGreaterThan(l.skyMid[1] * 1.5);
    expect(l.skyLow[0] + l.fire[0]).toBeGreaterThan(3 * (l.skyLow[2] + l.fire[2]));
    expect(l.ambient * lum(l.above)).toBeLessThan(0.55 * day.ambient * lum(day.above));
    expect(l.carLights).toBeGreaterThan(0.9); expect(l.disc).toBeGreaterThan(0.9);
  });
  it('the blue quarter of an hour after it: blue all over, the lamps on but not yet all there is', () => {
    const [l] = at('clear', 20.3);
    for (const sky of [l.skyTop, l.skyMid, l.skyLow]) expect(sky[2]).toBeGreaterThan(1.5 * sky[1]);
    expect(l.lamps).toBeGreaterThan(0.5); expect(l.lamps).toBeLessThan(0.98);
  });
  it('dusk and dawn have more colour than there is, noon and night just what there is; and what is drawn is the curve these tests work with', () => {
    for (const [hour, more] of [[19.1, 1.1], [18.6, 1.04], [6.2, 1.04], [13, 1], [23, 1]] as const) { const c = at('clear', hour)[0].colour; if (more === 1) expect(c).toBe(1); else { expect(c).toBeGreaterThan(more); expect(c).toBeLessThan(1.2); } }
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toMatch(/float much = 1\.09;\s*if \( kdPale != 0\.0 \) \{[^}]*much -= kdPale \* smoothstep\( 0\.75, 0\.45, \( peak - min\( color\.r, min\( color\.g, color\.b \) \) \) \/ max\( peak, 0\.001 \) \);/);
    // Grey asphalt and a pale sky change with it, a player's car does not: it is known by its colour.
    const l = at('clear', 19.1)[0], plain = { ...l, colour: 1 }, moved = (c: Rgb): number => apart(shown(c, l), shown(c, plain));
    expect(moved([0.3, 0.2, 0.26])).toBeGreaterThan(1); expect(moved([0.6, 0.05, 0.03])).toBeLessThan(0.01);
  });
  it('rain: colder and darker than clouds alone, with less colour; a storm darker still', () => {
    for (const hour of [7, 13, 18.9]) {
      const [cloudy] = at('cloudy', hour), [rain] = at('rain', hour), [storm] = at('storm', hour);
      expect(rain.above[2] / rain.above[0]).toBeGreaterThan(1.35);
      const bright = (l: Light) => l.exposure * l.ambient * lum(l.above);
      expect(bright(rain)).toBeLessThan(0.85 * bright(cloudy)); expect(bright(storm)).toBeLessThan(0.85 * bright(rain));
      expect(rain.colour).toBeLessThan(0.75);
    }
  });
  it('night: a deep blue sky, and the street lamps give a fifth less light than before the moods, all over the road', () => {
    const [l] = at('clear', 23);
    expect(l.skyLow[2]).toBeGreaterThan(3 * l.skyLow[0]); expect(chroma(l.skyMid, l)).toBeGreaterThan(12);
    // (Then: 2.3 of the colour 1, 0.7, 0.4, each lamp as far as it went, and an exposure of 1.5.)
    let now = 0, then = 0;
    for (let x = 1.2; x < 11.3; x += 0.5) for (let z = 0; z <= 25; z += 0.5) {
      const dx = Math.max(x - LAMP.arm, 0), a = l.exposure * LAMP.light * lum(AMBER) * lampAt(dx, z), b = 1.5 * 2.3 * lum([1, 0.7, 0.4]) * (lampPart(dx, z) + lampPart(dx, LAMP.spacing - z));
      now += a; then += b;
      expect(a / b).toBeGreaterThan(0.76); expect(a / b).toBeLessThan(0.83);
    }
    expect(now / then).toBeCloseTo(0.8, 2);
    // And on a car that drives from one lamp to the next: its rear, its roof, its bonnet. (kdLampOn; then 0.3 + 0.7 of how much a surface looks up.)
    expect(PARS).toContain('max( up + turn * ( n.x * side - n.z * past ) * inversesqrt( out_ + past * past ), 0.05 )');
    for (const [y, z] of [[0, -1], [1, 0], [0.94, 0.34]]) {
      let after = 0, before = 0;
      for (const x of [2.9, 6.2, 9.6]) for (let at_ = 0.25; at_ < LAMP.spacing; at_ += 0.5) {
        const past = at_ - LAMP.spacing / 2, near = Math.abs(past), next = (past > 0 ? 1 : -1) * (LAMP.spacing - near), dx = x - LAMP.arm, out_ = 9.8 ** 2 + dx * dx;
        const even = 0.3 - 0.14 * AT_NIGHT.sweep, up = even + (1 - even) * y, turn = 0.84 * AT_NIGHT.sweep;
        after += l.exposure * LAMP.light * lum(AMBER) * (reach(dx, near) * Math.max(up - (turn * z * past) / Math.sqrt(out_ + past * past), 0.05) + reach(dx, LAMP.spacing - near) * Math.max(up + (turn * z * next) / Math.sqrt(out_ + next * next), 0.05));
        before += 1.5 * 2.3 * lum([1, 0.7, 0.4]) * (lampPart(dx, near) + lampPart(dx, LAMP.spacing - near)) * (0.3 + 0.7 * y);
      }
      expect(after / before).toBeGreaterThan(0.77); expect(after / before).toBeLessThan(0.83);
    }
  });
  it('street lamps: amber and white are as bright, and under both the lines and the eight colours of the players stay apart', () => {
    expect(lum(AMBER) / lum(WHITE)).toBeCloseTo(1, 1); expect(AMBER[0]).toBeGreaterThan(3.5 * AMBER[2]);
    const c = conditionsAt(1, { weather: 'clear', time: 'night' }, 0, newConditions()), srgb = (h: number): Rgb => each((k) => { const v = ((h >> (16 - 8 * k)) & 255) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    for (const town of [0, 1]) {
      // Below a lamp, half way to the next one, and between two that are off, where our own headlights and the sky are left.
      const l = lightOf(c, newLight(), town);
      for (const lamp of [1.1, lampAt(4.1, 25), 0]) {
        const under = (albedo: Rgb) => shown(each((k) => albedo[k] * ((l.above[k] * l.ambient) / Math.PI + (l.lamp[k] * LAMP.light * lamp + HEADLIGHT[k] * 0.7) * 0.5)), l);
        const paints = SLOT_COLORS.map((h) => under(srgb(h))), white = under(srgb(0xe9e9e2)), yellow = under(srgb(0xe6d36a));
        const pairs = paints.flatMap((p, i) => paints.slice(i + 1).map((q) => apart(p, q)));
        if (process.env.SHOW) console.log(town, lamp.toFixed(2), 'lines', apart(white, yellow).toFixed(0), 'closest players', Math.min(...pairs).toFixed(0), paints.map((p) => p.map(Math.round).join('/')).join(' '));
        expect(apart(white, yellow)).toBeGreaterThan(12); expect(Math.min(...pairs)).toBeGreaterThan(12);
      }
    }
  });
  it('lightning shows the land at night nearly as by day', () => {
    const c = conditionsAt(1, { weather: 'storm', time: 'night' }, 0, newConditions());
    const bright = (flash: number) => { c.flash = flash; const l = lightOf(c, newLight()); return l.exposure * l.ambient * lum(l.above); };
    const [day] = at('storm', 13);
    expect(bright(1)).toBeGreaterThan(15 * bright(0)); expect(bright(1)).toBeGreaterThan(day.exposure * day.ambient * lum(day.above));
  });
  it('morning: mist, and the sun low in it', () => {
    const [l] = at('clear', 7), [noon] = at('clear', 13);
    expect(l.mist).toBeGreaterThan(4 * noon.mist); expect(l.disc).toBeGreaterThan(0.9); expect(l.elevation).toBeLessThan(10); expect(l.elevation).toBeGreaterThan(6);
  });
});
