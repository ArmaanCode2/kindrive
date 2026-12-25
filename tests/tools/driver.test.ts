import { beforeAll, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/game/simulation';
import { spawnSlot } from '../../src/net/protocol';
import { initPhysics } from '../../src/physics/physics';
import { ROAD } from '../../src/world/road';
import { CRASH_DV, CrashDetector } from '../../tools/crash';
import {
  BOT_CAR, BotDriver, DriverBrain, LANE_SPEEDS, MAX_CRUISE, MIN_BOT_CRUISE, ROAD_SEED, newDriveCommand, newLaneGaps, scanTraffic, steerToward, type CrashKind,
  type LaneGaps,
} from '../../tools/driver';

beforeAll(async () => {
  await initPhysics();
});

const DT = 1 / 60;
const yawQuat = (yaw: number) => ({ qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2) });

describe('steerToward (lane keeper core)', () => {
  it('is zero for a target straight ahead', () => {
    expect(steerToward(0, 0, 0, 0, 0, 1, 0, 20, 4)).toBeCloseTo(0, 9);
  });

  it('steers left (positive) for a target ahead-left (+x when facing +z) and right for ahead-right', () => {
    expect(steerToward(0, 0, 0, 0, 0, 1, 2, 20, 4)).toBeGreaterThan(0);
    expect(steerToward(0, 0, 0, 0, 0, 1, -2, 20, 4)).toBeLessThan(0);
  });

  it('accounts for the heading: a car yawed toward +x with the target on +x steers straight', () => {
    const q = yawQuat(Math.PI / 2);
    expect(steerToward(5, 5, q.qx, q.qy, q.qz, q.qw, 25, 5, 4)).toBeCloseTo(0, 6);
  });

  it('wraps the angle and clamps to -1..1 (target behind-left gives full left)', () => {
    expect(steerToward(0, 0, 0, 0, 0, 1, 1, -20, 4)).toBe(1);
    expect(steerToward(0, 0, 0, 0, 0, 1, -1, -20, 4)).toBe(-1);
  });
});

/** An empty road: no traffic in any lane. */
const emptyGaps = (): LaneGaps[] => newLaneGaps();

/** Run the brain alone, with a car whose speed follows the brain's target speed (no physics). */
function runBrain(seed: number, seconds: number, gaps: LaneGaps[]) {
  const brain = new DriverBrain(seed, 1);
  const cmd = newDriveCommand();
  const lanes: number[] = [];
  let brakingSteps = 0;
  let speed = 27;
  for (let i = 0; i < seconds * 60; i++) {
    brain.update(DT, speed, gaps, cmd);
    speed = cmd.targetSpeed;
    lanes.push(cmd.lane);
    if (cmd.brake > 0) brakingSteps++;
  }
  return { brain, lanes, brakingSteps };
}

describe('DriverBrain (seeded decisions)', () => {
  it('changes lanes now and then on an empty road, one adjacent lane at a time, smoothly', () => {
    const { brain, lanes } = runBrain(11, 120, emptyGaps());
    expect(brain.laneChanges).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < lanes.length; i++) {
      expect(lanes[i]).toBeGreaterThanOrEqual(0);
      expect(lanes[i]).toBeLessThanOrEqual(3);
      expect(Math.abs(lanes[i] - lanes[i - 1])).toBeLessThan(0.05); // no step in the lane target
    }
  });

  it('is repeatable for a seed and differs between seeds', () => {
    const a = runBrain(5, 60, emptyGaps()).lanes;
    const b = runBrain(5, 60, emptyGaps()).lanes;
    const c = runBrain(6, 60, emptyGaps()).lanes;
    expect(b).toEqual(a);
    expect(c).not.toEqual(a);
  });

  it('brakes occasionally when nothing is close behind', () => {
    const { brain, brakingSteps } = runBrain(3, 120, emptyGaps());
    expect(brain.brakeEvents).toBeGreaterThanOrEqual(2);
    expect(brakingSteps).toBeGreaterThan(0);
  });

  it('never brakes for fun with a car close behind in its lane', () => {
    const gaps = emptyGaps();
    for (const g of gaps) { g.behindGap = 12; g.behindSpeed = 30; } // every lane busy behind
    const { brain, brakingSteps } = runBrain(3, 120, gaps);
    expect(brain.brakeEvents).toBe(0);
    expect(brain.laneChanges).toBe(0); // and never cuts in front of them
    expect(brakingSteps).toBe(0);
  });

  it('follows a slower car ahead instead of running into it', () => {
    const gaps = emptyGaps();
    for (const g of gaps) { g.aheadGap = 15; g.aheadSpeed = 20; g.behindGap = 5; g.behindSpeed = 30; }
    const brain = new DriverBrain(1, 1);
    const cmd = newDriveCommand();
    brain.update(DT, 30, gaps, cmd);
    expect(cmd.targetSpeed).toBeLessThan(20);
    expect(cmd.throttle).toBe(0);
    expect(cmd.brake).toBeGreaterThan(0.5); // closing at 10 m/s with 15 m to go
  });

  it('cruises at a seeded speed between 30 and 50 m/s per bot, never slower than its lane', () => {
    const tops = Array.from({ length: 40 }, (_, seed) => new DriverBrain(seed, 0).cruiseTop);
    expect(Math.min(...tops)).toBeGreaterThanOrEqual(MIN_BOT_CRUISE);
    expect(Math.max(...tops)).toBeLessThanOrEqual(MAX_CRUISE);
    expect(Math.max(...tops)).toBeGreaterThan(45);
    expect(new DriverBrain(1, 0, 50).cruiseTop).toBe(50);
    const cmd = newDriveCommand();
    new DriverBrain(1, 0, 50).update(DT, 0, emptyGaps(), cmd);
    expect(cmd.targetSpeed).toBe(50);
    new DriverBrain(1, 2, 20).update(DT, 0, emptyGaps(), cmd); // slower than lane 2's traffic: keeps up
    expect(cmd.targetSpeed).toBeGreaterThan(33);
  });
});

