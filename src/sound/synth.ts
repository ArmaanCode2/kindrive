// Every sound of the game (P8), worked out in code: nothing to download, no licence. Pure numbers in, samples out, so that it
// runs in a worker (worker.ts) and the tests can measure it. A loop is made in a circle: what rings on past its end goes on
// at its start, so it has no seam.
import { specOf, type CarId } from '../vehicle/cars';

/** Samples per second of everything here: enough for the hiss of rain and the ring of glass. */
export const RATE = 32000;
const TAU = 2 * Math.PI;

/** One sound. `rpm`: the revs an engine loop was made at. */
export interface Sound { channels: Float32Array[]; loop: boolean; rpm?: number }

// ---------------------------------------------------------------- helpers

/** Random numbers that come out the same everywhere. */
export function dice(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const samples = (seconds: number): number => Math.max(1, Math.round(seconds * RATE));

export type FilterKind = 'low' | 'high' | 'band' | 'peak';
/**
 * A resonant filter over the whole buffer, in place. `q`: how sharp; `gain` (peak): how much it lifts, dB. `round`: the
 * buffer is a loop, so the filter first runs through it once to be where it will be at the end.
 */
export function filter(x: Float32Array, kind: FilterKind, frequency: number, q = 0.707, gain = 0, round = true): Float32Array {
  const w = (TAU * Math.min(frequency, RATE * 0.45)) / RATE, c = Math.cos(w), a = Math.sin(w) / (2 * q), A = 10 ** (gain / 40);
  let b0: number, b1: number, b2: number, a0 = 1 + a, a1 = -2 * c, a2 = 1 - a;
  if (kind === 'low') { b1 = 1 - c; b0 = b2 = b1 / 2; } else if (kind === 'high') { b1 = -(1 + c); b0 = b2 = -b1 / 2; } else if (kind === 'band') { b0 = a; b1 = 0; b2 = -a; } else { b0 = 1 + a * A; b1 = -2 * c; b2 = 1 - a * A; a0 = 1 + a / A; a2 = 1 - a / A; }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let pass = round ? 0 : 1; pass < 2; pass++) for (let i = 0; i < x.length; i++) {
    const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y;
    if (pass) x[i] = y;
  }
  return x;
}

/** A pipe: the wave comes back from its end after `seconds`, `back` times as strong (negative: from an open end), a little duller. */
function pipe(x: Float32Array, seconds: number, back: number, dull = 0.35): Float32Array {
  const d = Math.max(1, Math.round(seconds * RATE)), line = new Float32Array(d);
  let at = 0, soft = 0;
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < x.length; i++) {
    soft += (line[at] - soft) * (1 - dull);
    const y = x[i] + back * soft;
    line[at] = y; at = at + 1 === d ? 0 : at + 1;
    if (pass) x[i] = y;
  }
  return x;
}

