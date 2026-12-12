// The multi-bot room scenario (Phase 2 and Phase 3 exit checks), independent of where it runs:
// `tools/room.bots.ts` runs it in real time against a room server; the unit tests run it on virtual
// time against a fake room. Times are seconds of the first run (DEFAULT_TIMELINE).
//
// Roles (7 bots, faults on bots 1, 3, 5 and the joiner 7: delay, jitter, stalls):
//   bot0 driver: the riders' host; leaves its car at 28 s; the restart holdout.
//   bot1 driver: hides its tab 5 s at 6 s; drops (closes) for 8 s at 16 s and rejoins.
//   bot2 driver at 15 fps, its head kept still (only the 2 s keepalive goes out).
//   bot3 rider (seat 1 in bot0's car); bot4 rider (asks for seat 1 first: refused, then seat 2).
//   bot5 spectator.
//   bot6 (the last) driver: goes silent for 20 s at 12 s.
//   bot7 joins at 2 s, mid-run, and rides (seat 3 in bot0's car): the 8th player.
//
// 1. Create a room and join the bots; choose roles in the lobby (a taken seat is refused).
// 2. Everyone readies; the run starts for every bot (same run id, seed, t0): drivers drive, riders
//    ride, the spectator spectates.
// 3. 2 s: the joiner joins and rides. 3.5-5.5 s: every driver's and rider's head frames reach everyone
//    else, with the sender's slot. 4 s: a rider honks; every bot gets the horn event.
// 4. 6 s: bot1 hides its tab for 5 s (no frames at all, as a browser) and comes back: others see it
//    paused, then driving; it comes back as the plan says: a ghost for the resume tail (~3 s), with the
//    speed its missed braking took off (~0 after 5 s).
// 5. 12 s: bot6 goes silent for 20 s: others see it paused, then out after the 15 s grace; it rejoins
//    with the same clientId and gets its slot back, as out.
// 6. 16 s: bot1 drops for 8 s and rejoins: its car comes back from the room's stored state within
//    50 m of the last position it sent, not at its spawn slot.
// 7. 28 s: bot0 leaves its car (out); its riders become spectators; bot4 then asks to drive, which
//    mid-run means "drive next run" (no refusal).
// 8. Restart rule (every role counts): all but one press restart -> nothing restarts; the last presses
//    -> every bot is in the new run (new seed), which starts from the standing roles: the drivers drive,
//    bot3 rides in bot0's car again, bot5 spectates, and the freed riders bot4 (asked to drive) and bot7
//    (joined mid-run: standing role driver, its ride lasted one run) drive.
// 9. Drive until SECONDS have passed since the first run started, then report and fail on any remote
//    car jumping more than 1 m beyond its own motion between frames (drivers' present-time view), any
//    rider or spectator seeing a car move more than VIEW_RESIDUAL_LIMIT beyond its own motion on the
//    playback timeline, a rider's view of its host car more than NEAR_MISS_P95_LIMIT (p95) from the
//    driver's own pose at the same run time, any bot error, any run-clock snap outside a hide or a
//    join, or any failed check.
// Steps that need the Phase 3 server (workstream A) or timeline (workstream B) fail with a message
// saying so when those are missing; the rest still runs. `phase3: false` runs the Phase 2 script only
// (3 bots or more, everyone a driver). Bots cruise at 32-50 m/s; traffic hits are reported.
import { hashInts } from '../src/core/prng';
import type { FaultOptions } from '../src/net/contracts';
import { withFaults } from '../src/net/index';
import {
  API_CREATE_ROOM, BUILD_ID, DRIVER_GRACE_MS, HEAD_STATE_HZ, MAX_PLAYERS, RESUME_GHOST_MS, ROOM_CODE_PATTERN, START_DELAY_MS,
  WS_PATH_PREFIX, isBuild,
  type PlayerStatus, type RoomSnapshot,
} from '../src/net/protocol';
import { BACKDATED_MS, Bot, EXCLUDE_FRAMES, LONG_HIDE_MS, netDeps, type BotDeps } from './bot';
import { MAX_CRUISE } from './driver';
import { NEAR_MISS_P95_LIMIT, VIEW_RESIDUAL_LIMIT, findFailures, formatReport, type BotMetrics } from './metrics';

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
  // Phase 3
  /** The mid-run joiner joins (and asks for a seat). */
  joinAt: number;
  /** Head frames are counted from headFrom to headTo (everyone connected and shown). */
  headFrom: number;
  headTo: number;
  /** A rider honks. */
  hornAt: number;
  /** A driver drops (closes its connection) for dropFor seconds, then rejoins. */
  dropAt: number;
  dropFor: number;
  /** The riders' host leaves its car. */
  leaveAt: number;
}

