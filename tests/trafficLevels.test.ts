// The five levels of traffic: how full each is, that nobody ever stands in anybody else or comes and goes in sight, that every page has the
// same cars, that the start is free, and that a driver who looks ahead always finds a way through (tools/traffictrial.ts).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashInts, unit } from '../src/core/prng';
import { scheduledCarLook } from '../src/game/wrecks';
import { carsInRange, LANES, MODELS, OUR_LANE_INDEXES, presence, scheduledCar, setTrafficAmount, START_CLEAR_SECONDS, START_CLEAR_Z, TRAFFIC_LEVELS, type TrafficAmount, type TrafficCar, type TrafficLevel } from '../src/traffic/conveyor';
import { APART, placeBack, placeWith } from '../src/traffic/roomiest';
import { ROAD } from '../src/world/road';
import { initPhysics } from '../src/physics/physics';
import { closest, drive, driveCar, joinIn, perKm, together } from '../tools/traffictrial';

const cars: TrafficCar[] = [];
const collect = (seed: number, t: number, from: number, to: number, lanes?: readonly number[]): TrafficCar[] => { const n = carsInRange(seed, t, from, to, cars, lanes); return cars.slice(0, n).map((c) => ({ ...c })); };
const RUNS: [TrafficLevel, TrafficAmount][] = [...TRAFFIC_LEVELS.map((l): [TrafficLevel, TrafficAmount] => [l, 'normal']), ['packed', 'rising'], ['busy', 'rising']];
beforeAll(async () => { await initPhysics(); });
beforeEach(() => setTrafficAmount('normal'));
afterAll(() => setTrafficAmount('normal'));

/** Cars for every kilometre of our side as a player at 150 km/h meets them, at every km of ten. */
function met(level: TrafficLevel, amount: TrafficAmount = 'normal'): number {
  setTrafficAmount(amount, level);
  let n = 0, k = 0;
  for (let seed = 1; seed <= 30; seed++) for (let km = 1; km <= 10; km++) { n += perKm(seed * 31, (km * 1000) / 41.7, km * 1000); k++; }
  return n / k;
}

