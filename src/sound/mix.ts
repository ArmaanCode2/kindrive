// How loud, how high and from which side: the arithmetic behind the sounds (P8), without a sound card, so tests can read it.
import { DEFAULT_CAR, specOf, type CarId, type Tune } from '../vehicle/cars';
import { BANDS, bandRpm } from './tape';

const clamp = (x: number, lo = 0, hi = 1): number => (x > lo ? (x < hi ? x : hi) : lo);
/** Speed of sound, m/s. */
const SOUND = 343;
/** CAR_DIMENSIONS.wheelRadius (playerCar.ts brings the whole physics engine with it, so not from there; a test compares). */
export const WHEEL_RADIUS = 0.34;

/** Gain for something `distance` metres away: full up close, fading with distance. */
export function farGain(distance: number, near = 8, half = 30): number {
  if (!Number.isFinite(distance)) return 0;
  return 1 / (1 + Math.max(0, distance - near) / half);
}

/** See bandGains: 0.5 for sounds that have nothing in common, 1 for two that are the same. */
const STEP = 0.62;

/** The slider's 0..1 as a gain: the ear hears steps by their ratio. */
export const sliderGain = (x: number): number => clamp(x) ** 1.7;

/**
 * How much of each band of an engine is heard at `rpm`: only the two next to it. They run in step (tape.ts), so what they have
 * in common adds up and only their noise does not: less than for two sounds that have nothing to do with each other (squares
 * that make 1), more than for two that are the same (halves that make 1). Measured with a slow climb. Writes BANDS values into `out`.
 */
export function bandGains(id: CarId, rpm: number, out: Float32Array): Float32Array {
  const at = clamp(Math.log(Math.max(1, rpm) / bandRpm(id, 0)) / Math.log(bandRpm(id, 1) / bandRpm(id, 0)), 0, BANDS - 1), k = Math.min(BANDS - 2, Math.floor(at)), t = at - k;
  out.fill(0); out[k] = (1 - t) ** STEP; out[k + 1] = t ** STEP;
  return out;
}

/** Loudness of an engine for its revs and throttle, 0..1. */
export function engineGain(id: CarId, rpm: number, gas: number): number {
  const { idle, redline } = specOf(id).engine, turn = clamp((rpm - idle) / (redline - idle));
  return (0.38 + 0.62 * turn) * (0.55 + 0.45 * clamp(gas));
}

/** Pitch of something that moves: `away` m/s is how fast the distance to it grows. */
export const doppler = (away: number): number => SOUND / (SOUND + clamp(away, -120, 120));

/** Metres to a bolt of lightning, from the number it is known by (the same for everybody in the room). */
export function strikeDistance(strike: number): number {
  const x = Math.abs(Math.sin(strike * 911.7) * 43758.5453) % 1;
  return 260 + 3000 * x * x;
}
/** Seconds until its thunder is there. */
export const thunderDelay = (metres: number): number => metres / SOUND;

/** Revs of an engine in a gear with ratio `ratio`, at `v` m/s. */
const revs = (v: number, ratio: number): number => (v / WHEEL_RADIUS) * ratio * (60 / (2 * Math.PI));

/** A friend's engine. The network sends neither gear nor revs nor throttle to whoever draws the car: all are taken from its speed. */
export class FarEngine {
  rpm = 900;
  gas = 0;
  gear = 1;
  redline = 7000;
  shiftTime = 0;
  private car: CarId = DEFAULT_CAR;
  private speed = Number.NaN;
  private pull = 0;

  step(id: CarId, speed: number, dt: number, tune: Tune = 'own'): void {
    const e = specOf(id, tune).engine, v = Math.abs(speed);
    this.redline = e.redline; this.shiftTime = e.shiftTime;
    if (id !== this.car || !(Math.abs(v - this.speed) < 15)) { this.car = id; this.gear = 1; this.speed = v; this.pull = 0; while (this.gear < e.gears.length && revs(v, e.gears[this.gear - 1]) > 0.6 * e.redline) this.gear++; }
    if (dt <= 0) return;
    // Holding a speed takes some gas, more the faster it is.
    this.pull += ((v - this.speed) / dt - this.pull) * clamp(dt * 6); this.speed = v;
    const want = clamp(0.12 + 0.45 * (v / 70) + this.pull * 0.45); this.gas += (want - this.gas) * clamp(dt * 8);
    const up = (0.62 + 0.3 * this.gas) * e.redline, down = (0.3 + 0.18 * this.gas) * e.redline;
    if (this.gear < e.gears.length && revs(v, e.gears[this.gear - 1]) > up) this.gear++;
    else if (this.gear > 1 && revs(v, e.gears[this.gear - 2]) < up * 0.9 && revs(v, e.gears[this.gear - 1]) < down) this.gear--;
    this.rpm += (clamp(revs(v, e.gears[this.gear - 1]), e.idle, e.redline) - this.rpm) * clamp(dt * 9);
  }
}
