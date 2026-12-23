// The calm air behind another car: less drag for whoever sits in it, so you catch up, pull out and shoot past. Big ones
// pull a longer trail than small ones, friends' cars count like the traffic. It builds up quickly and stays a moment
// after you pull out. Worked out once a frame from the cars that are drawn. Pure and without allocation.

export const DRAFT = {
  /** How far a car's calm air reaches behind it, m, and how much further for each square metre of its back. */
  reach: 22, reachPerArea: 4.2, farthest: 60,
  /** Full with the middles this close side by side, m; gone where the two cars no longer overlap by this much. */
  middle: 0.5,
  /** Slower than this, m/s, there is hardly any air to be saved from; all of it from the second speed on. */
  from: 18, full: 36,
  /** Seconds to build up and to fade. */
  build: 0.35, fade: 0.8,
  /** What a full one saves of the drag, and what it adds to the top speed, m/s. */
  drag: 0.55, top: 5,
} as const;

/** How much calm air there is (0..1) `gap` metres behind a car, `side` metres beside its middle. */
export function calmAir(gap: number, side: number, width: number, height: number, ownWidth: number, speed: number): number {
  const reach = Math.min(DRAFT.farthest, DRAFT.reach + DRAFT.reachPerArea * width * height);
  if (!(gap > -0.5) || gap >= reach) return 0;
  const gone = (width + ownWidth) / 2, across = Math.min(1, Math.max(0, (gone - Math.abs(side)) / (gone - DRAFT.middle)));
  const along = Math.min(1, 1.25 * (1 - Math.max(0, gap) / reach));
  const fast = Math.min(1, Math.max(0, (speed - DRAFT.from) / (DRAFT.full - DRAFT.from)));
  return across * along * fast;
}

export class Slipstream {
  /** How much of it you have, 0..1. */
  share = 0;
  private best = 0;
  private z = 0;
  private offset = 0;
  private half = 0;
  private width = 0;
  private speed = 0;

  /** A new run, or no car of our own on the road. */
  reset(): void {
    this.share = this.best = 0;
  }

  /** Start of a frame: your car's middle along the road and beside its middle, its size, m, and its speed, m/s. */
  begin(z: number, offset: number, length: number, width: number, speed: number): void {
    this.best = 0;
    this.z = z;
    this.offset = offset;
    this.half = length / 2;
    this.width = width;
    this.speed = speed;
  }

  /** A car on the road going our way at `velocity`. */
  car(z: number, offset: number, velocity: number, length: number, width: number, height: number): void {
    const gap = z - this.z - this.half - length / 2;
    if (gap < -0.5 || gap > DRAFT.farthest) return;
    // The air moves along with the car in front: one that stands leaves none.
    const air = calmAir(gap, offset - this.offset, width, height, this.width, Math.min(this.speed, velocity * 1.6));
    if (air > this.best) this.best = air;
  }

  end(dt: number): number {
    const over = this.best > this.share ? DRAFT.build : DRAFT.fade;
    this.share += (this.best - this.share) * (1 - Math.exp(-Math.max(0, dt) / over));
    if (this.share < 0.001) this.share = 0;
    return this.share;
  }
}