/** Mean loudness (root of the mean square). */
export function loudness(x: Float32Array): number {
  let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return Math.sqrt(s / x.length);
}
/** As loud as `level` on average, and no sample over `top`: what is higher is bent down softly. All channels alike. */
export function level(channels: Float32Array[], target: number, top = 0.95): Float32Array[] {
  const now = Math.sqrt(channels.reduce((s, c) => s + loudness(c) ** 2, 0) / channels.length) || 1, k = target / now;
  for (const c of channels) for (let i = 0; i < c.length; i++) { const v = c[i] * k; c[i] = top * Math.tanh(v / top); }
  return channels;
}
/** The highest sample becomes `top` (for sounds that come once). */
function peak(channels: Float32Array[], top: number): Float32Array[] {
  let m = 1e-9; for (const c of channels) for (let i = 0; i < c.length; i++) m = Math.max(m, Math.abs(c[i]));
  for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= top / m;
  return channels;
}
function noise(n: number, random: () => number): Float32Array {
  const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = random() * 2 - 1;
  return x;
}
function add(to: Float32Array, from: Float32Array, k: number): Float32Array {
  for (let i = 0; i < to.length; i++) to[i] += from[i] * k;
  return to;
}
/** A slow random curve through `points` values, 0..1, that closes in a circle. */
function drift(n: number, points: number, random: () => number): Float32Array {
  const v = Array.from({ length: points }, () => random()), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = (i / n) * points, k = Math.floor(p), t = p - k, s = t * t * (3 - 2 * t); out[i] = v[k] + (v[(k + 1) % points] - v[k]) * s; }
  return out;
}
/** A tone that dies away, added at sample `at`. */
function ring(x: Float32Array, at: number, frequency: number, decay: number, k: number, round = false, bend = 0): void {
  const n = Math.min(x.length, Math.round(decay * 7 * RATE)); let phase = 0;
  for (let i = 0; i < n; i++) {
    const j = at + i; if (j >= x.length && !round) return;
    const t = i / RATE; phase += (TAU * frequency * (1 + bend * Math.exp(-t / (decay * 0.5)))) / RATE;
    x[j % x.length] += k * Math.sin(phase) * Math.exp(-t / decay) * Math.min(1, i / 12);
  }
}
/** A burst of noise that dies away, added at sample `at`. */
function burst(x: Float32Array, at: number, decay: number, k: number, random: () => number, attack = 0.001): void {
  const n = Math.min(x.length - at, Math.round(decay * 7 * RATE));
  for (let i = 0; i < n; i++) { const t = i / RATE; x[at + i] += k * (random() * 2 - 1) * Math.exp(-t / decay) * Math.min(1, t / attack); }
}

// ---------------------------------------------------------------- engines

/**
 * What makes an engine sound like itself. Each cylinder fires once in two turns; `fire`: when, as shares of those two turns;
 * `even`: how alike the cylinders are (short, equal pipes) from 0 to 1.
 */
interface Voice {
  fire: readonly number[]; even: number;
  /** Lengths of the exhaust, metres, there and back; what its box and body ring at: [Hz, sharpness, dB]. */
  pipes: readonly number[]; body: readonly (readonly [number, number, number])[];
  /** How hard the pulses are (seconds of the push at 6000 revs), how rough, how much air the inlet draws in. */
  push: number; rough: number; inlet: number;
  /** Upper end of the tone with and without gas, Hz. */
  bright: number; dark: number;
}
const VOICES: Readonly<Record<CarId, Voice>> = {
  // Four small cylinders in a row: a buzz with a raspy edge.
  swift: { fire: [0, 0.25, 0.5, 0.75], even: 0.8, pipes: [2.3, 0.62], body: [[118, 1.6, 7], [310, 1.8, 5], [840, 1.4, 5]], push: 0.0006, rough: 0.34, inlet: 0.42, bright: 5200, dark: 1700 },
  // Four big slow ones that burn diesel: a low, hard clatter through a long pipe.
  fortuner: { fire: [0, 0.25, 0.5, 0.75], even: 0.62, pipes: [3.5, 0.95], body: [[86, 1.3, 7], [235, 1.4, 6], [640, 1.1, 5]], push: 0.0007, rough: 0.44, inlet: 0.34, bright: 3400, dark: 1150 },
  // Four lying flat, their pipes of unequal length: an uneven, throaty burble.
  brz: { fire: [0, 0.25, 0.5, 0.75], even: 0.42, pipes: [2.5, 0.7], body: [[128, 1.5, 7], [365, 1.6, 6], [980, 1.3, 5]], push: 0.00052, rough: 0.3, inlet: 0.44, bright: 6400, dark: 1900 },
  // Six lying flat with short open pipes: high and rough, a racing car.
  porsche: { fire: [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6], even: 0.7, pipes: [1.35, 0.4], body: [[190, 1.5, 5], [520, 1.6, 7], [1480, 1.3, 7], [3100, 1.6, 5]], push: 0.00036, rough: 0.5, inlet: 0.55, bright: 9200, dark: 2800 },
};
/** Loops for each engine, from idle to a little over the redline, each this many times the revs of the one below. */
export const BANDS = 6;
const LOOP_SECONDS = 1.1;
export function bandRpm(id: CarId, band: number): number {
  const { idle, redline } = specOf(id).engine;
  return idle * ((redline * 1.02) / idle) ** (band / (BANDS - 1));
}

