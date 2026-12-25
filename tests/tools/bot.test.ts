import { beforeAll, describe, expect, it } from 'vitest';
import { START_Z } from '../../src/game/simulation';
import type { RemoteCarTracker, RemotePose } from '../../src/net/contracts';
import { createInterpolatedCarTracker, newCarStateRecord } from '../../src/net/index';
import { MAX_PLAYBACK_DELAY_MS, MIN_PLAYBACK_DELAY_MS } from '../../src/net/phase3';
import { CAR_FLAG, DRIVER_GRACE_MS, HEAD_STATE_HZ, START_DELAY_MS, spawnSlot } from '../../src/net/protocol';
import { initPhysics } from '../../src/physics/physics';
import { trafficLevel } from '../../src/traffic/conveyor';
import { ROAD } from '../../src/world/road';
import { Bot, EXCLUDE_FRAMES } from '../../tools/bot';
import { NEAR_MISS_P95_LIMIT, VIEW_RESIDUAL_LIMIT } from '../../tools/metrics';
import { BOT_FAULTS } from '../../tools/scenario';
import { FakeEnv, RecordingTracker, type FakeConnection, type FakeEnvOptions } from './fakeRoom';

beforeAll(async () => {
  await initPhysics();
});

interface SetupOptions {
  faulty?: number[];
  fps?: Record<number, number>;
  tracker?: () => RemoteCarTracker;
  /** Replace the fake env's factories (playback clock, interpolated tracker; the game's by default). */
  env?: FakeEnvOptions;
  /** Bots that keep their head still (the others look around). */
  stillHead?: number[];
}

/** N bots on a fake room, every bot advanced by the env's frames. */
function setup(n: number, opts: SetupOptions = {}) {
  const env = new FakeEnv({ tracker: opts.tracker, ...opts.env });
  const deps = env.deps;
  const bots: Bot[] = [];
  for (let i = 0; i < n; i++) {
    bots.push(new Bot({
      name: `bot${i}`, clientId: `client-${i}`, code: env.hub.code, url: env.wsUrl(env.hub.code), driveSeed: 100 + i,
      cruise: 50 - i * 6, fps: opts.fps?.[i], localNow: env.now, deps, faults: opts.faulty?.includes(i) ?? false,
      WebSocketImpl: opts.faulty?.includes(i) ? env.faultSocket({ ...BOT_FAULTS, seed: i }) : undefined,
      truth: (slot) => bots.find((b) => b.you === slot)?.history ?? null,
      head: opts.stillHead?.includes(i) ? 'still' : 'look',
      log: (l) => env.log(l),
    }));
  }
  /** Per bot: no frames before this local time (a hitch of the host's event loop). */
  const heldUntil: number[] = new Array<number>(n).fill(0);
  env.startTicker((now) => { bots.forEach((b, i) => { if (now >= heldUntil[i]) b.advance(now); }); });
  return { env, bots, heldUntil };
}

/**
 * Join everyone (in slot order), let `roles` ask for roles in the lobby, ready everyone, and advance to
 * `runSeconds` of run time.
 */
function startRun(env: FakeEnv, bots: Bot[], runSeconds = 0, roles?: (bots: Bot[]) => void) {
  for (const b of bots) {
    b.connect();
    for (let i = 0; i < 50 && !b.welcomed; i++) env.advance(50);
  }
  if (roles) {
    roles(bots);
    env.advance(1000);
  }
  for (const b of bots) b.setReady(true);
  env.advance(500);
  const t0 = env.hub.run!.t0;
  if (runSeconds > -START_DELAY_MS / 1000) env.advance(t0 + runSeconds * 1000 - env.hub.time);
  return t0;
}

const dispose = (bots: Bot[]) => { for (const b of bots) b.dispose(); };

