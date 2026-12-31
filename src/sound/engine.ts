// The engines, and the cracks in their exhausts, worked out from what happens in them (P8, made anew after the owner's first
// listening): gas is let out by one cylinder after the other, its wave gets steeper on its way (that is the edge in a loud
// exhaust, and why it opens up with load), goes to and fro in the pipes, and tears the air where it comes out. Runs in the
// worker only. How the tracks lie on their tape: tape.ts.
import { specOf, type CarId } from '../vehicle/cars';
import { add, dice, filter, level, loudness, noise, peak } from './synth';
import { bandRpm, INLET_TURNS, RATE, TURN, TURNS, type Sound } from './tape';

const TAU = 2 * Math.PI;

/** What makes an engine sound like itself. */
interface Voice {
  /** When each cylinder fires, as shares of two turns, and into which pipe it blows. */
  fire: readonly number[]; into: readonly number[];
  /** How much later the gas of each pipe comes out, s (one is longer than the other), and how strong it is. */
  late: readonly number[]; share: readonly number[];
  /** How alike the cylinders are, 0 to 1. */
  even: number;
  /** Lengths of the exhaust, m, there and back: from the valve to where the pipes meet, and from there to the open end. */
  header: number; tail: number;
  /** What its box and body ring at: [Hz, sharpness, dB]. */
  body: readonly (readonly [number, number, number])[];
  /** Length of a push at 6000 revs, s; how much sooner its top arrives than its foot at full gas, s (a wave this steep has an edge). */
  push: number; steep: number;
  /** Torn air in it, and how much of its lowest notes gets out. */
  rough: number; deep: number;
  /** Upper end of the tone, Hz: full gas at idle and at the red line, and with the throttle shut; and where it rasps at the red line, [Hz, dB]. */
  low: number; bright: number; dark: number; rasp: readonly [number, number];
  /** The hard knock of a diesel. */
  knock: number;
  /** Loudness beside the others. */
  loud: number;
  /** The inlet: what it hums at [Hz, sharpness, dB], and how much of it is rushing air. */
  inlet: readonly (readonly [number, number, number])[]; breath: number;
}
const FOUR = [0, 0.25, 0.5, 0.75], ONE = [0, 0, 0, 0];
const VOICES: Readonly<Record<CarId, Voice>> = {
  // Four small cylinders in a row and one thin pipe: a buzz with a raspy edge.
  swift: {
    fire: FOUR, into: ONE, late: [0], share: [1], even: 0.8, header: 0.9, tail: 2.6, body: [[165, 1.1, 3], [430, 1.3, 4], [1150, 1.1, 5]],
    push: 0.0005, steep: 0.0005, rough: 0.34, deep: 0.26, low: 1500, bright: 6500, dark: 1500, rasp: [2300, 9], knock: 0, loud: 1, inlet: [[230, 2, 9], [640, 2, 7]], breath: 0.4,
  },
  // Four big slow ones that burn diesel, a turbo in the way of the gas: low and soft at the pipe, hard at the block.
  fortuner: {
    fire: FOUR, into: ONE, late: [0], share: [1], even: 0.7, header: 1.1, tail: 3.6, body: [[92, 1.1, 5], [250, 1.2, 5], [680, 1, 5]],
    push: 0.0008, steep: 0.0004, rough: 0.36, deep: 0.5, low: 1000, bright: 4200, dark: 900, rasp: [1500, 8], knock: 0.45, loud: 0.84, inlet: [[140, 1.6, 8], [390, 1.6, 5]], breath: 0.6,
  },
  // Four lying flat. Two fire one after the other into the short pipe, then two into the long one: an uneven, throaty burble.
  brz: {
    fire: FOUR, into: [0, 0, 1, 1], late: [0, 0.0019], share: [1, 0.8], even: 0.66, header: 1.2, tail: 2.9, body: [[140, 1.2, 3], [350, 1.3, 5], [980, 1.1, 6]],
    push: 0.00046, steep: 0.0007, rough: 0.28, deep: 0.27, low: 1900, bright: 8500, dark: 1700, rasp: [2000, 13], knock: 0, loud: 1, inlet: [[240, 2, 6], [620, 2, 9]], breath: 0.4,
  },
  // Six lying flat, three into each of two short open pipes: high, hard and rough, a racing car.
  porsche: {
    fire: [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6], into: [0, 1, 0, 1, 0, 1], late: [0, 0.00045], share: [1, 0.82], even: 0.74, header: 0.8, tail: 1.5, body: [[230, 1.1, 2], [580, 1.3, 5], [1450, 1.1, 6]],
    push: 0.00038, steep: 0.0008, rough: 0.27, deep: 0.24, low: 3200, bright: 9800, dark: 2400, rasp: [2700, 11], knock: 0, loud: 0.95, inlet: [[380, 2.2, 7], [980, 2, 10]], breath: 0.5,
  },
  // Eight big ones in a V. Each side blows into a pipe of its own, and never quite in turn (left, right, right, left, right, left, left,
  // right): that is the deep beat of it. Two turbos take the edge off the top.
  m8: {
    fire: [0, 1 / 8, 2 / 8, 3 / 8, 4 / 8, 5 / 8, 6 / 8, 7 / 8], into: [0, 1, 1, 0, 1, 0, 0, 1], late: [0, 0.0008], share: [1, 0.72], even: 0.7, header: 0.9, tail: 2.5, body: [[105, 1.1, 5], [280, 1.2, 5], [820, 1.1, 5]],
    push: 0.00044, steep: 0.0006, rough: 0.28, deep: 0.42, low: 1500, bright: 7200, dark: 1300, rasp: [1700, 11], knock: 0, loud: 1, inlet: [[190, 1.8, 7], [520, 1.9, 7]], breath: 0.5,
  },
  // A diesel, too, but a newer and lighter one than the Fortuner's: smaller cylinders, a thinner pipe, less knocking.
  scorpio: {
    fire: FOUR, into: ONE, late: [0], share: [1], even: 0.75, header: 1, tail: 3.1, body: [[108, 1.1, 5], [295, 1.2, 5], [800, 1, 5]],
    push: 0.00072, steep: 0.00045, rough: 0.31, deep: 0.45, low: 1080, bright: 4800, dark: 980, rasp: [1650, 8], knock: 0.36, loud: 0.84, inlet: [[160, 1.6, 8], [450, 1.6, 5]], breath: 0.6,
  },
  // Three tiny cylinders and a pipe as thin as a finger: a dry, uneven buzz that has to work for every bit of speed.
  alto: {
    fire: [0, 1 / 3, 2 / 3], into: [0, 0, 0], late: [0], share: [1], even: 0.62, header: 0.7, tail: 2.2, body: [[195, 1.2, 4], [505, 1.4, 5], [1320, 1.1, 5]],
    push: 0.00056, steep: 0.00042, rough: 0.3, deep: 0.2, low: 1450, bright: 6000, dark: 1400, rasp: [2500, 8], knock: 0, loud: 0.96, inlet: [[270, 2, 9], [760, 2, 8]], breath: 0.45,
  },
  // Six big lazy ones in a V over a long, wide pipe: a deep, soft throb that never hurries, and grumbles when it has to climb.
  wrangler: {
    fire: [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6], into: [0, 1, 0, 1, 0, 1], late: [0, 0.0016], share: [1, 0.74], even: 0.6, header: 1.25, tail: 3.7, body: [[82, 1.1, 6], [215, 1.2, 6], [610, 1.1, 5]],
    push: 0.00074, steep: 0.00046, rough: 0.34, deep: 0.5, low: 1150, bright: 5000, dark: 1050, rasp: [1350, 9], knock: 0, loud: 0.92, inlet: [[150, 1.7, 9], [410, 1.7, 6]], breath: 0.55,
  },
  // Two little cylinders right behind the back seat, one push for every turn of the crank, into a pipe as short as an arm: it putters at idle, one can
  // count the beats, and at the top the beats run together and it sings like a big moped.
  nano: {
    fire: [0, 0.5], into: [0, 0], late: [0], share: [1], even: 0.6, header: 0.5, tail: 1.35, body: [[210, 1.4, 5], [620, 1.6, 7], [1750, 1.2, 6]],
    push: 0.00062, steep: 0.0006, rough: 0.24, deep: 0.3, low: 1700, bright: 7600, dark: 1500, rasp: [2200, 11], knock: 0, loud: 0.98, inlet: [[320, 2.2, 8], [900, 2, 9]], breath: 0.42,
  },
  // Twelve in a V, six into each of two pipes of the same length: they fire so close together that it is one clear voice, high and clean, which sings on its way up.
  ferrari: {
    fire: [0, 1 / 12, 2 / 12, 3 / 12, 4 / 12, 5 / 12, 6 / 12, 7 / 12, 8 / 12, 9 / 12, 10 / 12, 11 / 12], into: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1], late: [0, 0.00018], share: [1, 0.88], even: 0.88, header: 0.7, tail: 1.6, body: [[230, 1.1, 5], [640, 1.3, 5], [1320, 1.2, 5], [2500, 1.5, 4]],
    push: 0.00028, steep: 0.00055, rough: 0.13, deep: 0.36, low: 2700, bright: 8800, dark: 2200, rasp: [2300, 9], knock: 0, loud: 0.97, inlet: [[440, 2.2, 6], [1120, 2, 9], [2300, 2, 6]], breath: 0.36,
  },
  // Six in a row with two turbos, three into each of two titanium pipes: smooth and metallic, with a hard, tearing edge from the middle up.
  m4: {
    fire: [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6], into: [0, 1, 0, 1, 0, 1], late: [0, 0.0003], share: [1, 0.9], even: 0.84, header: 0.85, tail: 2.2, body: [[150, 1.1, 4], [410, 1.3, 5], [1080, 1.2, 6]],
    push: 0.0004, steep: 0.00075, rough: 0.24, deep: 0.3, low: 2100, bright: 8600, dark: 1700, rasp: [2100, 13], knock: 0, loud: 1, inlet: [[250, 2, 7], [690, 2, 8]], breath: 0.5,
  },
  // Eight big ones in a V without a turbo, each side straight out through a short pipe before the rear wheel: a deep, uneven thunder, the roughest of all.
  amg: {
    fire: [0, 1 / 8, 2 / 8, 3 / 8, 4 / 8, 5 / 8, 6 / 8, 7 / 8], into: [0, 1, 1, 0, 1, 0, 0, 1], late: [0, 0.0011], share: [1, 0.66], even: 0.6, header: 0.95, tail: 1.5, body: [[112, 1.1, 6], [320, 1.2, 5], [900, 1.1, 6]],
    push: 0.00046, steep: 0.0008, rough: 0.33, deep: 0.46, low: 1900, bright: 9000, dark: 1600, rasp: [1900, 13], knock: 0, loud: 1, inlet: [[210, 1.8, 7], [560, 1.9, 8]], breath: 0.5,
  },
};