/** The engine turning steadily at `wanted` revs, with the throttle open (`gas`) or shut. */
export function engineLoop(id: CarId, wanted: number, gas: boolean): Sound {
  const v = VOICES[id], cylinders = v.fire.length, cycles = Math.max(4, Math.round((LOOP_SECONDS * wanted) / 120));
  const n = Math.round((cycles * 120 * RATE) / wanted), rpm = (cycles * 120 * RATE) / n, cycle = n / cycles, random = dice(cylinders * 131 + Math.round(wanted) + (gas ? 7 : 0));
  const own = v.fire.map(() => 1 + (1 - v.even) * (random() * 1.6 - 0.8)), late = v.fire.map(() => (1 - v.even) * 0.02 * (random() - 0.5));
  const x = new Float32Array(n), air = new Float32Array(n);
  // The push lasts longer at low revs, but not as much longer as the turn does.
  const push = v.push * (6000 / rpm) ** 0.45 * (gas ? 1 : 1.7), long = Math.min(cycle * 0.9, Math.round(push * 7 * RATE)), unsteady = (gas ? 0.09 : 0.26) * (1 + v.rough) * (rpm < 1600 ? 1.5 : 1);
  for (let c = 0; c < cycles; c++) for (let k = 0; k < cylinders; k++) {
    const at = Math.round((c + v.fire[k] + late[k] + (random() - 0.5) * 0.004 * (1 + v.rough)) * cycle), strong = own[k] * (1 + unsteady * (random() * 2 - 1));
    for (let i = 0; i < long; i++) {
      const t = i / RATE / push, j = (((at + i) % n) + n) % n;
      // The gas shoots out, then a hollow follows it; torn air rides on the push.
      const p = t * Math.exp(1 - t) - 0.42 * Math.max(0, t - 1.2) * Math.exp(2.1 - t);
      x[j] += strong * p; air[j] += strong * (random() * 2 - 1) * Math.exp(-t * 0.8) * Math.min(1, t * 3);
    }
  }
  // What leaves the end of a pipe is the change of the flow, not the flow: the higher a tone, the better it gets out.
  const flow = x.slice(), all = loudness(x); let before = flow[n - 1];
  for (let i = 0; i < n; i++) { x[i] = flow[i] - before; before = flow[i]; }
  const k = all / (loudness(x) || 1); for (let i = 0; i < n; i++) x[i] = x[i] * k + 0.42 * flow[i];
  filter(air, 'band', gas ? 1500 : 800, 0.6);
  add(x, air, (v.rough * loudness(x)) / (loudness(air) || 1) * (gas ? 0.55 : 0.6));
  for (const m of v.pipes) pipe(x, m / 380, -0.52, gas ? 0.25 : 0.5); // sound in hot gas: faster than in air
  for (const [f, q, db] of v.body) filter(x, 'peak', f, q, gas ? db : db * 0.7);
  if (gas) {
    // The inlet: air drawn in with every stroke, a breathy tone between the pulses.
    const breath = noise(n, random); for (let i = 0; i < n; i++) breath[i] *= 0.35 + 0.65 * Math.max(0, Math.sin((TAU * i * cylinders) / cycle)) ** 2;
    filter(breath, 'band', 420 + rpm * 0.16, 1.1); add(x, breath, (v.inlet * 0.75 * Math.min(1, rpm / 4500) * loudness(x)) / (loudness(breath) || 1));
    // A loud pipe is not a clean one.
    const drive = 1.5 / (loudness(x) * 2.6 || 1); for (let i = 0; i < n; i++) x[i] = Math.tanh(x[i] * drive + 0.12) - Math.tanh(0.12);
  }
  // Valves and chains: a fine ticking, more of it the faster it turns.
  const ticks = new Float32Array(n), every = cycle / (cylinders * 2);
  for (let i = 0; i < cycles * cylinders * 2; i++) { const at = Math.round((i + 0.3 * random()) * every); for (let k = 0; k < 26; k++) ticks[(at + k) % n] += (random() * 2 - 1) * Math.exp(-k / 7) * (0.6 + 0.4 * random()); }
  filter(ticks, 'high', 2600); add(x, ticks, (loudness(x) / (loudness(ticks) || 1)) * (gas ? 0.05 : 0.09));
  filter(x, 'low', gas ? v.bright * (0.55 + 0.45 * Math.min(1, rpm / 6000)) : v.dark * (0.7 + 0.6 * Math.min(1, rpm / 6000)), 0.7); filter(x, 'high', 38, 0.7);
  return { channels: level([x], gas ? 0.2 : 0.15), loop: true, rpm };
}

