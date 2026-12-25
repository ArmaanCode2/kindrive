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
// - Standstill: places that come more than FAR_BEHIND_MS later than the line's own calm seconds ask for are
//   those of a line that stood still, and they arrive in one go. They are no news about the line afterwards, so
//   they are kept out of the calm seconds: once places have come evenly for EVEN_MS, the delay is what it was
//   before. A guide who sees the road seconds late warns too late. But a line that stands still again within
//   AGAIN_MS will go on doing so: then the delay that the longer of the last two needs is kept until it has
//   been quiet for that long, or it would go up and down with every one of them (with the shorter one it did, where
//   long and short ones take turns). A line whose places keep coming late
//   for longer than the window has changed, and they count as calm ones. A silence says nothing of that kind: what
//   comes first after one was held up. So it does not count as time the line was late, and as long as nobody
//   knows what is usual (the start) the first places are judged by those after them.
// - Start: until the first sample is observed there is nothing to interpolate, so playback just trails
//   the present by MAX_PLAYBACK_DELAY_MS; on the first advance() after a sample it starts at the delay
//   the samples ask for (a jump forward, never back). A good link is at its short delay at once; a
//   worse one lengthens it at 2% as its late arrivals show up.
// - Playback runs at 98-102% of the frame time while the actual delay (present - playback) moves to the
//   target: an exponential approach (DELAY_TAU_MS) capped at MAX_RATE_DEVIATION. Once it is far behind
//   (more than FAR_BEHIND_MS, after a standstill) it runs faster until it is there: by CATCH_UP_RATE, and by
//   MAX_CATCH_UP_RATE while what it shows is older than VERY_LATE_MS (nobody has any use for a calm picture that is
//   seconds old). It gets faster and slower little by little, so nothing jerks. It never runs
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
// All state is numbers and typed arrays; observe() and advance() allocate nothing. They are kept small, and what does
// the work takes and gives no numbers: the engine puts a number that is handed to or from a big function into an object.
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
/** Further behind the target than this, playback catches up faster until it is there. So much later than usual, places are those of a standstill. */
export const FAR_BEHIND_MS = 400;
/** ...by this much of real time, and by this much while it is more than VERY_LATE_MS behind the present... */
export const CATCH_UP_RATE = 0.3;
export const MAX_CATCH_UP_RATE = 0.5;
export const VERY_LATE_MS = 1000;
/** ...gained and lost little by little: this much in a millisecond. */
export const CATCH_UP_GAIN = CATCH_UP_RATE / 500;
/** Places have to come evenly for so long before a standstill counts as over: fifteen from every car. */
export const EVEN_MS = 750;
/** A line that comes back does so in bursts: a new late one within this of the first belongs to the same standstill. */
const SAME_MS = 4000;
/** Another standstill within this of the last: the line will go on like that. */
export const AGAIN_MS = 12_000;
/** What comes right after the latest late place belongs to its burst, however late it is itself. */
const TAIL_MS = 150;
/** Delay kept beyond the latest arrival: two send intervals (100 ms at 20 Hz). */
export const PLAYBACK_LEAD_MS = 2 * (1000 / CAR_STATE_HZ);
/** How long a late arrival keeps the delay up. */
export const LATENESS_WINDOW_MS = 10_000;
/** Time constant of the approach to the target delay (below the rate cap). */
export const DELAY_TAU_MS = 500;
/** Playback further behind the target than this jumps forward instead of catching up. */
export const RESYNC_MS = MAX_PLAYBACK_DELAY_MS;
/** A sample more than this late or early says nothing about the link (a stored state replayed after a welcome). */
export const LATENESS_IGNORE_MS = 5000;

const BUCKET_MS = 1000;
const BUCKETS = LATENESS_WINDOW_MS / BUCKET_MS;