/** One push of gas, in lengths of it, 200 steps each: it shoots out when the valve opens; the piston pushes out the rest. */
const PUSH = Float32Array.from({ length: 2000 }, (_, i) => { const t = i / 200; return (1 - Math.exp(-t * 2.2)) * Math.exp(-t * 0.8) * 1.75 + 0.16 * Math.exp(-(((t - 4.5) / 1.8) ** 2)); });
/** The blow of a diesel's firing on its block: what the metal rings at, Hz, for how long, s, and how strong. */
const BLOW = [[820, 0.0035, 0.8], [1430, 0.0024, 1], [2150, 0.0017, 0.8], [3300, 0.001, 0.6]] as const;

/**
 * As loud as the ear takes it, not as the meter does: the middle and high notes count as much as all of it. Else the track on
 * which a note meets a hum of the pipe would be a quiet one, and the engine would pump on its way up.
 */
function even(x: Float32Array, target: number, rate: number): Float32Array {
  const ear = loudness(filter(x.slice(), 'high', 700, 0.5, 0, true, rate)), all = loudness(x);
  return level([x], Math.min(1.35, Math.max(0.7, Math.sqrt((0.55 * all) / (ear || 1)))) * target)[0];
}

/** Sound in hot gas is faster than in air, m/s. */
const HOT = 420;
/** A pipe `metres` long, there and back: the wave comes back from its open end upside down, `back` as strong, and duller (`dull`: up to there, Hz). */
function pipe(x: Float32Array, metres: number, back: number, dull: number, rate: number, round = true): Float32Array {
  const d = Math.max(1, Math.round((metres / HOT) * rate)), line = new Float32Array(d), k = 1 - Math.exp((-TAU * dull) / rate);
  let at = 0, soft = 0;
  for (let pass = round ? 0 : 1; pass < 2; pass++) for (let i = 0; i < x.length; i++) {
    soft += (line[at] - soft) * k;
    const y = x[i] - back * soft;
    line[at] = y; at = at + 1 === d ? 0 : at + 1;
    if (pass) x[i] = y;
  }
  return x;
}

