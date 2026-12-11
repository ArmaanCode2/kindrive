import { beforeAll, describe, expect, it } from 'vitest';
import { START_Z } from '../../src/game/simulation';
import type { RemoteCarTracker, RemotePose } from '../../src/net/contracts';
import { newCarStateRecord } from '../../src/net/index';
import { CAR_FLAG, DRIVER_GRACE_MS, START_DELAY_MS, spawnSlot } from '../../src/net/protocol';
import { initPhysics } from '../../src/physics/physics';
import { ROAD } from '../../src/world/road';
import { Bot } from '../../tools/bot';
import { BOT_FAULTS } from '../../tools/scenario';
import { FakeEnv, type FakeConnection, type FakeTracker } from './fakeRoom';

beforeAll(async () => {
  await initPhysics();
});

/** N bots on a fake room, every bot advanced by the env's frames. */
function setup(n: number, opts: { faulty?: number[]; tracker?: () => RemoteCarTracker } = {}) {
  const env = new FakeEnv(opts.tracker);
  const bots: Bot[] = [];
  for (let i = 0; i < n; i++) {
    bots.push(new Bot({
      name: `bot${i}`, clientId: `client-${i}`, url: env.wsUrl(env.hub.code), driveSeed: 100 + i, localNow: env.now,
      deps: env.deps, faults: opts.faulty?.includes(i) ?? false,
      WebSocketImpl: opts.faulty?.includes(i) ? env.faultSocket({ ...BOT_FAULTS, seed: i }) : undefined,
      log: (l) => env.log(l),
    }));
  }
  env.startTicker((now) => { for (const b of bots) b.advance(now); });
  return { env, bots };
}

/** Join everyone, ready everyone, and advance to `runSeconds` of run time. */
function startRun(env: FakeEnv, bots: Bot[], runSeconds = 0) {
  for (const b of bots) { b.connect(); env.advance(200); }
  for (const b of bots) b.setReady(true);
  env.advance(500);
  const t0 = env.hub.run!.t0;
  if (runSeconds > -START_DELAY_MS / 1000) env.advance(t0 + runSeconds * 1000 - env.hub.time);
  return t0;
}

const dispose = (bots: Bot[]) => { for (const b of bots) b.dispose(); };

