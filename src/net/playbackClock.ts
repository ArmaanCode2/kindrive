// The passenger and spectator timeline (plan section 5.9): the whole world is drawn at a playback run
// time a little in the past, so remote cars can be interpolated between real samples.
//
// - Delay target: the latest any car-state sample arrived over the last LATENESS_WINDOW_MS (lateness =
//   local present run time on arrival minus the sample's run time; the worst car counts), plus
//   PLAYBACK_LEAD_MS (two send intervals), clamped to [MIN_PLAYBACK_DELAY_MS, MAX_PLAYBACK_DELAY_MS].
//   When even the latest sample of that window arrives, the two before it are still ahead of playback,
//   so about 3 samples of every car are buffered and one lost or late sample is covered. The window
//   is longer than the bot faults' 5 s stall period, so a stalling link keeps its long delay between
//   stalls; a link that calms down gets its short delay back after the window.
// - Start: until the first sample is observed there is nothing to interpolate, so playback just trails
//   the present by MAX_PLAYBACK_DELAY_MS; on the first advance() after a sample it starts at the delay
//   the samples ask for (a jump forward, never back). A good link is at its short delay at once; a
//   worse one lengthens it at 2% as its late arrivals show up.
// - Playback runs at 98-102% of the frame time while the actual delay (present - playback) moves to the
//   target: an exponential approach (DELAY_TAU_MS) capped at MAX_RATE_DEVIATION, or up to
//   MAX_CATCH_UP_RATE when playback is far behind (after one long stall). It never runs
//   backwards. Two safety nets are the only exceptions to the rate limit: playback more than
//   RESYNC_MS (the longest delay) behind the target (frames not reported while a tab was hidden, a
//   forward clock step) jumps forward to the target at once, and playback never gets closer than
//   MIN_PLAYBACK_DELAY_MS to the present (after a backward clock step it holds still until the present
//   has moved on).
// - Limit: the caller may name a run time playback must not pass yet: a little after the newest sample of the
//   car the camera watches. When that car's data stops coming, the world waits there (like a video
//   buffering) instead of guessing where the car went, and goes on at normal speed from the same spot when
//   the data is back; the delay is longer from then on. It never waits more than MAX_PLAYBACK_DELAY_MS
//   behind the present: a car that never answers does not stop the world. If the data in between is lost for
//   good (the viewer's own connection was down), the caller asks for a resync(): there is nothing to play.
// - Usage: observe() every car-state record of every car as it arrives, advance() once per frame,
//   and reset() when a new run starts (run time starts over; without a reset playback would hold
//   still until the new run caught up with the old playback time).
//
// All state is numbers and typed arrays; observe() and advance() allocate nothing.
import type { PlaybackClock } from './contracts';
import { CAR_STATE_HZ } from './protocol';

/**
 * Playback delay bounds for passengers and spectators (plan section 5.9). The maximum covers links
 * with 300 ms to over 2 s of lateness (a room server on another continent, faults on both ends); riders
 * have no controls, and good links stay at 100-150 ms.
 */
export const MIN_PLAYBACK_DELAY_MS = 80;
export const MAX_PLAYBACK_DELAY_MS = 3000;
/** Playback speed stays within 1 +- this while the delay moves. */
export const MAX_RATE_DEVIATION = 0.02;
/** Further behind the target than this, playback catches up faster, by the excess... */
const FAR_BEHIND_MS = 400;
/** ...up to this rate, reached FAR_BEHIND_MS later. */
export const MAX_CATCH_UP_RATE = 0.1;
/** Delay kept beyond the latest arrival: two send intervals (100 ms at 20 Hz). */
export const PLAYBACK_LEAD_MS = 2 * (1000 / CAR_STATE_HZ);
/** How long a late arrival keeps the delay up. */
export const LATENESS_WINDOW_MS = 10_000;
/** Time constant of the approach to the target delay (below the rate cap). */
export const DELAY_TAU_MS = 500;
/** Playback further behind the target than this jumps forward instead of catching up at 2%. */
export const RESYNC_MS = MAX_PLAYBACK_DELAY_MS;
/** A sample more than this late or early says nothing about the link (a stored state replayed after a welcome). */
export const LATENESS_IGNORE_MS = 5000;

const BUCKET_MS = 1000;
const BUCKETS = LATENESS_WINDOW_MS / BUCKET_MS;

