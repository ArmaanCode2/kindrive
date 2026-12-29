// Pass the Bomb: its sounds, worked out in code like every other one (synth.ts): the clockwork, the iron ball that lands on a roof, the
// fuse, and the bang from near and from far. Only the worker carries them, and makes them when somebody plays that mode
// (SoundSystem.wantBomb). When and how loud each is heard: bombHeard.ts.
import { add, burst, dice, filter, level, loudness, noise, peak, ring, samples } from './synth';
import { RATE, type Sound } from './tape';

export const BOMB_SOUNDS = ['bombTick', 'bombClang', 'bombFuse', 'bombBang', 'bombFar'] as const;
export type BombSound = (typeof BOMB_SOUNDS)[number];

/** Softer and softer over the last `seconds`, so that nothing is cut off. */
function fade(x: Float32Array, seconds: number): Float32Array {
  const n = samples(seconds);
  for (let i = 0; i < n && i < x.length; i++) x[x.length - 1 - i] *= i / n;
  return x;
}

/** One beat of a clockwork in a tin: a hard edge, and a body deep enough to get through the walls of a car. */
function tick(): Sound {
  const x = new Float32Array(samples(0.11)), random = dice(113);
  burst(x, 0, 0.0014, 0.8, random, 0.0002);
  ring(x, 0, 660, 0.013, 0.9, false, 0.25); ring(x, 0, 1240, 0.009, 0.7); ring(x, 0, 2780, 0.004, 0.45);
  const back = samples(0.021); // (the wheel falls back into its tooth)
  ring(x, back, 880, 0.007, 0.3); burst(x, back, 0.001, 0.2, random, 0.0002);
  return { channels: peak([fade(x, 0.02)], 0.8), loop: false };
}

/** Iron on sheet metal: the roof booms, the ball rings, and it bounces once. */
function clang(): Sound {
  const x = new Float32Array(samples(1.25)), random = dice(127);
  for (const [t, k] of [[0, 1], [0.135, 0.34]] as const) {
    const at = samples(t);
    ring(x, at, 96, 0.075, 1.1 * k, false, 0.7); burst(x, at, 0.006, 0.8 * k, random, 0.0003);
    // (Not the tones of a bell, which go together: those of a plate do not.)
    for (const [f, long, loud] of [[318, 0.17, 0.5], [747, 0.21, 0.55], [1183, 0.16, 0.45], [1967, 0.11, 0.3], [2890, 0.07, 0.2]] as const) ring(x, at, f, long, loud * k);
  }
  filter(x, 'low', 5200, 0.6, 0, false);
  return { channels: peak([fade(x, 0.2)], 0.85), loop: false };
}

/** A fuse: it hisses, and spits sparks. */
function fuse(): Sound {
  const n = samples(2.6), random = dice(131), x = noise(n, random), spit = new Float32Array(n);
  filter(x, 'band', 2300, 0.5); filter(x, 'low', 7000, 0.6);
  for (let i = 0; i < n; i++) x[i] *= 0.75 + 0.25 * Math.sin((2 * Math.PI * 3 * i) / n) * Math.sin((2 * Math.PI * 34 * i) / n);
  for (let k = 0; k < 90; k++) burst(spit, Math.floor(random() * (n - samples(0.04))), 0.0012 + 0.004 * random(), 0.3 + 0.7 * random() ** 2, random, 0.0002);
  filter(spit, 'high', 900, 0.6);
  add(x, spit, 1.2 * (loudness(x) / loudness(spit)));
  return { channels: level([x], 0.15), loop: true };
}

/** The bang close by: a crack, a blow that goes down into the stomach, fire that rolls away, and pieces that come down. */
function bang(): Sound {
  const n = samples(3.4);
  return { channels: peak([0, 1].map((side) => {
    const random = dice(137), other = dice(139 + side), fire = noise(n, other), x = new Float32Array(n), rest = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i / RATE; fire[i] *= Math.min(1, t / 0.006) * (Math.exp(-t / 0.16) + 0.42 * Math.exp(-t / 0.75)); }
    filter(fire, 'low', 620, 0.6, 0, false); filter(fire, 'peak', 120, 0.7, 7, false);
    burst(x, 0, 0.022, 1, other, 0.0002); burst(x, samples(0.03), 0.05, 0.5, other, 0.001);
    add(x, fire, 2.6);
    ring(x, 0, 41, 0.42, 1.7, false, 1.8); ring(x, 0, 83, 0.16, 0.7, false, 1);
    for (let k = 0; k < 26; k++) { const t = 0.5 + 2.1 * random() ** 1.3, at = samples(t), s = (1 - t / 3.4) * (0.3 + 0.7 * random()); ring(rest, at, 300 + 2300 * random() ** 1.6, 0.02 + 0.05 * random(), 0.3 * s); burst(rest, at, 0.008, 0.25 * s, other); }
    add(x, rest, 0.7);
    for (let i = 0; i < n; i++) x[i] = Math.tanh(1.7 * x[i]);
    return fade(x, 0.5);
  }), 0.97), loop: false };
}

/** The same from far away: the air has kept all but the deep of it, it swells instead of cracking, and the hills send it back. */
function far(): Sound {
  const n = samples(3.8), random = dice(149), x = noise(n, random);
  for (let i = 0; i < n; i++) {
    const t = i / RATE; let e = 0;
    for (const [at, k, long] of [[0, 1, 0.34], [0.62, 0.36, 0.42], [1.35, 0.17, 0.55]] as const) if (t > at) e += k * Math.min(1, (t - at) / 0.035) * Math.exp(-(t - at) / long);
    x[i] *= e;
  }
  filter(x, 'low', 170, 0.7, 0, false); filter(x, 'low', 420, 0.6, 0, false);
  ring(x, 0, 37, 0.45, 5 * loudness(x), false, 0.6);
  filter(x, 'high', 24, 0.7, 0, false);
  return { channels: peak([fade(x, 0.7)], 0.9), loop: false };
}

const LIST: Record<BombSound, () => Sound> = { bombTick: tick, bombClang: clang, bombFuse: fuse, bombBang: bang, bombFar: far };
export const makeBombSound = (name: BombSound): Sound => LIST[name]();
