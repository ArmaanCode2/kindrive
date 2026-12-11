import { beforeAll, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/game/simulation';
import { newCarStateRecord } from '../../src/net/index';
import { CAR_FLAG } from '../../src/net/protocol';
import { initPhysics } from '../../src/physics/physics';
import { carFlags, fillCarState } from '../../tools/carState';
import { BotDriver, ROAD_SEED } from '../../tools/driver';

beforeAll(async () => {
  await initPhysics();
});

describe('carFlags', () => {
  it('is zero for a car simply driving', () => {
    expect(carFlags(false, false, 0, 30, false, false)).toBe(0);
  });

  it('sets each flag from its source', () => {
    expect(carFlags(true, true, 1, 5, false, false)).toBe(CAR_FLAG.PAUSED | CAR_FLAG.GHOST | CAR_FLAG.BRAKING);
    expect(carFlags(false, true, 0, 30, false, false)).toBe(CAR_FLAG.GHOST);
    expect(carFlags(false, false, 0, -2, false, false)).toBe(CAR_FLAG.REVERSING);
    expect(carFlags(false, false, 0, 0, true, false)).toBe(CAR_FLAG.HANDBRAKE);
    expect(carFlags(false, false, 0, 30, false, true)).toBe(CAR_FLAG.AIRBORNE);
  });
});

describe('fillCarState', () => {
  it('sends world z (physics z plus the floating origin), the run time and tick of the pose', () => {
    const sim = new Simulation(ROAD_SEED);
    sim.restartRun(77, 2);
    const driver = new BotDriver(sim, 1, 0);
    const input = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };
    while (sim.physics.originZ === 0) {
      driver.control(1 / 60, input);
      sim.step(input);
    }
    const rec = newCarStateRecord();
    fillCarState(sim, 2, false, rec);
    const s = sim.snapshot;
    expect(s.originZ).toBeGreaterThan(0);
    expect(rec.playerId).toBe(2);
    expect(rec.pz).toBeCloseTo(sim.worldZ(), 9);
    expect(rec.px).toBe(s.carCurr.x);
    expect(rec.runMs).toBe(Math.round(s.runTime * 1000));
    expect(rec.tick).toBe(s.tick & 0xffff);
    expect(Math.hypot(rec.qx, rec.qy, rec.qz, rec.qw)).toBeCloseTo(1, 6);
    expect(rec.vz).toBe(s.velocity.z);
    expect(rec.vz).toBeGreaterThan(15);
    expect(rec.throttle).toBe(s.throttle);
    expect(rec.steer).toBeGreaterThanOrEqual(-1);
    expect(rec.steer).toBeLessThanOrEqual(1);
    expect(Number.isFinite(rec.wy)).toBe(true);
    expect(rec.flags & CAR_FLAG.PAUSED).toBe(0);
    sim.dispose();
  });

  it('flags a paused car as PAUSED and GHOST while it brakes', () => {
    const sim = new Simulation(ROAD_SEED);
    sim.restartRun(77, 0);
    for (let i = 0; i < 180; i++) sim.step({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    sim.setPaused(true);
    sim.step({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    const rec = newCarStateRecord();
    fillCarState(sim, 0, false, rec);
    expect(rec.flags & CAR_FLAG.PAUSED).toBe(CAR_FLAG.PAUSED);
    expect(rec.flags & CAR_FLAG.GHOST).toBe(CAR_FLAG.GHOST);
    expect(rec.flags & CAR_FLAG.BRAKING).toBe(CAR_FLAG.BRAKING);
    expect(rec.brake).toBe(1);
    sim.dispose();
  });
});
