import { beforeAll, describe, expect, it } from 'vitest';
import { FixedStepper } from '../src/core/fixedStep';
import { MAX_STEPS_PER_FRAME, Simulation, START_Z } from '../src/game/simulation';
import { RESUME_GHOST_MS, spawnSlot } from '../src/net/protocol';
import { GROUP, initPhysics, interacts, PHYSICS_DT } from '../src/physics/physics';
import { ROAD } from '../src/world/road';

beforeAll(async () => {
  await initPhysics();
});

const drive = { throttle: 1, brake: 0, steer: 0, handbrake: false };
const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };

describe('Simulation multiplayer hooks', () => {
  it('restartRun puts the car in its spawn slot with the given traffic seed and the clock at zero', () => {
    const sim = new Simulation(42);
    for (let i = 0; i < 60; i++) sim.step(drive);
    sim.restartRun(123456, 5);
    expect(sim.trafficSeed).toBe(123456);
    expect(sim.runTime).toBe(0);
    const slot = spawnSlot(5);
    const expected = sim.road.pointAt(START_Z + slot.zOffset, ROAD.laneOffset(slot.lane, -1));
    const t = sim.car.body.translation();
    expect(t.x).toBeCloseTo(expected.x, 1);
    expect(t.z + sim.physics.originZ).toBeCloseTo(expected.z, 1);
    sim.dispose();
  });

  it('holds the clock and the car while frozen (countdown), then runs again', () => {
    const sim = new Simulation(42);
    sim.restartRun(7, 0);
    sim.setClockFrozen(true);
    const z0 = sim.car.body.translation().z;
    for (let i = 0; i < 120; i++) sim.step(drive);
    expect(sim.runTime).toBe(0);
    expect(Math.abs(sim.car.body.translation().z - z0)).toBeLessThan(0.05);
    sim.setClockFrozen(false);
    for (let i = 0; i < 60; i++) sim.step(drive);
    expect(sim.runTime).toBeCloseTo(1, 6);
    expect(sim.car.body.translation().z - z0).toBeGreaterThan(1);
    sim.dispose();
  });

  it('follows the shared clock: small drift is slewed, large drift snaps', () => {
    const sim = new Simulation(42);
    sim.restartRun(7, 0);
    for (let i = 0; i < 60; i++) sim.step(idle);
    const before = sim.runTime;
    sim.syncRunTime(before + 0.05); // 50 ms ahead: corrected gradually
    expect(sim.runTime).toBeGreaterThan(before);
    expect(sim.runTime - before).toBeLessThanOrEqual(0.0021);
    sim.syncRunTime(before + 5); // 5 s ahead: snap
    expect(sim.runTime).toBeCloseTo(before + 5, 9);
    sim.dispose();
  });

  it('after a clock snap, traffic bodies are re-created at their new poses instead of flying there', () => {
    const sim = new Simulation(42);
    sim.restartRun(7, 0);
    for (let i = 0; i < 60 * 3; i++) sim.step(drive);
    sim.syncRunTime(sim.runTime + 20);
    sim.step(idle);
    for (const e of sim.traffic.entries.values()) {
      const v = e.body.linvel();
      expect(Math.hypot(v.x, v.y, v.z)).toBeLessThan(60); // lane speeds are under 35 m/s
    }
    sim.dispose();
  });

  it('while paused, the car brakes whatever the input and is a ghost to traffic', () => {
    const sim = new Simulation(42);
    sim.restartRun(7, 0);
    for (let i = 0; i < 60 * 4; i++) sim.step(drive);
    expect(sim.car.speed).toBeGreaterThan(10);
    sim.setPaused(true);
    for (let i = 0; i < 60 * 6; i++) sim.step(drive);
    expect(Math.abs(sim.car.speed)).toBeLessThan(0.5);
    expect(sim.snapshot.paused).toBe(true);
    expect(sim.snapshot.ghost).toBe(true);
    const groups = sim.car.chassis.collisionGroups();
    expect(interacts(groups, (GROUP.TRAFFIC << 16) | GROUP.CAR)).toBe(false);
    sim.dispose();
  });

  it('stays a ghost for RESUME_GHOST_MS after resuming, then collides with traffic again', () => {
    const sim = new Simulation(42);
    sim.restartRun(7, 0);
    sim.setPaused(true);
    for (let i = 0; i < 30; i++) sim.step(idle);
    sim.setPaused(false);
    const ghostSteps = Math.round((RESUME_GHOST_MS / 1000) * 60);
    for (let i = 0; i < ghostSteps - 5; i++) sim.step(idle);
    expect(sim.snapshot.ghost).toBe(true);
    expect(sim.snapshot.paused).toBe(false);
    for (let i = 0; i < 30; i++) sim.step(idle);
    expect(sim.snapshot.ghost).toBe(false);
    expect(interacts(sim.car.chassis.collisionGroups(), (GROUP.TRAFFIC << 16) | GROUP.CAR)).toBe(true);
    sim.dispose();
  });
});

