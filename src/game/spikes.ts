// Police chase: the strip of spikes. The police ask for it, the room lays it on one lane ahead of the runner in front, and it is
// in the room's snapshot, so everybody has the same one. Whether a car goes over it, its own page decides, step by step. Pure.
import { MAX_PLAYERS } from '../net/protocol';
import { ROAD } from '../world/road';

export const SPIKES = {
  /** Not before this run time, ms: a strip on the road costs a lane, and right after the start that alone decided the chase (chasetrial.ts). Then one clock for all police: so long from one to the next, and so long it lies there. */
  first: 45_000,
  every: 60_000,
  lies: 30_000,
  /** How far ahead of the runner in front it is laid, m; and not when the gate is nearer than this. */
  ahead: 500,
  gate: 700,
  /** A car that went over it has this much of its grip for so long, ms, and no pull above this speed, m/s. */
  flat: 4000,
  grip: 0.75,
  top: 42,
} as const;

/** The strip on the road: from when on (run time), where, on which lane (0: the outer one), whose it is. */
export interface Spikes {
  ms: number;
  z: number;
  lane: number;
  by: number;
}

/** Whether it lies on the road at run time `t`. */
export const lies = (s: Readonly<Spikes> | undefined, t: number): boolean => s !== undefined && t >= s.ms && t < s.ms + SPIKES.lies;

/** So long until the police may lay another one at run time `t`, ms (0: now). */
export const spikesIn = (s: Readonly<Spikes> | undefined, t: number): number => Math.max(0, SPIKES.first - t, s === undefined ? 0 : s.ms + SPIKES.every - t);

/** The lane a car drives on that is `offset` m from the middle of the road (our side: negative). */
export function laneAt(offset: number): number {
  let best = 0;
  for (let l = 1; l < ROAD.lanes; l++) if (Math.abs(offset - ROAD.laneOffset(l, -1)) < Math.abs(offset - ROAD.laneOffset(best, -1))) best = l;
  return best;
}

/** What came over the network, or null. */
export function pickSpikes(v: unknown): Spikes | null {
  if (typeof v !== 'object' || v === null) return null;
  const { ms, z, lane, by } = v as Record<string, unknown>, num = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  if (!num(ms) || !num(z) || !Number.isInteger(lane) || (lane as number) < 0 || (lane as number) >= ROAD.lanes || !Number.isInteger(by) || (by as number) < 0 || (by as number) >= MAX_PLAYERS) return null;
  return { ms, z, lane: lane as number, by: by as number };
}

/** The tyres of our own car. */
export class Tyres {
  /** Flat until this run time, ms. */
  until = Number.NEGATIVE_INFINITY;
  private z = Number.NaN;
  /** The strip that has done it already. */
  private done = Number.NaN;

  /** After a step: the car is at world z `z` now, `offset` m from the middle, `half` m wide to each side. True: it has just gone over the strip. */
  step(s: Readonly<Spikes> | undefined, t: number, z: number, offset: number, half: number, ghost: boolean): boolean {
    const was = this.z;
    this.z = z;
    // (Further than a step can go: the car was put somewhere else.)
    if (s === undefined || !lies(s, t) || this.done === s.ms || ghost || !(was < s.z) || !(z >= s.z) || z - was > 10) return false;
    if (Math.abs(offset - ROAD.laneOffset(s.lane, -1)) > ROAD.laneWidth / 2 + half) return false;
    this.done = s.ms;
    this.until = t + SPIKES.flat;
    return true;
  }

  flat(t: number): boolean { return t < this.until; }

  /** Whole tyres after a crash. The strip that had them once does not have them again a few metres later. */
  fresh(): void {
    this.until = Number.NEGATIVE_INFINITY;
    this.z = Number.NaN;
  }

  /** A new run. */
  clear(): void {
    this.fresh();
    this.done = Number.NaN;
  }
}
