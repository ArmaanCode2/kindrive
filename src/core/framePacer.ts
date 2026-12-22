// Caps rendering at a target rate on high-refresh displays (120/144 Hz panels would otherwise double
// the GPU load). Frames are scheduled on a steady timeline of due times rather than "time since the
// last frame", so a 144 Hz display averages 60 fps instead of falling to 48. A display only a little
// faster than the target (70-85 Hz for 60 fps) is not paced: leaving out every fourth frame looks worse
// than drawing it. Unless the player chose the rate: a cap is a cap.

/**
 * The frame rate to pace to: the player's frame-rate cap (settings) when set, else the tier's own.
 * A cap of 30 or 60 replaces the tier's target (so 60 on Low means 60); 0 means "the tier's".
 */
export function frameRateTarget(tierFps: number, cap: number): number {
  return cap > 0 ? cap : tierFps;
}

/** Pace only when the display is at least this much faster than the target. */
const PACE_FROM = 1.48;
/** The display's interval is the shortest seen over this many callbacks. */
const REFRESH_WINDOW = 30;
/** Callbacks closer together than this are no refresh interval (several in one frame). */
const SHORTEST_REFRESH_MS = 2;

export class FramePacer {
  private nextDue = -1;
  private lastCall = -1;
  /** The display's refresh interval (0: not known yet), and the measurement going on. */
  private refreshMs = 0;
  private shortest = Infinity;
  private calls = 0;
  private period: number;
  private tierFps: number;
  private cap = 0;

  constructor(maxFps: number, private readonly toleranceMs = 2) {
    this.tierFps = maxFps;
    this.period = 1000 / maxFps;
  }

  /** The tier's rate (30 fps on the Low tier, 60 elsewhere). A player cap set with setCap wins. */
  setMaxFps(fps: number): void {
    this.tierFps = fps;
    this.retime();
  }

  /** The player's frame-rate cap: 30 or 60 replaces the tier's rate, 0 = the tier's. Kept across setMaxFps. */
  setCap(cap: number): void {
    this.cap = cap;
    this.retime();
  }

  get targetFps(): number {
    return frameRateTarget(this.tierFps, this.cap);
  }

  shouldRender(nowMs: number): boolean {
    this.measure(nowMs);
    if (this.nextDue < 0 || nowMs - this.nextDue > this.period * 3) {
      // First frame, or after a stall: restart the timeline instead of bursting make-up frames.
      this.nextDue = nowMs + this.period;
      return true;
    }
    if (this.cap === 0 && this.refreshMs > 0 && this.refreshMs * PACE_FROM > this.period) {
      this.nextDue = nowMs + this.period;
      return true;
    }
    if (nowMs < this.nextDue - this.toleranceMs) return false;
    this.nextDue += this.period;
    if (this.nextDue < nowMs - this.period) this.nextDue = nowMs + this.period;
    return true;
  }

  private measure(nowMs: number): void {
    const d = nowMs - this.lastCall;
    if (this.lastCall >= 0 && d > SHORTEST_REFRESH_MS && d < this.shortest) this.shortest = d;
    this.lastCall = nowMs;
    if (++this.calls < REFRESH_WINDOW) return;
    // A whole multiple of what it was: every frame missed a refresh (a slow spell), the display is the same.
    const ratio = this.refreshMs > 0 ? this.shortest / this.refreshMs : 1;
    const missed = ratio > 1.5 && Math.abs(ratio - Math.round(ratio)) < 0.12;
    if (this.shortest < Infinity && !missed) this.refreshMs = this.shortest;
    this.shortest = Infinity;
    this.calls = 0;
  }

  private retime(): void {
    this.period = 1000 / this.targetFps;
    this.nextDue = -1;
  }
}