describe('Bot (the game\'s MultiplayerSession and frame loop, headless)', () => {
  it('joins with its own slot, readies, and starts the run from its spawn slot with the room seed', () => {
    const { env, bots } = setup(3);
    startRun(env, bots, -2);
    const run = env.hub.run!;
    bots.forEach((b, i) => {
      expect(b.you).toBe(i);
      expect(b.run).toEqual(run);
      expect(b.metrics.runs).toEqual([{ runId: run.runId, seed: run.seed }]);
      expect(b.sim.trafficSeed).toBe(run.seed);
      const slot = spawnSlot(i);
      const p = b.sim.road.levelAt(START_Z + slot.zOffset, ROAD.laneOffset(slot.lane, -1));
      expect(b.sim.snapshot.carCurr.x).toBeCloseTo(p.x, 0);
      expect(b.sim.worldZ()).toBeCloseTo(p.z, 0);
    });
    dispose(bots);
  });

  it('has the traffic the leader picked, and in Co-pilot the usual one', () => {
    const { env, bots } = setup(2);
    startRun(env, bots, -3);
    expect(trafficLevel()).toBe('normal');
    bots[0].chooseTraffic('packed');
    env.advance(500);
    env.hub.startRun(); env.advance(500);
    expect(bots.map((b) => b.run?.traffic)).toEqual(['packed', 'packed']);
    expect(trafficLevel()).toBe('packed');
    bots[0].chooseRace({ km: 5, strict: false, mode: 'copilot' });
    env.advance(500);
    env.hub.startRun(); env.advance(500);
    expect(bots.map((b) => b.run?.traffic)).toEqual([undefined, undefined]);
    expect(trafficLevel()).toBe('normal');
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
      expect(b.metrics.clockSnaps).toBe(0);
    }
    expect(bots[0].sim.worldZ() - z0).toBeGreaterThan(80);
    expect(bots[0].sim.snapshot.speed).toBeGreaterThan(15);
    dispose(bots);
  });

  it('sends its car state at 20 Hz with world z and the run time of the pose', () => {
    const { env, bots } = setup(2);
    const t0 = startRun(env, bots, 1);
    const before = env.hub.relayedFrom[0];
    env.advance(10_000);
    const rate = (env.hub.relayedFrom[0] - before) / 10;
    expect(rate).toBeGreaterThan(19);
    expect(rate).toBeLessThan(21);
    expect(bots[0].metrics.sent).toBeGreaterThan(200);
    const last = env.hub.relayLog.filter((r) => r.slot === 0).at(-1)!;
    expect(Math.abs(last.pz - bots[0].sim.worldZ())).toBeLessThan(2);
    expect(Math.abs(last.runMs - (env.hub.time - t0))).toBeLessThan(60);
    dispose(bots);
  });

  it('draws the other cars every frame and measures their raw and residual frame-to-frame jumps', () => {
    const { env, bots } = setup(3);
    startRun(env, bots, 0);
    env.advance(15_000);
    for (const b of bots) {
      for (const o of bots) {
        if (o === b) continue;
        const m = b.metrics.remote[o.you]!;
        expect(m.frames).toBeGreaterThan(14 * 60);
        expect(m.maxJump).toBeGreaterThan(0.2);
        expect(m.maxJump).toBeLessThan(0.97); // under the car's 57 m/s top speed per 60 Hz frame
        expect(m.maxResidual).toBeLessThan(0.3);
      }
      expect(b.metrics.errors).toEqual([]);
      expect(b.metrics.trafficHits).toBe(0);
      expect(b.metrics.clockSnaps).toBe(0);
    }
    dispose(bots);
  });

  it("a late frame (physics dropped beyond the step cap) is the viewer's own hitch, not a jump of the cars it draws", () => {
    const { env, bots, heldUntil } = setup(2, { fps: { 1: 15 } });
    startRun(env, bots, 8);
    const m = bots[1].metrics.remote[0]!;
    const before = m.maxResidual;
    const dropped = bots[1].metrics.droppedMs;
    for (let k = 0; k < 4; k++) {
      heldUntil[1] = env.now() + 60; // the next frame comes ~120 ms after the previous: 7 steps owed, 5 taken
      env.advance(2000);
    }
    expect(bots[1].metrics.droppedMs - dropped).toBeGreaterThan(4 * 20);
    expect(m.maxResidual).toBeLessThan(0.95); // the tracker's 0.9 m cap, not the hitch
    expect(m.maxResidual).toBeGreaterThanOrEqual(before);
    expect(bots[1].metrics.clockSnaps).toBe(0);
    dispose(bots);
  });

  it('a 15 fps bot runs the game\'s frame loop: 15 frames a second, at most 3 steps each, one clock sync per frame', () => {
    const { env, bots } = setup(2, { fps: { 1: 15 } });
    startRun(env, bots, 0);
    const f0 = bots[1].metrics.frames, s0 = bots[1].metrics.steps;
    env.advance(10_000);
    const frames = bots[1].metrics.frames - f0, steps = bots[1].metrics.steps - s0;
    expect(frames).toBeGreaterThan(148);
    expect(frames).toBeLessThan(152);
    expect(steps).toBeLessThanOrEqual(frames * 5);
    expect(steps).toBeGreaterThanOrEqual(frames * 3);
    // It draws the others at 15 fps: big raw moves, small residuals.
    expect(bots[1].metrics.remote[0]!.maxJump).toBeGreaterThan(1.5);
    expect(bots[0].metrics.errors).toEqual([]);
    dispose(bots);
  });

  it('counts a run-clock snap outside a resume or a join as unexpected', () => {
    const { env, bots } = setup(2);
    startRun(env, bots, 3);
    expect(bots[0].metrics.clockSnaps).toBe(0);
    env.hub.clockOffset = 1000; // the session clock jumps 1 s
    env.advance(500);
    expect(bots[0].metrics.clockSnaps).toBe(1);
    expect(bots[0].metrics.snapLog[0]).toMatch(/\+\d+ ms/);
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
        expect(b.metrics.remote[o.you]!.maxResidual).toBeLessThan(1);
      }
      expect(b.metrics.errors).toEqual([]);
    }
    dispose(bots);
  });

  it('never keeps a reference to the record a car state arrives in', () => {
    const { env, bots } = setup(2);
    startRun(env, bots, 0);
    env.advance(3000);
    const pushed = env.trackers.flatMap((t) => t.pushed);
    expect(pushed.length).toBeGreaterThan(50);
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
      expect(b.metrics.remote[1 - b.you]!.maxResidual).toBeLessThan(0.3);
      expect(b.sim.runTime).toBeGreaterThan(4.9);
    }
    dispose(bots);
  });

  it('ignores car states that belong to the previous run (and counts them)', () => {
    const { env, bots } = setup(2);
    startRun(env, bots, 10);
    bots[0].pressRestart(true);
    bots[1].pressRestart(true);
    env.advance(500); // new run, in its countdown
    const pushedBefore = env.trackers.reduce((n, t) => n + t.pushed.length, 0);
    const dropped = bots[0].metrics.dropped;
    const conn = env.hub.player(0)!.conn as FakeConnection;
    const old = newCarStateRecord();
    old.playerId = 1;
    old.runMs = 10_400; // run 1 time, arriving late
    conn.deliverCar(old);
    env.advance(50);
    expect(bots[0].metrics.dropped).toBe(dropped + 1);
    const pushed = env.trackers.flatMap((t) => t.pushed.slice(0));
    expect(pushed.length).toBeGreaterThanOrEqual(pushedBefore);
    expect(pushed.slice(pushedBefore).some((r) => r.runMs === 10_400)).toBe(false);
    dispose(bots);
  });

  it('a hidden tab runs no frames and sends nothing after its last PAUSED frame; showing it resumes', () => {
    const { env, bots } = setup(2);
    startRun(env, bots, 8);
    bots[1].hide(true);
    env.advance(300);
    const frames = bots[1].metrics.frames, steps = bots[1].metrics.steps, relayed = env.hub.relayedFrom[1];
    const last = env.hub.relayLog.filter((r) => r.slot === 1).at(-1)!;
    expect(last.flags & CAR_FLAG.PAUSED).toBe(CAR_FLAG.PAUSED);
    expect(bots[0].statusOf(1)).toBe('paused');
    env.advance(5000);
    expect(bots[1].metrics.frames).toBe(frames);
    expect(bots[1].metrics.steps).toBe(steps);
    expect(env.hub.relayedFrom[1]).toBe(relayed);
    bots[1].hide(false);
    env.advance(4000);
    expect(bots[0].statusOf(1)).toBe('driving');
    expect(bots[1].metrics.frames).toBeGreaterThan(frames + 200);
    const r = bots[1].metrics.resumes[0];
    expect(r.hiddenMs).toBeCloseTo(5300, -1);
    expect(r.speedAtHide).toBeGreaterThan(15);
    expect(Number.isFinite(r.speedAfterResume)).toBe(true);
    expect(r.done).toBe(true);
    // Coming back snaps the run clock forward by the hidden time: intended, not counted as a failure.
    expect(bots[1].metrics.resumeSnaps).toBe(1);
    expect(bots[1].metrics.clockSnaps).toBe(0);
    // Stated exclusion: the first frames after a long hide, both ways.
    expect(bots[1].metrics.remote[0]!.excluded).toBe(EXCLUDE_FRAMES);
    expect(bots[0].metrics.remote[1]!.excluded).toBe(EXCLUDE_FRAMES);
    expect(bots[0].metrics.remote[1]!.maxResidual).toBeLessThan(1);
    expect(bots[1].metrics.remote[0]!.maxResidual).toBeLessThan(1);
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
    expect(bots.every((b) => b.metrics.clockSnaps === 0)).toBe(true);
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

  it('sends its own build in the hello and accepts a room on that build', () => {
    const env = new FakeEnv();
    env.hub.build = 'deployed-abc123';
    const bot = new Bot({
      name: 'bot0', clientId: 'c0', code: env.hub.code, url: 'x', driveSeed: 1, localNow: env.now, deps: env.deps,
      build: 'deployed-abc123',
    });
    env.startTicker((now) => bot.advance(now));
    bot.connect();
    env.advance(500);
    expect(bot.welcomed).toBe(true);
    expect(bot.metrics.errors).toEqual([]);
    bot.dispose();
  });

  it('a tracker that jumps is caught by the residual', () => {
    const jumpy = (): RemoteCarTracker => {
      const inner = new RecordingTracker();
      let calls = 0;
      return {
        get lastRunMs() { return inner.lastRunMs; },
        push: (r) => inner.push(r),
        reset: () => inner.reset(),
        sample(now: number, out: RemotePose) {
          const ok = inner.sample(now, out);
          if (++calls % 600 === 0) out.pz += 3;
          return ok;
        },
      };
    };
    const { env, bots } = setup(2, { tracker: jumpy });
    startRun(env, bots, 0);
    env.advance(15_000);
    expect(bots[0].metrics.remote[1]!.maxResidual).toBeGreaterThan(2.5);
    expect(bots[0].metrics.remote[1]!.overLimit).toBeGreaterThan(0);
    dispose(bots);
  });
});

