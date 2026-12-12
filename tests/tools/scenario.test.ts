import { beforeAll, describe, expect, it } from 'vitest';
import { Simulation, type SimInput } from '../../src/game/simulation';
import type { SimSnapshot } from '../../src/game/snapshot';
import type { RemoteCarTracker, RemotePose } from '../../src/net/contracts';
import { createInterpolatedCarTracker } from '../../src/net/index';
import { initPhysics } from '../../src/physics/physics';
import { BUILD_ID, CRASH_DETECT_GRACE_MS, type BodyState, type CrashReport } from '../../src/net/protocol';
import { CRASH_DV, CrashDetector, clampBodyState, newCrashReport } from '../../tools/crash';
import { VIEW_RESIDUAL_LIMIT } from '../../tools/metrics';
import {
  DEFAULT_TIMELINE, HIDER, LOW_FPS, LOW_FPS_BOT, PHASE3_BOTS, RESUME_MAX_SPEED, RESUME_MIN_GHOST_MS, RIDER_B, createRoom,
  minimumSeconds, resolveBuild, runScenario, type ScenarioResult,
} from '../../tools/scenario';
import { FakeEnv, RecordingTracker } from './fakeRoom';

beforeAll(async () => {
  await initPhysics();
});

const SLOW = 180_000;

/** Checks of the game's own behaviour (resume, clock, sent run times): judged for consistency here, not pass/fail. */
const GAME_CHECKS = ['comes back from', 'no run-clock snaps', 'carries the run time of its pose'];
const isGameCheck = (name: string) => GAME_CHECKS.some((g) => name.includes(g));

/** Checks of the Phase 2 script (they must pass whatever the server's Phase 3 state). */
const P2_CHECKS = ['own slot', 'connected players', 'same run', 'paused while hidden', 'driving again after resuming',
  'as a ghost for the resume tail', 'missed braking applied', 'bot6 disconnected and paused', 'out after', 'rejoined',
  'restart presses', 'nothing restarts', 'new run for every bot', 'new seed', 'drives again', 'renders at about 15 fps',
  'no run-clock snaps', 'still in the run'];
/** Checks that need workstream A's server (roles, seats, events, head relay, stored car states) or B's timeline. */
const P3_CHECKS = ['takes seat 1', 'a seat already taken is refused', 'takes seat 2', 'spectates', 'drivers drive, the riders ride',
  "rides in bot0's car (seat 3)", 'horn event', 'head frames', 'sends only the keepalive', 'gets its car back', 'leaves its car',
  'riders become spectators',
  'accepted for the next run', 'standing roles', 'freed mid-run', "rides in bot0's car again", 'riders and spectators: no car moves',
  'near miss from the back seat'];

/** Phase 4 checks that need workstream B's Simulation (snapshot.crash and newHits, applyClaim). */
const B4_CHECKS = ['the simulation flags each deliberate crash', 'from their schedule (Simulation.applyClaim)'];
const isB4Check = (name: string) => B4_CHECKS.some((b) => name.includes(b));
/** The Phase 4 check that needs workstream C's MultiplayerSession (it sends crash and claim, applies others' claims). */
const C4_CHECK = 'the game session sends crash and claim itself';
/** Phase 4 checks that need workstream A's room (crash and claim rules, results). */
const A4_CHECKS = ["every bot gets bot0's crash event", "the same launch for each of bot0's", 'is out after its crash',
  'asks to drive: still out', 'rides with bot2', 'a claim reaches every bot', "every bot gets bot1's crash event",
  'two crashed bots ask for the last free seat', "every bot gets bot2's crash event", 'the last crash ends the run',
  'results: one row per driver', 'never drives again'];
/** Phase 4 checks that need only the bots and a Phase 3 room. */
const D4_CHECKS = ['bot0 crashes on purpose', 'bot1 crashes on purpose (rear-ending traffic)', 'bot4 crashes on purpose',
  'bot6 crashes on purpose', "bot3 takes seat 2 in bot2's car", 'gives up its car', 'bot2 crashes on purpose'];

const find = (r: ScenarioResult, part: string) => {
  const c = r.checks.find((x) => x.name.includes(part));
  if (!c) throw new Error(`no check named like "${part}" in:\n${r.checks.map((x) => x.name).join('\n')}`);
  return c;
};

type BSnapshot = SimSnapshot & {
  crash?: (CrashReport & { runMs: number }) | null;
  newHits?: { id: number; state: BodyState }[];
  newHitCount?: number;
};

