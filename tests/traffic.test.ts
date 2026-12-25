import { describe, expect, it } from 'vitest';
import {
  carsInRange, DENSEST_SKIP, LANES, MODELS, presence, scheduledCar, setTrafficDensityOverride, START_CLEAR_SECONDS, START_CLEAR_Z,
  type TrafficCar,
} from '../src/traffic/conveyor';
import { shouldDemote, shouldPromote } from '../src/traffic/promotion';
import { Road, ROAD } from '../src/world/road';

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
          if (Math.abs(lane[i].offset - lane[i - 1].offset) > 2.6) continue; // (one of them is over in the next lane, past the other)
          const gap = lane[i].z - lane[i - 1].z - (MODELS[lane[i].model].length + MODELS[lane[i - 1].model].length) / 2;
          expect(gap).toBeGreaterThan(8);
        }
      }
    }
  });

  it('moves cars about as fast as their lane, oncoming lanes toward -Z, and says how fast each is', () => {
    let checked = 0, other = 0;
    for (let t = 50; t < 130; t += 5) for (const c of collect(3, t, -5000, 10000)) {
      const { z, velocity, laneIndex } = c, lane = LANES[laneIndex].velocity;
      expect((scheduledCar(3, c.id, t + 0.001)!.z - scheduledCar(3, c.id, t - 0.001)!.z) / 0.002).toBeCloseTo(velocity, 1);
      expect(Math.sign(velocity)).toBe(Math.sign(lane)); expect(Math.abs(velocity - lane)).toBeLessThan(10);
      if (Math.abs(velocity - lane) > 2.6) other++; // (overtaking, or in a hurry)
      expect(Math.abs(scheduledCar(3, c.id, t)!.z - z)).toBe(0);
      checked++;
    }
    expect(checked).toBeGreaterThan(1000); expect(other).toBeLessThan(checked * 0.05);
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

  it('keeps traffic from driving through the start for the first seconds (a parked car is not rear-ended)', () => {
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

});

describe('lane changes', () => {
  /** How far a car is out of its own lane, in lanes. */
  const out = (c: TrafficCar) => Math.abs(c.offset - LANES[c.laneIndex].offset) / ROAD.laneWidth;

  it('happen often enough to be seen, and most cars keep their lane at any moment', () => {
    // Seen from a car at 144 km/h, over several runs.
    let moving = 0, away = 0, all = 0;
    for (const seed of [29, 5, 77, 8, 1234, 99]) for (let t = 60; t < 240; t += 1) for (const c of collect(seed, t, 40 * t - 50, 40 * t + 250)) {
      if (LANES[c.laneIndex].side !== -1) continue;
      all++; if (out(c) > 0.8) away++; else if (out(c) > 0.2) moving++;
    }
    expect(moving / all).toBeGreaterThan(0.025); // at any moment one car in forty is halfway between two lanes
    expect(away / all).toBeGreaterThan(0.08); expect(away / all).toBeLessThan(0.45);
  });

  it('never bring two cars together: 6 m between bumpers whenever they share a strip of road', () => {
    for (const seed of [3, 29, 77]) for (const density of [null, DENSEST_SKIP]) {
      setTrafficDensityOverride(density);
      for (let t = 0; t < 200; t += 0.83) {
        const cars = collect(seed, t, 25 * t - 300, 25 * t + 700).sort((a, b) => a.z - b.z);
        for (let i = 0; i < cars.length; i++) for (let k = i + 1; k < cars.length && cars[k].z - cars[i].z < 25; k++) {
          const a = cars[i], b = cars[k], A = MODELS[a.model], B = MODELS[b.model];
          if (Math.abs(a.offset - b.offset) >= (A.width + B.width) / 2 + 0.15) continue;
          const gap = b.z - a.z - (A.length + B.length) / 2;
          if (gap < 6) throw new Error(`${gap.toFixed(1)} m between ${a.id} and ${b.id} at ${t} s, seed ${seed}`);
        }
      }
    }
    setTrafficDensityOverride(null);
  });

  it('are smooth, take about three seconds, and are announced by the indicator on the right side', () => {
    let changes = 0;
    const now: TrafficCar[] = [], next: TrafficCar[] = [], seen = new Map<number, { side: number; since: number }>();
    for (let t = 40; t < 130; t += 0.1) {
      const n = carsInRange(29, t, 1000, 3000, now), m = carsInRange(29, t + 0.01, 1000, 3000, next), later = new Map(next.slice(0, m).map((c) => [c.id, c.offset]));
      for (let i = 0; i < n; i++) {
        const c = now[i], o = later.get(c.id); if (o === undefined) continue;
        const speed = (o - c.offset) / 0.01;
        expect(Math.abs(speed - c.offsetSpeed)).toBeLessThan(0.05);
        expect(Math.abs(speed)).toBeLessThan(2.2);
        if (c.blink === 0) { seen.delete(c.id); expect(Math.abs(speed)).toBeLessThan(0.45); continue; }
        const was = seen.get(c.id); if (!was || was.side !== c.blink) seen.set(c.id, { side: c.blink, since: t });
        if (Math.abs(speed) < 0.6) continue;
        // To the left of the way it drives: +X toward +Z, -X toward -Z.
        expect(Math.sign(speed * LANES[c.laneIndex].velocity)).toBe(c.blink);
        if (was && t - was.since > 1) changes++;
      }
    }
    expect(changes).toBeGreaterThan(200);
  });

  it('are left to cars: trucks and buses keep their lane, and nobody leaves the carriageway', () => {
    for (const t of [50, 90, 400]) for (const c of collect(17, t, 0, 9000)) {
      const heavy = MODELS[c.model].name === 'truck' || MODELS[c.model].name === 'bus';
      if (heavy) expect(out(c)).toBeLessThan(0.15);
      expect(Math.abs(c.offset)).toBeGreaterThan(ROAD.innerEdge + 0.9); expect(Math.abs(c.offset)).toBeLessThan(ROAD.outerEdge - ROAD.outerShoulder - 0.9);
    }
  });

  it('do not start before the first cars have left the start', () => {
    for (let t = 0; t < 12; t += 0.5) for (const c of collect(8, t, -400, 600)) { expect(c.blink).toBe(0); expect(out(c)).toBeLessThan(0.15); }
  });
  it('no car ever jumps sideways, from the first visits of a run on, in any run', () => {
    // (Lanes a whole 5 m/s apart: a visit can fall exactly on the first moment one is allowed. It flipped from frame to frame.)
    const cars: TrafficCar[] = [], last = new Map<number, { t: number; offset: number }>();
    for (const seed of [1788458060, ...Array.from({ length: 24 }, (_, i) => i * 7919 + 1)]) {
      last.clear();
      for (let f = 0; f <= 60 * 17; f++) {
        const t = 13 + f / 60, n = carsInRange(seed, t, 0, 1500, cars);
        for (let i = 0; i < n; i++) {
          const c = cars[i], was = last.get(c.id);
          if (was) { if (t - was.t < 0.02 && Math.abs(c.offset - was.offset) > 0.06) throw new Error(`run ${seed}: car ${c.id} jumps ${(c.offset - was.offset).toFixed(2)} m at ${t.toFixed(2)} s`); was.t = t; was.offset = c.offset; } else last.set(c.id, { t, offset: c.offset });
        }
      }
    }
  });
});

describe('the heading of a car that changes lanes', () => {
  it('is where it goes: along the lane, turned a little towards the other one', () => {
    const road = new Road(5), v = { x: 0, z: 0 }, a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 };
    for (const [z, off, speed, side] of [[500, -5, 27, 1.2], [800, 6, -30, -1.5], [1230, -9, 25, 0]] as const) {
      road.laneVelocity(z, off, speed, side, v);
      road.pointAt(z - 0.001 * speed, off - 0.001 * side, a); road.pointAt(z + 0.001 * speed, off + 0.001 * side, b);
      expect(v.x).toBeCloseTo((b.x - a.x) / 0.002, 3); expect(v.z).toBeCloseTo((b.z - a.z) / 0.002, 3);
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
