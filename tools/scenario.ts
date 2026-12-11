// The multi-bot room scenario (Phase 2 exit checks), independent of where it runs: `tools/room.bots.ts`
// runs it in real time against a room server; the unit tests run it on virtual time against a fake room.
//
// 1. Create a room and join N bots (half of them behind withFaults: delay, jitter, stalls).
// 2. Everyone readies; the run starts for every bot (same run id, seed, t0).
// 3. One bot hides its tab for 5 s (no frames at all, as a browser) and comes back: others see it
//    paused, then driving; it must come back as the plan says: a ghost for the resume tail (~3 s),
//    with the speed its missed braking took off (~0 after 5 s).
// 4. One bot goes silent (closes) for 20 s: others see it paused, then out after the 15 s grace; it
//    rejoins with the same clientId and gets its slot back, as out.
// 5. Restart rule: all but one press restart -> nothing restarts; the last presses -> every bot is in
//    the new run (new seed), the out bot driving again.
// 6. Drive until SECONDS have passed since the first run started, then report and fail on any remote
//    car jumping more than 1 m beyond its own motion between frames, any bot error, any run-clock
//    snap outside a hide or a join, or any failed check.
// Bots cruise at 32-50 m/s; bot 2 renders at 15 fps (the others at 60), with the game's frame loop.
import { hashInts } from '../src/core/prng';
import type { FaultOptions } from '../src/net/contracts';
import { withFaults } from '../src/net/index';
import {
  API_CREATE_ROOM, BUILD_ID, DRIVER_GRACE_MS, RESUME_GHOST_MS, ROOM_CODE_PATTERN, START_DELAY_MS, WS_PATH_PREFIX, isBuild,
  type RoomSnapshot,
} from '../src/net/protocol';
import { Bot, EXCLUDE_FRAMES, LONG_HIDE_MS, netDeps, type BotDeps } from './bot';
import { MAX_CRUISE } from './driver';
import { findFailures, formatReport, type BotMetrics } from './metrics';

/** Where the scenario runs: real time and a real server, or virtual time and a fake room. */
export interface ScenarioEnv {
  /** Monotonic local clock, ms. */
  now(): number;
  sleep(ms: number): Promise<void>;
  /** Call fn(now) often (every few ms) until the returned stop function is called. */
  startTicker(fn: (now: number) => void): () => void;
  /** Create a room and return its code. */
  createRoom(): Promise<string>;
  /** WebSocket URL of a room. */
  wsUrl(code: string): string;
  readonly deps: BotDeps;
  /** A WebSocket constructor with these faults injected. */
  faultSocket(opts: FaultOptions): typeof WebSocket | undefined;
  log(line: string): void;
}

/** Faults for half the bots: 150 ms delay, +-50 ms jitter, a 200 ms stall every 5 s (both directions). */
export const BOT_FAULTS: Omit<FaultOptions, 'seed'> = { delayMs: 150, jitterMs: 50, stallEveryMs: 5000, stallMs: 200 };

/** When things happen, in seconds of the first run's time. */
export interface Timeline {
  hideAt: number;
  hideFor: number;
  silentAt: number;
  silentFor: number;
  restartAt: number;
  /** Driving time left after the restart's countdown, at least. */
  minAfterRestart: number;
}

export const DEFAULT_TIMELINE: Timeline = {
  hideAt: 6, hideFor: 5, silentAt: 12, silentFor: 20, restartAt: 35, minAfterRestart: 10,
};

export interface ScenarioConfig {
  bots: number;
  /** Total time from the first run's start, s (raised to what the timeline needs). */
  seconds: number;
  jumpLimit?: number;
  timeline?: Partial<Timeline>;
  /** Build id every bot sends in its hello (default BUILD_ID). */
  build?: string;
}

/** The bot that renders at a low frame rate, and its rate. */
export const LOW_FPS_BOT = 2;
export const LOW_FPS = 15;
/** After a 5 s hide the car must come back slower than this (it would have braked to a stop)... */
export const RESUME_MAX_SPEED = 2;
/** ...and stay a ghost at least this long (the RESUME_GHOST_MS tail, less a little slack). */
export const RESUME_MIN_GHOST_MS = RESUME_GHOST_MS * 0.8;