/**
 * A stand-in for workstream B's Simulation additions (test only, until B is merged): snapshot.crash from
 * the same 9 m/s rule (on a drop of speed, off while frozen, paused, a ghost, or before
 * CRASH_DETECT_GRACE_MS; set until the next restartRun), snapshot.newHits for the car's own hits, and
 * applyClaim(id). Returns the function that removes it.
 */
function installFakeB(): () => void {
  const proto = Simulation.prototype as unknown as Record<string, unknown>;
  const step = proto.step as (this: Simulation, input: SimInput) => void;
  const restartRun = proto.restartRun as (this: Simulation, seed: number, slot: number) => void;
  const extras = new WeakMap<Simulation, { det: CrashDetector; seen: Set<number>; hits: { id: number; state: BodyState }[] }>();
  const extra = (sim: Simulation) => {
    let x = extras.get(sim);
    if (!x) extras.set(sim, x = { det: new CrashDetector(), seen: new Set(), hits: [] });
    return x;
  };
  const report = newCrashReport();
  proto.restartRun = function (this: Simulation, seed: number, slot: number) {
    restartRun.call(this, seed, slot);
    const x = extra(this);
    x.det.reset();
    x.seen.clear();
    const s = this.snapshot as BSnapshot;
    s.crash = null;
    s.newHits = x.hits;
    s.newHitCount = 0;
  };
  proto.step = function (this: Simulation, input: SimInput) {
    step.call(this, input);
    const x = extra(this), s = this.snapshot as BSnapshot;
    if (s.crash === undefined) s.crash = null;
    s.newHits = x.hits;
    s.newHitCount = 0;
    for (const id of s.removedIds) {
      if (x.seen.has(id)) continue;
      x.seen.add(id);
      const b = this.traffic.entries.get(id)!.body;
      const t = b.translation(), r = b.rotation(), v = b.linvel(), w = b.angvel();
      x.hits[s.newHitCount++] = { id, state: clampBodyState({ px: t.x, py: t.y, pz: t.z + s.originZ, qx: r.x, qy: r.y, qz: r.z, qw: r.w,
        vx: v.x, vy: v.y, vz: v.z, wx: w.x, wy: w.y, wz: w.z }) };
    }
    if (s.crash || s.frozen || s.paused || s.ghost || s.runTime * 1000 < CRASH_DETECT_GRACE_MS) {
      x.det.reset();
      return;
    }
    const c = s.carCurr, v = s.velocity, w = s.angularVelocity;
    const dv = x.det.push({ px: c.x, py: c.y, pz: c.z + s.originZ, qx: c.qx, qy: c.qy, qz: c.qz, qw: c.qw, vx: v.x, vy: v.y, vz: v.z,
      wx: w.x, wy: w.y, wz: w.z });
    if (dv < CRASH_DV) return;
    x.det.report(report);
    if (Math.hypot(v.x, v.z) > Math.hypot(report.vx, report.vz) - CRASH_DV / 2) return; // no impact: a teleport or a restore
    s.crash = { ...report, runMs: Math.round(s.runTime * 1000) };
  };
  proto.applyClaim = function (this: Simulation, id: number) {
    extra(this).seen.add(id); // not a hit of ours
    (this.traffic as unknown as { removed: Set<number> }).removed.add(id);
  };
  return () => {
    proto.step = step;
    proto.restartRun = restartRun;
    delete proto.applyClaim;
  };
}

/** Workstream B is in this tree (Simulation.applyClaim exists, without the stand-in above). */
const realB = () => typeof (Simulation.prototype as unknown as { applyClaim?: unknown }).applyClaim === 'function';

/**
 * The whole script (Phases 2-4) on the full fake room: harness, Phase 3 and Phase 4 checks pass; the
 * game-behaviour checks match the metrics; the checks that need workstream B pass if `withB`, else
 * fail naming B.
 */
