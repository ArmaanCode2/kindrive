// Caps rendering at a target rate on high-refresh displays (120/144 Hz panels would otherwise double
// the GPU load). Frames are scheduled on a steady timeline of due times rather than "time since the
// last frame", so a 144 Hz display averages 60 fps instead of falling to 48.
export class FramePacer {
  private nextDue = -1;
  private period: number;

  constructor(maxFps: number, private readonly toleranceMs = 2) {
    this.period = 1000 / maxFps;
  }

  /** Change the cap (e.g. 30 fps on the Low tier, 60 elsewhere). */
  setMaxFps(fps: number): void {
    this.period = 1000 / fps;
    this.nextDue = -1;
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
}