describe('the levels of traffic', () => {
  it('are each clearly fuller than the one before', () => {
    const full = TRAFFIC_LEVELS.map((l) => met(l));
    console.log(`cars per km a player meets: ${TRAFFIC_LEVELS.map((l, i) => `${l} ${full[i].toFixed(1)}`).join(', ')}`);
    for (let i = 1; i < full.length; i++) expect(full[i], TRAFFIC_LEVELS[i]).toBeGreaterThan(1.35 * full[i - 1]);
  });

  it('normal is as full as it always was', () => {
    // How it was worked out before there were levels: which places have a car.
    const step = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
    let was = 0, is = 0;
    for (const seed of [3, 77, 1234, 99, 5, 21]) for (const li of OUR_LANE_INDEXES) for (let j = 8; j < 300; j++) {
      if (unit(hashInts(seed, 9001, li, j)) >= 0.7 - 0.42 * step((j * LANES[li].spacing) / 15000)) was++;
      if (presence(seed, li, j)) is++;
    }
    expect(Math.abs(is / was - 1)).toBeLessThan(0.08);
  });

  it('Co-pilot has the same few cars at any level', () => {
    setTrafficAmount('light', 'packed'); const a = collect(5, 100, 2000, 6000); setTrafficAmount('light', 'calm');
    expect(collect(5, 100, 2000, 6000)).toEqual(a); expect(a.length).toBeGreaterThan(20);
  });

  it.each(RUNS)('%s, %s: nobody ever comes nearer than 6 m to the car before', (level, amount) => {
    setTrafficAmount(amount, level);
    for (let seed = 1; seed <= 8; seed++) { const c = closest(seed * 104729, 12, 0.9); expect(c.gap, c.where).toBeGreaterThan(6); }
  });

  it.each(RUNS)('%s, %s: nobody comes or goes in sight, jumps, or moves over without a sign', (level, amount) => {
    setTrafficAmount(amount, level);
    const last = new Map<number, TrafficCar>(), dt = 1 / 30;
    for (const seed of [4, 1788458060]) {
      last.clear();
      for (let f = 0; f < 30 * 60; f++) {
        const t = 10 + f * dt, n = carsInRange(seed, t, 200, 1400, cars), here = new Set<number>();
        for (let i = 0; i < n; i++) {
          const c = cars[i], was = last.get(c.id); here.add(c.id);
          if (was) {
            if (Math.abs(c.z - was.z - ((c.velocity + was.velocity) / 2) * dt) > 0.02 || Math.abs(c.offset - was.offset) > 2.2 * dt || c.model !== was.model || c.colorIndex !== was.colorIndex) throw new Error(`car ${c.id} jumps at ${t} s, seed ${seed}`);
            if (Math.abs(c.offsetSpeed) > 0.5 && c.blink === 0) throw new Error(`car ${c.id} moves over without a sign at ${t} s, seed ${seed}`);
          } else if (f > 0 && c.z > 202 && c.z < 1398) throw new Error(`car ${c.id} appears at ${c.z} at ${t} s, seed ${seed}`);
          last.set(c.id, { ...c });
        }
        for (const [id, c] of last) if (!here.has(id)) { if (c.z > 202 && c.z < 1398) throw new Error(`car ${id} vanishes at ${t} s, seed ${seed}`); last.delete(id); }
      }
    }
  });

  it.each(RUNS)('%s, %s: the same cars for every page, whatever it has looked at before', (level, amount) => {
    setTrafficAmount(amount, level);
    const all = collect(77, 200, 5000, 7000).sort((a, b) => a.id - b.id);
    setTrafficAmount(amount, level);
    // Another page: it comes in late, looks far away first, one lane at a time, in small pieces.
    collect(77, 20, 60_000, 61_000); collect(8, 200, 5000, 7000);
    const again: TrafficCar[] = [];
    for (const li of [5, 2, 0, 1, 4, 3]) for (let z = 7000; z > 5000; z -= 50) again.push(...collect(77, 200, z - 50 + 1e-9, z, [li]));
    expect(again.sort((a, b) => a.id - b.id)).toEqual(all);
  });

  it('and it stays the same late in a long run, when queues look far ahead in the lanes that are being read', () => {
    for (const level of ['light', 'normal'] as const) for (const seed of [3, 77, 1234, 99]) for (let t = 1300; t < 2800; t += 37) {
      setTrafficAmount('normal', level);
      const z = 28 * t, a = collect(seed, t, z - 200, z + 700);
      expect(collect(seed, t, z - 200, z + 700)).toEqual(a);
    }
  });

  it.each(RUNS)('%s, %s: a car somebody claims keeps its model and colour, also in the middle of a lane change', (level, amount) => {
    setTrafficAmount(amount, level);
    const look = { model: -1, colorIndex: -1 }; let changing = 0;
    for (const t of [37.5, 80, 211]) for (const c of collect(123456, t, 500, 9000)) {
      if (Math.abs(c.offsetSpeed) > 0.6) changing++;
      for (const later of [t, t + 0.4, t + 20, 3]) { expect(scheduledCarLook(123456, c.id, later, look)).toBe(true); expect([look.model, look.colorIndex]).toEqual([c.model, c.colorIndex]); }
      expect(scheduledCar(123456, c.id, t)).toEqual(c);
    }
    expect(changing).toBeGreaterThan(level === 'calm' ? 0 : 5);
    expect(scheduledCarLook(1, 99 * 16777216, 0, look)).toBe(false);
  });

  it.each(RUNS)('%s, %s: the start stays free, also for the police, who stand there for ten seconds', (level, amount) => {
    setTrafficAmount(amount, level);
    for (let seed = 1; seed < 40; seed++) for (let t = 0; t <= START_CLEAR_SECONDS; t += 0.5) expect(collect(seed, t, START_CLEAR_Z - 24, START_CLEAR_Z + 12, OUR_LANE_INDEXES).length).toBe(0);
  });

  it.each(RUNS)('%s, %s: lorries and buses keep right, and nobody leaves the lanes', (level, amount) => {
    setTrafficAmount(amount, level);
    const heavy = [0, 0, 0];
    for (const t of [30, 300]) for (const c of collect(17, t, 0, 20_000, OUR_LANE_INDEXES)) {
      if (MODELS[c.model].length > 6) { heavy[c.laneIndex]++; expect(Math.abs(c.offset - LANES[c.laneIndex].offset)).toBeLessThan(0.3); }
      expect(Math.abs(c.offset)).toBeGreaterThan(ROAD.innerEdge + 0.9); expect(Math.abs(c.offset)).toBeLessThan(ROAD.outerEdge - ROAD.outerShoulder - 0.9);
    }
    expect(heavy[2]).toBe(0); expect(heavy[0]).toBeGreaterThan(heavy[1]);
  });
});

