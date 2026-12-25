// When the car was where physics has it, on the run clock: that is what others need to know to draw it.
//
// The run clock follows the shared clock in every picture, but the car moves in whole steps, and what is left over of a
// step waits for the next picture. So the clock's reading goes back and forth by up to a step against the car (on a 59 Hz
// screen as a saw, once a second), and more when a picture comes late. The driver never sees it. But others draw the car
// between two of its places by the times that were sent with them: at 110 km/h 5 ms too much are 15 cm, and they saw the
// car jump ahead and fall back, and its body nod at every jump.
//
// So a place gets the time of its step: steps are evenly spaced, and only the time of step 0 is learned from the run clock,
// slowly. On average it is the run clock's time, never further from it than MOST_MS (a step), and what moves the run clock for
// good (steps left out on a slow computer, a jump, a pause) moves it as well. The traffic beside us goes by it, too; everything
// that happens goes by the run clock as before. Nothing is allocated.
import { PHYSICS_DT } from '../physics/physics';

const STEP_MS = PHYSICS_DT * 1000;
/** How soon it follows the run clock, in two stages: slow against the saw of a screen that is a little off 60 Hz, and without a kink where the saw falls. */
const FOLLOW_MS = 900;
/** In ordinary driving the run clock falls back by a step against the car at most: then it is that far off, for a moment. */
export const MOST_MS = 17;
/** The clock moved more than that against the steps since the last look: it jumped. */
const JUMP_MS = 60;

export class StepTime {
  /** The run time of step 0 as it is used, ms, after the first stage, and as the run clock said last. */
  private zero = Number.NaN;
  private half = Number.NaN;
  private said = Number.NaN;
  /** Steps since the first look, and the simulation's counter then (it wraps at 2^16). */
  private count = 0;
  private tick = 0;

  /** A new run, or the clock is held: the next look starts afresh. */
  reset(): void { this.said = Number.NaN; }

  /** What to add to the run clock's `runMs` to get the time of physics step `tick`, ms. Once a picture, after its steps. */
  shift(runMs: number, tick: number): number {
    const steps = (tick - this.tick) & 0xffff;
    this.tick = tick;
    this.count += steps;
    const said = runMs - this.count * STEP_MS;
    if (!(Math.abs(said - this.said) < JUMP_MS)) this.zero = this.half = said;
    // (Without a step since the last look it is the same place at the same time.)
    else if (steps > 0) {
      const k = 1 - Math.exp((-steps * STEP_MS) / FOLLOW_MS), lo = said - MOST_MS, hi = said + MOST_MS;
      this.half = Math.min(hi, Math.max(lo, this.half + (said - this.half) * k));
      this.zero = Math.min(hi, Math.max(lo, this.zero + (this.half - this.zero) * k));
    }
    this.said = said;
    return this.zero - said;
  }
}
