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
// 10. Phase 4, in run 2 after every check above (bot0 drives with bot3 in seat 1; bot1, bot2, bot4,
//    bot6 and bot7 drive; bot5 spectates). A crashed car is left out of everyone's jump measurements
//    from the frame its driver detects the crash (stated exclusion: a crash is a jump by design).
//    First bot2 (15 fps: the driver most exposed to physics time dropped under load) leaves its car, and
//    bot7, the seat host, holds its lane at its traffic's speed until its own crash (BotDriver.holdLane).
//    a. bot0 steers into the median barrier: its crash reaches every bot with occupants bot0, bot3 in
//       seats 0, 1; every bot computes the same launch per occupant (ejectLaunch with the event's seed,
//       which is ejectSeed(run seed, car, runMs)), identical to bot0's own (its own run time); bot0 is
//       out and bot3 spectates; bot0 asks to drive and stays out.
//    b. bot0 rides with bot7 (seat 1, free); bot3 takes seat 2: one seat left in bot7's car.
//    c. bot1 rear-ends traffic: its crash as above, and a claim for the car it hit reaches every bot;
//       the others drop that car from their schedule.
//    d. bot4 and bot6 crash into the median, then both ask for bot7's seat 3 in the same instant:
//       exactly one gets it, the other is refused (seat-taken) and stays out (it also asks to drive).
//    e. bot7 crashes last with three riders (occupants bot7, bot0, bot3 and the race winner in seats
//       0-3), which ends the run: every bot gets the same results (one row per driver: crashed or left,
//       distance from the spawn, time), and no crashed bot drove again.
//    A median attempt that only slides along the barrier turns into a ram (BotDriver, SCRAPE_TO_RAM_S).
//    Any crash a bot was not told to make is an accident: its cause (offset, impact direction, traffic
//    hit, nearest traffic and ragdoll) is in every step it spoils and in its own check.
//    Workstream checks: the simulation flags each crash and the claimed hit itself (B's snapshot.crash
//    and newHits; else the bot's own detector found them, and the check fails naming B); non-owners
//    drop a claimed car only through Simulation.applyClaim (B); the game session sends crash and claim
//    and drops others' claimed cars itself (C; else the bot stood in, and the check fails naming C).
// 11. Phase 5, with direct links (config `links`; real WebRTC from tools/rtc.ts, 1-3% of the lossy messages lost):
//    every pair of bots links up in the lobby, all of them (the joiner and the two that came back too) are linked
//    before the first crash, each crash reaches every other bot directly before the room tells of it, and with or
//    without links every bot's game plays each crash exactly once.
// Steps that need the Phase 3 server (workstream A) or timeline (workstream B) fail with a message
// saying so when those are missing; the rest still runs. `phase3: false` runs the Phase 2 script only
// (3 bots or more, everyone a driver). Bots cruise at 32-50 m/s; traffic hits are reported.
import { hashInts } from '../src/core/prng';
import { ejectSeed } from '../src/game/eject';
import type { FaultOptions } from '../src/net/contracts';
import { withFaults } from '../src/net/index';
import type { CarId } from '../src/vehicle/cars';
import {
  API_CREATE_ROOM, BUILD_ID, DRIVER_GRACE_MS, HEAD_STATE_HZ, MAX_PLAYERS, RESUME_GHOST_MOST_MS, RESUME_GHOST_MS, ROOM_CODE_PATTERN, RUN_START_Z,
  START_DELAY_MS, WS_PATH_PREFIX, isBuild, spawnSlot,
  type PlayerStatus, type RoomSnapshot, type RunOutcome,
} from '../src/net/protocol';
import { APPLY_WAIT_MS, BACKDATED_MS, Bot, EXCLUDE_FRAMES, LONG_HIDE_MS, SESSION_SEND_WAIT_MS, netDeps, type BotDeps } from './bot';
import { sameLaunches } from './crash';
import { MAX_CRUISE, type CrashKind } from './driver';
import { NEAR_MISS_P95_LIMIT, VIEW_RESIDUAL_LIMIT, findFailures, formatReport, type BotMetrics } from './metrics';