describe('the traffic is alive', () => {
  it('who brakes shows it, one after the other from the front of a group to its back', () => {
    let lit = 0, all = 0, rows = 0;
    const since = new Map<number, number>(), dark = new Set<number>();
    for (let f = 0; f < 30 * 60; f++) {
      const t = 60 + f / 30;
      for (const c of collect(29, t, 1500, 3500, OUR_LANE_INDEXES)) {
        all++;
        if (!c.brake) { since.delete(c.id); dark.add(c.id); continue; }
        lit++;
        if (since.has(c.id) || !dark.has(c.id)) continue;
        since.set(c.id, t); expect(scheduledCar(29, c.id, t + 0.6)!.velocity).toBeLessThan(c.velocity - 0.1);
        for (const [other, then] of since) if (t - then > 0.5 && t - then < 1.3 && Math.floor(other / 16777216) === c.laneIndex && Math.abs((other & 0xffffff) - (c.id & 0xffffff)) < 4 && scheduledCar(29, other, t)!.z > c.z) rows++;
      }
    }
    expect(lit / all).toBeGreaterThan(0.01); expect(lit / all).toBeLessThan(0.1); expect(rows).toBeGreaterThan(5);
  });

  it('cars that queue behind a slow one pull out one after the other, and come back before it', () => {
    let done = 0, pairs = 0;
    for (const seed of [3, 29, 77, 5, 1234, 60, 61, 62]) {
      const went = new Map<number, Set<number>>();
      for (let t = 20; t < 300; t += 1) for (const c of collect(seed, t, 41 * t - 100, 41 * t + 500, [0, 1])) {
        if (Math.abs(c.velocity - LANES[c.laneIndex].velocity) < 4) continue;
        // Level with the slow one it passes: over in the next lane, all of it.
        const id = c.laneIndex * 16777216 + ((c.slot - (c.slot & 3)) & 0xffffff), slow = scheduledCar(seed, id, t)!, room = Math.abs(slow.z - c.z) - (MODELS[slow.model].length + MODELS[c.model].length) / 2;
        if (room < 1) expect(Math.abs(c.offset - LANES[c.laneIndex + 1].offset)).toBeLessThan(0.3);
        const g = went.get(id) ?? new Set<number>(); g.add(c.id); went.set(id, g);
      }
      for (const g of went.values()) { done += g.size; if (g.size === 2) pairs++; }
    }
    console.log(`overtaking a slow one, seen from a car at 148 km/h in 8 runs of 280 s: ${done} cars, ${pairs} times two in a row`);
    expect(done).toBeGreaterThan(20); expect(pairs).toBeGreaterThan(5);
  });
});

describe('who comes back on the road', () => {
  /** Room to the next bumper before and behind in that lane three seconds later, m from the middle of the car. */
  const roomAt = (t: number, p: { z: number; lane: number }, speed: number): number => { const at = p.z + speed * 3 + 12; let room = 99; for (const c of collect(9, t + 3, at - 40, at + 40, OUR_LANE_INDEXES)) if (Math.abs(c.offset - ROAD.laneOffset(p.lane, -1)) < 2.5) room = Math.min(room, Math.abs(c.z - at) - MODELS[c.model].length / 2); return room; };

  it('finds room in every kind of traffic, keeps their own lane where that is as good, and two at the same moment never get the same place', () => {
    for (const [level, amount] of RUNS) {
      setTrafficAmount(amount, level);
      let kept = 0;
      for (let k = 0; k < 90; k++) {
        const t = 40 + k * 3.1, z = 1500 + k * 137, places = Array.from({ length: 8 }, (_, slot) => placeBack(9, t, z, 23, slot, [], slot));
        for (let i = 0; i < 8; i++) {
          if (places[i].lane === i % 3) kept++;
          expect(z - places[i].z, level).toBeGreaterThanOrEqual(0); expect(z - places[i].z, level).toBeLessThan(400);
          expect(roomAt(t, places[i], 23), `${level} at ${z}`).toBeGreaterThan(6);
          for (let j = 0; j < i; j++) expect(Math.abs(places[i].z - places[j].z)).toBeGreaterThan(11);
        }
      }
      if (level !== 'busy' && level !== 'packed') expect(kept, level).toBeGreaterThan(360); // (on a full road only one lane has room: the way through)
    }
  });

  it('looks for the bomb car as near as there is room', () => {
    setTrafficAmount('normal', 'normal');
    let full = 0, near = 0;
    for (let k = 0; k < 400; k++) {
      const t = 40 + k * 3.1, z = 1500 + k * 137, a = z - placeBack(9, t, z, 30, 1).z, b = z - placeBack(9, t, z, 30, 1, [], 0, true).z;
      if (a === 0) expect(b).toBe(0); else { full++; near += b; expect(a).toBeGreaterThan(90); expect(b).toBeGreaterThan(0); expect(b).toBeLessThan(a); }
    }
    expect(full).toBeGreaterThan(4); expect(near / full).toBeLessThan(30);
  });

  it('keeps clear of the other players beside and before them, and of a wreck that lies there', () => {
    for (const level of ['calm', 'normal', 'packed'] as const) {
      setTrafficAmount('normal', level);
      for (let k = 0; k < 40; k++) {
        const t = 40 + k * 5.3, z = 1500 + k * 211, free = placeBack(9, t, z, 23, 1);
        for (const other of [{ z: free.z + 3, offset: ROAD.laneOffset(free.lane, -1), speed: 23 }, { z: free.z - 4, offset: ROAD.laneOffset(free.lane === 2 ? 1 : free.lane + 1, -1), speed: 25 }, { z: free.z + 81, offset: ROAD.laneOffset(free.lane, -1), speed: 0 }]) {
          const p = placeBack(9, t, z, 23, 1, [other]), side = Math.abs(ROAD.laneOffset(p.lane, -1) - other.offset);
          expect(Math.abs(p.z - other.z) > 8 || side > ROAD.laneWidth * 1.3, `${level} ${k}: beside`).toBe(true);
          expect(side > 2.5 || Math.abs(other.z + other.speed * 3 - (p.z + 81)) > 6, `${level} ${k}: in it later`).toBe(true);
        }
      }
    }
  });
});