/** A bang in the exhaust when the gas goes at high revs. */
function pop(seed: number): Sound {
  const x = new Float32Array(samples(0.32)), random = dice(seed);
  for (let i = 0, at = 0; i < 2 + (seed % 3); i++) { burst(x, at, 0.012 + 0.012 * random(), 0.9 - 0.25 * i, random); ring(x, at, 130 + 60 * random(), 0.03, 0.8 - 0.2 * i); at += samples(0.035 + 0.05 * random()); }
  filter(x, 'low', 2600, 0.8, 0, false); filter(x, 'peak', 480, 1.4, 7, false);
  return { channels: peak([x], 0.7), loop: false };
}
/** The gearbox: a short knock. */
function knock(): Sound {
  const x = new Float32Array(samples(0.14)), random = dice(5);
  burst(x, 0, 0.004, 0.5, random); ring(x, 0, 190, 0.018, 0.9); ring(x, samples(0.03), 320, 0.01, 0.35);
  return { channels: peak([filter(x, 'low', 1900, 0.7, 0, false)], 0.5), loop: false };
}

// ---------------------------------------------------------------- road, air, tyres

/** Rubber that sticks and slips: a howl of a few hundred hertz that wanders and never quite holds its note. */
function squeal(): Sound {
  const n = samples(2.6), random = dice(21), x = new Float32Array(n), breath = drift(n, 23, random);
  for (const [base, k] of [[690, 1], [742, 0.75], [1130, 0.4]] as const) {
    const wander = drift(n, 17, random), flutter = drift(n, 120, random); let turns = 0;
    const step = new Float32Array(n); for (let i = 0; i < n; i++) turns += step[i] = (base * (0.9 + 0.2 * wander[i] + 0.035 * flutter[i])) / RATE;
    const whole = Math.round(turns) / turns; let phase = 0; // a whole number of waves, so that the ends meet
    for (let i = 0; i < n; i++) { phase += TAU * step[i] * whole; x[i] += k * (0.55 + 0.45 * flutter[i]) * (Math.sin(phase) + 0.5 * Math.sin(2 * phase + 0.7) + 0.32 * Math.sin(3 * phase) + 0.15 * Math.sin(5 * phase)); }
  }
  add(x, filter(noise(n, random), 'band', 1500, 0.7), 1.5);
  for (let i = 0; i < n; i++) x[i] *= 0.6 + 0.4 * breath[i];
  filter(x, 'high', 420); filter(x, 'low', 5200);
  return { channels: level([x], 0.16), loop: true };
}
/** Water torn off the road by tyres; also what a sliding tyre does in the wet. */
function spray(): Sound {
  const n = samples(2.2), random = dice(31), x = noise(n, random), d = drift(n, 60, random);
  for (let i = 0; i < n; i++) x[i] *= 0.7 + 0.3 * d[i];
  filter(x, 'high', 900, 0.6); filter(x, 'peak', 3200, 0.7, 5); filter(x, 'low', 9000);
  return { channels: level([x], 0.14), loop: true };
}
/** Air round the car. Two sides that differ, so it stands around the listener. */
function wind(): Sound {
  const n = samples(4);
  return { channels: level([41, 42].map((seed) => {
    const random = dice(seed), x = noise(n, random), gust = drift(n, 11, random);
    filter(x, 'low', 1500, 0.5); filter(x, 'low', 700, 0.5); filter(x, 'high', 90, 0.6);
    const thin = filter(noise(n, random), 'band', 1900, 0.8); add(x, thin, 0.12);
    for (let i = 0; i < n; i++) x[i] *= 0.72 + 0.28 * gust[i];
    return x;
  }), 0.14), loop: true };
}
/** Tyres on asphalt, heard through the floor: a low drone with the grain of the road. */
function road(): Sound {
  const n = samples(3), random = dice(51), x = noise(n, random), grain = drift(n, 90, random);
  filter(x, 'low', 260, 0.6); filter(x, 'peak', 78, 1.2, 8); filter(x, 'high', 34);
  const hum = filter(noise(n, random), 'band', 820, 0.9); add(x, hum, 0.3 * (loudness(x) / loudness(hum)));
  for (let i = 0; i < n; i++) x[i] *= 0.8 + 0.2 * grain[i];
  return { channels: level([x], 0.16), loop: true };
}
/** The grooves beside the lines: 100 knocks a second at the speed it is made for (30 m/s), through the whole body. */
function grooves(): Sound {
  const n = samples(1), random = dice(57), x = new Float32Array(n);
  for (let k = 0; k < 100; k++) ring(x, Math.round((k / 100) * RATE), 72 + 9 * random(), 0.006, 0.9 + 0.2 * random(), true);
  const buzz = filter(noise(n, random), 'band', 420, 0.8); for (let i = 0; i < n; i++) buzz[i] *= 0.25 + 0.75 * Math.max(0, Math.sin((2 * Math.PI * 100 * i) / RATE));
  add(x, buzz, 0.5 * (loudness(x) / loudness(buzz)));
  return { channels: level([x], 0.18), loop: true };
}
/** Another car going by: tyres and air, more in the middle than the road under us. */
function passing(): Sound {
  const n = samples(2.4), random = dice(61), x = noise(n, random);
  filter(x, 'band', 640, 0.45); const low = filter(noise(n, random), 'low', 170, 0.8); add(x, low, 1.1 * (loudness(x) / loudness(low)));
  for (let c = 0, k = 78; c < Math.round((n / RATE) * k); c++) ring(x, Math.round((c / k) * RATE), 92, 0.012, 0.09, true); // an engine somewhere in it
  return { channels: level([x], 0.16), loop: true };
}
/** Sheet metal along a rail. */
function scrape(): Sound {
  const n = samples(1.8), random = dice(71), rough = noise(n, random), d = drift(n, 140, random), x = new Float32Array(n);
  for (let i = 0; i < n; i++) rough[i] *= 0.3 + 0.7 * d[i] * d[i];
  for (const [f, q, k] of [[640, 9, 0.8], [1370, 14, 1], [2210, 18, 0.9], [3480, 16, 0.6], [5150, 12, 0.35]] as const) add(x, filter(rough.slice(), 'band', f, q), k);
  add(x, filter(noise(n, random), 'low', 340, 0.7), 0.35);
  return { channels: level([x], 0.17), loop: true };
}