/**
 * Where the pressure is high the wave runs faster, so its top catches up with its foot: up to `most` samples sooner. What was
 * overtaken is gone, the front stands upright.
 */
function steepen(x: Float32Array, most: number, round = true): Float32Array {
  const n = x.length, out = new Float32Array(n), before = Math.ceil(most * 2) + 2;
  let from = Number.NEGATIVE_INFINITY, was = 0;
  for (let i = round ? -before : 0; i < n; i++) {
    const v = x[i < 0 ? i + n : i], to = i - most * v;
    if (to > from && from > -1e9) for (let j = Math.ceil(from); j <= to; j++) { if (round || j >= 0) out[((j % n) + n) % n] = was + ((v - was) * (j - from)) / (to - from); }
    from = to; was = v;
  }
  return out;
}

/** Out of an open end: high tones get out, low ones mostly stay in; `deep`: how much of them comes out all the same. */
function leave(x: Float32Array, deep: number, rate: number, round = true): Float32Array {
  const k = 1 - Math.exp((-TAU * 900) / rate); let low = 0;
  for (let pass = round ? 0 : 1; pass < 2; pass++) for (let i = 0; i < x.length; i++) { low += (x[i] - low) * k; if (pass) x[i] -= (1 - deep) * low; }
  return x;
}