export interface CheckResult { name: string; ok: boolean; detail: string }

export interface ScenarioResult {
  code: string;
  seconds: number;
  checks: CheckResult[];
  metrics: BotMetrics[];
  /** Everything that failed (checks, errors, jumps, too few frames); empty on success. */
  failures: string[];
  report: string;
}

/** Shortest SECONDS the timeline needs. */
export function minimumSeconds(tl: Timeline): number {
  return tl.restartAt + START_DELAY_MS / 1000 + 5 + tl.minAfterRestart;
}

/** POST /api/rooms on the server and return the code; fails clearly when the server is not there. */
export async function createRoom(baseUrl: string, fetchImpl: typeof fetch = fetch, timeoutMs = 5000): Promise<string> {
  let res: Response;
  try {
    res = await fetchImpl(baseUrl + API_CREATE_ROOM, { method: 'POST', signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    const err = e as Error & { cause?: { code?: string; message?: string } };
    const why = err.cause?.code ?? err.cause?.message ?? err.message;
    throw new Error(`server not reachable at ${baseUrl} (${why}). Start it with "npm run server:dev" or set KINDRIVE_URL.`);
  }
  if (!res.ok) throw new Error(`POST ${baseUrl}${API_CREATE_ROOM} failed: HTTP ${res.status}`);
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // reported below
  }
  const code = (body as { code?: unknown } | null)?.code;
  if (typeof code !== 'string' || !ROOM_CODE_PATTERN.test(code)) {
    throw new Error(`POST ${baseUrl}${API_CREATE_ROOM} did not return a room code: ${JSON.stringify(body)}`);
  }
  return code;
}

const isLocalHost = (host: string) => host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1'
  || host === '[::1]' || host === '::1';

/**
 * Build id for the bots' hello: KINDRIVE_BUILD if set; else, for a server that is not on this machine
 * (a deployment), the build-id.txt a production build serves next to the game; else 'dev'.
 */
export async function resolveBuild(baseUrl: string, envBuild: string | undefined, fetchImpl: typeof fetch = fetch,
  log: (line: string) => void = () => {}): Promise<string> {
  if (envBuild) return envBuild;
  let host = '';
  try {
    host = new URL(baseUrl).hostname;
  } catch {
    return BUILD_ID;
  }
  if (isLocalHost(host)) return BUILD_ID;
  try {
    const res = await fetchImpl(`${baseUrl}/build-id.txt`, { signal: AbortSignal.timeout(5000) });
    const text = res.ok ? (await res.text()).trim() : '';
    // (A deployment without the file may answer with the single-page app's HTML instead.)
    if (text.length > 0 && isBuild(text) && !/[<>\s]/.test(text)) {
      log(`build ${text} (from ${baseUrl}/build-id.txt)`);
      return text;
    }
    log(`no usable ${baseUrl}/build-id.txt (HTTP ${res.status}); using build 'dev'`);
  } catch (e) {
    log(`could not fetch ${baseUrl}/build-id.txt (${(e as Error).message}); using build 'dev'`);
  }
  return 'dev';
}

/** Real time against a server at baseUrl (http://host:port), with the real client network layer. */
export function createRealEnv(baseUrl: string, write: (line: string) => void): ScenarioEnv {
  const start = performance.now();
  return {
    now: () => performance.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    startTicker(fn) {
      const h = setInterval(() => fn(performance.now()), 4);
      return () => clearInterval(h);
    },
    createRoom: () => createRoom(baseUrl),
    wsUrl: (code) => baseUrl.replace(/^http/, 'ws') + WS_PATH_PREFIX + code,
    deps: netDeps,
    faultSocket: (opts) => withFaults(WebSocket, opts),
    log: (line) => write(`[${((performance.now() - start) / 1000).toFixed(1).padStart(6)} s] ${line}`),
  };
}

async function waitFor(env: ScenarioEnv, cond: () => boolean, timeoutMs: number): Promise<boolean> {
  const end = env.now() + timeoutMs;
  while (!cond()) {
    if (env.now() >= end) return false;
    await env.sleep(50);
  }
  return true;
}

const restartPresses = (room: RoomSnapshot | null) => room?.players.filter((p) => p.restart).length ?? -1;

class Abort extends Error {}

export async function runScenario(env: ScenarioEnv, cfg: ScenarioConfig): Promise<ScenarioResult> {
  const n = cfg.bots;
  if (!Number.isInteger(n) || n < 3) throw new Error(`BOTS must be an integer of at least 3 (a holdout, a hider and a silent bot), got ${n}`);
  const tl: Timeline = { ...DEFAULT_TIMELINE, ...cfg.timeline };
  const jumpLimit = cfg.jumpLimit ?? 1;
  const seconds = Math.max(cfg.seconds, minimumSeconds(tl));
  if (seconds > cfg.seconds) env.log(`SECONDS raised from ${cfg.seconds} to ${seconds}: the scripted events need it`);

  const code = await env.createRoom();
  env.log(`room ${code}: ${n} bots, ${seconds} s, faults on bots 1, 3, 5... (${JSON.stringify(BOT_FAULTS)})`);

  const checks: CheckResult[] = [];
  const check = (name: string, ok: boolean, detail = ''): boolean => {
    checks.push({ name, ok, detail });
    env.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
    return ok;
  };

  const HOLDOUT = 0, HIDER = 1, SILENT = n - 1;
  const faulty = (i: number) => i % 2 === 1;
  const fpsOf = (i: number) => (i === LOW_FPS_BOT ? LOW_FPS : 60);
  const bots: Bot[] = [];
  const others = (b: Bot) => bots.filter((o) => o !== b);
  const stopTicker = env.startTicker((now) => {
    for (const b of bots) b.advance(now);
  });

  try {
    // 1. Join everyone first (readying one by one would start the run without the late joiners).
    for (let i = 0; i < n; i++) {
      const bot = new Bot({
        name: `bot${i}`,
        clientId: `kindrive-bot-${code}-${i}`,
        code,
        url: env.wsUrl(code),
        driveSeed: hashInts(0x6b64, i),
        cruise: MAX_CRUISE - (i % 4) * 6,
        fps: fpsOf(i),
        build: cfg.build,
        localNow: () => env.now(),
        deps: env.deps,
        WebSocketImpl: faulty(i) ? env.faultSocket({ ...BOT_FAULTS, seed: 1000 + i }) : undefined,
        faults: faulty(i),
        jumpLimit,
        log: (line) => env.log(line),
      });
      bots.push(bot);
      bot.connect();
      if (!await waitFor(env, () => bot.welcomed || bot.metrics.errors.length > 0, 10_000) || !bot.welcomed) {
        throw new Abort(`bot${i} was not welcomed within 10 s ${bot.metrics.errors.join('; ')}`);
      }
    }
    const slots = bots.map((b) => b.you);
    check('every bot got its own slot', new Set(slots).size === n && slots.every((s) => s >= 0), `slots ${slots.join(',')}`);
    check(`every bot sees ${n} connected players`, await waitFor(env,
      () => bots.every((b) => b.room?.players.filter((p) => p.connected).length === n), 10_000));

    // 2. Ready -> run.
    for (const b of bots) b.setReady(true);
    if (!await waitFor(env, () => bots.every((b) => b.driving), START_DELAY_MS + 10_000)) {
      throw new Abort(`the run did not start for every bot: ${bots.map((b) => `${b.name}=${b.status}`).join(' ')}`);
    }
    const run1 = { ...bots[HOLDOUT].run! };
    check('every bot started the same run (run id, seed, t0)', bots.every((b) =>
      b.run?.runId === run1.runId && b.run.seed === run1.seed && b.run.t0 === run1.t0), `run ${run1.runId}, seed ${run1.seed}`);
    const holdout = bots[HOLDOUT];
    const run1LocalStart = env.now() - holdout.runTimeSec() * 1000;
    const untilRunTime = async (sec: number) => {
      while (env.now() < run1LocalStart + sec * 1000) await env.sleep(50);
    };
    await untilRunTime(1);
    // (The low-frame-rate bot is judged by its snaps below.)
    const drift = Math.max(...bots.filter((b) => b.fps === 60).map((b) => Math.abs(b.sim.runTime - b.runTimeSec())));
    check("every 60 fps bot's run clock follows the session clock", drift < 0.1, `largest difference ${(drift * 1000).toFixed(0)} ms`);

    // 3. Hide and resume.
    const hider = bots[HIDER];
    await untilRunTime(tl.hideAt);
    hider.hide(true);
    check(`others see ${hider.name} paused while hidden`, await waitFor(env,
      () => others(hider).every((b) => b.statusOf(hider.you) === 'paused'), 3000));
    await untilRunTime(tl.hideAt + tl.hideFor);
    hider.hide(false);
    check(`others see ${hider.name} driving again after resuming`, await waitFor(env,
      () => others(hider).every((b) => b.statusOf(hider.you) === 'driving'), 3000));
    const resume = hider.metrics.resumes[0];
    await waitFor(env, () => resume.done, RESUME_GHOST_MS + 3000);
    const hidS = (resume.hiddenMs / 1000).toFixed(1);
    check(`${hider.name} comes back from a ${hidS} s hide as a ghost for the resume tail (>= ${RESUME_MIN_GHOST_MS} ms)`,
      resume.ghostMs >= RESUME_MIN_GHOST_MS, `ghost for ${resume.ghostMs.toFixed(0)} ms after coming back`);
    check(`${hider.name} comes back from a ${hidS} s hide with its missed braking applied (< ${RESUME_MAX_SPEED} m/s)`,
      resume.speedAfterResume < RESUME_MAX_SPEED && resume.speedAtHide > 10,
      `${resume.speedAtHide.toFixed(1)} m/s when hidden, ${resume.speedAfterResume.toFixed(1)} m/s after the first frame back`);

    // 4. Silent for 20 s -> out; rejoin into the same slot.
    const silent = bots[SILENT];
    const sSlot = silent.you;
    await untilRunTime(tl.silentAt);
    const silentFrom = env.now();
    silent.goSilent();
    check(`others see ${silent.name} disconnected and paused`, await waitFor(env,
      () => others(silent).every((b) => !b.connectedOf(sSlot) && b.statusOf(sSlot) === 'paused'), 3000));
    let outAfter = NaN;
    while (env.now() - silentFrom < tl.silentFor * 1000) {
      if (Number.isNaN(outAfter) && others(silent).every((b) => b.statusOf(sSlot) === 'out')) outAfter = env.now() - silentFrom;
      await env.sleep(50);
    }
    check(`others see ${silent.name} out after the ${DRIVER_GRACE_MS / 1000} s grace`,
      outAfter >= DRIVER_GRACE_MS - 1000, Number.isNaN(outAfter) ? 'never' : `after ${(outAfter / 1000).toFixed(1)} s`);
    silent.rejoin();
    const back = await waitFor(env, () => silent.welcomed && silent.status !== null, 10_000);
    check(`${silent.name} rejoined into its slot, out until the next run`,
      back && silent.you === sSlot && silent.status === 'out', `slot ${silent.you}, status ${silent.status}`);

    // 5. Restart rule.
    await untilRunTime(Math.max(tl.restartAt, (env.now() - run1LocalStart) / 1000 + 2));
    for (const b of bots) if (b !== holdout) b.pressRestart(true);
    check(`every bot sees ${n - 1} of ${n} restart presses`, await waitFor(env,
      () => bots.every((b) => restartPresses(b.room) === n - 1), 5000), bots.map((b) => restartPresses(b.room)).join(','));
    await env.sleep(1500);
    check('nothing restarts while one player has not pressed', bots.every((b) =>
      b.room?.run?.runId === run1.runId && (b === silent || b.run?.runId === run1.runId)));
    holdout.pressRestart(true);
    const restarted = await waitFor(env, () => bots.every((b) => b.run !== null && b.run.runId > run1.runId), 8000);
    check('the last press starts a new run for every bot', restarted, bots.map((b) => `${b.name}:${b.run?.runId}`).join(' '));
    const run2 = { ...holdout.run! };
    check('every bot is in the same new run, with a new seed', bots.every((b) =>
      b.run?.runId === run2.runId && b.run.seed === run2.seed) && run2.seed !== run1.seed, `run ${run2.runId}, seed ${run2.seed}`);
    check(`${silent.name} drives again in the new run`, silent.driving, `status ${silent.status}`);
    check('restart presses are cleared in the new run', bots.every((b) => restartPresses(b.room) === 0));
    const low = bots[Math.min(LOW_FPS_BOT, n - 1)];
    const lowFrom = env.now(), lowFrames = low.metrics.frames;

    // 6. Keep driving.
    const end = Math.max(run1LocalStart + seconds * 1000, env.now() + START_DELAY_MS + tl.minAfterRestart * 1000);
    let nextNote = env.now() + 10_000;
    while (env.now() < end) {
      await env.sleep(Math.min(250, end - env.now()));
      if (env.now() >= nextNote) {
        nextNote += 10_000;
        env.log(`driving: ${bots.map((b) => `${b.name} ${(b.sim.worldZ() / 1000).toFixed(2)} km`).join(', ')}`);
      }
    }
    check('every bot is still in the run at the end', bots.every((b) => b.driving && b.run?.runId === run2.runId));
    const lowFps = (low.metrics.frames - lowFrames) / ((env.now() - lowFrom) / 1000);
    check(`${low.name} renders at about ${low.fps} fps`, Math.abs(lowFps - low.fps) < low.fps * 0.15 + 1, `${lowFps.toFixed(1)} fps`);
    const snapping = bots.filter((b) => b.metrics.clockSnaps > 0);
    check('no run-clock snaps outside a hide or a join', snapping.length === 0, snapping.map((b) =>
      `${b.name} (${b.fps} fps): ${b.metrics.clockSnaps} snaps, first ${b.metrics.snapLog.join('; ')}`).join(' | '));
  } catch (e) {
    // Keep the metrics table: an unexpected error is a failed check, not a lost report.
    check('scenario completed', false, e instanceof Abort ? e.message : `unexpected error: ${(e as Error)?.stack ?? String(e)}`);
  } finally {
    stopTicker();
    for (const b of bots) b.dispose();
  }

  const metrics = bots.map((b) => b.metrics);
  const failures = [
    ...checks.filter((c) => !c.ok).map((c) => `check failed: ${c.name}${c.detail ? ` (${c.detail})` : ''}`),
    ...findFailures(metrics, { jumpLimit, minFrames: 600 }),
  ];
  const report = [
    `room ${code}, ${n} bots (faults on odd bots: ${BOT_FAULTS.delayMs} ms delay, +-${BOT_FAULTS.jitterMs} ms jitter, `
      + `${BOT_FAULTS.stallMs} ms stall every ${BOT_FAULTS.stallEveryMs / 1000} s), bot ${LOW_FPS_BOT} at ${LOW_FPS} fps, ${seconds} s`,
    `jump limit: ${jumpLimit} m of residual (frame-to-frame move minus the car's own v*dt); raw moves are reported only.`,
    `excluded: ${EXCLUDE_FRAMES} frames after a hide over ${LONG_HIDE_MS / 1000} s, for the bot that comes back and for its car `
      + `as the others draw it ("excl" column).`,
    '',
    formatReport(metrics, jumpLimit),
    '',
    'checks:',
    ...checks.map((c) => `  ${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.detail ? ` (${c.detail})` : ''}`),
    '',
    failures.length === 0 ? 'PASS' : `FAIL (${failures.length}):\n${failures.map((f) => `  - ${f}`).join('\n')}`,
  ].join('\n');
  return { code, seconds, checks, metrics, failures, report };
}
