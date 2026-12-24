// Points for passing other cars closely: what there is to play for besides distance. Counted on this player's own page
// from the traffic it draws. A pass counts once your back is level with the middle of the other car: faster than it, with
// less than PASS.gap between the two sides, and without a touch (a car you hit leaves the schedule, so it is never
// passed). The next pass within PASS.chain seconds counts double, the one after it three times, up to PASS.most.
// Pure and without allocation: the game feeds it once a frame.

export const PASS = {
  /** Room between the two sides, m. Two cars in the middle of their lanes have 1.4 to 1.6. */
  gap: 1,
  /** Your speed, m/s (60 km/h), and how much faster than the other car. */
  speed: 60 / 3.6,
  faster: 3,
  chain: 6,
  most: 5,
} as const;

const SLOTS = 24;
/** Cars are watched from this far ahead of you, m between the middles; further behind they are forgotten. */
const NEAR = 30;

/** Points of one pass before the multiplier: 50 to 150 by how close, more the faster you are. */
export function passPoints(gap: number, speed: number): number {
  const close = 1 - Math.min(1, Math.max(0, gap / PASS.gap));
  const fast = Math.min(2.5, Math.max(0.6, speed / (100 / 3.6)));
  return Math.round(((50 + 100 * close) * fast) / 10) * 10;
}

export class ClosePasses {
  points = 0;
  count = 0;
  /** Multiplier and points of the last pass. */
  times = 0;
  last = 0;
  /** Longest row of passes in this run. */
  longest = 0;
  /** The least room of a pass that counted, m. */
  closest = Number.POSITIVE_INFINITY;
  private row = 0;
  private lastAt = Number.NEGATIVE_INFINITY;
  private frame = 0;
  // This frame's own car.
  private at = 0;
  private z = 0;
  private offset = 0;
  private halfLength = 0;
  private halfWidth = 0;
  private speed = 0;
  // Cars seen ahead: id (-1 free), least room so far, frame last seen.
  private readonly ids = new Float64Array(SLOTS).fill(-1);
  private readonly gaps = new Float64Array(SLOTS);
  private readonly seen = new Float64Array(SLOTS);

  /** A new run. */
  reset(): void {
    this.points = this.count = this.times = this.last = this.longest = this.row = 0;
    this.lastAt = Number.NEGATIVE_INFINITY;
    this.closest = Number.POSITIVE_INFINITY;
    this.ids.fill(-1);
  }

  /** A hard hit: the row of passes ends. */
  hit(): void {
    this.row = 0;
    this.lastAt = Number.NEGATIVE_INFINITY;
    this.ids.fill(-1);
  }

  /** You touched that car: driving past it is no close pass any more. */
  touch(id: number): void {
    const slot = this.ids.indexOf(id);
    if (slot >= 0) this.gaps[slot] = Number.NEGATIVE_INFINITY;
  }

  /** Start of a frame: your car. `time`: run time, s; `offset`: from the middle of the road, m. */
  begin(time: number, z: number, offset: number, halfLength: number, halfWidth: number, speed: number): void {
    this.at = time;
    this.z = z;
    this.offset = offset;
    this.halfLength = halfLength;
    this.halfWidth = halfWidth;
    this.speed = speed;
    this.frame++;
  }

  /** One car of the traffic. True: you passed it closely just now (`last`, `times` and `points` say what for). */
  car(id: number, z: number, offset: number, velocity: number, length: number, width: number): boolean {
    const ahead = z - this.z;
    if (ahead > NEAR || ahead < -NEAR) return false;
    let slot = this.ids.indexOf(id);
    if (slot < 0) {
      if (ahead <= 0) return false; // beside or behind you from the start: not one you came up to
      slot = this.free();
      if (slot < 0) return false;
      this.ids[slot] = id;
      this.gaps[slot] = Number.POSITIVE_INFINITY;
    }
    if (this.frame - this.seen[slot] > 1) this.gaps[slot] = Number.POSITIVE_INFINITY; // it was out of sight: a new approach
    this.seen[slot] = this.frame;
    if (Math.abs(ahead) < this.halfLength + length / 2) {
      const gap = Math.abs(offset - this.offset) - this.halfWidth - width / 2;
      if (gap < this.gaps[slot]) this.gaps[slot] = gap;
    }
    if (ahead > -this.halfLength) return false;
    const gap = this.gaps[slot];
    this.ids[slot] = -1;
    // Less than nothing between them: driven through as a ghost (after a pause), not past.
    if (!(gap <= PASS.gap) || gap < -0.05 || this.speed < PASS.speed || this.speed - velocity < PASS.faster) return false;
    this.row = this.at - this.lastAt <= PASS.chain ? this.row + 1 : 1;
    this.lastAt = this.at;
    this.longest = Math.max(this.longest, this.row);
    this.times = Math.min(PASS.most, this.row);
    this.last = passPoints(gap, this.speed) * this.times;
    this.points += this.last;
    this.count++;
    this.closest = Math.min(this.closest, Math.max(0, gap));
    return true;
  }

  /** A free slot, or one whose car is gone from the picture; -1 none. */
  private free(): number {
    for (let i = 0; i < SLOTS; i++) if (this.ids[i] < 0 || this.frame - this.seen[i] > 1) return i;
    return -1;
  }
}
