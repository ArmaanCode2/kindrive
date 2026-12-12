// Keeps the frame rate on target by changing render resolution first, then suggesting a lower tier.
//
// With GPU timer queries, "work" is the time the frame actually costs (CPU submission and GPU time).
// With vsync, an overloaded GPU also falls to exactly half rate, so a steady half rate with low work
// means the browser is throttling (Chrome's Energy Saver), and gets a hint instead.
// Without GPU timing, work cannot be measured: the governor only reacts to frames that are actually
// missed (p90 interval well over budget, beyond vsync and pacing jitter), never raises the scale, and
// cannot tell Energy Saver from overload.
//
// The player's render-scale cap and frame-rate cap (settings) are kept here, across tier changes:
// the scale never goes above the cap (and the cap becomes the floor when it is below the tier's
// minimum), and the budget follows the capped frame rate, so 30 fps by choice is not "half rate".
import { frameRateTarget } from '../core/framePacer';
import type { Tier } from './quality';

const WINDOW_MS = 1000;
const DOWN_STEP = 0.08;
const UP_STEP = 0.05;
const QUIET_DECISIONS_TO_RAISE = 3;
const FLOOR_DECISIONS_TO_SUGGEST = 3;
/** Without GPU timing, a p90 frame interval this far over budget means frames are being missed. */
const MISSED_FRAME_FACTOR = 1.4;

export class Governor {
  scale: number;
  energySaverHint = false;
  suggestLowerTier = false;
  private readonly intervals: number[] = [];
  private readonly works: number[] = [];
  private windowStart = -1;
  private quietDecisions = 0;
  private floorDecisions = 0;
  private scaleCap = 1;
  private fpsCap = 0;

  constructor(private tier: Tier, private readonly gpuTiming: boolean) {
    this.scale = tier.renderScale;
  }

  /**
   * A new tier starts from its own render scale. With keepScale (an option-only change such as shadows
   * or view distance, same tier) the scale the governor has adapted to is kept, clamped to the range;
   * restarting at the tier's start (Low starts at its maximum) would drop frames for seconds on a weak
   * machine after every settings change.
   */
  setTier(tier: Tier, options?: { keepScale?: boolean }): void {
    this.tier = tier;
    if (options?.keepScale) {
      this.scale = Math.min(this.maxScale, Math.max(this.minScale, this.scale));
      this.suggestLowerTier = false;
      this.quietDecisions = this.floorDecisions = 0;
    } else {
      this.restart();
    }
  }

  /**
   * The player's render-scale cap (0.5..1). The adapted scale is kept, clamped under a lower cap. A
   * raised cap lifts the scale only when the old cap was what held it (without GPU timing the governor
   * never raises the scale by itself); a scale lowered for load stays where it is.
   * Returns true when the scale changed (the caller resizes).
   */
  setScaleCap(cap: number): boolean {
    const before = this.scale;
    const heldByCap = before >= this.maxScale - 1e-9;
    this.scaleCap = cap;
    const target = heldByCap ? Math.min(this.tier.renderScale, cap) : before;
    this.scale = Math.min(this.maxScale, Math.max(this.minScale, target));
    return this.scale !== before;
  }

  /** The player's frame-rate cap: 30 or 60 replaces the tier's target, 0 = the tier's own. */
  setFpsCap(cap: number): void {
    this.fpsCap = cap;
    this.energySaverHint = false;
    this.quietDecisions = this.floorDecisions = 0;
  }

  /** Frame rate this governor defends: the tier's, or the player's cap. */
  get targetFps(): number {
    return frameRateTarget(this.tier.targetFps, this.fpsCap);
  }

  private get maxScale(): number {
    return Math.min(this.tier.maxRenderScale, this.scaleCap);
  }

  private get minScale(): number {
    return Math.min(this.tier.minRenderScale, this.scaleCap);
  }

  private restart(): void {
    this.scale = Math.min(this.tier.renderScale, this.scaleCap);
    this.suggestLowerTier = false;
    this.quietDecisions = this.floorDecisions = 0;
  }

  /** Record one frame. Decides once per second; returns true when the scale changed. */
  sample(nowMs: number, intervalMs: number, workMs: number): boolean {
    if (this.windowStart < 0) this.windowStart = nowMs;
    this.intervals.push(intervalMs);
    this.works.push(workMs);
    if (nowMs - this.windowStart < WINDOW_MS) return false;
    const changed = this.decide();
    this.intervals.length = 0;
    this.works.length = 0;
    this.windowStart = nowMs;
    return changed;
  }

  private decide(): boolean {
    const budget = 1000 / this.targetFps;
    const before = this.scale;
    if (!this.gpuTiming) {
      if (percentile(this.intervals, 0.9) > budget * MISSED_FRAME_FACTOR) this.lower();
      else this.floorDecisions = 0;
      return this.scale !== before;
    }

    const p90Work = percentile(this.works, 0.9);
    const medianInterval = percentile(this.intervals, 0.5);
    // A steady interval near twice the tier's own frame time while the work is small: throttled, not
    // overloaded. (Low already paces at 30 fps, so its normal 33 ms frames are not "half rate".)
    const halfRate = medianInterval > budget * 1.8 && medianInterval < budget * 2.2;
    this.energySaverHint = halfRate && p90Work < budget * 0.5;
    if (this.energySaverHint) return false;

    if (p90Work > budget * 0.9) {
      this.lower();
    } else if (p90Work < budget * 0.6) {
      this.floorDecisions = 0;
      this.quietDecisions++;
      if (this.quietDecisions >= QUIET_DECISIONS_TO_RAISE) {
        this.scale = Math.min(this.maxScale, this.scale + UP_STEP);
        this.quietDecisions = 0;
      }
    } else {
      this.quietDecisions = 0;
      this.floorDecisions = 0;
    }
    return this.scale !== before;
  }

  private lower(): void {
    this.quietDecisions = 0;
    this.scale = Math.max(this.minScale, this.scale - DOWN_STEP);
    if (this.scale <= this.minScale + 1e-9) {
      this.floorDecisions++;
      if (this.floorDecisions >= FLOOR_DECISIONS_TO_SUGGEST) this.suggestLowerTier = true;
    }
  }
}

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}