describe('there is always a way through', () => {
  it.each([120, 150, 180])('a packed road at %i km/h: steering all the time, no jam, nobody hit', (kmh) => {
    setTrafficAmount('normal', 'packed');
    const d = together(Array.from({ length: 6 }, (_, s) => drive(501 + s * 7919, kmh / 3.6, 8)));
    expect(d.hits + d.rear).toBe(0); expect(d.trapped).toBeLessThan(3); expect(d.kmh).toBeGreaterThan(Math.min(kmh, 165) * 0.94); expect(d.under100).toBeLessThan(2); expect(d.heldFor).toBeLessThan(6);
    expect(d.changes).toBeGreaterThan(kmh === 120 ? 5 : kmh === 150 ? 11 : 14);
  });

  it('a real car, with its tyres and its weight, gets through a packed road at 150 km/h without a touch', () => {
    for (const [car, seed] of [['fortuner', 17838], ['brz', 9919]] as const) {
      const d = driveCar(car, seed, 150 / 3.6, 2.5, 'packed');
      expect(d.touches, car).toBe(0); expect(d.crashed, car).toBe(false); expect(d.kmh, car).toBeGreaterThan(130); expect(d.changes, car).toBeGreaterThan(8);
    }
  }, 60_000);

  it('whoever stands at the start for ten seconds, as the police do, is not run into when they set off', () => {
    for (const level of ['normal', 'packed'] as const) for (let k = 0; k < 4; k++) expect(joinIn('fortuner', 3000 + k * 7919, k, level, 10).rear, `${level}, slot ${k}`).toBe(false);
  }, 60_000);
});

describe('a police car that comes back with a runner', () => {
  it.each(['normal', 'packed'] as const)('%s: is right behind them, in their lane or the next one, and hardly ever in somebody of the traffic; a second one further back', (level) => {
    setTrafficAmount('normal', level);
    const cars: TrafficCar[] = [];
    let inside = 0;
    for (let k = 0; k < 60; k++) {
      const t = 40 + k * 5.3, run = placeBack(9, t, 1500 + k * 211, 23, 1), offset = ROAD.laneOffset(run.lane, -1);
      for (const turn of [0, 1]) {
        const p = placeWith(9, t, run.z - 20, offset, turn), gap = run.z - p.z - APART * turn;
        expect(gap).toBeGreaterThanOrEqual(15); expect(gap).toBeLessThanOrEqual(30); expect(Math.abs(p.lane - run.lane)).toBeLessThanOrEqual(1);
        const n = carsInRange(9, t, p.z - 12, p.z + 12, cars, OUR_LANE_INDEXES);
        for (let i = 0; i < n; i++) if (Math.abs(cars[i].offset - ROAD.laneOffset(p.lane, -1)) < 2 && Math.abs(cars[i].z - p.z) < MODELS[cars[i].model].length / 2 + 2.2) inside++;
      }
    }
    expect(inside).toBeLessThan(3); // (of 120: both lanes are full there)
  });
});
