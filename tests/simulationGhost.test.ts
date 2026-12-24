// BUG-009: a resuming ghost turns solid only once no traffic car's box (plus the player's) overlaps it.
// A 6 m point-circle check let a car un-ghost 7 m behind a bus centre, still inside the bus (11.5 m long).
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_ORIGIN_HEIGHT, Simulation } from '../src/game/simulation';
import { RESUME_GHOST_MOST_MS, RESUME_GHOST_MS } from '../src/net/protocol';
import { initPhysics, PHYSICS_DT } from '../src/physics/physics';
import { carsInRange, LANES, MODELS, OUR_LANE_INDEXES, type TrafficCar } from '../src/traffic/conveyor';
import { ROAD } from '../src/world/road';
import { steerToward } from '../tools/driver';

beforeAll(async () => {
  await initPhysics();
});

const BUS = MODELS.findIndex((m) => m.name === 'bus');
const GHOST_STEPS = Math.round(RESUME_GHOST_MS / 1000 / PHYSICS_DT), MOST_STEPS = Math.round(RESUME_GHOST_MOST_MS / 1000 / PHYSICS_DT);

/** A scheduled bus on our carriageway at run time t, at least 2 km down the road. */
function findBus(seed: number, t: number): TrafficCar {
  const cars: TrafficCar[] = [];
  const n = carsInRange(seed, t, 2000, 20000, cars, OUR_LANE_INDEXES);
  for (let i = 0; i < n; i++) if (cars[i].model === BUS) return { ...cars[i] };
  throw new Error('no bus');
}

/** Steering that keeps the car on the line `offset` metres from the median, bend or not. */
function keep(sim: Simulation, offset: number): number {
  const c = sim.snapshot.carCurr, o = sim.snapshot.originZ, p = sim.road.pointAt(c.z + o + 14, offset);
  return steerToward(c.x, c.z, c.qx, c.qy, c.qz, c.qw, p.x, p.z - o, 3);
}

describe('ghost clearance uses the traffic boxes', () => {
  it('a resuming ghost 7.0 m behind a bus centre stays a ghost until it is past the bus extents', () => {
    const seed = 7, t0 = 10;
    const sim = new Simulation(42);
    sim.restartRun(seed, 0);
    sim.syncRunTime(t0);
    const bus = findBus(seed, t0 + PHYSICS_DT);
    const lane = LANES[bus.laneIndex];
    // The player's car 7.0 m behind the bus centre, in its lane, at its speed.
    const z = bus.z - 7.0;
    const p = sim.road.pointAt(z, lane.offset);
    const tg = sim.road.tangent(z);
    const yaw = Math.atan2(tg.x, tg.z);
    sim.restoreCar({
      px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
      vx: (tg.x / tg.z) * lane.velocity, vy: 0, vz: lane.velocity, wx: 0, wy: 0, wz: 0,
    });
    sim.setPaused(true);
    sim.setPaused(false); // resume: ghost for RESUME_GHOST_MS, then until clear
    const busCentre = () => sim.traffic.entries.get(bus.id);
    /** Distance from the bus centre back to the player's car centre, along the road. */
    const gap = () => {
      const e = busCentre()!;
      return e.curr.z + sim.physics.originZ - sim.worldZ();
    };
    // Keep pace with the bus through the ghost time and a second more.
    for (let i = 0; i < GHOST_STEPS + 60; i++) {
      const g = busCentre() ? gap() : 7;
      sim.step({ throttle: g < 7 ? 0 : 1, brake: g < 6.8 ? 0.3 : 0, steer: keep(sim, lane.offset), handbrake: false });
      expect(busCentre()).toBeDefined();
      if (gap() < MODELS[BUS].length / 2 + 2.2) expect(sim.snapshot.ghost).toBe(true);
    }
    expect(gap()).toBeLessThan(MODELS[BUS].length / 2 + 2.2); // still overlapping the bus...
    expect(sim.snapshot.ghost).toBe(true); // ...so still a ghost
    // Drop back: the car turns solid once it is clear of the bus (and nothing else is near).
    let solidAt = -1;
    for (let i = 0; i < 60 * 6 && solidAt < 0; i++) {
      sim.step({ throttle: 0, brake: 1, steer: keep(sim, lane.offset), handbrake: false });
      if (!sim.snapshot.ghost) solidAt = gap();
    }
    expect(solidAt).toBeGreaterThan(MODELS[BUS].length / 2 + 2.2);
    sim.dispose();
  });

  it('a car in the next lane does not keep a resumed car a ghost (the check is per box, not a circle)', () => {
    const seed = 7, t0 = 10;
    const sim = new Simulation(42);
    sim.restartRun(seed, 0);
    sim.syncRunTime(t0);
    const bus = findBus(seed, t0 + PHYSICS_DT);
    const lane = LANES[bus.laneIndex];
    // Alongside the bus, one lane over, level with its centre: 3.6 m apart sideways.
    const otherLane = lane.lane === 0 ? 1 : lane.lane - 1;
    const z = bus.z;
    // Nothing in our own lane near us for the next seconds (only the bus beside us).
    const li = LANES.findIndex((l) => l.side === -1 && l.lane === otherLane);
    const cars: TrafficCar[] = [];
    for (let t = t0; t < t0 + 6; t += 0.25) {
      const n = carsInRange(seed, t, z - 150, z + 250, cars, [li]);
      for (let i = 0; i < n; i++) sim.applyClaim(cars[i].id);
    }
    const p = sim.road.pointAt(z, ROAD.laneOffset(otherLane, -1));
    const tg = sim.road.tangent(z);
    const yaw = Math.atan2(tg.x, tg.z);
    sim.restoreCar({
      px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
      vx: (tg.x / tg.z) * lane.velocity, vy: 0, vz: lane.velocity, wx: 0, wy: 0, wz: 0,
    });
    const others = sim.traffic.entries;
    sim.setPaused(true);
    sim.setPaused(false);
    // Keep level with the bus (within the old 6 m circle, which kept the car a ghost forever here).
    const ahead = () => { const e = sim.traffic.entries.get(bus.id); return e ? e.curr.z - sim.car.currPos.z : 0; };
    for (let i = 0; i < GHOST_STEPS + 3; i++) {
      sim.step({ throttle: ahead() > 0 ? 1 : 0, brake: ahead() < -0.5 ? 0.3 : 0, steer: keep(sim, ROAD.laneOffset(otherLane, -1)), handbrake: false });
    }
    const b = sim.traffic.entries.get(bus.id)!.curr;
    expect(Math.hypot(b.x - sim.car.currPos.x, b.z - sim.car.currPos.z)).toBeLessThan(6);
    // Solid unless some car is actually overlapping it (boxes plus the margins: 1.5 m along, 0.5 m sideways).
    let overlapping = false;
    for (const e of others.values()) {
      const m = MODELS[e.model];
      const dz = Math.abs(e.curr.z - sim.car.currPos.z), dx = Math.abs(e.curr.x - sim.car.currPos.x);
      if (dz < m.length / 2 + 2.2 + 1.5 && dx < m.width / 2 + 0.9 + 0.5) overlapping = true;
    }
    expect(overlapping).toBe(false);
    expect(sim.snapshot.ghost).toBe(false);
    sim.dispose();
  });
});