class Clock implements PlaybackClock {
  /** Per-second maximum lateness: bucket id (floor(present / BUCKET_MS)) and its maximum. */
  private readonly bucketId = new Float64Array(BUCKETS);
  private readonly bucketMax = new Float64Array(BUCKETS);
  /** The same without what a standstill held up (-Infinity: nothing else came), and the latest known maximum of that. */
  private readonly calmMax = new Float64Array(BUCKETS);
  private usual = Infinity;
  /** A standstill: its late places still come, or have not been over for long enough. */
  private standstill = false;
  /** Present run time of its first late place (after the latest silence in it), and of its latest one. */
  private since = -Infinity;
  private lateAt = -Infinity;
  /** Present run time of the latest place of all. */
  private came = -Infinity;
  /** How late its latest place was, and that of the one shortly before it (-Infinity: there was none). */
  private peak = -Infinity;
  private peakBefore = -Infinity;
  private target = MAX_PLAYBACK_DELAY_MS;
  private playback = 0;
  private started = false;
  /** A sample has been observed since the start (or reset). */
  private observed = false;
  /** Playback runs from the samples' delay (set on the first advance() after a sample). */
  private anchored = false;
  /** Far behind: playback catches up quickly until it is there. How much faster or slower than real time it may run now. */
  private hurry = false;
  private pace = MAX_RATE_DEVIATION;
  /** resync() was called: the next advance() jumps to the target. */
  private jump = false;
  /** What the call that is under way was given: present run time, the place's lateness, the picture's time, the limit. */
  private now = 0;
  private late = 0;
  private step = 0;
  private limit = Infinity;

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
    this.now = presentRunMs;
    this.late = late;
    this.take();
    this.updateTarget();
  }

  advance(presentRunMs: number, frameMs: number, limitRunMs = Infinity): number {
    if (!Number.isFinite(presentRunMs)) return this.playback;
    this.now = presentRunMs;
    this.step = frameMs > 0 && frameMs < Infinity ? frameMs : 0;
    this.limit = limitRunMs;
    this.updateTarget();
    this.move();
    return this.playback;
  }

  /** A place has come: into the seconds of the window, and is it one of a standstill? */
  private take(): void {
    const { now, late } = this, id = Math.floor(now / BUCKET_MS), slot = ((id % BUCKETS) + BUCKETS) % BUCKETS;
    this.observed = true;
    if (this.bucketId[slot] !== id) {
      this.bucketId[slot] = id;
      this.bucketMax[slot] = this.calmMax[slot] = -Infinity;
    }
    if (late > this.bucketMax[slot]) this.bucketMax[slot] = late;
    if (now - this.came > EVEN_MS) {
      if (this.usual === Infinity) {
        this.standstill = true;
        this.lateAt = now;
      }
      if (this.standstill) this.since = now;
    }
    this.came = now;
    if (late > this.usual + FAR_BEHIND_MS && !(this.standstill && now - this.since > LATENESS_WINDOW_MS)) {
      if (!this.standstill && now - this.since > SAME_MS) {
        this.peakBefore = now - this.lateAt < AGAIN_MS ? this.peak : -Infinity;
        this.peak = -Infinity;
        this.since = now;
      }
      this.standstill = true;
      this.lateAt = now;
      if (late > this.peak) this.peak = late;
    } else if (now - this.lateAt > TAIL_MS) {
      if (late > this.calmMax[slot]) this.calmMax[slot] = late;
      if (now - this.lateAt >= EVEN_MS) this.standstill = false;
    }
  }

  /** One picture further. */
  private move(): void {
    const { now, step } = this;
    if (!this.anchored) {
      // Trailing the present by the longest delay until a sample shows the delay the link needs;
      // the target only ever shortens it, so starting from it is a jump forward.
      const p = now - this.target;
      if (!this.started || p > this.playback) this.playback = p;
      this.started = true;
      this.anchored = this.observed;
      return;
    }
    let next = this.playback + step;
    // Positive: playback is further behind than the target, so it runs a little faster.
    const err = now - next - this.target;
    let corr = err * (1 - Math.exp(-step / DELAY_TAU_MS));
    // (It ends where the approach itself is as slow as the usual cap: no step in the speed there.)
    if (err > FAR_BEHIND_MS) this.hurry = true;
    else if (err < MAX_RATE_DEVIATION * DELAY_TAU_MS) this.hurry = false;
    if (this.hurry) {
      const rate = now - next > VERY_LATE_MS ? MAX_CATCH_UP_RATE : CATCH_UP_RATE, gain = CATCH_UP_GAIN * step;
      this.pace = this.pace < rate ? Math.min(rate, this.pace + gain) : Math.max(rate, this.pace - gain);
    } else this.pace = MAX_RATE_DEVIATION;
    const cap = this.pace * step;
    if (corr > cap) corr = cap;
    else if (corr < -cap) corr = -cap;
    next += corr;
    if (now - next > this.target + RESYNC_MS) next = now - this.target;
    if (now - next < MIN_PLAYBACK_DELAY_MS) next = now - MIN_PLAYBACK_DELAY_MS;
    if (this.jump) {
      this.jump = false;
      next = Math.max(next, now - this.target);
    }
    if (next > this.limit) {
      next = Math.max(this.limit, now - MAX_PLAYBACK_DELAY_MS);
      this.pace = MAX_RATE_DEVIATION; // (after the wait it starts gently again)
    }
    if (next > this.playback) this.playback = next;
  }

  resync(): void {
    this.jump = true;
  }

  reset(): void {
    this.jump = this.hurry = this.standstill = false;
    this.pace = MAX_RATE_DEVIATION;
    this.usual = Infinity;
    this.since = this.lateAt = this.came = this.peak = this.peakBefore = -Infinity;
    this.bucketId.fill(-Infinity);
    this.target = MAX_PLAYBACK_DELAY_MS;
    this.playback = 0;
    this.started = false;
    this.observed = false;
    this.anchored = false;
  }

  /** Target from the buckets within the window around the present; unchanged if there are none. */
  private updateTarget(): void {
    const now = this.now, cur = Math.floor(now / BUCKET_MS);
    let hi = -Infinity, calm = -Infinity;
    for (let i = 0; i < BUCKETS; i++) {
      const age = cur - this.bucketId[i];
      if (!(age > -BUCKETS && age < BUCKETS)) continue;
      if (this.bucketMax[i] > hi) hi = this.bucketMax[i];
      if (this.calmMax[i] > calm) calm = this.calmMax[i];
    }
    if (hi === -Infinity) return;
    if (calm > -Infinity) {
      this.usual = calm;
      if (!this.standstill) {
        const longer = this.peakBefore > -Infinity ? Math.max(this.peak, this.peakBefore) : -Infinity;
        hi = longer > calm && now - this.lateAt < AGAIN_MS ? longer : calm;
      }
    }
    const t = hi + PLAYBACK_LEAD_MS;
    this.target = t < MIN_PLAYBACK_DELAY_MS ? MIN_PLAYBACK_DELAY_MS : t > MAX_PLAYBACK_DELAY_MS ? MAX_PLAYBACK_DELAY_MS : t;
  }
}

export function createPlaybackClock(): PlaybackClock {
  return new Clock();
}
