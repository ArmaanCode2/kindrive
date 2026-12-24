// The session against the real Simulation: joining a run already under way must leave the car a
// ghost at the shared run time (never solid among traffic re-created at that time).
import { CRUISE, NO_CARS, RANDOM_SKY } from '../protocol6';
import { beforeAll, describe, expect, it } from 'vitest';
import { MultiplayerSession, type RunHost } from '../../src/game/multiplayer';
import { Simulation } from '../../src/game/simulation';
import type { ConnectionState, RoomConnection, RoomConnectionOptions } from '../../src/net/contracts';
import { BUILD_ID, type RoomSnapshot } from '../../src/net/protocol';
import { initPhysics } from '../../src/physics/physics';

beforeAll(async () => {
  await initPhysics();
});

describe('joining a run in progress with the real simulation', () => {
  it('snaps to the shared time and comes in as a ghost', () => {
    const sim = new Simulation(42);
    const host: RunHost = {
      snapshot: sim.snapshot,
      startRun: (seed, slot) => sim.restartRun(seed, slot),
      setClockFrozen: (f) => sim.setClockFrozen(f),
      syncRunTime: (s) => sim.syncRunTime(s),
      setPaused: (p) => sim.setPaused(p),
    };
    const serverNow = 5_000_000;
    let events: RoomConnectionOptions['events'] | null = null;
    const conn = {
      state: 'open' as ConnectionState, room: null, you: -1,
      clock: { now: () => serverNow, synced: true, rttMs: 30, addSample() {} },
      connect() {}, close() {}, sendControl() {}, sendCarState() {}, sendHeadState() {},
    } satisfies RoomConnection;
    const session = new MultiplayerSession({
      code: 'ABC234', url: 'ws://x', nickname: 'Ann', clientId: 'c', host, localNow: () => 0,
      createConnection: (o) => { events = o.events; return conn; },
    });
    session.connect();
    const room: RoomSnapshot = {
      code: 'ABC234', phase: 'running', build: BUILD_ID, sky: RANDOM_SKY, race: CRUISE, run: { runId: 3, seed: 777, t0: serverNow - 60_000, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE },
      players: [
        { id: 0, nickname: 'Bea', connected: true, ready: false, restart: false, status: 'driving', leader: true, away: false, role: 'driver', seat: null, hazards: false, car: 'fortuner' as const },
        { id: 1, nickname: 'Ann', connected: true, ready: false, restart: false, status: 'paused', leader: false, away: false, role: 'driver', seat: null, hazards: false, car: 'fortuner' as const },
      ],
    };
    events!.onStateChange('open');
    events!.onMessage({ t: 'welcome', you: 1, room, now: serverNow });
    session.beforeSteps(true);
    expect(sim.trafficSeed).toBe(777);
    expect(sim.runTime).toBeCloseTo(60, 6);
    expect(sim.snapshot.ghost).toBe(true);
    expect(sim.snapshot.paused).toBe(false);
    const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    sim.step(idle);
    expect(sim.snapshot.ghost).toBe(true); // still inside RESUME_GHOST_MS
    sim.dispose();
  });

  it('a driver rejoining mid-run gets the car back where the room last saw it, as a ghost (P3)', () => {
    const sim = new Simulation(42);
    let restored = 0;
    const host: RunHost = {
      snapshot: sim.snapshot,
      startRun: (seed, slot) => sim.restartRun(seed, slot),
      setClockFrozen: (f) => sim.setClockFrozen(f),
      syncRunTime: (s) => sim.syncRunTime(s),
      setPaused: (p, d) => sim.setPaused(p, d),
      restoreCar: (s) => { sim.restoreCar(s); restored++; },
    };
    const serverNow = 7_000_000;
    let events: RoomConnectionOptions['events'] | null = null;
    // A reload: the clock has no sample yet when the welcome and the stored car state arrive.
    const clock = { now: () => serverNow, synced: false, rttMs: 30, addSample() {} };
    const conn = {
      state: 'open' as ConnectionState, room: null, you: -1, clock,
      connect() {}, close() {}, sendControl() {}, sendCarState() {}, sendHeadState() {},
    } satisfies RoomConnection;
    const session = new MultiplayerSession({
      code: 'ABC234', url: 'ws://x', nickname: 'Ann', clientId: 'c', host, localNow: () => 0,
      createConnection: (o) => { events = o.events; return conn; },
    });
    session.connect();
    const room: RoomSnapshot = {
      code: 'ABC234', phase: 'running', build: BUILD_ID, sky: RANDOM_SKY, race: CRUISE, run: { runId: 5, seed: 99, t0: serverNow - 90_000, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE },
      players: [
        { id: 0, nickname: 'Bea', connected: true, ready: false, restart: false, status: 'driving', leader: true, away: false, role: 'driver', seat: null, hazards: false, car: 'fortuner' as const },
        { id: 1, nickname: 'Ann', connected: true, ready: false, restart: false, status: 'paused', leader: false, away: false, role: 'driver', seat: null, hazards: false, car: 'fortuner' as const },
      ],
    };
    events!.onStateChange('open');
    events!.onMessage({ t: 'welcome', you: 1, room, now: serverNow });
    // The room's last state of our car, 3.2 km down the road, sent right after the welcome.
    const start = sim.road.pointAt(3200, -5.5, { x: 0, y: 0, z: 0 });
    const t = sim.road.tangent(3200);
    const yaw = Math.atan2(t.x, t.z);
    events!.onCarState({
      playerId: 1, flags: 0, tick: 100, runMs: 89_000, // the car was last seen 1 s before the rejoin
      px: start.x, py: start.y + 0.6, pz: 3200, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
      vx: 0, vy: 0, vz: 30, wx: 0, wy: 0, wz: 0, steer: 0, throttle: 0.5, brake: 0,
    });
    session.beforeSteps(true); // no clock yet: nothing applied
    expect(restored).toBe(0);
    clock.synced = true; // the first pong
    session.beforeSteps(true);
    expect(restored).toBe(1);
    expect(sim.runTime).toBeCloseTo(90, 6);
    expect(Math.abs(sim.worldZ() - 3200)).toBeLessThan(0.01);
    expect(sim.snapshot.ghost).toBe(true);
    expect(sim.snapshot.paused).toBe(false);
    // The second it was away is braked (8 m/s^2), as for a hidden tab: 30 m/s -> about 22 m/s.
    const v = sim.car.body.linvel();
    expect(Math.hypot(v.x, v.y, v.z)).toBeGreaterThan(20);
    expect(Math.hypot(v.x, v.y, v.z)).toBeLessThan(23);
    const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    for (let i = 0; i < 30; i++) sim.step(idle);
    expect(sim.snapshot.ghost).toBe(true); // RESUME_GHOST_MS from the restore
    expect(sim.worldZ()).toBeGreaterThan(3200); // still moving
    sim.dispose();
  });
});
