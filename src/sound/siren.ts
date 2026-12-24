// The siren of a police car, worked out in code like every other sound (synth.ts): the long rise and fall, the quick one, and the
// short "whoop" of its horn. And its arithmetic: when it changes from one to the other, and how loud several are together.
import { dice, filter, level } from './synth';
import { RATE, type Sound } from './tape';
import { farGain } from './mix';

export const SIREN_SOUNDS = ['wail', 'yelp', 'whoop', 'rotor'] as const;
export type SirenSound = (typeof SIREN_SOUNDS)[number];

/** Lowest and highest note, Hz; how long one rise and fall takes, s, and which share of it is the rise. */
const WAIL = { low: 620, high: 1420, seconds: 4.6, rise: 0.4, times: 1 }, YELP = { low: 700, high: 1460, seconds: 0.3, rise: 0.55, times: 5 };

/** What a horn before a loudspeaker makes of a note: hard edges, and most of it where the ear is sharpest. */
function horned(phase: number): number {
  return Math.tanh(1.9 * (Math.sin(phase) + 0.34 * Math.sin(2 * phase + 0.6) + 0.3 * Math.sin(3 * phase) + 0.12 * Math.sin(5 * phase)));
}
function speaker(x: Float32Array, round: boolean): Float32Array {
  filter(x, 'high', 420, 0.7, 0, round); filter(x, 'peak', 1150, 1.1, 5, round); filter(x, 'peak', 2500, 1.6, 5, round); filter(x, 'low', 4300, 0.7, 0, round);
  return x;
}

/** A loop of whole rises and falls, and of whole waves, so that its ends meet. */
function sweeps({ low, high, seconds, rise, times }: typeof WAIL): Sound {
  const n = Math.round(seconds * times * RATE), x = new Float32Array(n), step = new Float32Array(n); let turns = 0;
  for (let i = 0; i < n; i++) {
    const t = ((i / n) * times) % 1, up = t < rise ? t / rise : 1 - (t - rise) / (1 - rise), s = up * up * (3 - 2 * up);
    turns += step[i] = (low * (high / low) ** (0.35 * up + 0.65 * s)) / RATE;
  }
  const whole = Math.round(turns) / turns; let phase = 0;
  for (let i = 0; i < n; i++) { phase += 2 * Math.PI * step[i] * whole; x[i] = horned(phase); }
  return { channels: level([speaker(x, true)], 0.2), loop: true };
}

/** One quick rise, cut off: a greeting, or "make way". */
function whoop(): Sound {
  const long = 0.46, n = Math.round(long * RATE), x = new Float32Array(n); let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE, up = Math.min(1, t / 0.31), f = t < 0.31 ? 480 * (1650 / 480) ** (up * up * 0.4 + up * 0.6) : 1650 * Math.exp(-(t - 0.31) * 4.2);
    phase += (2 * Math.PI * f) / RATE; x[i] = horned(phase) * Math.min(1, t / 0.012) * Math.min(1, (long - t) / 0.09);
  }
  speaker(x, false);
  let top = 1e-9; for (const v of x) top = Math.max(top, Math.abs(v));
  for (let i = 0; i < n; i++) x[i] = ((x[i] * 0.7) / top) * Math.min(1, (n - i) / 400);
  return { channels: [x], loop: false };
}

/** The helicopter: four blades that beat the air twelve times a second, and its turbine above. A loop of whole beats. */
function rotor(): Sound {
  const beats = 24, n = Math.round((beats / 12) * RATE), x = new Float32Array(n), hiss = new Float32Array(n), random = dice(97);
  for (let i = 0; i < n; i++) hiss[i] = random() * 2 - 1;
  filter(hiss, 'low', 900, 0.7, 0, true);
  for (let i = 0; i < n; i++) {
    const at = (i / n) * beats, t = (at % 1) / 12, hit = Math.exp(-t * 46) * Math.min(1, t / 0.004), whine = Math.round(2 * 640) / 2;
    x[i] = 1.5 * hit * Math.sin(2 * Math.PI * (74 * t + 1.6 * Math.exp(-t * 60))) + hiss[i] * (0.35 + 2.1 * hit) + 0.035 * Math.sin((2 * Math.PI * whine * i) / RATE);
  }
  return { channels: level([x], 0.2), loop: true };
}

/** Loudness of the helicopter `metres` away. */
export const rotorGain = (metres: number): number => 0.5 * farGain(metres, 24, 90);

export const makeSiren = (name: SirenSound): Sound => (name === 'rotor' ? rotor() : name === 'wail' ? sweeps(WAIL) : name === 'yelp' ? sweeps(YELP) : whoop());

/** Does the siren of car `slot` go quickly at `t` seconds? Mostly it wails; now and then, each in its own time, it yelps for some seconds. */
export function yelping(t: number, slot: number): boolean {
  const turn = 17.3 + slot * 1.9, at = t / turn + slot * 0.41;
  return at - Math.floor(at) > 0.7;
}

/** Loudness of one siren `metres` away: it carries further than any engine, and further still for the last runner (`hunted`). */
export const sirenGain = (metres: number, hunted = false): number => 0.46 * farGain(metres, 9, hunted ? 130 : 70);
/** However many there are, together they are no louder than this (their loudness adds up as the root of the squares). */
export const SIRENS_AT_MOST = 0.5;
/** One's own: from outside, and from the seats. One has it for minutes, so after some seconds it steps back. */
export const OWN_SIREN = { outside: 0.26, inside: 0.2, later: 0.6, after: 5 } as const;
/** The air takes the high notes away: what gets through from this far, Hz. */
export const sirenTone = (metres: number): number => 1100 + 8000 / (1 + Math.max(0, metres) / 60);
