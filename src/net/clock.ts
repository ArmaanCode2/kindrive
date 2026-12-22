// Session clock: an estimate of the room server's clock over a monotonic local clock, NTP-style
// (RFC 5905). The offset comes from the lowest-round-trip sample in a 16-sample window (the one with
// the least queuing); corrections under 50 ms are slewed at no more than 1% of elapsed time, so the
// session clock never jumps or runs backwards for them, and larger ones are stepped. A sample that cannot
// be true together with the best one (the local clock stood still while the computer slept) starts the
// window afresh.
import type { SessionClock } from './contracts';

/** Samples kept; with one ping every 10 s this is the last ~2.5 minutes. */
export const CLOCK_WINDOW = 16;
/** Corrections smaller than this are slewed, larger ones stepped. */
export const CLOCK_STEP_MS = 50;
/** Maximum slew: offset change per ms of local time. */
export const CLOCK_SLEW_RATE = 0.01;
/** A round trip longer than this is not a usable sample. */
const MAX_RTT_MS = 60_000;

class Clock implements SessionClock {
  private readonly offsets = new Float64Array(CLOCK_WINDOW);
  private readonly rtts = new Float64Array(CLOCK_WINDOW);
  private count = 0;
  private next = 0;
  /** Offset in use (server - local), moving towards `target` while slewing. */
  private offset: number;
  private target: number;
  private lastLocal: number;
  private rtt = 0;
  private hasSample = false;

  constructor(private readonly localNow: () => number) {
    const local = localNow();
    this.lastLocal = local;
    // Before the first sample, fall back to the wall clock so now() is at least a plausible epoch time.
    this.offset = Date.now() - local;
    this.target = this.offset;
  }

  get synced(): boolean {
    return this.hasSample;
  }

  get rttMs(): number {
    return this.rtt;
  }

  now(): number {
    const local = this.localNow();
    this.advance(local);
    return local + this.offset;
  }

  addSample(t1: number, t2: number, t4: number): void {
    const rtt = t4 - t1;
    if (!(rtt >= 0 && rtt <= MAX_RTT_MS) || !Number.isFinite(t2)) return;
    // The server stamps one time for receive and send (T2 = T3).
    const offset = t2 - (t1 + t4) / 2;
    // A sample is off by at most half its round trip. Further apart than two samples allow, plus drift and
    // rounding: one of the clocks moved in between, and everything before is about the old one.
    if (this.count > 0) {
      const b = this.best();
      if (Math.abs(offset - this.offsets[b]) > (rtt + this.rtts[b]) / 2 + CLOCK_STEP_MS) this.count = 0;
    }
    this.offsets[this.next] = offset;
    this.rtts[this.next] = rtt;
    this.next = (this.next + 1) % CLOCK_WINDOW;
    if (this.count < CLOCK_WINDOW) this.count++;

    const best = this.best();
    this.advance(this.localNow());
    this.target = this.offsets[best];
    this.rtt = this.rtts[best];
    if (!this.hasSample || Math.abs(this.target - this.offset) >= CLOCK_STEP_MS) this.offset = this.target;
    this.hasSample = true;
  }

  /** Slot of the lowest round trip in the window; on a tie the newest sample wins. */
  private best(): number {
    let best = -1;
    for (let i = 0; i < this.count; i++) {
      const slot = (this.next - this.count + i + CLOCK_WINDOW) % CLOCK_WINDOW;
      if (best < 0 || this.rtts[slot] <= this.rtts[best]) best = slot;
    }
    return best;
  }

  /** Apply the slew for the local time elapsed since the last call (path-independent). */
  private advance(local: number): void {
    const dt = local - this.lastLocal;
    this.lastLocal = local;
    if (!(dt > 0)) return;
    const max = dt * CLOCK_SLEW_RATE;
    const d = this.target - this.offset;
    this.offset += d > max ? max : d < -max ? -max : d;
  }
}

/** Session clock over a monotonic local clock (performance.now in the browser). */
export function createSessionClock(localNow: () => number): SessionClock {
  return new Clock(localNow);
}