function laneError(sim: Simulation, lane: number): number {
  const s = sim.snapshot; // (across the road, not along x: where it runs at an angle the two differ by half a metre)
  return Math.abs(sim.road.offsetAt(s.carCurr.x, s.carCurr.z + s.originZ) - ROAD.laneOffset(lane, -1));
}

function drive(seed: number, slot: number, seconds: number, cruise?: number) {
  const sim = new Simulation(ROAD_SEED);
  sim.restartRun(seed, slot, BOT_CAR);
  const driver = new BotDriver(sim, seed * 7 + slot, spawnSlot(slot).lane, cruise);
  const input = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };
  let maxSpeed = 0, maxSteadyError = 0, minY = Infinity;
  for (let i = 0; i < seconds * 60; i++) {
    driver.control(DT, input);
    sim.step(input);
    maxSpeed = Math.max(maxSpeed, sim.snapshot.speed);
    // Lane-keeping error once settled in a lane (not mid-change, not in the first seconds).
    if (i > 60 * 6 && !driver.brain.changing && driver.brain.sinceChange > 2) {
      maxSteadyError = Math.max(maxSteadyError, laneError(sim, driver.brain.lane));
    }
    minY = Math.min(minY, sim.snapshot.carCurr.y - sim.road.elevation(sim.worldZ()));
  }
  return { sim, driver, maxSpeed, maxSteadyError, minY };
}

describe('BotDriver on a real simulation', () => {
  it('drives the highway in traffic: keeps its lane, changes lanes, stays under the speed cap, hits nothing', () => {
    const { sim, driver, maxSpeed, maxSteadyError, minY } = drive(424242, 1, 75);
    expect(sim.worldZ()).toBeGreaterThan(1500);
    expect(maxSpeed).toBeLessThanOrEqual(MAX_CRUISE + 1);
    expect(maxSteadyError).toBeLessThan(0.6);
    expect(driver.brain.laneChanges).toBeGreaterThanOrEqual(2);
    expect(sim.traffic.hits).toBe(0);
    expect(minY).toBeGreaterThan(-0.5);
    sim.dispose();
  });

  it('is repeatable: the same seeds give the same drive', () => {
    const a = drive(99, 2, 20);
    const b = drive(99, 2, 20);
    expect(b.sim.worldZ()).toBe(a.sim.worldZ());
    expect(b.sim.snapshot.carCurr.x).toBe(a.sim.snapshot.carCurr.x);
    a.sim.dispose();
    b.sim.dispose();
  });

  it('drives at 50 m/s where the road is clear, in traffic, without hitting anything', () => {
    const { sim, maxSpeed, maxSteadyError } = drive(5000, 0, 90, 50);
    expect(maxSpeed).toBeGreaterThan(45);
    expect(maxSpeed).toBeLessThanOrEqual(MAX_CRUISE + 1);
    expect(maxSteadyError).toBeLessThan(0.6);
    expect(sim.traffic.hits).toBe(0);
    sim.dispose();
  });

  it('drives from every spawn slot without hitting traffic', () => {
    for (let slot = 0; slot < 8; slot++) {
      const { sim } = drive(1000 + slot, slot, 40, [50, 44, 38, 32][slot % 4]);
      expect(sim.traffic.hits, `slot ${slot}`).toBe(0);
      expect(sim.worldZ(), `slot ${slot}`).toBeGreaterThan(700);
      sim.dispose();
    }
  });
});

