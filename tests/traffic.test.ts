import { describe, expect, it } from 'vitest';
import {
  carsInRange, DENSEST_SKIP, LANES, MODELS, presence, setTrafficDensityOverride, START_CLEAR_SECONDS, START_CLEAR_Z,
  type TrafficCar,
} from '../src/traffic/conveyor';
import { shouldDemote, shouldPromote } from '../src/traffic/promotion';

const collect = (seed: number, t: number, zMin: number, zMax: number): TrafficCar[] => {
  const out: TrafficCar[] = [];
  carsInRange(seed, t, zMin, zMax, out);
  return out;
};

describe('conveyor traffic', () => {
  it('is identical for the same seed and time', () => {
    const a = collect(5, 42.5, 0, 2000);
    const b = collect(5, 42.5, 0, 2000);
    expect(a.map((c) => [c.id, c.z, c.offset])).toEqual(b.map((c) => [c.id, c.z, c.offset]));
  });

  it('differs for another seed', () => {
    const a = collect(5, 10, 0, 3000).map((c) => c.id).join(',');
    const b = collect(6, 10, 0, 3000).map((c) => c.id).join(',');
    expect(a).not.toBe(b);
  });

  it('returns exactly the cars inside the range', () => {
    const cars = collect(9, 100, 500, 900);
    expect(cars.length).toBeGreaterThan(0);
    for (const c of cars) {
      expect(c.z).toBeGreaterThanOrEqual(500);
      expect(c.z).toBeLessThanOrEqual(900);
    }
    // Brute force: every present slot whose position is in range must be listed.
    const wide = collect(9, 100, 0, 1400).filter((c) => c.z >= 500 && c.z <= 900);
    expect(new Set(cars.map((c) => c.id))).toEqual(new Set(wide.map((c) => c.id)));
  });

  it('never overlaps two cars in the same lane', () => {
    for (const t of [0, 33.3, 400]) {
      const cars = collect(11, t, -2000, 6000);
      for (let li = 0; li < LANES.length; li++) {
        const lane = cars.filter((c) => c.laneIndex === li).sort((a, b) => a.z - b.z);
        for (let i = 1; i < lane.length; i++) {
          const gap = lane[i].z - lane[i - 1].z - (MODELS[lane[i].model].length + MODELS[lane[i - 1].model].length) / 2;
          expect(gap).toBeGreaterThan(8);
        }
      }
    }
  });

  it('moves cars at their lane speed, oncoming lanes toward -Z', () => {
    const at0 = new Map(collect(3, 50, -5000, 10000).map((c) => [c.id, c]));
    const at1 = collect(3, 51, -5000, 10000);
    let checked = 0;
    for (const c of at1) {
      const prev = at0.get(c.id);
      if (!prev) continue;
      expect(c.z - prev.z).toBeCloseTo(LANES[c.laneIndex].velocity, 6);
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
    expect(LANES.some((l) => l.side === 1 && l.velocity < 0)).toBe(true);
    expect(LANES.filter((l) => l.side === -1).every((l) => l.velocity > 0)).toBe(true);
  });

  it('thickens traffic with distance travelled along each lane', () => {
    let near = 0, far = 0;
    for (let li = 0; li < LANES.length; li++) {
      if (LANES[li].side !== -1) continue;
      // Near: the first ~100 slots of conveyor (a few km). Far: 100 slots starting 20 km along.
      for (let j = 2; j < 102; j++) if (presence(21, li, j)) near++;
      const farStart = Math.round(20000 / LANES[li].spacing);
      for (let j = farStart; j < farStart + 100; j++) if (presence(21, li, j)) far++;
    }
    expect(far).toBeGreaterThan(near * 1.5);
  });

  it('keeps trucks and buses in the two slow lanes', () => {
    const cars = collect(17, 0, -20000, 20000);
    for (const c of cars) {
      if (MODELS[c.model].name === 'truck' || MODELS[c.model].name === 'bus') {
        expect(LANES[c.laneIndex].lane).toBeLessThanOrEqual(1);
      }
    }
  });

  it('leaves the start area clear on our carriageway at t = 0', () => {
    const cars = collect(23, 0, START_CLEAR_Z - 40, START_CLEAR_Z + 40).filter((c) => LANES[c.laneIndex].side === -1);
    expect(cars.length).toBe(0);
  });

  it('keeps traffic from driving through the start for the first 10 s (a parked car is not rear-ended)', () => {
    for (const seed of [1, 2, 3, 11, 42, 99]) {
      for (let t = 0; t <= START_CLEAR_SECONDS; t += 0.25) {
        const near = collect(seed, t, START_CLEAR_Z - 12, START_CLEAR_Z + 12).filter((c) => LANES[c.laneIndex].side === -1);
        expect(near.length).toBe(0);
      }
    }
  });

  it('can be forced to the densest traffic for the benchmark and debugging, and restored', () => {
    const count = () => collect(21, 0, 2000, 4000).filter((c) => LANES[c.laneIndex].side === -1).length;
    const normal = count();
    setTrafficDensityOverride(DENSEST_SKIP);
    const dense = count();
    setTrafficDensityOverride(null);
    expect(dense).toBeGreaterThan(normal * 1.5);
    expect(count()).toBe(normal);
  });

  it('keeps sub-lane drift within half a metre', () => {
    for (const c of collect(29, 77, 0, 5000)) {
      expect(Math.abs(c.offset - LANES[c.laneIndex].offset)).toBeLessThanOrEqual(0.5);
    }
  });
});

describe('promotion rule', () => {
  it('promotes a car 10 m ahead that the player closes on at 5 m/s', () => {
    expect(shouldPromote(0, 10, 0, -5, 4.4)).toBe(true);
  });
  it('does not promote a car 10 m ahead moving away', () => {
    expect(shouldPromote(0, 10, 0, 2, 4.4)).toBe(false);
  });
  it('promotes early when time-to-contact is short even from farther away', () => {
    // 25 m gap minus extents ~ 20.6 m at 90 m/s closing -> 0.23 s.
    expect(shouldPromote(0, 25, 0, -90, 4.4)).toBe(true);
  });
  it('does not promote a car in the next lane that is merely alongside', () => {
    expect(shouldPromote(3.6, 0.5, 0, 0, 4.4)).toBe(false);
  });
  it('demotes only when clear and not closing', () => {
    expect(shouldDemote(0, 25, 0, 3, 4.4)).toBe(true);
    expect(shouldDemote(0, 15, 0, 3, 4.4)).toBe(false);
    expect(shouldDemote(0, 25, 0, -3, 4.4)).toBe(false);
  });
});