// ---------------------------------------------------------------- weather

/** Rain in the open: a fine hiss with single drops in it. */
function rain(): Sound {
  const n = samples(3.4);
  return { channels: level([81, 82].map((seed) => {
    const random = dice(seed), x = noise(n, random), d = drift(n, 30, random);
    filter(x, 'high', 1300, 0.6); filter(x, 'low', 9500);
    for (let i = 0; i < n; i++) x[i] *= 0.8 + 0.2 * d[i];
    for (let k = 0; k < 420; k++) ring(x, Math.floor(random() * n), 1800 + 4200 * random(), 0.002 + 0.003 * random(), 0.7 * random(), true);
    return x;
  }), 0.12), loop: true };
}
/** Rain on the roof over one's head: drops on sheet metal, each its own knock. */
function roof(): Sound {
  const n = samples(3.8);
  return { channels: level([91, 92].map((seed) => {
    const random = dice(seed), x = new Float32Array(n);
    for (let k = 0; k < 1500; k++) { const big = random() ** 3, at = Math.floor(random() * n); ring(x, at, 260 + 900 * random() * (1 - 0.6 * big), 0.004 + 0.012 * big, 0.25 + big, true, 0.5); ring(x, at, 2400 + 2200 * random(), 0.0012, 0.35, true); }
    add(x, filter(noise(n, random), 'band', 900, 0.5), 0.22);
    return filter(x, 'low', 5200, 0.6);
  }), 0.13), loop: true };
}
/** Thunder. `near` 1: a crack that tears the air, then the roll; 0: only the roll, from far off. */
function thunder(near: number, seed: number): Sound {
  const n = samples(near > 0.5 ? 6.5 : 7.5), out = [0, 1].map((side) => {
    const random = dice(seed), other = dice(seed * 7 + side), x = noise(n, other), y = new Float32Array(n);
    // The roll: the same peaks on both sides, as they come from one bolt along its length.
    const swells = Array.from({ length: 9 }, (_, i) => ({ at: (near > 0.5 ? 0.12 : 0.5) + i * 0.42 + 0.5 * random(), k: (0.35 + 0.65 * random()) * Math.exp(-i * 0.24), w: 0.16 + 0.3 * random() }));
    for (let i = 0; i < n; i++) { const t = i / RATE; let e = 0; for (const s of swells) { const u = (t - s.at) / s.w; e += s.k * (u < 0 ? Math.exp(-u * u * 6) : Math.exp(-u * 0.9)); } x[i] *= e * Math.min(1, (n - i) / (RATE * 0.9)); }
    filter(x, 'low', 210 + 260 * near, 0.5, 0, false); filter(x, 'peak', 330 + 200 * near, 0.6, 6, false); filter(x, 'high', 30, 0.7, 0, false);
    if (near > 0.5) { for (let k = 0, at = 0; k < 14; k++) { burst(y, samples(at), 0.018 + 0.05 * random(), (1 - k * 0.05) * (0.5 + 0.5 * random()), other); at += 0.012 + 0.05 * random(); } filter(y, 'high', 380, 0.6, 0, false); add(x, y, 1.6 * loudness(x)); }
    return x;
  });
  return { channels: peak(out, 0.85), loop: false };
}