/** Drive normally for `before` seconds, then crash on purpose; Δv as the bot's fallback detector measures it. */
function crashRun(seed: number, slot: number, kind: CrashKind, before: number) {
  const sim = new Simulation(ROAD_SEED);
  sim.restartRun(seed, slot, BOT_CAR);
  const driver = new BotDriver(sim, seed * 7 + slot, spawnSlot(slot).lane, 44);
  const input = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };
  const detector = new CrashDetector();
  const st = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 };
  let crashAt = Number.NaN, maxDv = 0, hitsAtCrash = -1, speedAtStart = 0, peak = 0, after = 18, firstDv = 0;
  for (let i = 0; i < (before + 30) * 60 && after > 0; i++) {
    if (i === before * 60) {
      driver.crashInto(kind);
      speedAtStart = sim.snapshot.speed;
    }
    driver.control(DT, input);
    sim.step(input);
    const s = sim.snapshot;
    Object.assign(st, { vx: s.velocity.x, vz: s.velocity.z });
    const dv = detector.push(st);
    if (i < before * 60) {
      maxDv = Math.max(maxDv, dv);
    } else if (!Number.isNaN(crashAt)) {
      peak = Math.max(peak, dv); // the impact's peak, over the 300 ms after the detection
      after--;
    } else if (dv >= CRASH_DV) {
      crashAt = i * DT - before;
      hitsAtCrash = sim.traffic.removedIds.size;
      peak = firstDv = dv;
    }
  }
  return { sim, driver, crashAt, maxDvBefore: maxDv, hitsAtCrash, speedAtStart, peak, firstDv };
}

