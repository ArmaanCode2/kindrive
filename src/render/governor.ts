// Keeps the frame rate on target: what is least missed goes first (on High the shade from the depth of the picture and how fresh the far shadows are, then every
// second picture of the mirror, then what the cars mirror of the world), then the render resolution comes down, and at its end a lower tier is suggested.
//
// With GPU timer queries, "work" is the time the frame actually costs (CPU submission and GPU time).
// With vsync, an overloaded GPU also falls to exactly half rate, so a steady half rate with low work
// means the browser is throttling (Chrome's Energy Saver), and gets a hint instead.
// Without GPU timing, work cannot be measured: the governor only reacts to frames that are actually
// missed, never raises the scale, and cannot tell Energy Saver from overload. Missed means both many long
// frames and a lower average rate: pacing a 75 Hz screen to 60 fps makes every fourth frame 26.7 ms long
// while the average stays at 60.
//
// Stepping a tier back up is only suggested (suggestHigherTier) after a long calm spell; the game does it at
// the start of a run, never mid-drive (switching shadows recompiles shaders), and never above the tier the
// governor stepped down from (raisedTier).
//
// The player's render-scale cap and frame-rate cap (settings) are kept here, across tier changes:
// the scale never goes above the cap (and the cap becomes the floor when it is below the tier's
// minimum), and the budget follows the capped frame rate, so 30 fps by choice is not "half rate".
import { frameRateTarget } from '../core/framePacer';
import type { Tier, TierName } from './quality';

const MOST_DEFENDED = 60;
const WINDOW_MS = 1000;
const DOWN_STEP = 0.08;
const UP_STEP = 0.05;
const QUIET_DECISIONS_TO_RAISE = 3;
/** Steps of `spared`; the last two are there only while cars mirror what stands round them. */
const SPARE_STEPS = 4, SPARE_WITHOUT_LIVE = 2;
const FLOOR_DECISIONS_TO_SUGGEST = 3;
/** Without GPU timing, a p90 frame interval this far over budget means frames are being missed. */
const MISSED_FRAME_FACTOR = 1.4;
/** ...and the average interval must be this far over budget too (about one frame in ten missed). */
const MISSED_AVERAGE_FACTOR = 1.1;
/** One gap this long is a hidden tab or a stall, not a frame: the window starts over. Several in a row are frames. */
const STALL_MS = 500;
/** Calm decisions (one a second) at full scale before a higher tier is suggested. */
const CALM_DECISIONS_TO_RAISE_TIER = 20;
/** Calm: frame work under this share of a 60 fps frame (the start-up benchmark's bar for Low to Mid). */
const CALM_WORK_SHARE = 0.3;