// ---------------------------------------------------------------- hits

/** A crash: the blow, sheet metal folding, glass, and pieces that come down after it. */
function crash(seed: number): Sound {
  const n = samples(2.3);
  return { channels: peak([0, 1].map((side) => {
    const random = dice(seed), other = dice(seed * 5 + side), x = new Float32Array(n), metal = new Float32Array(n), glass = new Float32Array(n);
    ring(x, 0, 58, 0.13, 1.5, false, 1.1); burst(x, 0, 0.055, 1.3, other); filter(x, 'low', 1500, 0.7, 0, false);
    for (let k = 0; k < 34; k++) { const t = 0.42 * random() ** 1.7, at = samples(t), s = (1 - t) * (0.4 + 0.6 * random()); for (let h = 0; h < 3; h++) ring(metal, at, 240 + 2600 * random() ** 2, 0.02 + 0.07 * random(), s * 0.34); burst(metal, at, 0.01 + 0.03 * random(), s * 0.8, other); }
    filter(metal, 'peak', 900, 0.8, 5, false); filter(metal, 'low', 5200, 0.7, 0, false); add(x, metal, 0.75);
    for (let k = 0; k < 62; k++) { const t = 0.03 + 1.25 * random() ** 1.8; ring(glass, samples(t), 3100 + 6800 * random(), 0.006 + 0.03 * random(), (1.4 - t) * (0.15 + 0.4 * other())); }
    burst(glass, samples(0.03), 0.07, 0.5, other); filter(glass, 'high', 2300, 0.7, 0, false); add(x, glass, 0.6);
    for (let k = 0; k < 9; k++) { const at = samples(0.6 + 1.4 * random()); ring(x, at, 400 + 1500 * random(), 0.02 + 0.03 * random(), 0.16 * random()); burst(x, at, 0.012, 0.12, other); }
    for (let i = 0; i < n; i++) x[i] = Math.tanh(1.5 * x[i]) * Math.min(1, (n - i) / (RATE * 0.25));
    return x;
  }), 0.95), loop: false };
}
/** A hard hit that the car takes: a dull blow and one fold of metal. */
function thud(seed: number): Sound {
  const x = new Float32Array(samples(0.6)), random = dice(seed);
  ring(x, 0, 74, 0.08, 1.4, false, 0.8); burst(x, 0, 0.03, 0.9, random);
  for (let k = 0; k < 8; k++) { const at = samples(0.11 * random()); ring(x, at, 280 + 1100 * random(), 0.02 + 0.04 * random(), 0.2); }
  return { channels: peak([filter(x, 'low', 2300, 0.7, 0, false)], 0.9), loop: false };
}
/** The springs at the end of their way: landing after a jump. */
function bump(): Sound {
  const x = new Float32Array(samples(0.4)), random = dice(17);
  ring(x, 0, 66, 0.06, 1.2, false, 0.4); burst(x, 0, 0.02, 0.8, random); ring(x, 0, 235, 0.03, 0.5); ring(x, samples(0.05), 180, 0.03, 0.5);
  return { channels: peak([filter(x, 'low', 1300, 0.7, 0, false)], 0.8), loop: false };
}

