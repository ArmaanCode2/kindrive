// Caps rendering at a target rate on high-refresh displays (120/144 Hz panels would otherwise double
// the GPU load). Frames are scheduled on a steady timeline of due times rather than "time since the
// last frame", so a 144 Hz display averages 60 fps instead of falling to 48.

/**
 * The frame rate to pace to: the player's frame-rate cap (settings) when set, else the tier's own.
 * A cap of 30 or 60 replaces the tier's target (so 60 on Low means 60); 0 means "the tier's".
 */
export function frameRateTarget(tierFps: number, cap: number): number {
  return cap > 0 ? cap : tierFps;
}

export class FramePacer {
  private nextDue = -1;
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
    if (this.nextDue < 0 || nowMs - this.nextDue > this.period * 3) {
      // First frame, or after a stall: restart the timeline instead of bursting make-up frames.
      this.nextDue = nowMs + this.period;
      return true;
    }
    if (nowMs < this.nextDue - this.toleranceMs) return false;
    this.nextDue += this.period;
    if (this.nextDue < nowMs - this.period) this.nextDue = nowMs + this.period;
    return true;
  }

  private retime(): void {
    this.period = 1000 / this.targetFps;
    this.nextDue = -1;
  }
}