/** Where the scenario runs: real time and a real server, or virtual time and a fake room. */
export interface ScenarioEnv {
  /** The cars the bots of the modes drive, in turn (left out: the BRZ and the Swift). */
  cars?: readonly CarId[];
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
  /** P5: bot i's direct links (absent or null: the environment has none). */
  createPeer?: ((i: number) => (() => RTCPeerConnection)) | null;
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
  /** Run the Phase 4 steps (crashes, launches, claims, the last seat, results) after them. Default: phase3. */
  phase4?: boolean;
  /** P5: link the bots directly (needs env.createPeer). Default false: everything through the room. */
  links?: boolean;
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
/** Phase 4: wait this long for a median crash to go out, and for a ram (it first has to reach a car). */
// The median run: out to the shoulder, slow down, turn in (7 s typically, 16 s at most); after a rare scrape
// it rams traffic instead (up to 24 s more).
export const CRASH_WAIT_MS = 40_000;
export const RAM_WAIT_MS = 45_000; // up to 24 s to reach and hit a car, then the median if that was soft
/** Phase 5: every pair of bots is linked this long after the last one joined (the first try takes 20 s at most). */
export const LINK_WAIT_MS = 25_000;
/** A viewer's timeline runs at most 3 s behind: by then a crash has played on every bot. */
export const PLAY_WAIT_MS = 4000;
/** After a crash or claim went out, wait this long for its event at every bot. */
export const EVENT_WAIT_MS = 3000;
/** Results: distance within this of the last car state the driver sent minus its spawn z, m... */
export const RESULT_DISTANCE_M = 3;
/** ...and time within this of the driver's run clock when it crashed or left, ms. */
export const RESULT_TIME_MS = 1500;
/** Phase 4 roles in run 2 (bot indices; the leaver is the mid-run joiner, bot PHASE3_BOTS). */
export const P4_FIRST = 0, P4_RIDER = 3, P4_RAMMER = 1, P4_RACERS = [4, 6] as const;
// The seat host (whose car crashes last, with three riders) must last the longest: the mid-run joiner, a
// 60 fps driver, holding its lane carefully. The 15 fps driver (LOW_FPS_BOT), the one most exposed to
// physics time dropped under load (it owes 4 of the 5 steps a frame allows), gives up its car first.
/** After a 5 s hide the car must come back slower than this (it would have braked to a stop)... */
export const RESUME_MAX_SPEED = 2;
/** What a paused car brakes with at least, on a wet road, m/s2 (MISSED_PAUSE_DECEL 8 times the grip in a storm). */
const RESUME_WET_BRAKING = 5.2;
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
export function createRealEnv(baseUrl: string, write: (line: string) => void, createPeer: ScenarioEnv['createPeer'] = null): ScenarioEnv {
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
    createPeer,
    log: (line) => write(`[${((performance.now() - start) / 1000).toFixed(1).padStart(6)} s] ${line}`),
  };
}

const restartPresses = (room: RoomSnapshot | null) => room?.players.filter((p) => p.restart).length ?? -1;
const m1 = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '?');
const m2 = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '?');

class Abort extends Error {}

/** What the Phase 4 steps need from the running scenario. */
interface P4Context {
  env: ScenarioEnv;
  bots: Bot[];
  joiner: Bot | null;
  runId: number;
  check: (name: string, ok: boolean, detail?: string) => boolean;
  waitFor: (cond: () => boolean, timeoutMs: number) => Promise<boolean>;
  pause: (ms: number) => Promise<void>;
  /** Lines for the report that are not checks (who sent crash and claim). */
  notes: string[];
  links: boolean;
}

/** Pairs of bots without a direct link, as "bot1-bot4 relayed". */
function unlinked(bots: readonly Bot[]): string[] {
  const out: string[] = [];
  for (const a of bots) for (const b of bots) if (a !== b && a.linkTo(b.you)?.path !== 'direct') out.push(`${a.name}-${b.name} ${a.linkTo(b.you)?.path ?? 'none'}`);
  return out;
}

const NEEDS_A4 = "workstream A's crash and claim handling not in this server?";
const doer = (d: 'game' | 'bot' | null, what: string) =>
  (d === 'game' ? `${what} sent by the game session` : d === 'bot' ? `${what} sent by the bot (the session had not sent it)` : `${what} not sent`);