export class Governor {
  scale: number;
  energySaverHint = false;
  suggestLowerTier = false;
  /**
   * What is spared before the picture gets coarser, 0: nothing; from 1 on the shade from the depth (depthShade.ts) and two of three pictures of the far shadows (farShadows.ts), from 2 on every second picture of the mirror,
   * from 3 on most of the work on what the cars mirror, at 4 all of it (liveMirror.ts). Only on a tier that has them.
   */
  spared = 0;
  /** Calm for so long that a higher tier would very likely hold (GPU timing only). */
  suggestHigherTier = false;
  /**
   * The game is showing a drive. Quiet time elsewhere (menu, lobby, a wreck at rest, a pause) says little about
   * driving: it is not counted as calm, but does not undo the calm time counted so far either.
   */
  driving = true;
  /** Some frame of this window was not a drive. */
  private notDriven = false;
  private readonly intervals: number[] = [];
  private readonly works: number[] = [];
  private windowStart = -1;
  private lastWasLong = false;
  private quietDecisions = 0;
  private floorDecisions = 0;
  private calmDecisions = 0;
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
      this.spared = Math.min(this.spared, this.spares);
      this.suggestLowerTier = false;
      this.quietDecisions = this.floorDecisions = 0;
      this.notCalm();
    } else {
      this.restart();
    }
  }

  /** A new run begins. Without GPU timing nothing ever says that there is time again: what was spared after some slow seconds is tried once more now. */
  newRun(): void { if (!this.gpuTiming) this.spared = 0; }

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
    this.notCalm();
  }

  /**
   * Frame rate this governor defends: the tier's, or the player's cap. Above 60 (the screen's rate) it still defends
   * 60: more frames are welcome when there is time for them, but never at the price of a blurred picture.
   */
  get targetFps(): number {
    return Math.min(MOST_DEFENDED, frameRateTarget(this.tier.targetFps, this.fpsCap));
  }

  private get maxScale(): number {
    return Math.min(this.tier.maxRenderScale, this.scaleCap);
  }

  private get minScale(): number {
    return Math.min(this.tier.minRenderScale, this.scaleCap);
  }

  /** How many steps of `spared` this tier has. */
  private get spares(): number {
    return !this.tier.depthShade ? 0 : this.tier.reflection === 'scene' ? SPARE_STEPS : SPARE_WITHOUT_LIVE;
  }

  private restart(): void {
    this.scale = Math.min(this.tier.renderScale, this.scaleCap);
    this.spared = 0;
    this.suggestLowerTier = false;
    this.quietDecisions = this.floorDecisions = 0;
    this.notCalm();
  }

  private notCalm(): void {
    this.calmDecisions = 0;
    this.suggestHigherTier = false;
  }

  /** Record one frame. Decides once per second; returns true when the scale changed. */
  sample(nowMs: number, intervalMs: number, workMs: number): boolean {
    const long = intervalMs > STALL_MS;
    const stall = long && !this.lastWasLong;
    this.lastWasLong = long;
    if (this.windowStart < 0 || stall) {
      this.intervals.length = 0;
      this.works.length = 0;
      this.windowStart = nowMs;
      if (stall) return false;
    }
    if (!this.driving) this.notDriven = true;
    this.intervals.push(intervalMs);
    this.works.push(workMs);
    if (nowMs - this.windowStart < WINDOW_MS) return false;
    const changed = this.decide();
    this.notDriven = false;
    this.intervals.length = 0;
    this.works.length = 0;
    this.windowStart = nowMs;
    return changed;
  }

  private decide(): boolean {
    const budget = 1000 / this.targetFps;
    const before = this.scale;
    if (!this.gpuTiming) {
      const average = this.intervals.reduce((a, b) => a + b, 0) / this.intervals.length;
      if (percentile(this.intervals, 0.9) > budget * MISSED_FRAME_FACTOR && average > budget * MISSED_AVERAGE_FACTOR) this.lower();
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

    if (this.scale >= this.maxScale - 1e-9 && this.spared === 0 && p90Work < (1000 / 60) * CALM_WORK_SHARE) {
      if (!this.notDriven && ++this.calmDecisions >= CALM_DECISIONS_TO_RAISE_TIER) this.suggestHigherTier = true;
    } else {
      this.notCalm();
    }
    if (p90Work > budget * 0.9) {
      this.lower();
    } else if (p90Work < budget * 0.6) {
      this.floorDecisions = 0;
      this.quietDecisions++;
      if (this.quietDecisions >= QUIET_DECISIONS_TO_RAISE) {
        // (First the full resolution, then what was spared, the last first.)
        if (this.scale < this.maxScale - 1e-9) this.scale = Math.min(this.maxScale, this.scale + UP_STEP);
        else if (this.spared > 0) this.spared--;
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
    if (this.spared < this.spares) { this.spared++; return; }
    this.scale = Math.max(this.minScale, this.scale - DOWN_STEP);
    if (this.scale <= this.minScale + 1e-9) {
      this.floorDecisions++;
      if (this.floorDecisions >= FLOOR_DECISIONS_TO_SUGGEST) this.suggestLowerTier = true;
    }
  }
}

/** One step from `current` back toward `droppedFrom` (where the governor stepped down from); null: nothing to undo. */
export function raisedTier(current: TierName, droppedFrom: TierName | null): TierName | null {
  if (droppedFrom === null || current === droppedFrom || current === 'high') return null;
  return current === 'low' ? 'mid' : droppedFrom === 'high' ? 'high' : null;
}

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}