const GHOST_STEPS = Math.round(RESUME_GHOST_MS / 1000 / PHYSICS_DT);

/** A run with the car at about 30 m/s, the clock following a "wall clock" like the game's sync. */
function carAt30(): Simulation {
  const sim = new Simulation(42);
  sim.restartRun(7, 0);
  while (sim.car.speed < 30) sim.step(drive);
  return sim;
}

describe('hidden tab: braking and the resume ghost when no steps ran while paused', () => {
  it('a 5 s hide with no steps: stopped on resume, and a full ghost tail despite the clock snap', () => {
    const sim = carAt30();
    sim.setPaused(true); // tab hidden: no animation frames, so no steps
    sim.setPaused(false, 5);
    expect(Math.abs(sim.snapshot.speed)).toBeLessThan(0.5);
    sim.syncRunTime(sim.runTime + 5); // the first frame back snaps the clock past the hidden time
    expect(sim.clockSnaps).toBe(1);
    for (let i = 0; i < GHOST_STEPS - 5; i++) {
      sim.step(idle);
      expect(sim.snapshot.ghost).toBe(true);
    }
    expect(Math.abs(sim.car.speed)).toBeLessThan(0.5);
    sim.dispose();
  });

  it('a 0.5 s alt-tab at 30 m/s brakes off about 4 m/s (8 m/s²), not to a dead stop, and keeps the ghost tail', () => {
    const sim = carAt30();
    const v0 = sim.car.speed;
    const w0 = sim.snapshot.angularVelocity.y;
    sim.setPaused(true);
    sim.setPaused(false, 0.5);
    expect(sim.snapshot.speed).toBeGreaterThan(v0 - 4.3);
    expect(sim.snapshot.speed).toBeLessThan(v0 - 3.7);
    expect(Math.abs(sim.snapshot.angularVelocity.y)).toBeLessThanOrEqual(Math.abs(w0) + 1e-9);
    sim.syncRunTime(sim.runTime + 0.5); // snap
    for (let i = 0; i < GHOST_STEPS - 5; i++) sim.step(drive);
    expect(sim.snapshot.ghost).toBe(true);
    sim.dispose();
  });

  it('a connection-lost pause where steps did run is not braked twice', () => {
    const sim = carAt30();
    sim.setPaused(true);
    for (let i = 0; i < 30; i++) sim.step(drive); // 0.5 s of held braking, simulated
    const vHeld = sim.car.speed;
    expect(vHeld).toBeLessThan(29);
    sim.setPaused(false, 0.5);
    expect(sim.snapshot.speed).toBeCloseTo(vHeld, 6);
    sim.dispose();
  });

  it('only the part of the pause that was not simulated is braked', () => {
    const sim = carAt30();
    sim.setPaused(true);
    for (let i = 0; i < 6; i++) sim.step(drive); // 0.1 s simulated
    const vHeld = sim.car.speed;
    sim.setPaused(false, 0.6); // 0.5 s missed
    expect(sim.snapshot.speed).toBeCloseTo(vHeld - 4, 1);
    sim.dispose();
  });

  it('a resume without a duration (bots, the rejoin ghost) does not brake', () => {
    const sim = carAt30();
    const v0 = sim.car.speed;
    sim.setPaused(true);
    sim.setPaused(false);
    expect(sim.snapshot.speed).toBeCloseTo(v0, 6);
    expect(sim.snapshot.ghost).toBe(true);
    sim.dispose();
  });
});