describe('Bot roles (Phase 3)', () => {
  const rideAndWatch = (b: Bot[]) => {
    b[2].chooseRole('passenger', { car: b[0].you, seat: 1 });
    b[3].chooseRole('spectator');
  };

  it('riders and spectators: no own physics, every car on the playback timeline; head frames from drivers and riders only', () => {
    const { env, bots } = setup(4, { faulty: [2] });
    startRun(env, bots, 0, rideAndWatch);
    expect(bots.map((b) => b.status)).toEqual(['driving', 'driving', 'riding', 'spectating']);
    expect(bots.every((b) => b.inRun && b.run?.runId === env.hub.run!.runId)).toBe(true);
    const steps = bots.map((b) => b.metrics.steps);
    const headBase = bots.map((b) => b.metrics.headFrom.slice());
    const sentBase = bots.map((b) => b.metrics.headSent);
    env.advance(20_000);
    expect(bots[2].metrics.steps).toBe(steps[2]);
    expect(bots[3].metrics.steps).toBe(steps[3]);
    for (const v of [bots[2], bots[3]]) {
      for (const car of [0, 1]) {
        const m = v.metrics.view[car]!;
        expect(m.frames).toBeGreaterThan(19 * 60);
        expect(m.maxResidual).toBeLessThan(VIEW_RESIDUAL_LIMIT);
        expect(m.maxJump).toBeGreaterThan(0.4); // the cars really move on the playback timeline
      }
      expect(v.metrics.delayMin).toBeGreaterThanOrEqual(MIN_PLAYBACK_DELAY_MS);
      expect(v.metrics.delayMax).toBeLessThanOrEqual(MAX_PLAYBACK_DELAY_MS);
    }
    // The rider's view of its host car against the driver's own pose at the same run time.
    expect(bots[2].metrics.nearMiss.count).toBeGreaterThan(19 * 60);
    expect(bots[2].metrics.nearMiss.quantile(0.95)).toBeLessThan(NEAR_MISS_P95_LIMIT);
    expect(bots[3].metrics.nearMiss.count).toBe(0);
    // Head frames from the drivers and the rider, who look around: far more than the 2 s keepalive (10 in
    // 20 s), at most HEAD_STATE_HZ (200 in 20 s); none from the spectator, never one's own.
    bots.forEach((b, i) => {
      for (const s of [0, 1, 2]) {
        if (s === b.you) continue;
        const got = b.metrics.headFrom[s] - headBase[i][s];
        expect(got, `${b.name} from bot${s}`).toBeGreaterThan(60);
        expect(got, `${b.name} from bot${s}`).toBeLessThanOrEqual(20 * HEAD_STATE_HZ + 2);
      }
      expect(b.metrics.headFrom[3]).toBe(0);
      expect(b.metrics.headFrom[b.you]).toBe(0);
    });
    for (const i of [0, 1, 2]) expect(bots[i].metrics.headSent - sentBase[i]).toBeLessThanOrEqual(20 * HEAD_STATE_HZ + 1);
    expect(bots[3].metrics.headSent).toBe(0);
    expect(bots.every((b) => b.metrics.errors.length === 0)).toBe(true);
    expect(bots[2].metrics.statuses).toEqual(['riding']);
    dispose(bots);
  });

  it("near miss: a rider whose view of the host car lags the driver's own pose by 30 ms is caught", () => {
    const lagging = () => {
      const inner = createInterpolatedCarTracker();
      return {
        get lastRunMs() { return inner.lastRunMs; },
        push: (r: Parameters<typeof inner.push>[0]) => inner.push(r),
        newLife: (ms: number) => inner.newLife(ms),
        reset: () => inner.reset(),
        sample: (t: number, out: RemotePose) => inner.sample(t - 30, out),
      };
    };
    const { env, bots } = setup(2, { env: { interpolatedTracker: lagging } });
    startRun(env, bots, 0, (b) => b[1].chooseRole('passenger', { car: b[0].you, seat: 2 }));
    env.advance(10_000);
    expect(bots[1].metrics.nearMiss.quantile(0.95)).toBeGreaterThan(2 * NEAR_MISS_P95_LIMIT); // 30 ms at 20-50 m/s
    dispose(bots);
  });

  it('horn and leaveCar: everyone hears the horn; when the driver leaves, its rider becomes a spectator', () => {
    const { env, bots } = setup(4);
    startRun(env, bots, 2, rideAndWatch);
    bots[2].horn();
    env.advance(500);
    for (const b of bots) expect(b.metrics.horns).toEqual([{ car: 0, by: 2, at: expect.any(Number) }]);
    bots[0].leaveCar();
    env.advance(500);
    expect(bots[0].status).toBe('out');
    expect(bots[1].roleOf(2)).toBe('spectator');
    expect(bots[1].statusOf(2)).toBe('spectating');
    expect(bots[2].metrics.statuses).toEqual(['riding', 'spectating']);
    const left = bots[2].metrics.view[0]!.frames, other = bots[2].metrics.view[1]!.frames;
    env.advance(3000);
    expect(bots[2].metrics.view[1]!.frames - other).toBeGreaterThan(3 * 60 - 5); // keeps watching the other car
    expect(bots[2].metrics.view[0]!.frames).toBe(left); // the car that left is no longer drawn
    dispose(bots);
  });

  it('a driver who drops for 8 s and rejoins gets its car back where it was, as a ghost, not at its spawn slot', () => {
    const { env, bots } = setup(3);
    startRun(env, bots, 12);
    bots[1].goSilent();
    const before = bots[1].positionBeforeDrop!;
    env.advance(8000);
    expect(bots[0].statusOf(1)).toBe('paused');
    bots[1].rejoin();
    env.advance(300);
    expect(bots[1].metrics.ownStates).toBe(1);
    expect(bots[1].metrics.restores).toHaveLength(1); // once: by the game's session (RunHost.restoreCar), not again by the bot
    const r = bots[1].metrics.restores[0];
    expect(r.fromLastSent).toBeLessThan(0.5);
    expect(r.fromSpawn).toBeGreaterThan(250); // (12 s of driving: 299 m with the sedan of P6)
    expect(r.bySession).toBe(true);
    expect(bots[1].sim.snapshot.ghost).toBe(true);
    expect(bots[1].status).toBe('driving');
    env.advance(5000);
    expect(bots[1].sim.worldZ()).toBeGreaterThan(before.z + 50); // and drives on
    expect(bots[1].metrics.clockSnaps).toBe(0);
    expect(bots[0].metrics.remote[1]!.maxResidual).toBeLessThan(1);
    expect(bots.every((b) => b.metrics.errors.length === 0)).toBe(true);
    dispose(bots);
  });

  it('on the server before workstream A: role requests change nothing (the bot drives) and a rejoin starts at the spawn slot', () => {
    const { env, bots } = setup(3);
    env.hub.p2Only = true;
    startRun(env, bots, 12, (b) => b[2].chooseRole('passenger', { car: b[0].you, seat: 1 }));
    expect(bots[2].status).toBe('driving');
    expect(bots[2].metrics.denied).toEqual([]);
    bots[1].goSilent();
    env.advance(8000);
    bots[1].rejoin();
    env.advance(300);
    expect(bots[1].metrics.ownStates).toBe(0);
    expect(bots[1].metrics.restores).toEqual([]);
    expect(bots[1].sim.worldZ()).toBeLessThan(START_Z + 50);
    expect(bots[2].metrics.viewFrames).toBe(0);
    expect(bots.every((b) => b.metrics.headFrom.every((n) => n === 0))).toBe(true);
    dispose(bots);
  });

  it('when the playback timeline cannot be created, a rider records one clear error, draws nothing, and still sends its head', () => {
    const { env, bots } = setup(2, { env: { playbackClock: () => { throw new Error('not implemented'); } } });
    startRun(env, bots, 0, (b) => b[1].chooseRole('passenger', { car: b[0].you, seat: 1 }));
    env.advance(3000);
    expect(bots[1].status).toBe('riding');
    expect(bots[1].metrics.errors).toEqual(['playback view: createPlaybackClock: not implemented']);
    expect(bots[1].metrics.viewFrames).toBe(0);
    expect(bots[0].metrics.headFrom[1]).toBeGreaterThan(5);
    dispose(bots);
  });

  it('a driver and a rider who keep their heads still send only the keepalive (one frame every 2 s)', () => {
    const { env, bots } = setup(3, { stillHead: [1, 2] });
    startRun(env, bots, 1, (b) => b[2].chooseRole('passenger', { car: b[0].you, seat: 1 }));
    const sent = bots.map((b) => b.metrics.headSent);
    const got = bots[0].metrics.headFrom.slice();
    env.advance(20_000);
    for (const s of [1, 2]) {
      expect(bots[s].metrics.headSent - sent[s]).toBeGreaterThanOrEqual(9);
      expect(bots[s].metrics.headSent - sent[s]).toBeLessThanOrEqual(11);
      expect(bots[0].metrics.headFrom[s] - got[s]).toBeGreaterThanOrEqual(9);
      expect(bots[0].metrics.headFrom[s] - got[s]).toBeLessThanOrEqual(11);
    }
    expect(bots[0].metrics.headSent - sent[0]).toBeGreaterThan(60); // the one who looks around
    dispose(bots);
  });
});
