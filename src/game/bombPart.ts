// Pass the Bomb: what a driver's page has to do for the room beside driving (multiplayer.ts asks it). Which hits it speaks of and how often, when two
// cars without a direct link were on top of each other for long enough, and at which moments the room needs to know where the car is. Pure; made once,
// nothing is allocated while driving.
import { MAX_PLAYERS } from '../net/protocol';
import { AFTER_ZERO_MS, DRAW_LEAD_MS, holdNow, NEAR_M, NEAR_MS, type BombState, type Hold } from './bomb';

/** The room takes 6 hits a second from a page. We stay under that, and keep some back for those that the bomb has to do with. */
const HITS_A_SECOND = 5, HITS_AT_ONCE = 5, KEPT_BACK = 2;
/** Two who stay on top of each other: the room is told again after so long, ms (it may not have known where one of them was). */
const NEAR_AGAIN_MS = 300;

/** The hold in which the bomb went off in the car of `slot`; null: it has not. */
export function bangOf(b: Readonly<BombState>, slot: number): Readonly<Hold> | null {
  for (let i = b.holds.length - 1; i >= 0; i--) if (b.holds[i].slot === slot && b.holds[i].bang) return b.holds[i];
  return null;
}

/** The time of `slot` with the bomb is up at run time `t`, and the room has not said yet what becomes of it: a last hit may be on its way. */
export function isDue(b: Readonly<BombState>, slot: number, t: number): boolean {
  const h = holdNow(b);
  return h !== null && h.slot === slot && t >= h.zero;
}

/** So long after zero the news of what became of the bomb may still be on their way, ms: the room waits up to 1.5 s for a last hit. */
const BANG_NEWS_MS = 2000;
/**
 * The car of `slot` comes back, or leaps, at `backMs`, after its bomb's time is up: it waits until the room has said what becomes of it. If
 * it went off, the car never comes back. (No news for so long: our line is dead, and it does.)
 */
export function waitsForBang(b: Readonly<BombState>, slot: number, backMs: number, t: number): boolean {
  return isDue(b, slot, backMs) && t < holdNow(b)!.zero + BANG_NEWS_MS;
}

export class BombPart {
  private tokens = HITS_AT_ONCE;
  private tokensAt = Number.NEGATIVE_INFINITY;
  /** Per slot: since when that car and ours are on top of each other, run time (NaN: they are not). */
  private readonly from = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  /** The zero and the draw our place was sent for. */
  private zeroTold = Number.NaN;
  private drawTold = Number.NaN;

  /** A new run. */
  clear(): void {
    this.apart();
    this.zeroTold = this.drawTold = Number.NaN;
  }

  /** Nobody is on top of us. */
  apart(): void { this.from.fill(Number.NaN); }

  /** The room between our car and that of `slot` at run time `t`, m (NaN: they cannot meet now). True: that was long enough, the room is to be told. */
  near(slot: number, gap: number, t: number): boolean {
    if (!(gap < NEAR_M)) { this.from[slot] = Number.NaN; return false; }
    const from = this.from[slot];
    if (from !== from) { this.from[slot] = t; return false; }
    if (t - from < NEAR_MS) return false;
    this.from[slot] = t + NEAR_AGAIN_MS;
    return true;
  }

  /** Whether a hit may go out at `now` (local clock). `ours`: one of the two has the bomb, as far as we know. */
  mayTell(now: number, ours: boolean): boolean {
    this.tokens = Math.min(HITS_AT_ONCE, this.tokens + ((now - this.tokensAt) / 1000) * HITS_A_SECOND);
    this.tokensAt = now;
    if (this.tokens < (ours ? 1 : 1 + KEPT_BACK)) return false;
    this.tokens--;
    return true;
  }

  /** Whether the room needs our place of run time `t` at once: once after zero, and once as the next bomb is drawn. */
  placeDue(b: Readonly<BombState>, t: number): boolean {
    const h = holdNow(b);
    if (h !== null && h.zero !== this.zeroTold && t >= h.zero + AFTER_ZERO_MS) { this.zeroTold = h.zero; return true; }
    if (b.next !== null && b.next !== this.drawTold && t >= b.next - DRAW_LEAD_MS) { this.drawTold = b.next; return true; }
    return false;
  }
}