/** The exhaust of an engine, and the block it is bolted to, on the track of one band of revs, with the throttle open (`gas`) or shut. */
export function exhaustTrack(id: CarId, band: number, gas: boolean): Float32Array {
  const v = VOICES[id], rpm = bandRpm(id, band), rate = (TURN * rpm) / 120, n = TURN * TURNS, high = band === 0 ? 0 : Math.min(1, rpm / specOf(id).engine.redline), cylinders = v.fire.length;
  // The cylinders differ in the same way on every track, or the engine would become another one on its way up.
  const same = dice(cylinders * 131 + id.length), own = v.fire.map(() => 1 + (1 - v.even) * (same() * 1.2 - 0.6)), off = v.fire.map(() => (1 - v.even) * 0.016 * (same() - 0.5));
  const random = dice(1009 + band * 17 + (gas ? 7 : 0) + cylinders);
  const x = new Float32Array(n), block = new Float32Array(n), white = noise(n, random);
  // Engines never fire twice alike: least of all when they turn slowly, or are pushed by the car (then some do not fire at all).
  const slow = 1 - Math.min(1, rpm / 3000), unsteady = gas ? 0.09 + 0.1 * slow : 0.26 + 0.14 * slow;
  const push = v.push * (6000 / rpm) ** 0.5 * (gas ? 1 : 1.5) * rate, long = Math.min(TURN * 0.8, push * 8.9);
  for (let p = 0; p < v.late.length; p++) {
    const flow = new Float32Array(n);
    for (let c = 0; c < TURNS; c++) for (let k = 0; k < cylinders; k++) {
      const strong = own[k] * v.share[p] * (1 + unsteady * (random() + random() + random() - 1.5)) * (!gas && random() < 0.14 ? 0.3 : 1), at = (c + v.fire[k] + off[k] + (random() - 0.5) * (gas ? 0.002 : 0.004)) * TURN + v.late[p] * rate, first = Math.ceil(at);
      if (v.into[k] !== p) continue;
      for (let i = 0; i < long; i++) { const t = ((first + i - at) / push) * 200, j = Math.floor(t); flow[(first + i) % n] += strong * (PUSH[j] + (PUSH[j + 1] - PUSH[j]) * (t - j)); }
    }
    const front = steepen(flow, v.steep * (gas ? 0.35 + 0.65 * high : 0.12) * rate), torn = new Float32Array(n);
    for (let i = 0; i < n; i++) torn[i] = white[(i + p * 7919) % n] * Math.max(0, front[i]) ** 1.5;
    filter(torn, 'band', gas ? 1500 + 1700 * high : 900, 0.45, 0, true, rate);
    add(front, torn, (v.rough * (gas ? 0.35 + 0.65 * high : 0.6) * loudness(front)) / (loudness(torn) || 1));
    // (The two pipes are never quite equally long: their notes lie beside each other.)
    pipe(front, v.header * (1 + 0.13 * p), gas ? 0.42 : 0.5, gas ? 3800 : 1500, rate); add(x, front, 1);
  }
  pipe(x, v.tail, gas ? 0.4 : 0.5, gas ? 2200 : 900, rate); leave(x, v.deep * (gas ? 1 : 1.2), rate);
  for (const [f, q, db] of v.body) filter(x, 'peak', f, q, gas ? db : db * 0.7, true, rate);
  if (gas) filter(x, 'peak', v.rasp[0], 0.7, v.rasp[1] * high * high, true, rate);
  if (gas) { const drive = 0.48 / (loudness(x) || 1); for (let i = 0; i < n; i++) x[i] = Math.tanh(x[i] * drive + 0.12) - Math.tanh(0.12); } // a loud pipe is not a clean one
  const top = gas ? v.low * (v.bright / v.low) ** (high ** 1.3) : v.dark * (0.75 + 0.55 * high);
  filter(x, 'low', top, 0.6, 0, true, rate);
  // Valves and chains: a fine ticking, more of it the faster it turns. In a diesel each firing is a blow on the block, hardest when it turns slowly.
  const every = TURN / (cylinders * 2), tick = Float32Array.from({ length: Math.ceil(rate * 0.0015) }, (_, i) => Math.exp(-i / (rate * 0.0003)));
  for (let i = 0; i < TURNS * cylinders * 2; i++) { const at = Math.round((i + 0.3 * random()) * every), k = 0.6 + 0.4 * random(); for (let j = 0; j < tick.length; j++) block[(at + j) % n] += white[(at + j + 977) % n] * tick[j] * k; }
  filter(block, 'band', 3600, 0.6, 0, true, rate); add(x, block, (loudness(x) / (loudness(block) || 1)) * (gas ? 0.03 : 0.055));
  if (v.knock > 0) {
    const blow = new Float32Array(n), one = Float32Array.from({ length: Math.ceil(rate * 0.014) }, (_, j) => BLOW.reduce((sum, [f, long, k]) => sum + (f < 0.45 * rate ? k : 0) * Math.sin((TAU * f * j) / rate + f) * Math.exp(-j / (long * rate)), 0));
    for (let c = 0; c < TURNS; c++) for (let k = 0; k < cylinders; k++) {
      const at = Math.round((c + v.fire[k] + 0.3 + (random() - 0.5) * 0.006) * TURN), hard = own[k] * (0.45 + 0.9 * random());
      for (let j = 0; j < one.length; j++) blow[(at + j) % n] += hard * one[j];
    }
    add(x, blow, (loudness(x) / (loudness(blow) || 1)) * v.knock * (gas ? 1 - 0.62 * high : 0.75 - 0.5 * high));
  }
  filter(x, 'high', 34, 0.7, 0, true, rate);
  return even(x, (gas ? 0.2 : 0.145) * v.loud, rate);
}