describe('run clock at low frame rates', () => {
  /** Drive the simulation the way the game does: a fixed stepper, then a sync to the wall clock. */
  function runAt(fps: number, seconds: number, sim: Simulation, startWall = 0, jitter = 0): number {
    const stepper = new FixedStepper(PHYSICS_DT, MAX_STEPS_PER_FRAME);
    let wall = startWall;
    const frames = Math.round(seconds * fps);
    for (let f = 0; f < frames; f++) {
      const dt = 1 / fps + (f % 2 === 0 ? jitter : -jitter);
      wall += dt;
      const plan = stepper.advance(dt);
      for (let i = 0; i < plan.steps; i++) sim.step(idle);
      sim.syncRunTime(wall);
    }
    return wall;
  }

  it('catches up 5 steps a frame', () => {
    expect(MAX_STEPS_PER_FRAME).toBeGreaterThanOrEqual(5);
  });

  it('at a steady 15 fps for 20 s the clock never snaps', () => {
    const sim = new Simulation(42);
    sim.restartRun(7, 0);
    const wall = runAt(15, 20, sim);
    expect(sim.clockSnaps).toBe(0);
    expect(Math.abs(sim.runTime - wall)).toBeLessThan(0.05);
    sim.dispose();
  });

  it('at 15 fps with uneven frames (55/78 ms) the clock never snaps', () => {
    const sim = new Simulation(42);
    sim.restartRun(7, 0);
    const wall = runAt(15, 20, sim, 0, 0.0115);
    expect(sim.clockSnaps).toBe(0);
    expect(Math.abs(sim.runTime - wall)).toBeLessThan(0.05);
    sim.dispose();
  });

  it('at 60 fps a 0.2 s drift is absorbed without a snap', () => {
    const sim = new Simulation(42);
    sim.restartRun(7, 0);
    const wall = runAt(60, 4, sim, 0.2);
    expect(sim.clockSnaps).toBe(0);
    expect(Math.abs(sim.runTime - wall)).toBeLessThan(0.02);
    sim.dispose();
  });

  it('at 15 fps a 0.2 s drift is absorbed within 3 s (slew grows with the time stepped)', () => {
    const sim = new Simulation(42);
    sim.restartRun(7, 0);
    const wall = runAt(15, 3, sim, 0.2);
    expect(sim.clockSnaps).toBe(0);
    expect(Math.abs(sim.runTime - wall)).toBeLessThan(0.02);
    sim.dispose();
  });

  it('counts snaps', () => {
    const sim = new Simulation(42);
    sim.restartRun(7, 0);
    sim.syncRunTime(10);
    sim.syncRunTime(10.001);
    expect(sim.clockSnaps).toBe(1);
    sim.dispose();
  });

  it('restoreCar puts a car back at a world pose far down the road, moving, on the road (rejoin mid-run)', () => {
    // The state a rejoining driver gets back from the room: 2.5 km down the road in lane 2, at 30 m/s.
    const probe = new Simulation(42);
    const zWorld = 2500;
    const p = probe.road.pointAt(zWorld, ROAD.laneOffset(2, -1));
    const t = probe.road.tangent(zWorld);
    const yaw = Math.atan2(t.x, t.z);
    const rec = {
      px: p.x, py: p.y + 0.57, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
      vx: t.x * 30, vy: 0, vz: t.z * 30, wx: 0, wy: 0, wz: 0,
    };
    probe.dispose();
    const b = new Simulation(42);
    b.restartRun(7, 1);
    b.syncRunTime(80);
    b.restoreCar(rec);
    expect(b.worldZ()).toBeCloseTo(rec.pz, 2);
    expect(b.physics.originZ).toBe(2000);
    expect(b.snapshot.carCurr.z + b.snapshot.originZ).toBeCloseTo(rec.pz, 2);
    expect(b.snapshot.velocity.z).toBeCloseTo(rec.vz, 3);
    // The game resumes a rejoining driver as a ghost (no braking: nothing was missed while away).
    b.setPaused(true);
    b.setPaused(false, 0);
    expect(b.snapshot.ghost).toBe(true);
    const z0 = b.worldZ();
    for (let i = 0; i < 60; i++) b.step({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    expect(b.worldZ() - z0).toBeGreaterThan(rec.vz * 0.8);
    const road = b.road.pointAt(b.worldZ(), 0).y;
    expect(Math.abs(b.car.body.translation().y - 0.57 - road)).toBeLessThan(0.3);
    b.dispose();
  });

  it('the snapshot follows the run clock at once after a sync (car state is stamped from it)', () => {
    const sim = new Simulation(42);
    sim.restartRun(7, 0);
    for (let i = 0; i < 30; i++) sim.step(idle);
    sim.syncRunTime(sim.runTime + 4.9); // snap, as after a hidden tab
    expect(sim.snapshot.runTime).toBe(sim.runTime);
    sim.syncRunTime(sim.runTime + 0.01); // slew
    expect(sim.snapshot.runTime).toBe(sim.runTime);
    sim.dispose();
  });
});

