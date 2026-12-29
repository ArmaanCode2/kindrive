// Pass the Bomb: what is to be seen and heard of the bomb at one moment. The picture (render/bombScene.ts), the sign (ui/bombView.ts),
// the ticking and the gamepad all ask this one, so they never get out of step. A driver asks for now, whoever rides or watches for the
// time of their picture. Pure; made once, nothing is allocated for a picture.
//
// News travel: a page hears of a pass a tenth of a second or more after the hit. The bomb never jumps for that: it sets off when the
// page knows, and is a little faster on its way, but lands no sooner than FLIGHT_LEAST_MS later.
import { FUSE_MS, holdAt, type BombState, type Hold } from './bomb';

/** From roof to roof, and the least it takes when the news come late. */
export const FLIGHT_MS = 700;
export const FLIGHT_LEAST_MS = 300;
/** A new bomb drops on the roof of whoever was drawn, for so long. */
export const DROP_MS = 600;
/** A bang is talked about for so long. */
const BANG_MS = 6000;
/** From here on it ticks faster, s before zero: from one tick a second to MOST. */
const FASTER_S = 15, MOST = 9;

/** Ticks a second with `left` s to go. */
export const tickRate = (left: number): number => { const u = Math.min(1, Math.max(0, 1 - left / FASTER_S)); return 1 + (MOST - 1) * u * u; };
/** How many ticks are still to come with `left` s to go: the same for everybody, however long ago they came in. */
export function ticksLeft(left: number): number {
  const l = Math.max(0, left), near = Math.min(l, FASTER_S), u = 1 - near / FASTER_S;
  return l + ((MOST - 1) * FASTER_S * (1 - u * u * u)) / 3;
}

export class BombShow {
  /** Who has it (-1: nobody), and since when they had it, run time. */
  holder = -1;
  since = 0;
  /** On its way: from whose roof (-1: it was drawn and drops from above), and how far, 0..1 (1: it lies on the roof). */
  from = -1;
  flight = 1;
  /** Until zero, ms, and as a share of the whole timer of this holder. At nought the room may still wait for news of a hit: then `late`. */
  left = 0;
  share = 0;
  late = false;
  /** Goes up by one with each tick; and how long ago the last one was, as a share of the time between two, 0..1. */
  tick = 0;
  beat = 0;
  /** The last bang: whose car, its run time, and how long ago, ms (NaN: none lately). */
  banged = -1;
  bangMs = Number.NaN;
  bangAgo = Number.NaN;
  /** Until the next bomb is drawn, ms (NaN: none is to come). */
  nextIn = Number.NaN;
  /** The newest hold this page has seen, and when it did, run time of its picture. */
  private seenMs = Number.NaN;
  private seenAt = 0;

  clear(): void {
    this.holder = this.from = this.banged = -1;
    this.flight = 1;
    this.left = this.share = this.tick = this.beat = this.since = 0;
    this.late = false;
    this.bangMs = this.bangAgo = this.nextIn = this.seenMs = Number.NaN;
  }

  /** The state of the bomb as the room says it, at run time `t` (null: no such run). */
  at(b: Readonly<BombState> | null, t: number): void {
    if (b === null || !(t === t)) { this.clear(); return; }
    const h = holdAt(b, t);
    this.lastBang(b, t);
    this.nextIn = h === null && b.next !== null && b.won < 0 ? Math.max(0, b.next - t) : Number.NaN;
    if (h === null) {
      this.holder = this.from = -1;
      this.flight = 1;
      this.left = this.share = 0;
      this.late = false;
      return;
    }
    if (h.ms !== this.seenMs) { this.seenMs = h.ms; this.seenAt = t; }
    this.holder = h.slot;
    this.since = h.ms;
    this.from = h.by;
    this.flight = this.way(h, t);
    this.left = Math.max(0, h.zero - t);
    this.share = Math.min(1, this.left / Math.max(1, h.zero - h.ms));
    this.late = t >= h.zero;
    const n = ticksLeft(this.left / 1000), whole = Math.ceil(n);
    this.tick = Math.max(0, ticksWhole - whole);
    this.beat = this.late ? 0 : whole - n;
  }

  /** How far it is on its way. */
  private way(h: Readonly<Hold>, t: number): number {
    const long = h.by < 0 ? DROP_MS : FLIGHT_MS, from = Math.max(h.ms, Math.min(this.seenAt, t)), to = Math.max(h.ms + long, from + FLIGHT_LEAST_MS);
    // (Whoever comes in later than that sees it lie there.)
    if (this.seenAt > h.ms + 2 * long) return 1;
    return Math.min(1, Math.max(0, (t - from) / (to - from)));
  }

  private lastBang(b: Readonly<BombState>, t: number): void {
    this.banged = -1;
    this.bangMs = this.bangAgo = Number.NaN;
    for (let i = b.holds.length - 1; i >= 0; i--) {
      const h = b.holds[i];
      if (!h.bang || h.end === undefined || t < h.end) continue;
      if (t - h.end < BANG_MS) { this.banged = h.slot; this.bangMs = h.end; this.bangAgo = t - h.end; }
      return;
    }
  }
}

/** More ticks than any timer has: `tick` counts up from here. */
const ticksWhole = Math.ceil(ticksLeft(FUSE_MS / 1000)) + 1;