/** The inlet with the throttle open: every cylinder draws a gulp of air through its pipe, which hums, and rushes past the flap. */
export function inletTrack(id: CarId, band: number): Float32Array {
  const v = VOICES[id], rpm = bandRpm(id, band), rate = (TURN * rpm) / 120, high = Math.min(1, rpm / specOf(id).engine.redline), n = TURN * INLET_TURNS, cylinders = v.fire.length, random = dice(4001 + band * 23 + cylinders), x = new Float32Array(n), air = noise(n, random);
  for (let c = 0; c < INLET_TURNS; c++) for (let k = 0; k < cylinders; k++) {
    // The valve opens slowly and falls shut: the air that is on its way runs into it.
    const at = Math.round((c + v.fire[k] + 0.55 + (random() - 0.5) * 0.002) * TURN), long = TURN * 0.29, strong = 1 + 0.16 * (random() + random() - 1) + (1 - v.even) * 0.5 * Math.sin(k * 2.4);
    for (let i = 0; i < long; i++) { const t = i / long; x[(at + i) % n] += strong * 2.6 * t * (1 - t ** 9) * (t < 0.12 ? (t / 0.12) ** 2 : 1) * (1 - 0.45 * t); }
  }
  for (let i = 0; i < n; i++) air[i] *= 0.1 + x[i];
  filter(air, 'band', 1300 + 0.12 * rpm, 0.5, 0, true, rate);
  // (Out of an open mouth, and through the box of the filter: hardly a low note gets that far.)
  const drawn = filter(leave(leave(x, 0.12, rate), 0.25, rate), 'high', 110, 0.7, 0, true, rate); add(drawn, air, (v.breath * loudness(drawn)) / (loudness(air) || 1));
  // (The gulps ring in the pipes: what they hum at stays where it is while the revs climb through it.)
  for (const [f, q, db] of v.inlet) filter(drawn, 'peak', f, q, db, true, rate);
  filter(drawn, 'peak', 1700, 0.7, 13 * high * high, true, rate); filter(drawn, 'low', 2000 + 0.5 * rpm, 0.6, 0, true, rate);
  return even(drawn, 0.18 * v.loud, rate);
}

// ---------------------------------------------------------------- cracks