describe('who comes back standing in the fast lane', () => {
  const FAST = LANES.findIndex((l) => l.side === -1 && l.lane === 2), idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  /** The car stands in the fast lane at run time t0, 6 km down the road, and has just come back. */
  function standing(seed: number, t0: number): Simulation {
    const sim = new Simulation(42);
    sim.restartRun(seed, 0);
    sim.syncRunTime(t0);
    const z = 6000, p = sim.road.levelAt(z, LANES[FAST].offset), tg = sim.road.tangent(z), yaw = Math.atan2(tg.x, tg.z);
    sim.restoreCar({ px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 });
    sim.setPaused(true);
    sim.setPaused(false);
    return sim;
  }

  it('is solid only when nobody fast is close behind, after 8 s at the latest, and is not hit in the next two seconds', () => {
    let longer = 0, early = 0;
    for (let k = 0; k < 24; k++) {
      const sim = standing(100 + k, 60 + k * 3.7);
      let solid = 0;
      for (let i = 1; i <= MOST_STEPS + 300 && solid === 0; i++) { sim.step(idle); if (!sim.snapshot.ghost) solid = i; }
      expect(solid).toBeGreaterThanOrEqual(GHOST_STEPS - 1);
      if (solid > GHOST_STEPS + 2) longer++;
      if (solid < MOST_STEPS - 2) {
        early++;
        for (let i = 0; i < 120; i++) sim.step(idle);
        expect(sim.traffic.hits, `run ${k}, solid after ${solid} steps`).toBe(0);
      }
      sim.dispose();
    }
    expect(longer).toBeGreaterThan(3); // (it is a common case, not a rare one)
    expect(early).toBeGreaterThan(3);
  });

  it('asks who gets here first: not who is slower, beside us, far away or already hit', () => {
    const sim = standing(7, 60), t = sim.runTime, cars: TrafficCar[] = [], n = carsInRange(7, t, 6000, 9000, cars, [FAST]);
    expect(n).toBeGreaterThan(5);
    // A car with nobody near it in the fast lane: only it can be the one.
    const list = cars.slice(0, n).sort((a, b) => a.z - b.z), i = list.findIndex((c, k) => k > 0 && k < list.length - 1 && c.z - list[k - 1].z > 100 && list[k + 1].z - c.z > 100 && Math.abs(c.offset - LANES[FAST].offset) < 0.5), car = list[i];
    expect(i).toBeGreaterThan(0);
    const half = MODELS[car.model].length / 2, from = (metres: number, speed: number, offset = car.offset): boolean => sim.traffic.closingIn(7, t, car.z + half + 2 + metres, offset, speed, 2, 0.9, 2.5);
    expect(from(60, 0)).toBe(true);
    expect(from(60, 20)).toBe(false); // 13 m/s faster than we are: more than four seconds away
    expect(from(20, 20)).toBe(true);
    expect(from(20, car.velocity + 1)).toBe(false); // we get away
    sim.applyClaim(car.id);
    expect(from(60, 0)).toBe(false);
    sim.dispose();
  });
});