// ---------------------------------------------------------------- horn, lamps, interface

/** Two notes a major third apart from two trumpets of sheet metal. */
function horn(): Sound {
  const n = samples(0.5), x = new Float32Array(n);
  for (const [f, w] of [[404, 0.62], [509, 0.55]] as const) { const v = new Float32Array(n); for (let i = 0; i < n; i++) v[i] = Math.tanh(4 * (Math.sin((TAU * f * i) / RATE) - w * 0.4)); add(x, v, 0.5); }
  filter(x, 'peak', 1150, 1.3, 7, false); filter(x, 'low', 3400, 0.8, 0, false); filter(x, 'high', 260, 0.7, 0, false);
  for (let i = 0; i < n; i++) { const t = i / RATE; x[i] *= Math.min(1, t / 0.014) * Math.min(1, (0.5 - t) / 0.06); }
  return { channels: peak([x], 0.75), loop: false };
}
/** The relay of the hazard lights. */
function tick(high: boolean): Sound {
  const x = new Float32Array(samples(0.05)), random = dice(high ? 3 : 4);
  burst(x, 0, 0.0016, 0.7, random, 0.0002); ring(x, 0, high ? 2350 : 1750, 0.004, 0.7); ring(x, 0, high ? 640 : 520, 0.006, 0.4);
  return { channels: peak([x], 0.45), loop: false };
}
/** Soft notes, one after the other: [Hz, start, length] in seconds. */
function notes(list: readonly (readonly [number, number, number])[], top = 0.5): Sound {
  const x = new Float32Array(samples(Math.max(...list.map(([, at, long]) => at + long * 7))));
  for (const [f, at, long] of list) { ring(x, samples(at), f, long, 1); ring(x, samples(at), f * 2, long * 0.6, 0.28); ring(x, samples(at), f * 3.01, long * 0.3, 0.1); }
  return { channels: peak([x], top), loop: false };
}

// ---------------------------------------------------------------- the list

const LIST = {
  click: () => notes([[660, 0, 0.018]], 0.32), ready: () => notes([[523, 0, 0.06], [784, 0.085, 0.09]]), join: () => notes([[587, 0, 0.07], [740, 0.1, 0.1]], 0.4), leave: () => notes([[587, 0, 0.07], [440, 0.1, 0.1]], 0.4),
  count: () => notes([[587, 0, 0.09]], 0.55), go: () => notes([[880, 0, 0.2], [1175, 0, 0.16]], 0.6), points: () => notes([[1175, 0, 0.05], [1568, 0.05, 0.07]], 0.3), over: () => notes([[523, 0, 0.14], [392, 0.16, 0.16], [330, 0.34, 0.24]], 0.45),
  horn, tick: () => tick(true), tock: () => tick(false), knock, pop1: () => pop(1), pop2: () => pop(2), pop3: () => pop(3),
  crash1: () => crash(101), crash2: () => crash(202), thud1: () => thud(11), thud2: () => thud(12), bump,
  squeal, spray, wind, road, grooves, passing, scrape, rain, roof, near1: () => thunder(1, 7), near2: () => thunder(1, 19), far1: () => thunder(0, 23), far2: () => thunder(0, 37),
} satisfies Record<string, () => Sound>;
export type SoundName = keyof typeof LIST;
/** All but the engines, what is needed first at the front. */
export const SOUNDS = Object.keys(LIST) as SoundName[];
export const makeSound = (name: SoundName): Sound => LIST[name]();
