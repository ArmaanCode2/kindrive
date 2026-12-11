// Keeps the frame rate on target by changing render resolution first, then suggesting a lower tier.
//
// "Work" is the time the frame actually costs: CPU submission plus GPU time when the browser offers
// timer queries. With vsync, an overloaded GPU also falls to exactly half rate, so a steady half rate
// with low work means the browser is throttling (Chrome's Energy Saver), and gets a hint instead.
// Without GPU timing the two cannot be told apart, so long frames are treated as overload.
import type { Tier } from './quality';

const WINDOW_MS = 1000;
const DOWN_STEP = 0.08;
const UP_STEP = 0.05;
const QUIET_DECISIONS_TO_RAISE = 3;
const FLOOR_DECISIONS_TO_SUGGEST = 3;

export class Governor {
  scale: number;
  energySaverHint = false;
  suggestLowerTier = false;
  private readonly intervals: number[] = [];
  private readonly works: number[] = [];
  private windowStart = -1;
  private quietDecisions = 0;
  private floorDecisions = 0;

  constructor(private tier: Tier, private readonly gpuTiming: boolean) {
    this.scale = tier.renderScale;
  }

  setTier(tier: Tier): void {
    this.tier = tier;
    this.scale = tier.renderScale;
    this.suggestLowerTier = false;
    this.quietDecisions = this.floorDecisions = 0;
  }

  /** Record one frame. Decides once per second; returns true when the scale changed. */
  sample(nowMs: number, intervalMs: number, workMs: number): boolean {
    if (this.windowStart < 0) this.windowStart = nowMs;
    this.intervals.push(intervalMs);
    this.works.push(this.gpuTiming ? workMs : Math.max(workMs, intervalMs * 0.9));
    if (nowMs - this.windowStart < WINDOW_MS) return false;
    const changed = this.decide();
    this.intervals.length = 0;
    this.works.length = 0;
    this.windowStart = nowMs;
    return changed;
  }

  private decide(): boolean {
    const budget = 1000 / this.tier.targetFps;
    const p90Work = percentile(this.works, 0.9);
    const medianInterval = percentile(this.intervals, 0.5);
    const before = this.scale;

    // A steady interval near twice the 60 Hz frame time while the work is small: throttled, not overloaded.
    const halfRate = medianInterval > (1000 / 60) * 1.8 && medianInterval < (1000 / 60) * 2.2;
    this.energySaverHint = this.gpuTiming && halfRate && p90Work < budget * 0.5;
    if (this.energySaverHint) return false;

    if (p90Work > budget * 0.9) {
      this.quietDecisions = 0;
      this.scale = Math.max(this.tier.minRenderScale, this.scale - DOWN_STEP);
      if (this.scale <= this.tier.minRenderScale + 1e-9) {
        this.floorDecisions++;
        if (this.floorDecisions >= FLOOR_DECISIONS_TO_SUGGEST) this.suggestLowerTier = true;
      }
    } else if (p90Work < budget * 0.6) {
      this.floorDecisions = 0;
      this.quietDecisions++;
      if (this.quietDecisions >= QUIET_DECISIONS_TO_RAISE) {
        this.scale = Math.min(this.tier.maxRenderScale, this.scale + UP_STEP);
        this.quietDecisions = 0;
      }
    } else {
      this.quietDecisions = 0;
      this.floorDecisions = 0;
    }
    return this.scale !== before;
  }
}

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}