/**
 * What the exhaust of a car makes of unburnt gas: `size`: seconds of the pressure wave; `hard`: torn air in it, up to `top` Hz;
 * `thump`: how much of a low blow is under it.
 */
const BANGS: Readonly<Record<CarId, { size: number; hard: number; top: number; thump: number }>> = {
  swift: { size: 0.00045, hard: 0.5, top: 7000, thump: 0.25 }, fortuner: { size: 0.0011, hard: 0.35, top: 3200, thump: 0.5 },
  brz: { size: 0.0006, hard: 0.6, top: 8500, thump: 0.45 }, porsche: { size: 0.0005, hard: 0.95, top: 12000, thump: 0.55 },
  m8: { size: 0.0008, hard: 0.62, top: 7500, thump: 0.7 }, scorpio: { size: 0.001, hard: 0.37, top: 3500, thump: 0.46 },
  alto: { size: 0.0004, hard: 0.45, top: 8500, thump: 0.25 },
  wrangler: { size: 0.0009, hard: 0.42, top: 4600, thump: 0.62 },
  nano: { size: 0.00038, hard: 0.55, top: 7800, thump: 0.2 },
  ferrari: { size: 0.00048, hard: 0.72, top: 10000, thump: 0.4 },
  m4: { size: 0.00062, hard: 0.7, top: 9000, thump: 0.5 },
  amg: { size: 0.00085, hard: 0.85, top: 9500, thump: 0.8 },
};
/** How many bangs each of the seven has, and which of them are big. */
const ROW = [1, 1, 2, 1, 3, 2, 4], BIG = [1, 0.75, 0.85, 1.25, 0.7, 1.1, 0.6];

/**
 * Unburnt gas goes off in the exhaust: a wall of pressure. No note in it: it is there at once, is over in a millisecond, and
 * leaves a short hollow; then the pipes throw it back a few times, and the road and the barriers once more, far quieter.
 * (The first cracks were small tones that died away and changed their pitch. That is how bubbles sound.)
 */
export function crack(id: CarId, which: number): Sound {
  const v = VOICES[id], b = BANGS[id], random = dice(701 + which * 37 + id.length * 5 + v.fire.length), n = Math.round(0.34 * RATE), x = new Float32Array(n), torn = new Float32Array(n), low = new Float32Array(n);
  for (let k = 0, at = 8; k < ROW[which]; k++) {
    const big = BIG[which] * (k === 0 ? 1 : 0.45 + 0.5 * random()), size = b.size * (0.7 + 0.5 * big) * (0.85 + 0.3 * random()) * RATE, fall = (0.0022 + 0.0035 * random()) * RATE, blow = (0.0045 + 0.003 * random()) * big * RATE;
    for (let i = 0; i < size * 6; i++) x[at + i] += big * (1 - i / size) * Math.exp((-1.1 * i) / size);
    for (let i = 0; i < fall * 6; i++) torn[at + i] += big * (random() * 2 - 1) * (Math.exp(-i / fall) + 0.17 * Math.exp(-i / (fall * 5)));
    for (let i = 0; i < blow * 5; i++) low[at + i] += big * (1 - i / blow) * Math.exp((-1.3 * i) / blow) * Math.min(1, i / 20);
    at += Math.round((0.013 + 0.034 * random()) * RATE);
  }
  // (Two pipes that do not fit each other, or their echoes would make a note.)
  const tail = v.tail * (0.32 + 0.1 * random()); filter(torn, 'high', 600, 0.6, 0, false); filter(torn, 'low', b.top * 0.35, 0.5, 0, false); add(x, torn, b.hard);
  pipe(x, tail, 0.34, 5200, RATE, false); pipe(x, tail * 1.73, 0.24, 2600, RATE, false); leave(x, 0.55, RATE, false);
  const far = x.slice(); add(x, low, b.thump);
  for (let k = 0; k < 12; k++) { const at = Math.round((0.006 + 0.009 * k + 0.01 * random()) * RATE), s = 0.24 * Math.exp(-k * 0.26) * (random() < 0.5 ? -1 : 1); let soft = 0; for (let i = at; i < n; i++) { soft += (far[i - at] - soft) * 0.4; x[i] += s * soft; } }
  filter(x, 'low', b.top, 0.6, 0, false); filter(x, 'high', 42, 0.6, 0, false);
  for (let i = 0; i < n; i++) x[i] = Math.tanh(1.3 * x[i]) * Math.min(1, (n - i) / (0.05 * RATE));
  return { channels: peak([x], 0.9), loop: false };
}
