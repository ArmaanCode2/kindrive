// The endless highway as pure functions of distance z along the road.
//
// The centreline runs roughly along +Z. Its sideways offset x = lateral(z) and its height y = elevation(z) are each a sum
// of two cubic B-splines over seeded control values, one with short waves and one with long ones. So any point can be
// evaluated directly (no history) and identically on every client, and the sharpness of a bend changes without jumps.
// The short sideways wave swings left and right by turns: that makes bends. Some of its values are small: straights.
// In the mountains a third, shorter one draws each of those bends tighter: its control values are 0 everywhere else, so the
// spline itself brings it in and takes it out, without a jump. There the long hills are high ones, and the road climbs to a pass.
// Only + - * / and sqrt are used for shape, never trig.
import { hashInts, unit } from '../core/prng';
import { intoPass } from './regions';

/** `swing`: values take turns in sign, and are at least this share of the amplitude (but `calm` of them nearly none). */
/** `shift`: how far the values are moved back along the road, so the start lies between two bends. */
/** `pass`: every other value is the first wave's at that place, for its bend; and only those this far inside the mountains count, the others are 0. `high`: between these shares of the amplitude lie the values inside them. */
interface Wave { id: number; spacing: number; amplitude: number; shift?: number; swing?: { least: number; calm: number }; pass?: number; high?: readonly [number, number] }

// A spline's slope is at most 1.25 a / L here (values taking turns), its bend at most 4 a / L^2.
// Bends: 4 * 122 / 400^2 = 0.00305, with the long wave 0.0032 -> radius >= 312 m.
// In the mountains 2 * 38 / 200^2 = 0.0019 more -> radius >= 196 m: 0.9 g at 150 km/h in the middle of the road, 1 g in the
// lane furthest in. (A value counts for two spacings on both sides: 400 m inside, the wave ends with the mountains.)
const LATERAL: Wave[] = [
  { id: 11, spacing: 400, amplitude: 122, shift: 180, swing: { least: 0.74, calm: 0.13 } },
  { id: 12, spacing: 2100, amplitude: 150 },
  { id: 11, spacing: 200, amplitude: 38, shift: 180, pass: 400 },
];
// Grade: at most 1.5 a / L each: 0.033 + 0.036.
const ELEVATION: Wave[] = [
  { id: 13, spacing: 300, amplitude: 6.5 },
  { id: 14, spacing: 1500, amplitude: 36, high: [0.9, 1.4] },
];

/** Cross-section layout, in metres from the median centre. Negative = right of the median (our side). */
export const ROAD = {
  lanes: 3,
  laneWidth: 3.35,
  medianHalfWidth: 0.5,
  innerShoulder: 0.7,
  outerShoulder: 2.2,
  /** Distance from the median centre to the inner edge of the fast lane. */
  get innerEdge(): number {
    return this.medianHalfWidth + this.innerShoulder;
  },
  /** Distance from the median centre to the outer edge of the paved shoulder. */
  get outerEdge(): number {
    return this.innerEdge + this.lanes * this.laneWidth + this.outerShoulder;
  },
  /**
   * Signed lateral offset of a lane centre. Lane 0 is the slow lane at the outside,
   * lane 2 the fast lane next to the median. side = -1 is our carriageway (traffic toward +Z),
   * side = +1 the oncoming carriageway (traffic toward -Z). Fractional lanes are allowed.
   */
  laneOffset(lane: number, side: -1 | 1): number {
    const fromMedian = this.innerEdge + (this.lanes - 1 - lane) * this.laneWidth + this.laneWidth / 2;
    return side * fromMedian;
  },
};

export interface Vec3Like { x: number; y: number; z: number }