async function fullScenario(withB: boolean): Promise<void> {
  {
    const env = new FakeEnv();
    const order: string[] = [];
    env.hub.onControlHook = (slot, msg) => { if (msg.t === 'crash' || msg.t === 'claim') order.push(`${slot} ${msg.t}`); };
    const result = await runScenario(env, { bots: PHASE3_BOTS, seconds: 30 });
    expect(result.seconds).toBe(minimumSeconds(DEFAULT_TIMELINE));
    for (const part of [...P2_CHECKS, ...P3_CHECKS, ...A4_CHECKS, ...B4_CHECKS, ...D4_CHECKS, 'joins mid-run and waits',
      'driving again after its rejoin']) find(result, part);
    // A car that sent a frame stamped with the pre-snap run time (the game defect behind the
    // late-stamp check) can make riders and spectators see it jump: that check may fail, but only
    // for such cars.
    const lateSlots = new Set(result.metrics.filter((m) => m.backdated > 0).map((m) => m.slot));
    const playback = find(result, 'riders and spectators: no car moves');
    const viewers = result.metrics.filter((m) => m.viewFrames > 0);
    // The riders, the spectator and the joiner watch; so do bot0 and bot6 while out (the spectate view),
    // and in run 2 everyone who crashed or left before the end.
    expect(viewers.map((m) => m.name)).toEqual(['bot0', 'bot1', 'bot3', 'bot4', 'bot5', 'bot6', 'bot7']);
    expect(playback.ok).toBe(viewers.every((m) => m.worstView().residual <= VIEW_RESIDUAL_LIMIT));
    for (const v of viewers) {
      v.view.forEach((meter, slot) => {
        if (meter && meter.maxResidual > VIEW_RESIDUAL_LIMIT) expect(lateSlots.has(slot), `${v.name} saw car ${slot} jump`).toBe(true);
      });
    }
    const cCheck = find(result, C4_CHECK);
    const harness = result.checks.filter((c) => !isGameCheck(c.name) && c !== playback && !isB4Check(c.name) && c !== cCheck);
    if (!harness.every((c) => c.ok)) console.log(result.report);
    expect(harness.filter((c) => !c.ok)).toEqual([]);
    for (const part of B4_CHECKS) {
      const c = find(result, part);
      if (withB) expect(c.ok, `${c.name}: ${c.detail}`).toBe(true);
      else expect([c.ok, c.detail], c.name).toEqual([false, expect.stringContaining('workstream B')]);
    }

    // The game-behaviour checks say exactly what the metrics say.
    const resume = result.metrics[HIDER].resumes[0];
    expect(find(result, 'as a ghost for the resume tail').ok).toBe(resume.ghostMs >= RESUME_MIN_GHOST_MS);
    expect(find(result, 'missed braking applied').ok).toBe(resume.speedAfterResume < RESUME_MAX_SPEED && resume.speedAtHide > 10);
    expect(find(result, 'no run-clock snaps').ok).toBe(result.metrics.every((m) => m.clockSnaps === 0));
    const late = find(result, 'carries the run time of its pose');
    expect(late.ok).toBe(result.metrics.every((m) => m.backdated === 0));
    // (Until Simulation.syncRunTime refreshes snapshot.runTime, the hider's first frame after its resume is stamped late.)
    if (!late.ok) expect(late.detail).toContain('bot1: 1 frames');

    // Everything else that fails must be a consequence of those (a bot whose own clock snapped sees jumps).
    const snapped = new Set(result.metrics.filter((m) => m.clockSnaps > 0).map((m) => m.name));
    const unexplained = result.failures.filter((f) => !(f.startsWith('check failed:') && isGameCheck(f))
      && !(f.includes('beyond its own motion') && snapped.has(f.split(' ')[0]))
      && !f.startsWith(`check failed: ${playback.name}`) // explained above
      && !(!withB && f.startsWith('check failed:') && isB4Check(f))
      && !f.startsWith(`check failed: ${cCheck.name}`)); // explained below

    if (unexplained.length > 0) console.log(result.report);
    expect(unexplained).toEqual([]);

    const m = result.metrics;
    expect(m).toHaveLength(PHASE3_BOTS + 1);
    expect(m.map((x) => x.runs.length)).toEqual([2, 3, 2, 0, 1, 0, 2, 1]); // bot1's rejoin restarts its run
    expect(m[HIDER].restores).toHaveLength(1);
    expect(m[HIDER].rejoins).toBe(1);
    expect(m[RIDER_B].denied[0]).toBe('seat-taken');
    expect(m[3].statuses).toEqual(['riding', 'spectating', 'riding', 'spectating', 'riding']);
    expect(m[7].statuses).toEqual(['waiting', 'riding', 'spectating', 'driving', 'out']);
    for (const viewer of [3, 4, 5, 7]) expect(m[viewer].viewFrames).toBeGreaterThan(20 * 60);
    expect(m[LOW_FPS_BOT].fps).toBe(LOW_FPS);
    expect(result.report).toContain('riders and spectators, playback timeline');
    expect(result.report).toContain('traffic hits (own car): bot0 ');
    expect(result.report).toContain(result.failures.length === 0 ? 'PASS' : 'FAIL');
    expect(env.lines.some((l) => l.includes('bot1: car restored'))).toBe(true);

    // Phase 4: five crashes, the same events and results everywhere, the claim before the rammer's crash.
    const run2 = 2;
    const crashKeys = m.map((b) => JSON.stringify(b.crashEvents.filter((e) => e.runId === run2).map((e) => [e.car, e.seed, e.launches])));
    expect(m[0].crashEvents.filter((e) => e.runId === run2).map((e) => e.car).sort()).toEqual([0, 1, 2, 4, 6]);
    expect(new Set(crashKeys).size).toBe(1);
    expect(new Set(m.map((b) => JSON.stringify(b.results?.rows))).size).toBe(1);
    expect(m[0].results?.rows.map((r) => r.outcome)).toEqual(['crashed', 'crashed', 'crashed', 'crashed', 'crashed', 'left']);
    for (const b of [0, 1, 2, 4, 6]) {
      const c = m[b].ownCrashes.find((x) => x.runId === run2)!;
      expect(c.detectedBy, m[b].name).toBe(withB ? 'sim' : 'bot');
      expect(['game', 'bot'], m[b].name).toContain(c.sentBy); // the game session once workstream C sends it, else the bot
      // The impact's peak: the median barrier stops the car (no scrape); a ram is softer (car against car).
      if (c.detectedBy === 'bot') expect(c.dv, `${m[b].name}: the impact's peak`).toBeGreaterThan(b === 1 ? CRASH_DV : 2 * CRASH_DV);
    }
    const claimed = m[1].ownHits.find((h) => h.runId === run2 && h.sentBy !== null)!;
    expect(claimed.detectedBy).toBe(withB ? 'sim' : 'bot');
    // Workstream C's check says exactly whether the session did it all itself, and names C when it did not.
    const byGame = [0, 1, 2, 4, 6].every((b) => m[b].ownCrashes.find((x) => x.runId === run2)?.sentBy === 'game')
      && claimed.sentBy === 'game' && m.every((b) => b.claimEvents.every((e) => e.droppedBy !== 'bot'));
    expect(cCheck.ok, cCheck.detail).toBe(byGame);
    if (!cCheck.ok) expect(cCheck.detail).toContain('(workstream C)');
    for (const b of m) expect(b.claimEvents.some((e) => e.id === claimed.id && e.by === 1), b.name).toBe(true);
    expect(order.indexOf('1 claim')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('1 claim')).toBeLessThan(order.indexOf('1 crash'));
    expect(result.report).toContain('crashes, claims and results (Phase 4)');
    expect(result.report).toContain('Phase 4 (not gated): claim of traffic car');
  }
}

