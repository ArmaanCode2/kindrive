// Pass the Bomb: where the cars were, as far as the room knows it, to look at a hit only the bomb car speaks of (HitJudge in bomb.ts): how much
// room was there between the two at that moment? The trial (tools/grazetrial.ts) judges by the very same places. Pure, and light enough for
// the room server: nothing of the physics, and the size of a car comes in as numbers (vehicle/shapes.ts has them).
import { MAX_PLAYERS } from '../net/protocol';

/** Places kept of each car: two seconds of them when they come 20 times a second, eight when they come 5 times. */
const KEPT = 40;
/** After its newest place a car is carried on along its way for so long, ms; what comes later is not known. */
export const CARRY_MS = 400;
/** Slower than this the speed does not say where a car points, m/s. */
const ROLLS = 3;
/** A place worked out for one moment. */
const X = 0, Z = 1, VX = 2, VZ = 3;

export class HitPlaces {
  private readonly t = new Float64Array(MAX_PLAYERS * KEPT);
  private readonly x = new Float64Array(MAX_PLAYERS * KEPT);
  private readonly z = new Float64Array(MAX_PLAYERS * KEPT);
  private readonly vx = new Float64Array(MAX_PLAYERS * KEPT);
  private readonly vz = new Float64Array(MAX_PLAYERS * KEPT);
  /** Per slot: places kept, where the next one goes, and the run time of the newest. */
  private readonly n = new Int32Array(MAX_PLAYERS);
  private readonly next = new Int32Array(MAX_PLAYERS);
  private readonly newest = new Float64Array(MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);
  /** Per slot: half the length and the width of the car (NaN: nobody said). */
  private readonly long = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  private readonly wide = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  private readonly p = new Float64Array(4);
  private readonly q = new Float64Array(4);

  /** The car of `slot` is so big: half its length and width, m. */
  size(slot: number, halfLong: number, halfWide: number): void {
    this.long[slot] = halfLong;
    this.wide[slot] = halfWide;
  }

  /** A new run, or the car was put somewhere else: where it was before says nothing any more. (Its size stays.) */
  clear(slot: number): void {
    this.n[slot] = this.next[slot] = 0;
    this.newest[slot] = Number.NEGATIVE_INFINITY;
  }

  /** The car of `slot` was here at run time `t`, ms. (One that is not newer than the last one is left out.) */
  note(slot: number, t: number, x: number, z: number, vx: number, vz: number): void {
    if (!(t > this.newest[slot]) || !Number.isFinite(t + x + z + vx + vz)) return;
    this.newest[slot] = t;
    const i = slot * KEPT + this.next[slot];
    this.t[i] = t; this.x[i] = x; this.z[i] = z; this.vx[i] = vx; this.vz[i] = vz;
    this.next[slot] = (this.next[slot] + 1) % KEPT;
    if (this.n[slot] < KEPT) this.n[slot]++;
  }

  /** The run time of the newest place of a car, ms (-Infinity: none since it was forgotten). */
  last(slot: number): number { return this.newest[slot]; }

  /** How far the car of `b` was ahead of that of `a` along the road at run time `ms`, m (below 0: behind it); NaN: not known. */
  ahead(a: number, b: number, ms: number): number {
    return a !== b && this.at(a, ms, this.p) && this.at(b, ms, this.q) ? this.q[Z] - this.p[Z] : Number.NaN;
  }

  /** Room between two cars at run time `ms`, m (below 0: inside each other); NaN: not known. (A field, so that it can be handed on as it is.) */
  readonly gap = (a: number, b: number, ms: number): number => {
    const { p, q } = this;
    if (a === b || !this.at(a, ms, p) || !this.at(b, ms, q)) return Number.NaN;
    // A car points where it drives. One that stands points where the other one drives, and if both stand, down the road.
    let ax = p[VX], az = p[VZ], an = Math.sqrt(ax * ax + az * az), bx = q[VX], bz = q[VZ], bn = Math.sqrt(bx * bx + bz * bz);
    if (an < ROLLS && bn < ROLLS) { ax = bx = 0; az = bz = an = bn = 1; }
    else if (an < ROLLS) { ax = bx; az = bz; an = bn; }
    else if (bn < ROLLS) { bx = ax; bz = az; bn = an; }
    return room(q[X] - p[X], q[Z] - p[Z], ax / an, az / an, bx / bn, bz / bn, this.long[a], this.wide[a], this.long[b], this.wide[b]);
  };

  /** Where the car was at `ms`: on the straight line between the places before and after it, or carried on from the newest. False: not known. */
  private at(slot: number, ms: number, out: Float64Array): boolean {
    const base = slot * KEPT;
    let after = -1;
    for (let k = 1; k <= this.n[slot]; k++) {
      const i = base + ((this.next[slot] - k + KEPT) % KEPT), age = ms - this.t[i];
      if (age < 0) { after = i; continue; }
      if (after >= 0) {
        const f = age / (this.t[after] - this.t[i]);
        out[X] = this.x[i] + f * (this.x[after] - this.x[i]);
        out[Z] = this.z[i] + f * (this.z[after] - this.z[i]);
        out[VX] = this.vx[i] + f * (this.vx[after] - this.vx[i]);
        out[VZ] = this.vz[i] + f * (this.vz[after] - this.vz[i]);
        return true;
      }
      if (!(age <= CARRY_MS)) return false;
      out[VX] = this.vx[i]; out[VZ] = this.vz[i];
      out[X] = this.x[i] + (age / 1000) * out[VX];
      out[Z] = this.z[i] + (age / 1000) * out[VZ];
      return true;
    }
    return false;
  }
}

/** carGap of bumpCars.ts, which cannot be taken from there: the physics would come along into the room. A test holds the two together. */
function room(dx: number, dz: number, ax: number, az: number, bx: number, bz: number, La: number, Wa: number, Lb: number, Wb: number): number {
  const c = Math.abs(ax * bx + az * bz), s = Math.abs(ax * bz - az * bx);
  return Math.max(
    Math.abs(dx * ax + dz * az) - (La + Lb * c + Wb * s), Math.abs(dx * az - dz * ax) - (Wa + Lb * s + Wb * c),
    Math.abs(dx * bx + dz * bz) - (Lb + La * c + Wa * s), Math.abs(dx * bz - dz * bx) - (Wb + La * s + Wa * c),
  );
}