/** Step 10 (see the header): crashes, launches, claims, the last free seat, results. */
async function phase4Steps(x: P4Context): Promise<void> {
  const { env, bots, joiner, runId, check, waitFor, pause, notes, links } = x;
  const first = bots[P4_FIRST], rider = bots[P4_RIDER], rammer = bots[P4_RAMMER];
  const lowFps = bots[LOW_FPS_BOT];
  const seatHost = joiner ?? lowFps;
  const leaver = joiner ? lowFps : null;
  const racers = P4_RACERS.map((i) => bots[i]);
  const names = (list: readonly Bot[]) => list.map((b) => b.name).join(', ');
  /** A check that needs the room's Phase 4 rules: when it fails and the room refused crash or claim, it says so. */
  const checkA = (name: string, ok: boolean, detail = '') => {
    const refused = bots.filter((b) => b.metrics.errors.some((e) => e.startsWith('BAD_MESSAGE')));
    const hint = `the room answered BAD_MESSAGE to ${names(refused)}'s crash or claim (${NEEDS_A4})`;
    return check(name, ok, ok || refused.length === 0 ? detail : detail ? `${detail}; ${hint}` : hint);
  };

  /** '' or what an accidental crash of `b` in this run was (a crash it was not told to make). */
  const accident = (b: Bot) => {
    const c = b.ownCrash(runId);
    return c?.accidental ? `${b.name} crashed by accident at run time ${(c.runMs / 1000).toFixed(2)} s (${c.cause})` : '';
  };
  /** The seat host's accident, if any, for the details of every step that needs its car. */
  const hostGone = () => {
    const a = accident(seatHost);
    return a ? `; ${seatHost.name}, the seat host, ${a.slice(seatHost.name.length + 1)}` : '';
  };

  /** Tell each bot to crash; wait until each crash went out and its event reached every bot (or EVENT_WAIT_MS passed). */
  const crashAll = async (list: { bot: Bot; kind: CrashKind }[], waitMs: number) => {
    const sentAt = new Map<Bot, number>();
    for (const { bot, kind } of list) if (!bot.ownCrash(runId)) bot.crashInto(kind);
    await waitFor(() => list.every(({ bot }) => {
      const c = bot.ownCrash(runId);
      if (!c || c.sentBy === null) return false;
      if (!sentAt.has(bot)) sentAt.set(bot, env.now());
      return bots.every((o) => o.crashEventFor(bot.you, runId)) || env.now() - sentAt.get(bot)! > EVENT_WAIT_MS;
    }), waitMs);
  };

  /** The checks of one crash: it went out, every bot got the same event, and the same launches as the crasher's own. */
  const checkCrash = (b: Bot, how: string, occupants: readonly Bot[], seats: readonly number[]) => {
    const c = b.ownCrash(runId);
    const s = b.sim.snapshot;
    const scraped = b.driver.scrapes > 0 ? `, after sliding along the median ${b.driver.scrapes} time(s) it rammed traffic` : '';
    check(`${b.name} crashes on purpose (${how})`, !!c && c.sentBy !== null && !c.accidental, c?.accidental ? accident(b) : c
      ? `${Number.isFinite(c.dv) ? `Δv ${c.dv.toFixed(1)} m/s` : 'Δv not measured'} at run time ${(c.runMs / 1000).toFixed(2)} s, detected by `
        + `${c.detectedBy === 'sim' ? 'snapshot.crash' : "the bot's own detector"}, ${doer(c.sentBy, 'crash')}${scraped}`
      : `no crash: status ${b.status}, ${s.speed.toFixed(1)} m/s at z ${b.sim.worldZ().toFixed(0)} m${scraped}`);
    const want = occupants.map((o) => o.you);
    const evs = bots.map((o) => o.crashEventFor(b.you, runId));
    const missing = bots.filter((_, i) => !evs[i]);
    const key = (e: NonNullable<(typeof evs)[number]>) => JSON.stringify([e.car, e.at, e.runMs, e.seed, e.occupants, e.seats, e.state]);
    const got = evs.filter((e): e is NonNullable<typeof e> => e !== null);
    const same = got.length > 0 && got.every((e) => key(e) === key(got[0]));
    const e0 = got[0];
    const occOk = !!e0 && JSON.stringify(e0.occupants) === JSON.stringify(want) && JSON.stringify(e0.seats) === JSON.stringify(seats);
    checkA(`every bot gets ${b.name}'s crash event (occupants ${names(occupants)} in seats ${seats.join(', ')})`,
      missing.length === 0 && same && occOk,
      got.length === 0 ? `no crash event at any bot${c?.sentBy ? ` within ${EVENT_WAIT_MS / 1000} s of the crash` : ''}`
        : [missing.length > 0 ? `missing at ${names(missing)}` : '', same ? '' : 'the events differ between bots',
          occOk ? `run time ${(e0.runMs / 1000).toFixed(2)} s, seed ${e0.seed}`
            : `occupants ${e0.occupants.join(',')} in seats ${e0.seats.join(',')}, want ${want.join(',')} in ${seats.join(',')}`,
        ].filter((t) => t).join('; '));
    const bad: string[] = [];
    for (let i = 0; i < bots.length; i++) {
      const e = evs[i];
      if (!e) continue;
      if (e.seed !== ejectSeed(e.runSeed, e.car, e.runMs)) bad.push(`${bots[i].name}: seed ${e.seed} is not ejectSeed(run seed, car, runMs)`);
      if (e.launches.length !== e.occupants.length) bad.push(`${bots[i].name}: ${e.launches.length} launches for ${e.occupants.length} occupants`);
      if (c && !sameLaunches(e.launches, c.launches)) bad.push(`${bots[i].name} differs from ${b.name}'s own`);
    }
    if (c && e0 && (c.seed !== e0.seed || JSON.stringify(c.seats) !== JSON.stringify(e0.seats))) {
      bad.unshift(`${b.name}'s own seed ${c.seed} (seats ${c.seats.join(',')}) vs the event's ${e0.seed} (seats ${e0.seats.join(',')})`);
    }
    const l0 = c?.launches[0];
    checkA(`every bot computes the same launch for each of ${b.name}'s occupants (ejectLaunch with the event's seed, which is `
      + `ejectSeed(run seed, car, runMs)), identical to ${b.name}'s own`, !!c && missing.length === 0 && got.length > 0 && bad.length === 0,
    bad.length > 0 ? bad.slice(0, 4).join('; ') : got.length === 0 ? 'no crash event to compute from'
      : `${got.length} bots x ${e0.launches.length} launches${l0 ? `; the driver's: ${Math.hypot(l0.vx, l0.vy, l0.vz).toFixed(1)} m/s` : ''}`);
  };

  /** P5: the crash played once on every other bot; with links it came directly, before the room told of it. */
  const checkPlayed = async (b: Bot) => {
    const others = bots.filter((o) => o !== b);
    const plays = (o: Bot) => o.metrics.plays.filter((p) => p.runId === runId && p.car === b.you).length;
    await waitFor(() => others.every((o) => plays(o) > 0), PLAY_WAIT_MS);
    check(`${b.name}'s crash plays exactly once on every other bot`, others.every((o) => plays(o) === 1), others.map((o) => `${o.name}: ${plays(o)}`).join(', '));
    if (!links) return;
    const lead = others.map((o) => (o.crashEventFor(b.you, runId)?.localAt ?? Number.NaN) - (o.metrics.directCrashes.find((d) => d.runId === runId && d.car === b.you)?.localAt ?? Number.NaN));
    check(`${b.name}'s crash comes directly to every other bot, before the room tells of it`, lead.every((ms) => ms > 0), others.map((o, i) => `${o.name}: ${lead[i].toFixed(0)} ms earlier`).join(', '));
  };

  const seatedIn = (b: Bot, host: Bot, seat: number) => () => bots.every((o) => {
    const s = o.seatOf(b.you);
    return o.roleOf(b.you) === 'passenger' && s?.car === host.you && s.seat === seat && o.statusOf(b.you) === 'riding';
  });
  const statusLine = (list: readonly Bot[]) => list.map((b) => `${b.name}=${b.status}`).join(' ');

  // The seat host drives carefully from here to its own crash; the 15 fps driver leaves its car at once.
  seatHost.driver.holdLane();
  if (leaver) {
    leaver.leaveCar();
    check(`${leaver.name} gives up its car first (leaveCar; the 15 fps driver, most exposed to dropped physics time)`,
      await waitFor(() => bots.every((o) => o.statusOf(leaver.you) === 'out'), 3000), `${statusLine([leaver])}${accident(leaver) ? `; ${accident(leaver)}` : ''}`);
  }

  if (links) check('every pair is linked directly again before the crashes (a joiner, and two that came back)', await waitFor(() => unlinked(bots).length === 0, LINK_WAIT_MS), unlinked(bots).slice(0, 6).join(', '));

  // a. The first crash, with a rider.
  await crashAll([{ bot: first, kind: 'median' }], CRASH_WAIT_MS);
  checkCrash(first, 'into the median barrier', [first, rider], [0, 1]);
  await checkPlayed(first);
  checkA(`${first.name} is out after its crash, and ${rider.name}, its rider, becomes a spectator`, await waitFor(() => bots.every((o) =>
    o.statusOf(first.you) === 'out' && o.roleOf(rider.you) === 'spectator' && o.seatOf(rider.you) === null
      && o.statusOf(rider.you) === 'spectating'), 3000), statusLine([first, rider]));
  const deniedFirst = first.metrics.denied.length;
  first.chooseRole('driver');
  await pause(1000);
  checkA(`${first.name}, crashed, asks to drive: still out for the rest of the run (no car)`,
    first.status === 'out' && !first.driving, `status ${first.status}, denied ${first.metrics.denied.slice(deniedFirst).join(',') || 'nothing'}`);

  // b. Seats in the seat host's car.
  first.chooseRole('passenger', { car: seatHost.you, seat: 1 });
  checkA(`${first.name}, crashed, rides with ${seatHost.name}, a driver with a free seat (seat 1)`,
    await waitFor(seatedIn(first, seatHost, 1), 3000), `${statusLine([first])}, seat ${JSON.stringify(first.seat)}${hostGone()}`);
  rider.chooseRole('passenger', { car: seatHost.you, seat: 2 });
  checkA(`${rider.name} takes seat 2 in ${seatHost.name}'s car (one seat left)`, await waitFor(seatedIn(rider, seatHost, 2), 3000),
    `${statusLine([rider])}, seat ${JSON.stringify(rider.seat)}${hostGone()}`);

  // c. A ram: a crash and a claim.
  await crashAll([{ bot: rammer, kind: 'traffic' }], RAM_WAIT_MS);
  checkCrash(rammer, 'rear-ending traffic', [rammer], [0]);
  await checkPlayed(rammer);
  const hits = rammer.metrics.ownHits.filter((h) => h.runId === runId);
  const target = rammer.driver.ramTarget;
  const hit = hits.find((h) => h.id === target && h.sentBy !== null) ?? hits.find((h) => h.sentBy !== null) ?? hits[0] ?? null;
  if (!hit) {
    check('a claim reaches every bot', false, `${rammer.name} hit no traffic car`);
  } else {
    await waitFor(() => bots.every((o) => o.claimEventFor(hit.id, runId)), EVENT_WAIT_MS);
    const evs = bots.map((o) => o.claimEventFor(hit.id, runId));
    const key = (e: NonNullable<(typeof evs)[number]>) => JSON.stringify([e.id, e.by, e.at, e.runMs, e.state]);
    const got = evs.filter((e): e is NonNullable<typeof e> => e !== null);
    const missing = bots.filter((_, i) => !evs[i]);
    checkA(`a claim reaches every bot: traffic car ${hit.id}, hit by ${rammer.name}`, missing.length === 0
      && got.every((e) => e.by === rammer.you && key(e) === key(got[0])),
    got.length === 0 ? `no claim event at any bot (${doer(hit.sentBy, 'claim')}${hit.sentBy ? '' : ': hit after its crash went out'})`
      : [missing.length > 0 ? `missing at ${names(missing)}` : '', got.some((e) => e.by !== rammer.you) ? `claimed by ${got[0].by}` : '',
        got.some((e) => key(e) !== key(got[0])) ? 'the events differ between bots' : '', doer(hit.sentBy, 'claim')].filter((t) => t).join('; '));
    const others = bots.filter((o) => o !== rammer);
    const dropped = (o: Bot) => Number.isFinite(o.claimEventFor(hit.id, runId)?.droppedAt ?? Number.NaN);
    await waitFor(() => others.every(dropped), APPLY_WAIT_MS + 1500);
    const hasApply = typeof (rammer.sim as unknown as { applyClaim?: unknown }).applyClaim === 'function';
    const noEvent = others.filter((o) => !o.claimEventFor(hit.id, runId));
    const kept = others.filter((o) => !noEvent.includes(o) && !dropped(o));
    const byBot = others.filter((o) => o.claimEventFor(hit.id, runId)?.droppedBy === 'bot');
    const dropDetail = [noEvent.length > 0 ? `no claim event at ${names(noEvent)}` : '',
      kept.length > 0 ? `still scheduled at ${names(kept)}${hasApply ? '' : ' (Simulation has no applyClaim: workstream B)'}` : '',
      noEvent.length + kept.length === 0 ? `${others.length} bots, ${byBot.length > 0
        ? `by the bot's own applyClaim call at ${names(byBot)} (the session had not dropped it)` : 'by the game'}` : ''];
    (noEvent.length > 0 ? checkA : check)(`non-owners drop traffic car ${hit.id} from their schedule (Simulation.applyClaim)`,
      noEvent.length === 0 && kept.length === 0, dropDetail.filter((t) => t).join('; '));
    notes.push(`claim of traffic car ${hit.id}: detected by ${hit.detectedBy === 'sim' ? 'snapshot.newHits' : 'the bot (removedIds)'}, `
      + `${doer(hit.sentBy, 'claim')}`);
  }

  // d. Two more crashes, then the race for the last seat.
  await crashAll(racers.map((bot) => ({ bot, kind: 'median' as const })), CRASH_WAIT_MS);
  for (const r of racers) checkCrash(r, 'into the median barrier', [r], [0]);
  for (const r of racers) await checkPlayed(r);
  const deniedBefore = racers.map((r) => r.metrics.denied.length);
  for (const r of racers) r.chooseRole('passenger', { car: seatHost.you, seat: 3 });
  const seated = () => racers.filter((r) => seatedIn(r, seatHost, 3)());
  const refused = () => racers.filter((r, i) => r.metrics.denied.length > deniedBefore[i]);
  await waitFor(() => seated().length === 1 && refused().length === 1, 3000);
  const winner = seated()[0] ?? null, loser = refused()[0] ?? null;
  checkA(`two crashed bots ask for the last free seat (${seatHost.name}'s seat 3) at once: exactly one gets it, the other is refused`,
    seated().length === 1 && refused().length === 1 && winner !== loser && loser.metrics.denied.at(-1) === 'seat-taken'
      && loser.status === 'out', `seated: ${names(seated()) || 'none'}; refused: ${refused().map((r) => `${r.name} (${r.metrics.denied.at(-1)})`).join(', ')
      || 'none'}; ${statusLine(racers)}${hostGone()}`);
  loser?.chooseRole('driver');

  // e. The seat host crashes last, with three riders, which ends the run.
  const riders = [first, rider].concat(winner ? [winner] : []);
  await crashAll([{ bot: seatHost, kind: 'median' }], CRASH_WAIT_MS);
  checkCrash(seatHost, 'into the median barrier, with three riders', [seatHost, ...riders], [0, 1, 2, 3].slice(0, riders.length + 1));
  await checkPlayed(seatHost);
  await waitFor(() => bots.every((o) => o.metrics.results !== null && o.room?.phase === 'lobby'), 5000);
  const keys = bots.map((o) => JSON.stringify(o.metrics.results?.rows ?? null));
  const rows = bots[0].metrics.results?.rows ?? [];
  checkA('the last crash ends the run: every bot gets the same results, back in the lobby', bots.every((o) => o.metrics.results !== null
    && o.room?.phase === 'lobby') && keys.every((k) => k === keys[0]), bots.every((o) => o.metrics.results === null)
    ? `no results at any bot (phases ${bots.map((o) => o.room?.phase ?? '?').join(',')})`
    : bots.map((o) => `${o.name}: ${o.metrics.results ? `${o.metrics.results.rows.length} rows` : 'none'}, ${o.room?.phase}`).join('; '));

  // Each row against what the driver itself knows: how it went out, its last sent position, its run clock then.
  const drivers = [first, rammer, seatHost, ...racers].concat(leaver ? [leaver] : []).sort((a, b) => a.you - b.you);
  const rowBad: string[] = [];
  for (const d of drivers) {
    const row = rows.find((r) => r.id === d.you);
    const c = d.ownCrash(runId);
    const left = d.metrics.leaves.find((l) => l.runId === runId);
    const outcome: RunOutcome = c ? 'crashed' : left ? 'left' : 'lost';
    const lastZ = c ? c.lastZ : left ? left.lastZ : Number.NaN;
    const outMs = c ? c.sentRunMs : left ? left.runMs : Number.NaN;
    const distance = Math.max(0, lastZ - (RUN_START_Z + spawnSlot(d.you).zOffset));
    if (!row) {
      rowBad.push(`${d.name}: no row`);
    } else if (row.outcome !== outcome || !(Math.abs(row.distance - distance) <= RESULT_DISTANCE_M)
      || !(Math.abs(row.timeMs - outMs) <= RESULT_TIME_MS) || row.nickname !== d.name) {
      rowBad.push(`${d.name}: ${row.outcome} ${row.distance.toFixed(1)} m ${row.timeMs} ms (want ${outcome} ${distance.toFixed(1)} m `
        + `${outMs.toFixed(0)} ms)`);
    }
  }
  const extra = rows.filter((r) => !drivers.some((d) => d.you === r.id));
  checkA(`results: one row per driver of the run with its outcome, distance (within ${RESULT_DISTANCE_M} m) and time `
    + `(within ${RESULT_TIME_MS / 1000} s)`, rows.length > 0 && rowBad.length === 0 && extra.length === 0,
  rows.length === 0 ? 'no results' : [...rowBad, ...extra.map((r) => `row for ${r.id}, who did not drive`)].join('; ')
    || rows.map((r) => `${r.nickname} ${r.outcome} ${r.distance.toFixed(0)} m ${(r.timeMs / 1000).toFixed(1)} s`).join(', '));

  // Crashed bots never drove again that run, and the room relayed none of their frames after the crash.
  const crashed = [first, rammer, ...racers, seatHost];
  // (A bot sees that it is out on its next frame: the last to hear of the run's end may not have had one yet.)
  await waitFor(() => crashed.every((b) => b.ownCrash(runId)?.outSeen === true), 2000);
  const droveBad: string[] = [];
  for (const b of crashed) {
    const c = b.ownCrash(runId);
    if (!c || c.sentBy === null) droveBad.push(`${b.name} did not crash`);
    else if (!c.outSeen || c.droveAgain > 0 || c.sentAfterOut > 0) {
      droveBad.push(`${b.name}: ${c.outSeen ? '' : 'never out, '}${c.droveAgain} frames driving again, ${c.sentAfterOut} car states sent after out`);
    }
    const relayed = bots.filter((o) => o.metrics.carsAfterCrash[b.you] > 0);
    if (relayed.length > 0) droveBad.push(`${b.name}'s car states after its crash reached ${names(relayed)}`);
  }
  checkA(`a crashed bot never drives again that run (${names(crashed)}; ${loser ? `${loser.name} and ` : ''}${first.name} asked to)`,
    droveBad.length === 0, droveBad.join('; '));

  // No crash that nobody asked for (traffic into a driver, a hitch, a scrape...): any one explains failures above.
  const accidents = bots.flatMap((b) => b.metrics.ownCrashes.filter((c) => c.accidental)
    .map((c) => `${b.name} in run ${c.runId} at ${(c.runMs / 1000).toFixed(2)} s: ${c.cause}`));
  check('no driver crashed by accident (every crash in the scenario was a scripted one)', accidents.length === 0, accidents.join('; '));

  // Workstream B: the simulation's own detector and hit report (else the bot's own did the work).
  const own = crashed.map((b) => b.ownCrash(runId)).filter((c): c is NonNullable<typeof c> => c !== null);
  const hasB = 'crash' in first.sim.snapshot;
  const viaBot = crashed.filter((b) => b.ownCrash(runId)?.detectedBy === 'bot');
  const hitViaSim = hit?.detectedBy === 'sim';
  check('the simulation flags each deliberate crash and the claimed hit itself (snapshot.crash, snapshot.newHits)',
    own.length === crashed.length && viaBot.length === 0 && hitViaSim,
    !hasB ? "Simulation has no snapshot.crash or newHits (workstream B): the bot's own detector found them"
      : [viaBot.length > 0 ? `snapshot.crash stayed null for ${names(viaBot)} (the bot's own detector found them)` : '',
        hit && !hitViaSim ? `the hit on car ${hit.id} was not in snapshot.newHits` : ''].filter((t) => t).join('; ') || 'yes');
  // Workstream C: the game's own session sends crash and claim, and drops others' claimed cars (else the bot stood in).
  const crashByBot = crashed.filter((b) => b.ownCrash(runId)?.sentBy === 'bot');
  const dropByBot = hit ? bots.filter((o) => o.claimEventFor(hit.id, runId)?.droppedBy === 'bot') : [];
  const cBad = [crashByBot.length > 0 ? `crash sent by the bot for ${names(crashByBot)}` : '',
    hit?.sentBy === 'bot' ? `claim of car ${hit.id} sent by the bot` : '',
    dropByBot.length > 0 ? `car ${hit?.id} dropped by the bot's own applyClaim call at ${names(dropByBot)}` : ''].filter((t) => t);
  check('the game session sends crash and claim itself and drops cars others claimed (MultiplayerSession)',
    own.length === crashed.length && !!hit && hit.sentBy === 'game' && cBad.length === 0,
    cBad.length > 0 ? `${cBad.join('; ')}: the session had not within ${SESSION_SEND_WAIT_MS} ms (workstream C)`
      : own.length < crashed.length || !hit ? 'not every crash, or no claim, to judge by' : 'yes');
  notes.push(...crashed.map((b) => {
    const c = b.ownCrash(runId);
    return `${b.name}: ${c ? `${doer(c.sentBy, 'crash')}, detected by ${c.detectedBy === 'sim' ? 'snapshot.crash' : "the bot's own detector"}` : 'no crash'}`;
  }));
}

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
  const p4 = p3 && (cfg.phase4 ?? true);
  const notes: string[] = [];
  const links = cfg.links ?? false;
  if (links && !env.createPeer) throw new Error('links: this environment cannot make direct links');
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
      car: i % 2 ? 'swift' : undefined, // (two sizes in one room)
      cruise: MAX_CRUISE - (i % 4) * 6,
      fps: fpsOf(i),
      build: cfg.build,
      localNow: () => env.now(),
      deps: env.deps,
      WebSocketImpl: faulty(i) ? env.faultSocket({ ...BOT_FAULTS, seed: 1000 + i }) : undefined,
      faults: faulty(i),
      createPeer: links ? env.createPeer!(i) : null,
      jumpLimit,
      truth: (slot) => bots.find((b) => b.you === slot && !b.silent)?.history ?? null,
      head: i === STILL_HEAD_BOT ? 'still' : 'look',
      // A crash is a jump by design: from the frame the crashing bot detects it, nobody measures that car this run.
      onCrash: (crashed) => { for (const o of bots) o.excludeCar(crashed.you); },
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

    if (links) {
      const from = env.now();
      const ok = await waitFor(() => unlinked(bots).length === 0, LINK_WAIT_MS);
      check(`every pair of bots is linked directly (${(n * (n - 1)) / 2} pairs)`, ok, ok ? `${((env.now() - from) / 1000).toFixed(1)} s after the last lobby step`
        : unlinked(bots).slice(0, 6).join(', '));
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
    await waitFor(() => resume.done, RESUME_GHOST_MOST_MS + 1000); // (as long as somebody faster is close behind)
    const hidS = (resume.hiddenMs / 1000).toFixed(1);
    check(`${hider.name} comes back from a ${hidS} s hide as a ghost for the resume tail (>= ${RESUME_MIN_GHOST_MS} ms)`,
      resume.ghostMs >= RESUME_MIN_GHOST_MS, `ghost for ${resume.ghostMs.toFixed(0)} ms after coming back`);
    // (In rain it brakes with about two thirds: after 5 s from full speed it may still roll.)
    const rolls = Math.max(RESUME_MAX_SPEED, resume.speedAtHide - (RESUME_WET_BRAKING * resume.hiddenMs) / 1000);
    check(`${hider.name} comes back from a ${hidS} s hide with its missed braking applied (< ${rolls.toFixed(1)} m/s)`,
      resume.speedAfterResume < rolls && resume.speedAtHide > 10,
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

    // 10. Phase 4 (after every check above, so crashes feed none of them).
    if (p4) await phase4Steps({ env, bots, joiner, runId: run2.runId, check, waitFor, pause, notes, links });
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
      + `over ${LONG_HIDE_MS / 1000} s plus ${EXCLUDE_FRAMES} frames. A crashed car, on both timelines, from the frame its `
      + 'driver detects the crash until the end of the run.',
    `traffic hits (own car): ${hits || 'none drove'}`,
    ...(notes.length > 0 ? [`Phase 4 (not gated): ${notes.join('; ')}`] : []),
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