describe('room scenario on a fake room (virtual time)', () => {
  it('Phases 3 and 4: runs every scripted step; harness, Phase 3 and Phase 4 checks pass; B checks need B', async () => {
    await fullScenario(realB());
  }, SLOW);

  it('Phase 4 with a stand-in for workstream B (snapshot.crash, newHits, applyClaim): its checks pass too', async () => {
    const uninstall = realB() ? () => {} : installFakeB();
    try {
      await fullScenario(true);
    } finally {
      uninstall();
    }
  }, SLOW);

  it('against the server before Phase 4 workstream A: each Phase 4 room check fails naming A; Phases 2 and 3 pass', async () => {
    const env = new FakeEnv();
    env.hub.p3Only = true;
    const result = await runScenario(env, { bots: PHASE3_BOTS, seconds: 0 });
    const playback = find(result, 'riders and spectators: no car moves');
    for (const part of [...P2_CHECKS, ...P3_CHECKS, ...D4_CHECKS]) {
      const c = find(result, part);
      if (isGameCheck(c.name) || c === playback) continue;
      if (!c.ok) console.log(result.report);
      expect(c.ok, `${c.name}: ${c.detail}`).toBe(true);
    }
    for (const part of A4_CHECKS) {
      const c = find(result, part);
      expect([c.ok, c.detail], c.name).toEqual([false, expect.stringMatching(/the room answered BAD_MESSAGE to bot0(, bot\d)*'s crash or claim/)]);
      expect(c.detail, c.name).toContain("workstream A's crash and claim handling");
    }
    expect(find(result, 'from their schedule').detail).toContain('workstream A');
    expect(result.failures.some((f) => f.includes('error BAD_MESSAGE'))).toBe(true);
  }, SLOW);

  it('against the server before workstream A: each Phase 3 check fails and says why; the Phase 2 checks pass', async () => {
    const env = new FakeEnv();
    env.hub.p2Only = true;
    const result = await runScenario(env, { bots: PHASE3_BOTS, seconds: 0 });
    for (const part of P2_CHECKS.filter((p) => !GAME_CHECKS.some((g) => p.includes(g)))) {
      const c = find(result, part);
      if (!c.ok) console.log(result.report);
      expect(c.ok, `${c.name}: ${c.detail}`).toBe(true);
    }
    for (const part of P3_CHECKS) expect(find(result, part).ok, part).toBe(false);
    expect(find(result, 'a seat already taken is refused').detail).toContain('workstream A');
    expect(find(result, 'horn event').detail).toContain('workstream A');
    expect(find(result, 'head frames').detail).toContain("workstream A's head relay");
    expect(find(result, 'gets its car back').detail).toMatch(/no car state for its own slot arrived after the welcome.*workstream A/);
    expect(find(result, 'leaves its car').detail).toContain('workstream A');
    expect(find(result, 'riders and spectators: no car moves').detail).toContain('never a rider or spectator');
    for (const part of A4_CHECKS) {
      const c = find(result, part);
      expect([c.ok, c.detail], c.name).toEqual([false, expect.stringContaining("workstream A's crash and claim handling")]);
    }
    expect(result.report).toContain('FAIL');
  }, SLOW);

  it('without a playback timeline (workstream B missing): the playback checks fail with its message; the rest of the run is unaffected', async () => {
    const env = new FakeEnv({ playbackClock: () => { throw new Error('not implemented (Phase 3 workstream B)'); } });
    const result = await runScenario(env, { bots: PHASE3_BOTS, seconds: 0 });
    for (const part of ['riders and spectators: no car moves', 'near miss from the back seat']) {
      const c = find(result, part);
      expect(c.ok).toBe(false);
      expect(c.detail).toMatch(/createPlaybackClock: not implemented.*\(workstream B\)/);
    }
    for (const part of ['takes seat 1', 'horn event', 'head frames', 'gets its car back', 'riders become spectators', 'standing roles']) {
      expect(find(result, part).ok, part).toBe(true);
    }
    // One error per rider or spectator, not one per frame.
    for (const i of [3, 4, 5, 7]) expect(result.metrics[i].errors).toHaveLength(1);
  }, SLOW);

  it('fails when a remote car jumps more than 1 m beyond its own motion between frames (Phase 2 script)', async () => {
    const env = new FakeEnv((): RemoteCarTracker => {
      const inner = new RecordingTracker();
      let calls = 0;
      return {
        get lastRunMs() { return inner.lastRunMs; },
        push: (r) => inner.push(r),
        reset: () => inner.reset(),
        sample(now: number, out: RemotePose) {
          const ok = inner.sample(now, out);
          if (++calls % 900 === 0) out.pz += 2; // a 2 m glitch now and then
          return ok;
        },
      };
    });
    const result = await runScenario(env, { bots: 3, seconds: 0, phase3: false });
    expect(result.failures.some((f) => f.includes('beyond its own motion'))).toBe(true);
    expect(result.report).toContain('FAIL');
  }, SLOW);

  it('fails when a rider or spectator sees a car jump on the playback timeline', async () => {
    const env = new FakeEnv({
      interpolatedTracker: () => {
        const inner = createInterpolatedCarTracker();
        let calls = 0;
        return {
          get lastRunMs() { return inner.lastRunMs; },
          push: (r) => inner.push(r),
          reset: () => inner.reset(),
          sample(t: number, out: RemotePose) {
            const ok = inner.sample(t, out);
            if (++calls % 700 === 0) out.px += 1;
            return ok;
          },
        };
      },
    });
    const result = await runScenario(env, { bots: PHASE3_BOTS, seconds: 0 });
    const c = find(result, 'riders and spectators: no car moves');
    expect(c.ok).toBe(false);
    for (const i of [3, 4, 5, 7]) expect(result.metrics[i].worstView().overLimit).toBeGreaterThan(5); // the injected 1 m glitches
    expect(c.detail).toMatch(/bot3 \d+\.\d\d m \(car \d, \d+ frames over\)/);
  }, SLOW);

  it('records an exception inside a network callback as a bot error and still prints the report', async () => {
    const env = new FakeEnv((): RemoteCarTracker => {
      const inner = new RecordingTracker();
      let pushes = 0;
      return {
        get lastRunMs() { return inner.lastRunMs; },
        push(r) {
          if (++pushes === 300) throw new Error('tracker exploded');
          inner.push(r);
        },
        reset: () => inner.reset(),
        sample: (now: number, out: RemotePose) => inner.sample(now, out),
      };
    });
    const result = await runScenario(env, { bots: 3, seconds: 0, phase3: false });
    expect(result.failures.some((f) => f.includes('exception in onCarState: tracker exploded'))).toBe(true);
    expect(result.report).toContain('resid m');
    expect(result.report).toContain('FAIL');
  }, SLOW);

  it('fails a check when the room never restarts', async () => {
    const env = new FakeEnv();
    const original = env.hub.startRun.bind(env.hub);
    let runs = 0;
    env.hub.startRun = () => { if (++runs === 1) original(); };
    const result = await runScenario(env, { bots: 3, seconds: 0, phase3: false });
    expect(result.failures.some((f) => f.includes('the last press starts a new run'))).toBe(true);
  }, SLOW);

  it('needs at least 3 bots, and exactly 7 for the Phase 3 script', async () => {
    await expect(runScenario(new FakeEnv(), { bots: 2, seconds: 60, phase3: false })).rejects.toThrow(/at least 3/);
    await expect(runScenario(new FakeEnv(), { bots: 5, seconds: 60 })).rejects.toThrow(/must be 7/);
  });
});

describe('createRoom', () => {
  it('fails clearly when the server is not reachable', async () => {
    const refused = () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }));
    await expect(createRoom('http://127.0.0.1:8787', refused as unknown as typeof fetch))
      .rejects.toThrow('server not reachable at http://127.0.0.1:8787 (ECONNREFUSED)');
  });

  it('returns the code from POST /api/rooms and rejects anything else', async () => {
    const reply = (status: number, body: unknown) => (async (url: string, init: RequestInit) => {
      expect(url).toBe('http://h:1/api/rooms');
      expect(init.method).toBe('POST');
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof fetch;
    await expect(createRoom('http://h:1', reply(200, { code: 'ABC234' }))).resolves.toBe('ABC234');
    await expect(createRoom('http://h:1', reply(200, { code: 'abc' }))).rejects.toThrow(/room code/);
    await expect(createRoom('http://h:1', reply(503, {}))).rejects.toThrow(/HTTP 503/);
  });
});

describe('resolveBuild (hello build for deployed runs)', () => {
  const serve = (status: number, text: string, seen: string[] = []) => (async (url: string) => {
    seen.push(url);
    return new Response(text, { status });
  }) as unknown as typeof fetch;

  it('uses KINDRIVE_BUILD when set', async () => {
    await expect(resolveBuild('https://kindrive.example.dev', 'abc123', serve(200, 'other'))).resolves.toBe('abc123');
  });

  it('keeps this build for a local server', async () => {
    const seen: string[] = [];
    await expect(resolveBuild('http://127.0.0.1:8791', undefined, serve(200, 'x', seen))).resolves.toBe(BUILD_ID);
    await expect(resolveBuild('http://localhost:8787', undefined, serve(200, 'x', seen))).resolves.toBe(BUILD_ID);
    expect(seen).toEqual([]);
  });

  it("reads a deployed server's build-id.txt, and falls back to 'dev'", async () => {
    const seen: string[] = [];
    await expect(resolveBuild('https://kindrive.example.dev', undefined, serve(200, '3f9c2a1b7d' + String.fromCharCode(10), seen))).resolves.toBe('3f9c2a1b7d');
    expect(seen).toEqual(['https://kindrive.example.dev/build-id.txt']);
    await expect(resolveBuild('https://kindrive.example.dev', undefined, serve(404, 'nope'))).resolves.toBe('dev');
    await expect(resolveBuild('https://kindrive.example.dev', undefined, serve(200, '<!doctype html><html>'))).resolves.toBe('dev');
    const down = (() => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch;
    await expect(resolveBuild('https://kindrive.example.dev', undefined, down)).resolves.toBe('dev');
  });
});