export const DEFAULT_TIMELINE: Timeline = {
  hideAt: 6, hideFor: 5, silentAt: 12, silentFor: 20, restartAt: 35, minAfterRestart: 10,
  joinAt: 2, headFrom: 3.2, headTo: 5.8, hornAt: 4, dropAt: 16, dropFor: 8, leaveAt: 28,
};

export interface ScenarioConfig {
  /** Bots at the start (Phase 3: exactly PHASE3_BOTS; the mid-run joiner comes on top). */
  bots: number;
  /** Total time from the first run's start, s (raised to what the timeline needs). */
  seconds: number;
  jumpLimit?: number;
  timeline?: Partial<Timeline>;
  /** Build id every bot sends in its hello (default BUILD_ID). */
  build?: string;
  /** Run the Phase 3 steps (roles, joiner, horn, head frames, drop and restore, leaveCar). Default true. */
  phase3?: boolean;
}

/** Bots the Phase 3 script needs at the start (4 drivers, 2 riders, 1 spectator); the joiner is the 8th player. */
export const PHASE3_BOTS = 7;
/** Bot roles by index (Phase 3). */
export const HOST = 0, HIDER = 1, RIDER_A = 3, RIDER_B = 4, SPECTATOR = 5;
/** The bot that renders at a low frame rate, and its rate. */
export const LOW_FPS_BOT = 2;
export const LOW_FPS = 15;
/** The bot that keeps its head still (the others look around, as players do). */
export const STILL_HEAD_BOT = LOW_FPS_BOT;
/** A driver back from an 8 s drop must be at least this close to its last sent position... */
export const RESTORE_MAX_M = 50;
/** ...and at least this far from its spawn slot (it had driven away from it). */
export const RESTORE_MIN_FROM_SPAWN_M = 100;
/** Riders need at least this many near-miss frames for the p95 to count. */
export const MIN_NEAR_MISS_FRAMES = 300;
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

const restartPresses = (room: RoomSnapshot | null) => room?.players.filter((p) => p.restart).length ?? -1;
const m1 = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '?');
const m2 = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '?');

class Abort extends Error {}

/**
 * What the room should say about bot i at the start of run 1 and of run 2 (Phase 3). Every run starts
 * from the standing roles (the lobby choice, or a mid-run "drive next run"): bot3 rides again; bot4,
 * freed when its driver left and then asking to drive next run, drives; the joiner (standing role
 * driver, its ride was for one run) drives.
 */
function expectedStatus(i: number, run: 1 | 2, n: number): PlayerStatus {
  if (i === SPECTATOR) return 'spectating';
  if (i === RIDER_A) return 'riding';
  if (i === RIDER_B || i === n) return run === 1 ? 'riding' : 'driving';
  return 'driving';
}

