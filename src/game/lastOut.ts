// Last one out: every so often the car in last place goes out, until one is left. When, and where every car was at that
// very moment. Pure: the room decides with this, the pages show the clock.
//
// Places reach the room about five times a second in bundles (net/meshConnection.ts), so two cars side by side would be
// told apart by whose news are older. So every page sends its place right after the cut, and the room works out where the
// car was at the moment itself, between that place and the one before it.
import { MAX_PLAYERS } from '../net/protocol';

/** The first cut, run time. */
export const FIRST_CUT_MS = 60_000;
/** The room waits so long for the places of all cars after a cut. */
export const CUT_WAIT_MS = 700;
/** A place is carried on for no longer than this when none comes from after the cut. */
const CARRY_MS = 1500;

/** From one cut to the next with so many cars left. The last two have a short duel. */
export const cutEvery = (left: number): number => (left >= 5 || left <= 2 ? 30_000 : 45_000);

/** Where the cars were at a moment that is still to come, or has just been. */
export class CutPlaces {
  /** The moment, run time, ms (infinite: none is waited for). */
  private mark = Infinity;
  private readonly runs = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  private readonly zs = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  private readonly speeds = new Float64Array(MAX_PLAYERS);
  private readonly then = new Float64Array(MAX_PLAYERS).fill(Number.NaN);

  /** A new run. */
  clear(): void {
    this.mark = Infinity;
    this.runs.fill(Number.NaN);
    this.zs.fill(Number.NaN);
    this.then.fill(Number.NaN);
  }

  /** The next moment that counts. */
  await(mark: number): void {
    this.mark = mark;
    this.then.fill(Number.NaN);
  }

  /** The car of `slot` was at `z` at run time `runMs`, with this speed along z (m/s). In the order they were sent. */
  note(slot: number, runMs: number, z: number, speed: number): void {
    const was = this.runs[slot];
    if (runMs >= this.mark && Number.isNaN(this.then[slot])) {
      this.then[slot] = was < this.mark && runMs - was < CARRY_MS ? this.zs[slot] + ((z - this.zs[slot]) * (this.mark - was)) / (runMs - was)
        : z - (speed * Math.min(CARRY_MS, runMs - this.mark)) / 1000;
    }
    if (runMs < was) return;
    this.runs[slot] = runMs; this.zs[slot] = z; this.speeds[slot] = speed;
  }

  /** A place of this car from the moment on is here. */
  knows(slot: number): boolean {
    return !Number.isNaN(this.then[slot]);
  }

  /** Where the car was at the moment, as well as it is known (NaN: never heard of). `stands`: it is not driven any more. */
  at(slot: number, stands: boolean): number {
    if (this.knows(slot)) return this.then[slot];
    return this.zs[slot] + (stands ? 0 : (this.speeds[slot] * Math.min(CARRY_MS, Math.max(0, this.mark - this.runs[slot]))) / 1000);
  }
}