/** Control value k of a wave. */
function control(seed: number, w: Wave, k: number): number {
  const into = w.pass !== undefined || w.high !== undefined ? intoPass(seed, k * w.spacing - (w.shift ?? 0)) : 0;
  if (w.pass !== undefined) return into < w.pass || (k & 1) !== 0 ? 0 : (control(seed, LATERAL[0], k / 2) * w.amplitude) / LATERAL[0].amplitude;
  const u = unit(hashInts(seed, w.id, k));
  if (w.high !== undefined && into > 0) return (w.high[0] + (w.high[1] - w.high[0]) * u) * w.amplitude;
  if (!w.swing) return (u * 2 - 1) * w.amplitude;
  const { least, calm } = w.swing, size = u < calm ? 0.1 : least + ((1 - least) * (u - calm)) / (1 - calm);
  return ((k + hashInts(seed, w.id, 7919)) & 1 ? -1 : 1) * size * w.amplitude; // (whether a road starts with a left or a right bend is its own)
}

/** One wave with the four control values around the last place asked for: neighbours along the road share them. */
class Spline {
  private k = Number.NaN;
  private a = 0; private b = 0; private c = 0; private d = 0;
  private readonly shift: number;
  constructor(private seed: number, private readonly w: Wave) {
    this.shift = w.shift ?? 0;
  }

  reseed(seed: number): void {
    this.seed = seed;
    this.k = Number.NaN;
  }

  private at(z: number): number {
    const x = (z + this.shift) / this.w.spacing, k = Math.floor(x);
    if (k !== this.k) {
      const { seed, w } = this;
      this.k = k;
      this.a = control(seed, w, k - 1); this.b = control(seed, w, k); this.c = control(seed, w, k + 1); this.d = control(seed, w, k + 2);
    }
    return x - k;
  }

  value(z: number): number {
    const t = this.at(z), u = 1 - t;
    return (u * u * u * this.a + (3 * t * t * t - 6 * t * t + 4) * this.b + (3 * u * u * u - 6 * u * u + 4) * this.c + t * t * t * this.d) / 6;
  }

  slope(z: number): number {
    const t = this.at(z), u = 1 - t;
    return (-u * u * this.a + (3 * t * t - 4 * t) * this.b - (3 * u * u - 4 * u) * this.c + t * t * this.d) / (2 * this.w.spacing);
  }

  bend(z: number): number {
    const t = this.at(z), u = 1 - t;
    return (u * this.a + (3 * t - 2) * this.b + (3 * u - 2) * this.c + t * this.d) / (this.w.spacing * this.w.spacing);
  }
}

/** The centre line as the shaders know it: its place at this many points, so far apart, the first one behind the camera. */
export const ROAD_LINE = { points: 43, step: 50, behind: 800 } as const;

/** Beyond the first distance from the median the land is no longer laid out square to the road, from the second on straight across. */
const SQUARE_TO = 60, ACROSS_FROM = 260;

/** Every run has a road of its own. It follows from the run's number, which everybody in a room has: the same bends, hills and countries on every screen. */
export const roadSeedOf = (runSeed: number): number => hashInts(runSeed | 0, 4243) >>> 0;

export class Road {
  private readonly side: Spline[];
  private readonly height: Spline[];

  private own: number;

  constructor(seed: number) {
    this.own = seed;
    this.side = LATERAL.map((w) => new Spline(seed, w));
    this.height = ELEVATION.map((w) => new Spline(seed, w));
  }

  get seed(): number { return this.own; }

  /** Another road from now on, for everybody who holds this one. What was built along the old one (chunks, colliders, landmarks) has to be cleared: Simulation.takeRoad, Game.newRoad. */
  reseed(seed: number): void {
    this.own = seed;
    for (const s of this.side) s.reseed(seed);
    for (const s of this.height) s.reseed(seed);
  }

  lateral(z: number): number {
    return this.side[0].value(z) + this.side[1].value(z) + this.side[2].value(z);
  }

  lateralSlope(z: number): number {
    return this.side[0].slope(z) + this.side[1].slope(z) + this.side[2].slope(z);
  }

  /** How fast the slope changes: 1 / radius on a straight heading. */
  lateralBend(z: number): number {
    return this.side[0].bend(z) + this.side[1].bend(z) + this.side[2].bend(z);
  }

  elevation(z: number): number {
    return this.height[0].value(z) + this.height[1].value(z);
  }

  elevationSlope(z: number): number {
    return this.height[0].slope(z) + this.height[1].slope(z);
  }

