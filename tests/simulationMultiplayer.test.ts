import { beforeAll, describe, expect, it } from 'vitest';
import { Simulation, START_Z } from '../src/game/simulation';
import { RESUME_GHOST_MS, spawnSlot } from '../src/net/protocol';
import { GROUP, initPhysics, interacts } from '../src/physics/physics';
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
