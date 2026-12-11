// The endless highway as pure functions of distance z along the road.
//
// The centreline runs roughly along +Z. Its sideways offset x = lateral(z) and its height
// y = elevation(z) are sums of two "octaves" of smooth blends between seeded knot values,
// so any point can be evaluated directly (no history) and identically on every client.
// Only + - * / and sqrt are used for shape, never trig.
import { hashInts, unit } from '../core/prng';

interface Octave { id: number; spacing: number; amplitude: number }

// Curvature bound: a smoothstep blend between knots has |f''| <= 6 * |delta| / spacing^2.
// Lateral: 6*36/400^2 + 6*120/1600^2 = 0.00163  -> radius >= 613 m.
const LATERAL_OCTAVES: Octave[] = [
  { id: 1, spacing: 400, amplitude: 18 },
  { id: 2, spacing: 1600, amplitude: 60 },
];
// Grade bound: |f'| <= 1.5 * |delta| / spacing. 1.5*6/400 + 1.5*36/1600 = 0.056.
const ELEVATION_OCTAVES: Octave[] = [
  { id: 3, spacing: 400, amplitude: 3 },
  { id: 4, spacing: 1600, amplitude: 18 },
];

/** Cross-section layout, in metres from the median centre. Negative = right of the median (our side). */
export const ROAD = {
  lanes: 4,
  laneWidth: 3.6,
  medianHalfWidth: 0.5,
  innerShoulder: 1.0,
  outerShoulder: 2.5,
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
   * lane 3 the fast lane next to the median. side = -1 is our carriageway (traffic toward +Z),
   * side = +1 the oncoming carriageway (traffic toward -Z). Fractional lanes are allowed.
   */
  laneOffset(lane: number, side: -1 | 1): number {
    const fromMedian = this.innerEdge + (this.lanes - 1 - lane) * this.laneWidth + this.laneWidth / 2;
    return side * fromMedian;
  },
};

export interface Vec3Like { x: number; y: number; z: number }

function octaveValue(seed: number, o: Octave, z: number): number {
  const k = Math.floor(z / o.spacing);
  const t = z / o.spacing - k;
  const a = (unit(hashInts(seed, o.id, k)) * 2 - 1) * o.amplitude;
  const b = (unit(hashInts(seed, o.id, k + 1)) * 2 - 1) * o.amplitude;
  return a + (b - a) * (t * t * (3 - 2 * t));
}

function octaveSlope(seed: number, o: Octave, z: number): number {
  const k = Math.floor(z / o.spacing);
  const t = z / o.spacing - k;
  const a = (unit(hashInts(seed, o.id, k)) * 2 - 1) * o.amplitude;
  const b = (unit(hashInts(seed, o.id, k + 1)) * 2 - 1) * o.amplitude;
  return ((b - a) * 6 * t * (1 - t)) / o.spacing;
}

export class Road {
  constructor(readonly seed: number) {}

  lateral(z: number): number {
    let v = 0;
    for (const o of LATERAL_OCTAVES) v += octaveValue(this.seed, o, z);
    return v;
  }

  lateralSlope(z: number): number {
    let v = 0;
    for (const o of LATERAL_OCTAVES) v += octaveSlope(this.seed, o, z);
    return v;
  }

  elevation(z: number): number {
    let v = 0;
    for (const o of ELEVATION_OCTAVES) v += octaveValue(this.seed, o, z);
    return v;
  }

  elevationSlope(z: number): number {
    let v = 0;
    for (const o of ELEVATION_OCTAVES) v += octaveSlope(this.seed, o, z);
    return v;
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
}
