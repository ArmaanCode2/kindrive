// Police chase: a runner's boost. Passing the traffic closely fills a bar (closePass.ts); when it is full, one key gives four
// seconds of a stronger engine. The page's own business: the others simply see a faster car. Pure.
export const BOOST = {
  /** What one close pass gives, and what each more in a row gives on top, of a full bar. */
  pass: 0.34,
  row: 0.05,
  seconds: 4,
  /** The engine is this many times as strong, and the car goes this much faster at the most. */
  power: 1.8,
  top: 1.2,
} as const;

export class Boost {
  /** How full the bar is, 0..1. */
  level = 0;
  /** Seconds that are left of the one in use. */
  left = 0;

  get full(): boolean { return this.level >= 1; }
  get on(): boolean { return this.left > 0; }
  /** What the bar shows: while it is in use, how much is left of it. */
  get shown(): number { return this.on ? this.left / BOOST.seconds : this.level; }

  /** A close pass, the `times`-th in a row (1: the first). True: now it is full. (While one is in use the next one fills already.) */
  pass(times: number): boolean {
    const was = this.full;
    this.level = Math.min(1, this.level + BOOST.pass + BOOST.row * (Math.max(1, times) - 1));
    // (Hundredths and twentieths do not add up to a whole one in binary.)
    if (this.level > 0.999) this.level = 1;
    return !was && this.full;
  }

  /** The key. False: the bar is not full, or one is in use. */
  use(): boolean {
    if (!this.full || this.on) return false;
    this.level = 0;
    this.left = BOOST.seconds;
    return true;
  }

  /** One step of the car. */
  step(dt: number): void {
    this.left = this.left - dt > 1e-6 ? this.left - dt : 0; // (240 steps are not quite four seconds in binary)
  }

  /** A crash, a new run, or a runner who is police now. */
  clear(): void {
    this.level = this.left = 0;
  }
}