class Clock implements PlaybackClock {
  /** Per-second maximum lateness: bucket id (floor(present / BUCKET_MS)) and its maximum. */
  private readonly bucketId = new Float64Array(BUCKETS);
  private readonly bucketMax = new Float64Array(BUCKETS);
  private target = MAX_PLAYBACK_DELAY_MS;
  private playback = 0;
  private started = false;
  /** A sample has been observed since the start (or reset). */
  private observed = false;
  /** Playback runs from the samples' delay (set on the first advance() after a sample). */
  private anchored = false;
  /** resync() was called: the next advance() jumps to the target. */
  private jump = false;

  constructor() {
    this.bucketId.fill(-Infinity);
  }

  get delayMs(): number {
    return this.target;
  }

  observe(sampleRunMs: number, presentRunMs: number): void {
    const late = presentRunMs - sampleRunMs;
    // Also rejects NaN.
    if (!(late >= -LATENESS_IGNORE_MS && late <= LATENESS_IGNORE_MS)) return;
    const id = Math.floor(presentRunMs / BUCKET_MS);
    const slot = ((id % BUCKETS) + BUCKETS) % BUCKETS;
    if (this.bucketId[slot] !== id) {
      this.bucketId[slot] = id;
      this.bucketMax[slot] = late;
    } else if (late > this.bucketMax[slot]) {
      this.bucketMax[slot] = late;
    }
    this.observed = true;
    this.updateTarget(presentRunMs);
  }

  advance(presentRunMs: number, frameMs: number, limitRunMs = Infinity): number {
    if (!Number.isFinite(presentRunMs)) return this.playback;
    this.updateTarget(presentRunMs);
    if (!this.anchored) {
      // Trailing the present by the longest delay until a sample shows the delay the link needs;
      // the target only ever shortens it, so starting from it is a jump forward.
      const p = presentRunMs - this.target;
      if (!this.started || p > this.playback) this.playback = p;
      this.started = true;
      this.anchored = this.observed;
      return this.playback;
    }
    const step = frameMs > 0 && frameMs < Infinity ? frameMs : 0;
    let next = this.playback + step;
    // Positive: playback is further behind than the target, so it runs a little faster.
    const err = presentRunMs - next - this.target;
    let corr = err * (1 - Math.exp(-step / DELAY_TAU_MS));
    const far = Math.min(1, Math.max(0, err / FAR_BEHIND_MS - 1));
    const cap = (MAX_RATE_DEVIATION + (MAX_CATCH_UP_RATE - MAX_RATE_DEVIATION) * far) * step;
    if (corr > cap) corr = cap;
    else if (corr < -cap) corr = -cap;
    next += corr;
    if (presentRunMs - next > this.target + RESYNC_MS) next = presentRunMs - this.target;
    if (presentRunMs - next < MIN_PLAYBACK_DELAY_MS) next = presentRunMs - MIN_PLAYBACK_DELAY_MS;
    if (this.jump) {
      this.jump = false;
      next = Math.max(next, presentRunMs - this.target);
    }
    if (next > limitRunMs) next = Math.max(limitRunMs, presentRunMs - MAX_PLAYBACK_DELAY_MS);
    if (next > this.playback) this.playback = next;
    return this.playback;
  }

  resync(): void {
    this.jump = true;
  }

  reset(): void {
    this.jump = false;
    this.bucketId.fill(-Infinity);
    this.target = MAX_PLAYBACK_DELAY_MS;
    this.playback = 0;
    this.started = false;
    this.observed = false;
    this.anchored = false;
  }

  /** Target from the buckets within the window around presentRunMs; unchanged if there are none. */
  private updateTarget(presentRunMs: number): void {
    const cur = Math.floor(presentRunMs / BUCKET_MS);
    let hi = -Infinity;
    for (let i = 0; i < BUCKETS; i++) {
      const age = cur - this.bucketId[i];
      if (age > -BUCKETS && age < BUCKETS && this.bucketMax[i] > hi) hi = this.bucketMax[i];
    }
    if (hi === -Infinity) return;
    const t = hi + PLAYBACK_LEAD_MS;
    this.target = t < MIN_PLAYBACK_DELAY_MS ? MIN_PLAYBACK_DELAY_MS : t > MAX_PLAYBACK_DELAY_MS ? MAX_PLAYBACK_DELAY_MS : t;
  }
}

export function createPlaybackClock(): PlaybackClock {
  return new Clock();
}
