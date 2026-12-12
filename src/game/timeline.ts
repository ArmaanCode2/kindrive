// One-off room events (P3: the horn) on the player's own timeline. The room stamps an event with the
// server time it happened (`at`); a driver plays it on the present run time (at once, give or take the
// trip), while riders and spectators, who watch the world PLAYBACK delay in the past, play it when their
// playback time reaches it, so the honk matches the car they see. Fixed capacity, no allocation.

/** Events waiting at once; more than this and the oldest go. */
export const EVENT_CAPACITY = 16;
/** An event this far behind the timeline is dropped instead of played late (hidden tab, stall). */
export const EVENT_MAX_LATE_MS = 2000;

/** Run time of an event: its server time minus the run's t0. */
export function eventRunMs(atServerMs: number, runT0: number): number {
  return atServerMs - runT0;
}

export class EventQueue {
  private readonly times = new Float64Array(EVENT_CAPACITY);
  private readonly cars = new Int32Array(EVENT_CAPACITY);
  private count = 0;

  get size(): number {
    return this.count;
  }

  /** Queue an event at run time `runMs` for car `car` (a driver's player id). */
  push(runMs: number, car: number): void {
    if (this.count === EVENT_CAPACITY) this.removeAt(this.oldest());
    this.times[this.count] = runMs;
    this.cars[this.count] = car;
    this.count++;
  }

  /**
   * Call `play(car)` for every event at or before `timelineMs`, earliest first, and drop them; events more
   * than EVENT_MAX_LATE_MS behind are dropped silently. A NaN timeline (no run clock yet) plays them all.
   */
  drain(timelineMs: number, play: (car: number) => void): void {
    const all = Number.isNaN(timelineMs);
    for (;;) {
      let pick = -1;
      for (let i = 0; i < this.count; i++) {
        if (!all && this.times[i] > timelineMs) continue;
        if (pick < 0 || this.times[i] < this.times[pick]) pick = i;
      }
      if (pick < 0) return;
      const late = all ? 0 : timelineMs - this.times[pick];
      const car = this.cars[pick];
      this.removeAt(pick);
      if (late <= EVENT_MAX_LATE_MS) play(car);
    }
  }

  clear(): void {
    this.count = 0;
  }

  private oldest(): number {
    let k = 0;
    for (let i = 1; i < this.count; i++) if (this.times[i] < this.times[k]) k = i;
    return k;
  }

  private removeAt(i: number): void {
    const last = --this.count;
    this.times[i] = this.times[last];
    this.cars[i] = this.cars[last];
  }
}