  /** Unit horizontal direction of travel at z (x, z components). */
  tangent(z: number, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
    const s = this.lateralSlope(z);
    const inv = 1 / Math.sqrt(1 + s * s);
    out.x = s * inv;
    out.z = inv;
    return out;
  }

  /** World point at distance z with a signed sideways offset (positive = left when facing +Z). */
  pointAt(z: number, offset: number, out: Vec3Like = { x: 0, y: 0, z: 0 }): Vec3Like {
    const s = this.lateralSlope(z);
    const inv = 1 / Math.sqrt(1 + s * s);
    // Left normal of tangent (s, 1)/|..| is (1, -s)/|..|.
    out.x = this.lateral(z) + offset * inv;
    out.y = this.elevation(z);
    out.z = z - offset * s * inv;
    return out;
  }

  /** The point of the line `offset` metres left of the median that lies exactly at world distance z (pointAt's moves along the road with the offset where it runs at an angle). */
  levelAt(z: number, offset: number, out: Vec3Like = { x: 0, y: 0, z: 0 }): Vec3Like {
    let at = z;
    for (let i = 0; i < 4; i++) at += z - this.pointAt(at, offset, out).z;
    this.pointAt(at, offset, out);
    out.z = z;
    return out;
  }

  /** Offset from the median (left positive) of a point on or near the road. */
  offsetAt(x: number, z: number): number {
    // Square to the road from the point: one step from where it is straight across.
    const s = this.lateralSlope(z), d = (x - this.lateral(z)) / (1 + s * s), at = z + d * s;
    const t = this.lateralSlope(at), inv = 1 / Math.sqrt(1 + t * t);
    return ((x - this.lateral(at)) - (z - at) * t) * inv;
  }

  /** The place along the road (pointAt's z) of a point: up to 3 m from its world z in the outer lanes, where the road runs at an angle. */
  alongAt(x: number, z: number): number {
    const s = this.lateralSlope(z);
    return z + ((x - this.lateral(z)) * s) / (1 + s * s);
  }

  /** How a point moves that travels along the road at `velocity` (metres of z a second) while its offset changes by `side` m/s. */
  laneVelocity(z: number, offset: number, velocity: number, side: number, out: { x: number; z: number }): { x: number; z: number } {
    const s = this.lateralSlope(z), inv = 1 / Math.sqrt(1 + s * s), turn = offset * this.lateralBend(z) * inv * inv * inv;
    out.x = velocity * (s - s * turn) + side * inv;
    out.z = velocity * (1 - turn) - side * s * inv;
    return out;
  }

  /**
   * Like pointAt, for the land beside the road: far out it is laid straight across instead of square to the road, or
   * the rows on the inside of a bend would cross each other.
   */
  landAt(z: number, offset: number, out: Vec3Like = { x: 0, y: 0, z: 0 }): Vec3Like {
    const s = this.lateralSlope(z), inv = 1 / Math.sqrt(1 + s * s), k = landSquare(offset);
    out.x = this.lateral(z) + offset * (inv * k + (1 - k));
    out.y = this.elevation(z);
    out.z = z - offset * s * inv * k;
    return out;
  }
}

/** Where the line starts for a camera at world distance z: it moves on in whole steps, so it is worked out rarely. */
export const roadLineFrom = (z: number): number => Math.floor(z / ROAD_LINE.step) * ROAD_LINE.step - ROAD_LINE.behind;

/** Place of the centre line at `z` from the points `at` (starting at `from`), the way the shaders work it out. */
export function roadLineAt(at: ArrayLike<number>, from: number, z: number): number {
  const x = Math.min(ROAD_LINE.points - 2.001, Math.max(1, (z - from) / ROAD_LINE.step)), k = Math.floor(x), t = x - k;
  const a = at[k - 1], b = at[k], c = at[k + 1], d = at[k + 2];
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

/** 1 where the land is laid out square to the road, 0 where straight across. */
export function landSquare(offset: number): number {
  const d = Math.abs(offset);
  if (d <= SQUARE_TO) return 1;
  if (d >= ACROSS_FROM) return 0;
  const t = (d - SQUARE_TO) / (ACROSS_FROM - SQUARE_TO);
  return 1 - t * t * (3 - 2 * t);
}