describe('Bot in a room', () => {
  it('joins with its own slot, readies, and starts the run from its spawn slot with the room seed', () => {
    const { env, bots } = setup(3);
    startRun(env, bots, -2);
    const run = env.hub.run!;
    bots.forEach((b, i) => {
      expect(b.you).toBe(i);
      expect(b.run).toEqual(run);
      expect(b.sim.trafficSeed).toBe(run.seed);
      const slot = spawnSlot(i);
      const p = b.sim.road.pointAt(START_Z + slot.zOffset, ROAD.laneOffset(slot.lane, -1));
      expect(b.sim.snapshot.carCurr.x).toBeCloseTo(p.x, 0);
      expect(b.sim.worldZ()).toBeCloseTo(p.z, 0);
    });
    dispose(bots);
  });

  it('holds the car and the clock during the countdown, then drives on the session clock', () => {
    const { env, bots } = setup(2);
    const t0 = startRun(env, bots, -0.5);
    const z0 = bots[0].sim.worldZ();
    expect(bots[0].sim.runTime).toBe(0);
    expect(bots[0].sim.snapshot.frozen).toBe(true);
    env.advance(t0 + 8000 - env.hub.time);
    for (const b of bots) {
      expect(b.sim.snapshot.frozen).toBe(false);
      expect(Math.abs(b.sim.runTime - 8)).toBeLessThan(0.05);
      expect(b.runTimeSec()).toBeCloseTo(8, 6);
    }
    expect(bots[0].sim.worldZ() - z0).toBeGreaterThan(80);
    expect(bots[0].sim.snapshot.speed).toBeGreaterThan(15);
    dispose(bots);
  });

  it('sends its car state at 20 Hz from run time 0 on, with world z and the run time of the pose', () => {
    const { env, bots } = setup(2);
    const t0 = startRun(env, bots, -0.5);
    env.advance(1000);
    const first = env.hub.firstRelayAt.get(env.hub.run!.runId)!;
    expect(first).toBeGreaterThanOrEqual(t0);
    expect(first).toBeLessThan(t0 + 200);
    const before = env.hub.relayedFrom[0];
    env.advance(10_000);
    const rate = (env.hub.relayedFrom[0] - before) / 10;
    expect(rate).toBeGreaterThan(19.5);
    expect(rate).toBeLessThan(20.5);
    const last = env.hub.relayLog.filter((r) => r.slot === 0).at(-1)!;
    expect(Math.abs(last.pz - bots[0].sim.worldZ())).toBeLessThan(2);
    expect(Math.abs(last.runMs - (env.hub.time - t0))).toBeLessThan(60);
    expect(env.hub.relayLog.every((r) => r.runMs >= 0)).toBe(true);
    dispose(bots);
  });

  it('draws the other cars at 60 Hz and measures their frame-to-frame jumps', () => {
    const { env, bots } = setup(3);
    startRun(env, bots, 0);
    env.advance(15_000);
    for (const b of bots) {
      for (const o of bots) {
        if (o === b) continue;
        const m = b.metrics.remote[o.you]!;
        expect(m.frames).toBeGreaterThan(14 * 60);
        expect(m.maxJump).toBeGreaterThan(0.2);
        expect(m.maxJump).toBeLessThan(0.65);
        expect(m.staleMs).toBe(0);
      }
      expect(b.metrics.errors).toEqual([]);
      expect(b.metrics.trafficHits).toBe(0);
    }
    dispose(bots);
  });

  it('keeps working with 150 ms delay, jitter and stalls on its socket', () => {
    const { env, bots } = setup(3, { faulty: [1] });
    startRun(env, bots, 0);
    env.advance(15_000);
    for (const b of bots) {
      for (const o of bots) {
        if (o === b) continue;
        expect(b.metrics.remote[o.you]!.frames).toBeGreaterThan(13 * 60);
      }
      expect(b.metrics.errors).toEqual([]);
    }
    // A clean bot sees the faulty one's car with 100-200 ms of latency plus 200 ms stalls, so it is
    // stale for a moment at each stall; the other clean car never is.
    expect(bots[0].metrics.remote[bots[1].you]!.staleMs).toBeGreaterThan(0);
    expect(bots[0].metrics.remote[bots[2].you]!.staleMs).toBe(0);
    dispose(bots);
  });

  it('never keeps a reference to the record a car state arrives in', () => {
    const { env, bots } = setup(2);
    startRun(env, bots, 0);
    env.advance(3000);
    const pushed = (env.trackers as FakeTracker[]).flatMap((t) => t.pushed);
    expect(pushed.length).toBeGreaterThan(50);
    // FakeConnection overwrites one record per frame; the tracker copied each, so they differ.
    expect(new Set(pushed.map((r) => r.runMs)).size).toBeGreaterThan(50);
    dispose(bots);
  });

  it('on a restart: restartRun with the new seed, trackers reset, no jump counted across the teleport', () => {
    const { env, bots } = setup(2);
    startRun(env, bots, 10);
    const run1 = env.hub.run!;
    bots[0].pressRestart(true);
    env.advance(500);
    expect(bots[0].run!.runId).toBe(run1.runId);
    bots[1].pressRestart(true);
    env.advance(500);
    const run2 = env.hub.run!;
    expect(run2.runId).toBe(run1.runId + 1);
    for (const b of bots) {
      expect(b.run!.runId).toBe(run2.runId);
      expect(b.sim.trafficSeed).toBe(run2.seed);
      expect(b.sim.snapshot.frozen).toBe(true);
      expect(b.metrics.runs.map((r) => r.runId)).toEqual([run1.runId, run2.runId]);
    }
    env.advance(run2.t0 + 5000 - env.hub.time);
    for (const b of bots) {
      const m = b.metrics.remote[1 - b.you]!;
      expect(m.maxJump).toBeLessThan(0.65);
      expect(b.sim.runTime).toBeGreaterThan(4.9);
    }
    dispose(bots);
  });

  it('drops car states that belong to the previous run', () => {
    const { env, bots } = setup(2);
    startRun(env, bots, 10);
    bots[0].pressRestart(true);
    bots[1].pressRestart(true);
    env.advance(500); // new run, in its countdown
    const tracker = env.trackers.find((t) => t.pushed.some((r) => r.playerId === 1))!;
    const pushedBefore = tracker.pushed.length;
    const dropped = bots[0].metrics.dropped;
    const conn = env.hub.player(0)!.conn as FakeConnection;
    const old = newCarStateRecord();
    old.playerId = 1;
    old.runMs = 10_400; // run 1 time, arriving late
    conn.deliverCar(old);
    env.advance(50);
    expect(bots[0].metrics.dropped).toBe(dropped + 1);
    expect(tracker.pushed.length).toBe(pushedBefore);
    dispose(bots);
  });

  it('hiding the tab sends pause: the car brakes to a stop as a ghost with PAUSED frames, then resumes', () => {
    const { env, bots } = setup(2);
    startRun(env, bots, 8);
    bots[1].hide(true);
    env.advance(500);
    expect(bots[0].statusOf(1)).toBe('paused');
    env.advance(5000);
    const snap = bots[1].sim.snapshot;
    expect(Math.abs(snap.speed)).toBeLessThan(1);
    expect(snap.paused).toBe(true);
    expect(snap.ghost).toBe(true);
    const last = env.hub.relayLog.filter((r) => r.slot === 1).at(-1)!;
    expect(last.flags & CAR_FLAG.PAUSED).toBe(CAR_FLAG.PAUSED);
    expect(last.flags & CAR_FLAG.GHOST).toBe(CAR_FLAG.GHOST);
    bots[1].hide(false);
    env.advance(4000);
    expect(bots[0].statusOf(1)).toBe('driving');
    expect(bots[1].sim.snapshot.paused).toBe(false);
    expect(bots[1].sim.snapshot.speed).toBeGreaterThan(5);
    expect(bots[0].metrics.remote[1]!.maxJump).toBeLessThan(0.65);
    dispose(bots);
  });

  it('going silent makes it out after the grace; a rejoin gets the same slot back, out until the next run', () => {
    const { env, bots } = setup(3);
    startRun(env, bots, 5);
    bots[2].goSilent();
    env.advance(1000);
    expect(bots[0].connectedOf(2)).toBe(false);
    expect(bots[0].statusOf(2)).toBe('paused');
    const sentWhileSilent = env.hub.relayedFrom[2];
    env.advance(DRIVER_GRACE_MS);
    expect(bots[0].statusOf(2)).toBe('out');
    expect(env.hub.relayedFrom[2]).toBe(sentWhileSilent);
    env.advance(4000);
    bots[2].rejoin();
    env.advance(500);
    expect(bots[2].you).toBe(2);
    expect(bots[2].status).toBe('out');
    expect(bots[2].driving).toBe(false);
    expect(bots[2].metrics.rejoins).toBe(1);
    for (const b of bots) b.pressRestart(true);
    env.advance(500);
    expect(bots[2].driving).toBe(true);
    expect(bots[2].run!.runId).toBe(env.hub.run!.runId);
    env.advance(START_DELAY_MS + 3000);
    expect(bots[0].metrics.remote[2]!.frames).toBeGreaterThan(0);
    expect(bots.every((b) => b.metrics.errors.length === 0)).toBe(true);
    dispose(bots);
  });

  it('counts an automatic reconnect, pauses the car while offline, and keeps its slot', () => {
    const { env, bots } = setup(2);
    startRun(env, bots, 6);
    const conn = env.hub.player(1)!.conn as FakeConnection;
    conn.dropNetwork();
    env.advance(300);
    expect(bots[1].sim.snapshot.paused).toBe(true);
    env.advance(2000);
    expect(bots[1].metrics.reconnects).toBe(1);
    expect(bots[1].you).toBe(1);
    expect(bots[1].connState).toBe('open');
    expect(bots[1].sim.snapshot.paused).toBe(false);
    expect(bots[0].statusOf(1)).toBe('driving');
    dispose(bots);
  });

  it('records fatal errors and server error messages', () => {
    const { env, bots } = setup(1);
    env.hub.build = 'other-build';
    bots[0].connect();
    env.advance(500);
    expect(bots[0].welcomed).toBe(false);
    expect(bots[0].metrics.errors.some((e) => e.includes('VERSION_MISMATCH'))).toBe(true);
    dispose(bots);
  });

  it('a tracker that jumps is caught by the metrics', () => {
    const jumpy = (): RemoteCarTracker => {
      let last = -Infinity;
      let calls = 0;
      return {
        get lastRunMs() { return last; },
        push(r) { last = r.runMs; },
        sample(now: number, out: RemotePose) {
          calls++;
          out.px = 0; out.py = 0; out.pz = now / 1000 * 30 + (calls % 600 === 0 ? 3 : 0);
          out.vx = 0; out.vy = 0; out.vz = 30; out.stale = false;
          return last > -Infinity;
        },
        reset() { last = -Infinity; },
      };
    };
    const { env, bots } = setup(2, { tracker: jumpy });
    startRun(env, bots, 0);
    env.advance(15_000);
    expect(bots[0].metrics.remote[1]!.maxJump).toBeGreaterThan(2.5);
    expect(bots[0].metrics.remote[1]!.overLimit).toBeGreaterThan(0);
    dispose(bots);
  });
});