export async function runScenario(env: ScenarioEnv, cfg: ScenarioConfig): Promise<ScenarioResult> {
  const n = cfg.bots;
  const p3 = cfg.phase3 ?? true;
  if (p3 && n !== PHASE3_BOTS) {
    throw new Error(`BOTS must be ${PHASE3_BOTS} for the Phase 3 scenario (4 drivers, 2 riders, 1 spectator; a mid-run joiner `
      + `rides as the ${PHASE3_BOTS + 1}th player), got ${n}. PHASE3=0 runs the Phase 2 script with 3 or more.`);
  }
  if (!Number.isInteger(n) || n < 3 || n > MAX_PLAYERS) {
    throw new Error(`BOTS must be an integer of at least 3 (a holdout, a hider and a silent bot), got ${n}`);
  }
  const tl: Timeline = { ...DEFAULT_TIMELINE, ...cfg.timeline };
  const jumpLimit = cfg.jumpLimit ?? 1;
  const seconds = Math.max(cfg.seconds, minimumSeconds(tl));
  if (seconds > cfg.seconds) env.log(`SECONDS raised from ${cfg.seconds} to ${seconds}: the scripted events need it`);

  const code = await env.createRoom();
  env.log(`room ${code}: ${n} bots${p3 ? ' + a mid-run joiner' : ''}, ${seconds} s, faults on bots 1, 3, 5... (${JSON.stringify(BOT_FAULTS)})`);

  const checks: CheckResult[] = [];
  const check = (name: string, ok: boolean, detail = ''): boolean => {
    checks.push({ name, ok, detail });
    env.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
    return ok;
  };

  const HOLDOUT = HOST, SILENT = n - 1;
  const faulty = (i: number) => i % 2 === 1;
  const fpsOf = (i: number) => (i === LOW_FPS_BOT ? LOW_FPS : 60);
  const bots: Bot[] = [];
  /** The others still connected (a bot that dropped on purpose sees nothing). */
  const others = (b: Bot) => bots.filter((o) => o !== b && !o.silent);
  const byIndex = new Map<Bot, number>();
  const makeBot = (i: number): Bot => {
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
      truth: (slot) => bots.find((b) => b.you === slot && !b.silent)?.history ?? null,
      head: i === STILL_HEAD_BOT ? 'still' : 'look',
      log: (line) => env.log(line),
    });
    byIndex.set(bot, i);
    return bot;
  };
  const stopTicker = env.startTicker((now) => {
    for (const b of bots) b.advance(now);
  });
  // Conditions watched during every wait (the silent bot's grace runs while other steps go on).
  const watchers: (() => void)[] = [];
  const pause = async (ms: number) => {
    await env.sleep(ms);
    for (const w of watchers) w();
  };
  const waitFor = async (cond: () => boolean, timeoutMs: number): Promise<boolean> => {
    const end = env.now() + timeoutMs;
    while (!cond()) {
      if (env.now() >= end) return false;
      await pause(50);
    }
    return true;
  };
  const statusList = (list: Bot[], slotOf: (b: Bot) => number = (b) => b.you, viewer = bots[HOLDOUT]) =>
    list.map((b) => `${b.name}=${viewer.statusOf(slotOf(b)) ?? '?'}`).join(' ');
  /** How each other bot sees `who` (in `slot`): connected or not, and status. */
  const seenBy = (who: Bot, slot: number) => others(who).map((b) =>
    `${b.name}: ${b.connectedOf(slot) ? 'on' : 'off'}/${b.statusOf(slot) ?? '?'}`).join(', ');
  const NEEDS_A = 'the room ignored it: workstream A (roles and seats) not in this server?';

  try {
    // 1. Join everyone first (readying one by one would start the run without the late joiners).
    for (let i = 0; i < n; i++) {
      const bot = makeBot(i);
      bots.push(bot);
      bot.connect();
      if (!await waitFor(() => bot.welcomed || bot.metrics.errors.length > 0, 10_000) || !bot.welcomed) {
        throw new Abort(`bot${i} was not welcomed within 10 s ${bot.metrics.errors.join('; ')}`);
      }
    }
    const slots = bots.map((b) => b.you);
    check('every bot got its own slot', new Set(slots).size === n && slots.every((s) => s >= 0), `slots ${slots.join(',')}`);
    check(`every bot sees ${n} connected players`, await waitFor(
      () => bots.every((b) => b.room?.players.filter((p) => p.connected).length === n), 10_000));
    const host = bots[HOST];

    if (p3) {
      // Roles in the lobby: two seats in the host's car (one asked for twice), and a spectator.
      const riderA = bots[RIDER_A], riderB = bots[RIDER_B], spectator = bots[SPECTATOR];
      const seated = (rider: Bot, seat: number) => () => bots.every((b) => {
        const s = b.seatOf(rider.you);
        return b.roleOf(rider.you) === 'passenger' && s?.car === host.you && s.seat === seat;
      });
      riderA.chooseRole('passenger', { car: host.you, seat: 1 });
      check(`${riderA.name} takes seat 1 in ${host.name}'s car`, await waitFor(seated(riderA, 1), 3000),
        `role ${host.roleOf(riderA.you)}, seat ${JSON.stringify(host.seatOf(riderA.you))}`);
      riderB.chooseRole('passenger', { car: host.you, seat: 1 });
      const refused = await waitFor(() => riderB.metrics.denied.length > 0, 3000);
      check(`a seat already taken is refused (${riderB.name} asks for seat 1 too)`,
        refused && riderB.metrics.denied[0] === 'seat-taken' && riderB.role !== 'passenger',
        refused ? `denied: ${riderB.metrics.denied.join(',')}; role ${riderB.role}` : `no denied reply within 3 s (${NEEDS_A})`);
      riderB.chooseRole('passenger', { car: host.you, seat: 2 });
      check(`${riderB.name} takes seat 2 instead`, await waitFor(seated(riderB, 2), 3000),
        `role ${host.roleOf(riderB.you)}, seat ${JSON.stringify(host.seatOf(riderB.you))}`);
      spectator.chooseRole('spectator');
      check(`${spectator.name} spectates`, await waitFor(() => bots.every((b) => b.roleOf(spectator.you) === 'spectator'), 3000),
        `role ${host.roleOf(spectator.you)}${host.roleOf(spectator.you) === 'driver' ? ` (${NEEDS_A})` : ''}`);
    }

    // 2. Ready -> run.
    for (const b of bots) b.setReady(true);
    if (!await waitFor(() => bots.every((b) => b.inRun), START_DELAY_MS + 10_000)) {
      throw new Abort(`the run did not start for every bot: ${bots.map((b) => `${b.name}=${b.status}`).join(' ')}`);
    }
    const run1 = { ...host.run! };
    check('every bot started the same run (run id, seed, t0)', bots.every((b) =>
      b.run?.runId === run1.runId && b.run.seed === run1.seed && b.run.t0 === run1.t0), `run ${run1.runId}, seed ${run1.seed}`);
    if (p3) {
      check('drivers drive, the riders ride and the spectator spectates', bots.every((b, i) => b.status === expectedStatus(i, 1, n)),
        bots.map((b, i) => `${b.name}=${b.status}${b.status === expectedStatus(i, 1, n) ? '' : ` (want ${expectedStatus(i, 1, n)})`}`).join(' '));
    }
    const run1LocalStart = env.now() - host.runTimeSec() * 1000;
    const untilRunTime = async (sec: number) => {
      while (env.now() < run1LocalStart + sec * 1000) await pause(50);
    };
    await untilRunTime(1);
    // (The low-frame-rate bot is judged by its snaps below.)
    const drift = Math.max(...bots.filter((b) => b.fps === 60 && b.driving).map((b) => Math.abs(b.sim.runTime - b.runTimeSec())));
    check("every 60 fps driver's run clock follows the session clock", drift < 0.1, `largest difference ${(drift * 1000).toFixed(0)} ms`);
    // The still head's keepalive, counted from here to the restart (it drives all of run 1).
    const stillBot = bots[STILL_HEAD_BOT];
    const stillFrom = env.now(), stillSent = stillBot.metrics.headSent, stillGot = host.metrics.headFrom[stillBot.you];

    let joiner: Bot | null = null;
    if (p3) {
      // 3. A mid-run joiner rides; head frames; a horn. (Waits here are short and checked late, so a
      // server without these features does not push the later events.)
      await untilRunTime(tl.joinAt);
      const j = makeBot(n);
      j.connect();
      if (await waitFor(() => j.welcomed || j.metrics.errors.length > 0, 10_000) && j.welcomed) {
        joiner = j;
        bots.push(j);
        check(`${j.name} joins mid-run and waits for a role`, j.status === 'waiting', `status ${j.status}`);
        j.chooseRole('passenger', { car: host.you, seat: 3 });
      } else {
        check(`${j.name} joins mid-run`, false, `not welcomed within 10 s ${j.metrics.errors.join('; ')}`);
        j.dispose();
      }

      await untilRunTime(tl.headFrom);
      const senders = bots.filter((b) => b.status === 'driving' || b.status === 'riding');
      const headBase = bots.map((b) => b.metrics.headFrom.slice());
      const ownBase = bots.map((b) => b.metrics.headFrom[b.you]);
      const sentBase = bots.map((b) => b.metrics.headSent);
      const headFrom = env.now();

      await untilRunTime(tl.hornAt);
      const honker = bots[RIDER_A];
      const hornCar = honker.status === 'riding' ? honker.seat?.car ?? -1 : honker.you;
      honker.horn();
      const hornWait = Math.max(500, (tl.headTo - tl.hornAt) * 1000);
      const heard = await waitFor(() => bots.every((b) => b.metrics.horns.some((h) => h.by === honker.you)), hornWait);
      const deaf = bots.filter((b) => !b.metrics.horns.some((h) => h.by === honker.you));
      const wrong = bots.filter((b) => b.metrics.horns.some((h) => h.by === honker.you && h.car !== hornCar));
      check(`every bot gets ${honker.name}'s horn event (car ${hornCar})`, heard && wrong.length === 0,
        !heard ? `no horn event at ${deaf.map((b) => b.name).join(', ')} within ${(hornWait / 1000).toFixed(1)} s `
          + "(workstream A's horn events?)" : wrong.length > 0 ? `wrong car at ${wrong.map((b) => b.name).join(', ')}` : `${bots.length} bots`);

      await untilRunTime(tl.headTo);
      if (joiner) {
        const jb = joiner;
        check(`${jb.name} rides in ${host.name}'s car (seat 3)`, jb.status === 'riding' && jb.seat?.car === host.you && jb.seat.seat === 3,
          `status ${jb.status}, seat ${JSON.stringify(jb.seat)}${jb.status === 'waiting' ? ` (${NEEDS_A})` : ''}`);
      }
      // Drivers and riders who look around send a frame per one-step change, at most HEAD_STATE_HZ; a
      // still head only the 2 s keepalive. Lower bound: well above the keepalive (changes are relayed);
      // upper bound: the cap, plus frames in flight at the window's edges.
      const span = (env.now() - headFrom) / 1000;
      const need = Math.max(3, Math.floor(span * 1.5));
      const cap = Math.floor(span * HEAD_STATE_HZ) + 1;
      const capRecv = cap + 3;
      const stillCap = Math.ceil(span / 2) + 1;
      const still = bots[STILL_HEAD_BOT];
      const bad: string[] = [];
      let total = 0;
      bots.forEach((r, ri) => {
        for (const s of senders) {
          if (s === r) continue;
          const got = r.metrics.headFrom[s.you] - headBase[ri][s.you];
          total += got;
          if (s === still ? got > stillCap : got < need || got > capRecv) bad.push(`${r.name} from ${s.name}: ${got}`);
        }
      });
      const overSent = senders.filter((s) => s.metrics.headSent - sentBase[bots.indexOf(s)] > (s === still ? stillCap : cap));
      const own = bots.filter((b, i) => b.metrics.headFrom[b.you] > ownBase[i]);
      check(`head frames of drivers and riders reach everyone else with the sender's slot: ${need}-${capRecv} each in ${span.toFixed(1)} s `
        + `from those who look around (at most ${HEAD_STATE_HZ} Hz sent), at most ${stillCap} from ${still.name}'s still head`,
        senders.length > 0 && bad.length === 0 && overSent.length === 0 && own.length === 0,
        total === 0 ? 'no head frame was relayed at all (workstream A\'s head relay?)'
          : [bad.length > 0 ? `out of bounds: ${bad.slice(0, 6).join(', ')}${bad.length > 6 ? ` (+${bad.length - 6})` : ''}` : '',
            overSent.length > 0 ? `sent over the cap: ${overSent.map((s) => `${s.name} ${s.metrics.headSent - sentBase[bots.indexOf(s)]}`).join(', ')}` : '',
            own.length > 0 ? `frames carrying the receiver's own slot at ${own.map((b) => b.name).join(', ')} (playerId not overwritten)` : '',
            `${senders.length} senders, ${total} frames received`].filter((x) => x).join('; '));
    }

    // 4. Hide and resume.
    const hider = bots[HIDER];
    await untilRunTime(tl.hideAt);
    const hiddenFrom = env.now();
    hider.hide(true);
    check(`others see ${hider.name} paused while hidden`, await waitFor(
      () => others(hider).every((b) => b.statusOf(hider.you) === 'paused'), 3000));
    while (env.now() - hiddenFrom < tl.hideFor * 1000) await pause(50);
    hider.hide(false);
    check(`others see ${hider.name} driving again after resuming`, await waitFor(
      () => others(hider).every((b) => b.statusOf(hider.you) === 'driving'), 3000));
    const resume = hider.metrics.resumes[0];
    await waitFor(() => resume.done, RESUME_GHOST_MS + 3000);
    const hidS = (resume.hiddenMs / 1000).toFixed(1);
    check(`${hider.name} comes back from a ${hidS} s hide as a ghost for the resume tail (>= ${RESUME_MIN_GHOST_MS} ms)`,
      resume.ghostMs >= RESUME_MIN_GHOST_MS, `ghost for ${resume.ghostMs.toFixed(0)} ms after coming back`);
    check(`${hider.name} comes back from a ${hidS} s hide with its missed braking applied (< ${RESUME_MAX_SPEED} m/s)`,
      resume.speedAfterResume < RESUME_MAX_SPEED && resume.speedAtHide > 10,
      `${resume.speedAtHide.toFixed(1)} m/s when hidden, ${resume.speedAfterResume.toFixed(1)} m/s after the first frame back`);

    // 5. Silent for 20 s -> out (watched while the next steps run); it rejoins later.
    const silent = bots[SILENT];
    const sSlot = silent.you;
    await untilRunTime(tl.silentAt);
    const silentFrom = env.now();
    silent.goSilent();
    check(`others see ${silent.name} disconnected and paused`, await waitFor(
      () => others(silent).every((b) => !b.connectedOf(sSlot) && b.statusOf(sSlot) === 'paused'), 3000), seenBy(silent, sSlot));
    let outAfter = NaN;
    watchers.push(() => {
      if (Number.isNaN(outAfter) && others(silent).every((b) => b.statusOf(sSlot) === 'out')) outAfter = env.now() - silentFrom;
    });

    if (p3) {
      // 6. A driver drops for 8 s (inside the grace) and rejoins: its car comes back where it was.
      const dropper = bots[HIDER];
      const dSlot = dropper.you; // (a bot that dropped has no session, hence no slot, until it rejoins)
      await untilRunTime(tl.dropAt);
      const droppedFrom = env.now();
      dropper.goSilent();
      const before = dropper.positionBeforeDrop;
      check(`others see ${dropper.name} disconnected and paused`, await waitFor(
        () => others(dropper).every((b) => !b.connectedOf(dSlot) && b.statusOf(dSlot) === 'paused'), 3000), seenBy(dropper, dSlot));
      while (env.now() - droppedFrom < tl.dropFor * 1000) await pause(50);
      dropper.rejoin();
      const restored = await waitFor(() => dropper.metrics.restores.length > 0, 3000);
      const r = dropper.metrics.restores[0];
      let detail: string;
      if (r) {
        detail = `${m1(r.fromLastSent)} m from its last sent position (z ${m1(before?.z ?? NaN)} m), ${r.fromSpawn.toFixed(0)} m from its `
          + `spawn, ${r.afterWelcomeMs.toFixed(0)} ms after the welcome, `
          + (r.bySession ? 'by the game session' : 'restored by the bot\'s fallback, not the game session (RunHost.restoreCar path not taken)');
      } else {
        const z = dropper.sim.worldZ();
        const where = `the car is at z ${m1(z)} m, ${before ? m1(Math.abs(z - before.z)) : '?'} m from where it was`;
        detail = dropper.metrics.ownStates === 0
          ? `no car state for its own slot arrived after the welcome: the room must send each slot's last car state after a `
            + `welcome (workstream A); ${where}`
          : `the room sent its stored state (${dropper.metrics.ownStates}), but the car was not restored; ${where}`;
      }
      // The game's own session must restore it (RunHost.restoreCar); the bot's fallback only reports.
      check(`${dropper.name} gets its car back after an ${tl.dropFor} s drop (within ${RESTORE_MAX_M} m of its last sent position, `
        + 'not at its spawn, by the game session)',
      restored && r.bySession && r.fromLastSent <= RESTORE_MAX_M && r.fromSpawn >= RESTORE_MIN_FROM_SPAWN_M, detail);
      check(`others see ${dropper.name} driving again after its rejoin`, await waitFor(
        () => others(dropper).every((b) => b.statusOf(dSlot) === 'driving'), 3000), seenBy(dropper, dSlot));

      // 7. The riders' host leaves its car: out, and its riders become spectators.
      await untilRunTime(tl.leaveAt);
      const riders = bots.filter((b) => b.status === 'riding' && b.seat?.car === host.you);
      host.leaveCar();
      check(`${host.name} leaves its car and is out for the rest of the run`, await waitFor(
        () => host.status === 'out' && others(host).every((b) => b.statusOf(host.you) === 'out'), 3000),
        `status ${host.status}${host.status === 'driving' ? ` (${NEEDS_A})` : ''}`);
      check(`its riders become spectators (${riders.map((b) => b.name).join(', ') || 'none was riding'})`, riders.length > 0
        && await waitFor(() => riders.every((rd) => others(host).every((b) =>
          b.roleOf(rd.you) === 'spectator' && b.seatOf(rd.you) === null && b.statusOf(rd.you) === 'spectating')), 3000),
        statusList(riders));
      // A freed rider asks to drive: mid-run that means "drive next run", not a refusal.
      const riderB = bots[RIDER_B];
      const deniedBefore = riderB.metrics.denied.length;
      riderB.chooseRole('driver');
      await pause(1000);
      check(`${riderB.name}, freed, asks to drive: accepted for the next run (no refusal)`,
        riderB.metrics.denied.length === deniedBefore && riderB.status === 'spectating',
        `denied ${riderB.metrics.denied.slice(deniedBefore).join(',') || 'nothing'}, status ${riderB.status}`);
    }

    while (env.now() - silentFrom < tl.silentFor * 1000) await pause(50);
    check(`others see ${silent.name} out after the ${DRIVER_GRACE_MS / 1000} s grace`,
      outAfter >= DRIVER_GRACE_MS - 1000, Number.isNaN(outAfter) ? 'never' : `after ${(outAfter / 1000).toFixed(1)} s`);
    silent.rejoin();
    const back = await waitFor(() => silent.welcomed && silent.status !== null, 10_000);
    check(`${silent.name} rejoined into its slot, out until the next run`,
      back && silent.you === sSlot && silent.status === 'out', `slot ${silent.you}, status ${silent.status}`);

    // 8. Restart rule (every role counts).
    const holdout = bots[HOLDOUT];
    const all = bots.length;
    await untilRunTime(Math.max(tl.restartAt, (env.now() - run1LocalStart) / 1000 + 2));
    if (p3) {
      const secs = (env.now() - stillFrom) / 1000;
      const sent = stillBot.metrics.headSent - stillSent, got = host.metrics.headFrom[stillBot.you] - stillGot;
      const lo = Math.floor(secs / 2) - 1, hi = Math.ceil(secs / 2) + 1;
      check(`${stillBot.name}, head kept still, sends only the keepalive (one frame per 2 s: ${lo}-${hi} in ${secs.toFixed(0)} s)`,
        sent >= lo && sent <= hi && got >= lo - 1 && got <= hi, `sent ${sent}, ${host.name} received ${got}`);
    }
    for (const b of bots) if (b !== holdout) b.pressRestart(true);
    check(`every bot sees ${all - 1} of ${all} restart presses`, await waitFor(
      () => bots.every((b) => restartPresses(b.room) === all - 1), 5000), bots.map((b) => restartPresses(b.room)).join(','));
    await pause(1500);
    check('nothing restarts while one player has not pressed', bots.every((b) =>
      b.room?.run?.runId === run1.runId && (!b.inRun || b.run?.runId === run1.runId)));
    holdout.pressRestart(true);
    const restarted = await waitFor(() => bots.every((b) => b.run !== null && b.run.runId > run1.runId), 8000);
    check('the last press starts a new run for every bot', restarted, bots.map((b) => `${b.name}:${b.run?.runId}`).join(' '));
    const run2 = { ...holdout.run! };
    check('every bot is in the same new run, with a new seed', bots.every((b) =>
      b.run?.runId === run2.runId && b.run.seed === run2.seed) && run2.seed !== run1.seed, `run ${run2.runId}, seed ${run2.seed}`);
    check(`${silent.name} drives again in the new run`, silent.driving, `status ${silent.status}`);
    if (p3) {
      const want = (b: Bot) => expectedStatus(byIndex.get(b) ?? -1, 2, n);
      check('the new run starts from the standing roles (lobby choices; mid-run rides and spectating last one run)',
        bots.every((b) => b.status === want(b)),
        bots.map((b) => `${b.name}=${b.status}${b.status === want(b) ? '' : ` (want ${want(b)})`}`).join(' '));
      const freed = [bots[RIDER_B]].concat(joiner ? [joiner] : []);
      check(`riders freed mid-run when their driver left the car drive after the restart (${freed.map((b) => b.name).join(', ')})`,
        freed.every((b) => b.driving && b.metrics.statuses.includes('riding') && b.metrics.statuses.includes('spectating')),
        freed.map((b) => `${b.name}: ${b.metrics.statuses.join('>')}`).join(', '));
      const riderA = bots[RIDER_A];
      check(`${riderA.name} rides in ${host.name}'s car again (seat 1)`, riderA.status === 'riding'
        && riderA.seat?.car === host.you && riderA.seat.seat === 1, `status ${riderA.status}, seat ${JSON.stringify(riderA.seat)}`);
    }
    check('restart presses are cleared in the new run', bots.every((b) => restartPresses(b.room) === 0));
    const low = bots[Math.min(LOW_FPS_BOT, n - 1)];
    const lowFrom = env.now(), lowFrames = low.metrics.frames;

    // 9. Keep driving.
    const end = Math.max(run1LocalStart + seconds * 1000, env.now() + START_DELAY_MS + tl.minAfterRestart * 1000);
    let nextNote = env.now() + 10_000;
    while (env.now() < end) {
      await pause(Math.min(250, end - env.now()));
      if (env.now() >= nextNote) {
        nextNote += 10_000;
        env.log(`driving: ${bots.filter((b) => b.driving).map((b) => `${b.name} ${(b.sim.worldZ() / 1000).toFixed(2)} km`).join(', ')}`);
      }
    }
    check('every bot is still in the run at the end', bots.every((b) => b.inRun && b.run?.runId === run2.runId),
      bots.filter((b) => !(b.inRun && b.run?.runId === run2.runId)).map((b) => `${b.name}=${b.status}`).join(' '));
    const lowFps = (low.metrics.frames - lowFrames) / ((env.now() - lowFrom) / 1000);
    check(`${low.name} renders at about ${low.fps} fps`, Math.abs(lowFps - low.fps) < low.fps * 0.15 + 1, `${lowFps.toFixed(1)} fps`);
    const snapping = bots.filter((b) => b.metrics.clockSnaps > 0);
    check('no run-clock snaps outside a hide or a join', snapping.length === 0, snapping.map((b) =>
      `${b.name} (${b.fps} fps): ${b.metrics.clockSnaps} snaps, first ${b.metrics.snapLog.join('; ')}`).join(' | '));
    const lateStamps = bots.filter((b) => b.metrics.backdated > 0);
    check(`every car state carries the run time of its pose (none stamped over ${BACKDATED_MS / 1000} s behind the sender's run clock)`,
      lateStamps.length === 0, lateStamps.map((b) => `${b.name}: ${b.metrics.backdated} frames, up to `
        + `${(b.metrics.backdatedMs / 1000).toFixed(1)} s behind`).join(', ') + (lateStamps.length > 0
        ? '. Riders and spectators see such a car jump: the frame sent right after the run clock snaps (a resume) carries the '
          + 'pre-snap time, since Simulation.syncRunTime changes runTime but not snapshot.runTime, which fillCarState reads' : ''));

    if (p3) {
      // Exit metrics: the playback timeline of riders and spectators.
      // The riders and the spectator must have watched; anyone else who watched (a waiting joiner, a
      // driver who is out: the game shows them the spectate view) is judged too.
      const designated = [RIDER_A, RIDER_B, SPECTATOR].map((i) => bots[i]).concat(joiner ? [joiner] : []);
      const viewers = designated.concat(bots.filter((b) => !designated.includes(b) && b.metrics.viewFrames > 0));
      const why = (b: Bot) => (b.view.error ? `${b.view.error} (workstream B)`
        : b.metrics.statuses.some((s) => s === 'riding' || s === 'spectating') ? 'drew no car'
          : `never a rider or spectator (statuses ${b.metrics.statuses.join('>') || '-'}; ${NEEDS_A})`);
      const viewLine = (b: Bot) => {
        const w = b.metrics.worstView();
        return w.frames > 0 ? `${b.name} ${w.residual.toFixed(2)} m (car ${w.car}, ${w.overLimit} frames over)` : `${b.name}: ${why(b)}`;
      };
      check(`riders and spectators: no car moves more than ${VIEW_RESIDUAL_LIMIT} m beyond its own motion between frames `
        + 'on the playback timeline (waiting and out players included)', viewers.every((b) => {
        const w = b.metrics.worstView();
        return w.frames > 0 && w.residual <= VIEW_RESIDUAL_LIMIT;
      }), viewers.map(viewLine).join('; '));
      const riders = [RIDER_A, RIDER_B].map((i) => bots[i]).concat(joiner ? [joiner] : []);
      const nearLine = (b: Bot) => {
        const e = b.metrics.nearMiss;
        return e.count > 0 ? `${b.name} n ${e.count}, p50 ${m2(e.quantile(0.5))}, p95 ${m2(e.quantile(0.95))}, max ${m2(e.max)} m`
          : `${b.name}: ${why(b)}`;
      };
      check(`near miss from the back seat: each rider's view of its host car is within ${NEAR_MISS_P95_LIMIT} m (p95) of the `
        + "driver's own pose at the same run time", riders.every((b) => b.metrics.nearMiss.count >= MIN_NEAR_MISS_FRAMES
        && b.metrics.nearMiss.quantile(0.95) <= NEAR_MISS_P95_LIMIT), riders.map(nearLine).join('; '));
    }
  } catch (e) {
    // Keep the metrics table: an unexpected error is a failed check, not a lost report.
    check('scenario completed', false, e instanceof Abort ? e.message : `unexpected error: ${(e as Error)?.stack ?? String(e)}`);
  } finally {
    stopTicker();
    for (const b of bots) b.dispose();
  }

  const metrics = bots.map((b) => b.metrics);
  // Every bot must have drawn each car that drove from the start (bots that only drive in the second
  // run, or never drive, are drawn for less time).
  const cars = p3 ? [HOST, HIDER, LOW_FPS_BOT, n - 1].map((i) => bots[i]?.you ?? -1) : undefined;
  const failures = [
    ...checks.filter((c) => !c.ok).map((c) => `check failed: ${c.name}${c.detail ? ` (${c.detail})` : ''}`),
    ...findFailures(metrics, { jumpLimit, minFrames: 600, cars }),
  ];
  const hits = metrics.filter((m) => m.steps > 0).map((m) => `${m.name} ${m.trafficHits}`).join(', ');
  const report = [
    `room ${code}, ${n} bots${p3 ? ' + a mid-run joiner' : ''} (faults on odd bots: ${BOT_FAULTS.delayMs} ms delay, `
      + `+-${BOT_FAULTS.jitterMs} ms jitter, ${BOT_FAULTS.stallMs} ms stall every ${BOT_FAULTS.stallEveryMs / 1000} s), `
      + `bot ${LOW_FPS_BOT} at ${LOW_FPS} fps, ${seconds} s`,
    ...(p3 ? [`roles: bot${HOST} driver (riders' host, leaves its car at ${tl.leaveAt} s, restart holdout), bot${HIDER} driver (hides `
      + `${tl.hideFor} s at ${tl.hideAt} s, drops ${tl.dropFor} s at ${tl.dropAt} s), bot${LOW_FPS_BOT} driver, bot${RIDER_A} and `
      + `bot${RIDER_B} riders, bot${SPECTATOR} spectator, bot${n - 1} driver (silent ${tl.silentFor} s at ${tl.silentAt} s), bot${n} `
      + `joins at ${tl.joinAt} s and rides`] : []),
    `jump limit: ${jumpLimit} m of residual (frame-to-frame move minus the car's own v*dt); raw moves are reported only.`,
    `excluded: ${EXCLUDE_FRAMES} frames after a hide over ${LONG_HIDE_MS / 1000} s, for the bot that comes back and for its car `
      + `as the others draw it ("excl" column); on the playback timeline, a car whose driver is not driving, and a car's silence `
      + `over ${LONG_HIDE_MS / 1000} s plus ${EXCLUDE_FRAMES} frames.`,
    `traffic hits (own car): ${hits || 'none drove'}`,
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