describe('BotDriver deliberate crashes (Phase 4)', () => {
  it('into the median: a near head-on crash from any lane, far over the threshold (no scrape)', () => {
    // B's smooth barriers let a glancing hit slide, so only the speed across the barrier crashes. The car
    // changes lanes out to the shoulder, slows to CRASH_SPEED (65 km/h) there and turns in, aiming beyond
    // the barrier: the hit is near head-on (69 runs measured: all crashed into the median, peak Δv from 16.0; from 12 with three
    // lanes, where the run-up is a lane shorter, and with walls that no longer give a kick at the joints of their blocks).
    for (const [seed, slot] of [[1, 0], [2, 1], [3, 2], [4, 3], [5, 5], [3, 3], [6, 7], [7, 0], [12, 6]]) {
      const r = crashRun(seed, slot, 'median', 8);
      expect(r.maxDvBefore, `seed ${seed}: ordinary driving`).toBeLessThan(3);
      expect(r.speedAtStart, `seed ${seed}`).toBeGreaterThan(25);
      expect(r.crashAt, `seed ${seed}`).toBeLessThan(20); // (17.1 s at most since the cars are stronger: more speed to brake off first)
      expect(r.firstDv, `seed ${seed} slot ${slot}: Δv of the first contact`).toBeGreaterThan(CRASH_DV);
      expect(r.peak, `seed ${seed} slot ${slot}: the impact's peak Δv`).toBeGreaterThan(1.3 * CRASH_DV);
      expect(r.driver.scrapes, `seed ${seed} slot ${slot}: no scrape`).toBe(0);
      expect(r.hitsAtCrash, `seed ${seed} slot ${slot}: the median, not traffic on the way`).toBe(0);
      const crash = (r.sim.snapshot as { crash?: unknown }).crash;
      if (crash !== undefined) expect(crash, `seed ${seed} slot ${slot}: the simulation's own detector`).not.toBeNull();
      r.sim.dispose();
    }
  });

  it('into traffic: crashes into a scheduled car (it leaves the schedule: a claim), never the guardrail', () => {
    // 80 runs measured (seeds 1-40, from 6 s and 13 s): every crash hit traffic; 77 the chosen car, 3 another
    // one on the way; 5.9 s to the crash typically, 17.9 s at most.
    for (const [seed, before] of [[11, 6], [12, 6], [13, 6], [14, 13], [24, 13], [22, 13]]) {
      const r = crashRun(seed, seed % 8, 'traffic', before);
      expect(r.crashAt, `seed ${seed}`).toBeLessThan(25);
      expect(r.driver.ramTarget, `seed ${seed}`).toBeGreaterThanOrEqual(0);
      expect(r.hitsAtCrash, `seed ${seed}: a scheduled car was hit by the crash`).toBeGreaterThanOrEqual(1);
      r.sim.dispose();
    }
  });

  it('a wreck brakes with no throttle or steering; reset() drives normally again', () => {
    const sim = new Simulation(ROAD_SEED);
    sim.restartRun(1, 0, BOT_CAR);
    const driver = new BotDriver(sim, 1, 1);
    const input = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };
    driver.crashInto('median');
    expect(driver.crashing).toBe('median');
    driver.wreck();
    driver.control(DT, input);
    expect(input).toMatchObject({ throttle: 0, brake: 1, steer: 0 });
    driver.reset(1);
    expect(driver.crashing).toBeNull();
    expect(driver.isWrecked).toBe(false);
    driver.control(DT, input);
    expect(input.throttle).toBeGreaterThan(0);
    sim.dispose();
  });

  it('a median attempt that only slides along the barrier (no crash) turns into a ram', () => {
    // At 6 m/s the barrier is touched without a crash (as a glancing hit on B's smooth barrier would be),
    // turning in from the shoulder right after the start, where our carriageway is kept clear of traffic.
    const sim = new Simulation(ROAD_SEED);
    sim.restartRun(3, 0, BOT_CAR);
    const driver = new BotDriver(sim, 3, spawnSlot(0).lane, 40);
    const input = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };
    const z0 = sim.worldZ();
    const p = sim.road.pointAt(z0, -(ROAD.outerEdge - 1.9));
    sim.restoreCar({ px: p.x, py: p.y + 0.6, pz: z0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 6, wx: 0, wy: 0, wz: 0 });
    driver.crashInto('median', 6);
    let touched = false;
    for (let i = 0; i < 10 * 60 && driver.scrapes === 0; i++) {
      driver.control(DT, input);
      sim.step(input);
      const s = sim.snapshot;
      if (s.carCurr.x - sim.road.lateral(s.carCurr.z + s.originZ) > -3) touched = true;
    }
    expect(touched).toBe(true);
    expect(sim.snapshot.crash).toBeNull();
    expect(driver.scrapes).toBe(1);
    expect(driver.crashing).toBe('traffic');
    driver.control(DT, input);
    expect(input.throttle).toBe(1); // ramming
    sim.dispose();
  });
});

describe('BotDriver.holdLane (the seat host until its scripted crash)', () => {
  it('keeps its lane at the lane\'s traffic speed, between the lane\'s cars, and hits nothing', () => {
    for (const [seed, slot] of [[21, 0], [22, 1], [23, 3], [24, 2]]) {
      const sim = new Simulation(ROAD_SEED);
      sim.restartRun(seed, slot, BOT_CAR);
      const driver = new BotDriver(sim, seed, spawnSlot(slot).lane, 44);
      const input = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };
      for (let i = 0; i < 12 * 60; i++) { driver.control(DT, input); sim.step(input); }
      driver.holdLane();
      const lane = driver.brain.lane, changes = driver.brain.laneChanges;
      let minSpeed = Infinity, maxSpeed = 0, slowest = Infinity;
      const gaps = newLaneGaps();
      for (let i = 0; i < 60 * 60; i++) {
        driver.control(DT, input);
        sim.step(input);
        scanTraffic(sim, gaps);
        if (gaps[lane].aheadGap < 60) slowest = Math.min(slowest, gaps[lane].aheadSpeed); // (somebody from a slower lane may pull out before us)
        if (i > 10 * 60) {
          minSpeed = Math.min(minSpeed, sim.snapshot.speed);
          maxSpeed = Math.max(maxSpeed, sim.snapshot.speed);
        }
      }
      const v = LANE_SPEEDS[lane];
      expect(driver.brain.laneChanges, `seed ${seed}`).toBe(changes);
      expect(minSpeed, `seed ${seed} lane ${lane}`).toBeGreaterThan(Math.min(v, slowest) - 3);
      expect(maxSpeed, `seed ${seed} lane ${lane}`).toBeLessThan(v + 3);
      expect(sim.traffic.hits, `seed ${seed}`).toBe(0);
      expect(laneError(sim, lane), `seed ${seed}`).toBeLessThan(0.6);
      sim.dispose();
    }
  });
});
