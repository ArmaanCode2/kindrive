// The session against the real Simulation: joining a run already under way must leave the car a
// ghost at the shared run time (never solid among traffic re-created at that time).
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
      code: 'ABC234', phase: 'running', build: BUILD_ID, run: { runId: 3, seed: 777, t0: serverNow - 60_000 },
      players: [
        { id: 0, nickname: 'Bea', connected: true, ready: false, restart: false, status: 'driving', leader: true, away: false, role: 'driver', seat: null, hazards: false },
        { id: 1, nickname: 'Ann', connected: true, ready: false, restart: false, status: 'paused', leader: false, away: false, role: 'driver', seat: null, hazards: false },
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
});
