import { CRUISE, NO_CARS, RANDOM_SKY } from '../protocol6';
import { describe, expect, it } from 'vitest';
import { ejectLaunch, ejectSeed, newLaunchVector } from '../../src/game/eject';
import { isBodyState, type PlayerInfo, type RoomSnapshot } from '../../src/net/protocol';
import {
  CRASH_DV, CrashDetector, DV_WINDOW_STEPS, clampBodyState, launchesFor, newCrashReport, occupantsOf, ownLaunches, sameLaunches,
  type StepState,
} from '../../tools/crash';

const state = (vx: number, vz: number, pz = 0): StepState => ({
  px: 1, py: 0.5, pz, qx: 0, qy: 0, qz: 0, qw: 1, vx, vy: 0, vz, wx: 0, wy: 0.1, wz: 0,
});

describe('CrashDetector (the bot\'s fallback, plan 5.5 thresholds)', () => {
  it('measures the horizontal velocity change over the last 100 ms (6 steps), 0 until the window is full', () => {
    const d = new CrashDetector();
    for (let i = 0; i < DV_WINDOW_STEPS; i++) expect(d.push(state(0, 30, i))).toBe(0);
    expect(d.push(state(0, 30, 6))).toBeCloseTo(0, 9);
    // Braking hard (1 g) changes the velocity ~1 m/s in 100 ms: far below a crash.
    let dv = 0;
    for (let i = 0; i < 12; i++) dv = d.push(state(0, 30 - (i + 1) * 0.16, 7 + i));
    expect(dv).toBeLessThan(1.1);
    // A wall: 30 -> 2 m/s within a few steps.
    d.push(state(0, 12, 20));
    dv = d.push(state(3, 2, 20.1));
    expect(dv).toBeGreaterThan(CRASH_DV);
  });

  it('reports the state at the start of the window (just before the impact) and the direction toward the obstacle', () => {
    const d = new CrashDetector();
    for (let i = 0; i <= DV_WINDOW_STEPS; i++) d.push(state(0, 30, 100 + i * 0.5));
    d.push(state(0, 5, 103.6)); // the car was thrown back from something ahead (+z)
    const r = d.report(newCrashReport());
    expect(r.pz).toBe(100.5); // 100 ms before the newest step
    expect(r.vz).toBe(30);
    expect([r.dx, r.dy, r.dz]).toEqual([0, 0, 1]);
    // A side impact from the left (+x) pushes the car toward -x.
    for (let i = 0; i <= DV_WINDOW_STEPS; i++) d.push(state(0, 30));
    d.push(state(-12, 30));
    const s = d.report(newCrashReport());
    expect(s.dx).toBeCloseTo(1, 9);
    expect(s.dz).toBeCloseTo(0, 9);
  });

  it('starts afresh after reset()', () => {
    const d = new CrashDetector();
    for (let i = 0; i < 10; i++) d.push(state(0, 30));
    d.reset();
    expect(d.push(state(0, 0))).toBe(0); // no old 30 m/s sample to compare with
  });
});

const player = (id: number, status: PlayerInfo['status'], seat: PlayerInfo['seat'] = null): PlayerInfo => ({
  id, nickname: `p${id}`, connected: true, ready: true, restart: false, status, leader: id === 0, away: false,
  role: seat ? 'passenger' : status === 'spectating' ? 'spectator' : 'driver', seat, hazards: false, car: 'fortuner' as const,
});

describe('occupants and launches', () => {
  const room: RoomSnapshot = {
    code: 'ABCDEF', phase: 'running', build: 'dev', sky: RANDOM_SKY, race: CRUISE, run: { runId: 1, seed: 99, t0: 0, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE },
    players: [
      player(0, 'driving'), player(1, 'riding', { car: 0, seat: 3 }), player(2, 'riding', { car: 0, seat: 1 }),
      player(3, 'riding', { car: 4, seat: 2 }), player(4, 'driving'), player(5, 'spectating'),
    ],
  };

  it('lists the driver, then the riding passengers of that car in seat order', () => {
    expect(occupantsOf(room, 0)).toEqual({ occupants: [0, 2, 1], seats: [0, 1, 3] });
    expect(occupantsOf(room, 4)).toEqual({ occupants: [4, 3], seats: [0, 2] });
    expect(occupantsOf(room, 5)).toEqual({ occupants: [5], seats: [0] });
  });

  it('computes every occupant\'s launch with ejectLaunch, and the crasher\'s seed with ejectSeed', () => {
    const crash = { ...newCrashReport(), vz: 33, pz: 500 };
    const seats = [0, 1, 3];
    const own = ownLaunches(99, 0, 12345.4, seats, crash);
    expect(own.seed).toBe(ejectSeed(99, 0, 12345));
    const each = launchesFor(own.seed, seats, crash);
    expect(sameLaunches(own.launches, each)).toBe(true);
    expect(each[2]).toEqual(ejectLaunch(own.seed, 3, crash, newLaunchVector()));
    // Another seat, seed or a different crash state gives another launch.
    expect(sameLaunches(each, launchesFor(own.seed, [0, 1, 2], crash))).toBe(false);
    expect(sameLaunches(each, launchesFor(own.seed + 1, seats, crash))).toBe(false);
    expect(sameLaunches(each, launchesFor(own.seed, seats, { ...crash, vz: 33.000001 }))).toBe(false);
    expect(sameLaunches(each, each.slice(0, 2))).toBe(false);
  });

  it('clampBodyState keeps a physics state within the protocol bounds', () => {
    const s = clampBodyState({ px: 0, py: 0, pz: 2e7, qx: 0, qy: 2, qz: 0, qw: 0, vx: 400, vy: Number.NaN, vz: -1, wx: 0, wy: -300, wz: 0 });
    expect(isBodyState(s)).toBe(true);
    expect(s).toMatchObject({ pz: 1e7, qy: 1, vx: 150, vy: 0, wy: -100 });
  });
});
