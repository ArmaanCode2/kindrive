// One stream of positions per player (P5). A frame can arrive twice, directly and as the room's copy, up to seconds
// apart, and direct frames can overtake each other. Only the first arrival of the newest frame may go on: late
// copies would make the trackers believe the sender's counter restarted (the car would jump back) and would
// lengthen the riders' viewing delay.
//
// Order is the sender's physics tick, which never starts over while their page lives; a new page (link id) or a new
// run starts a new stream (reset). Nothing here allocates after construction.
import { CAR_FLAG, MAX_PLAYERS } from './protocol';

/**
 * Nothing accepted for this long, and this many older frames in a row: the stream did start over after all. Far
 * longer than any way through the room takes: when a link dies, everything on its way there is older too.
 */
export const STUCK_MS = 30_000;
export const STUCK_FRAMES = 5;

export class ArrivalFilter {
  private readonly tick = new Int32Array(MAX_PLAYERS).fill(-1);
  private readonly runMs = new Float64Array(MAX_PLAYERS);
  private readonly paused = new Uint8Array(MAX_PLAYERS);
  private readonly at = new Float64Array(MAX_PLAYERS);
  private readonly older = new Uint8Array(MAX_PLAYERS);

  /** Whether this frame is news. `now`: local time, ms. */
  accept(slot: number, tick: number, runMs: number, flags: number, now: number): boolean {
    const paused = (flags & CAR_FLAG.PAUSED) !== 0 ? 1 : 0;
    const last = this.tick[slot];
    if (last >= 0) {
      const d = (tick - last) & 0xffff;
      // The same step again counts only when the tab was hidden in it (PAUSED appears): never the other way
      // round, or a late copy would set a paused car going again.
      const news = d === 0 ? runMs > this.runMs[slot] || (runMs === this.runMs[slot] && paused > this.paused[slot]) : d < 0x8000;
      if (!news) {
        if (d === 0 || ++this.older[slot] < STUCK_FRAMES || now - this.at[slot] < STUCK_MS) return false;
      }
    }
    this.older[slot] = 0;
    this.tick[slot] = tick & 0xffff;
    this.runMs[slot] = runMs;
    this.paused[slot] = paused;
    this.at[slot] = now;
    return true;
  }

  reset(slot: number): void {
    this.tick[slot] = -1;
    this.older[slot] = 0;
  }

  resetAll(): void {
    for (let i = 0; i < MAX_PLAYERS; i++) this.reset(i);
  }
}
