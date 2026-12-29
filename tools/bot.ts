// A headless KinDrive player that runs the game's own multiplayer code: a MultiplayerSession
// (src/game/multiplayer.ts: run start, countdown freeze, pause, 20 Hz car state, remote car
// sampling), driven by the same frame loop as Game.frame: FramePacer -> session.beforeSteps ->
// FixedStepper(PHYSICS_DT, MAX_STEPS_PER_FRAME) steps -> session.afterSteps(render time) once per
// frame, and the same RunHost (a resume passes the paused time on). Only the controls differ:
// BotDriver steers instead of a keyboard.
//
// Browser-like on purpose, so the bots fail wherever players would see a problem:
// - fps: a bot can render at 15 fps (the stepper then owes 4 steps a frame);
// - hidden tab: no frames at all (nothing stepped, nothing sent) until it is shown again, then the
//   next frame does whatever the game does;
// - the run clock is synced once per frame by the session; every snap (Simulation.clockSnaps) is
//   counted, and a snap outside a resume or a join is a failure;
// - remote cars are measured exactly as drawn (session.remotes at the render time). Physics time the
//   bot's own stepper drops (a frame later than MAX_STEPS_PER_FRAME steps: a hitch of the host) is a
//   hitch of the whole view, reported as droppedMs, and left out of the wall clock the meter compares
//   with, so it is not counted as a jump of the cars drawn; a snap of the run clock still is.
// Stated exclusion from the jump metric, for EXCLUDE_FRAMES frames: (a) after a bot comes back from
// a hide longer than LONG_HIDE_MS, it does not measure the cars it draws (its own clock has just
// jumped by the hidden time); (b) when a car's first sample arrives after more than LONG_HIDE_MS of
// silence (a hidden or dropped player coming back), the others do not measure that car (it was drawn
// faded all that time, and the tracker snaps it on purpose after 2 s of silence).
//
// Phase 3 roles. The bot does what the room says it is (its status), whatever it asked for:
// - Head direction: every frame the bot writes where it looks (HeadMotion, tools/head.ts: glances to
//   the mirrors every few seconds and a slow drift; or a still head) into session.ownHead, as the game
//   does from its camera; the session decides what to send (drivers and riders: a change of one step,
//   at most HEAD_STATE_HZ, plus a keepalive every 2 s).
// - driving: as above. It also records its own pose every frame (PoseHistory), the ground truth for
//   the riders' "near miss" metric.
// - riding / spectating (and waiting / out, which the game shows the spectate view): no own physics.
//   A PlaybackView (tools/viewer.ts) runs the playback clock and one interpolated tracker per car, as
//   the game does, and every car is measured on the playback
//   timeline (residual, limit VIEW_RESIDUAL_LIMIT); a rider also compares its host car with the host
//   driver's recorded pose at the same run time. (This measures the bot's own view built on the game's
//   clock and tracker, not the session's rider rendering.)
//   Stated exclusion on the playback timeline: a car is not measured while its driver is not
//   'driving' (paused, out), nor between its last sample before a silence over LONG_HIDE_MS and its
//   first sample after it, nor EXCLUDE_FRAMES frames after that.
// - Rejoining mid-run as a driver: the room sends back the last car state of the bot's own slot after
//   the welcome, and the game's session restores the car there through RunHost.restoreCar. A fallback
//   in the bot does the same if the session did not (reported as such: the scenario fails it).
//
//
// Phase 4. The bot runs the game's own crash side as game.ts does (workstream C's CrashDirector over B's
// simulation: afterStep after each own physics step, frame once a frame on the session's timeline; the
// game's feedback, its ragdoll camera's present-time view and the viewers' ragdoll hosting are left out:
// nothing is drawn), and its viewer frames follow session.viewing, which includes the epilogue (the run
// that ended stays on screen for RESULTS_DELAY_MS). Around that, it records what happened and stands in
// where the game did not act, saying so (OwnCrash.detectedBy / sentBy, OwnHit, ClaimEventRecord):
// - A deliberate crash (crashInto: the median barrier, or rear-ending traffic; BotDriver) is detected by
//   Simulation.snapshot.crash (workstream B) when the simulation has it, else by the bot's own Δv
//   detector (tools/crash.ts), armed only during a deliberate crash. The car is then a wreck (brakes).
// - `crash` and `claim` go out through the game session (workstream C) if it sends them; if it has not
//   within SESSION_SEND_WAIT_MS, the bot sends them itself: claims first (the room ignores a claim from
//   a driver who is already out), never a claim after its own crash went out.
// - Traffic hits come from snapshot.newHits (B) or, without it, from new ids in snapshot.removedIds that
//   no one else claimed.
// - Every crash event: the launch of every occupant (ejectLaunch with the event's seed), kept for the
//   scenario to compare across bots and with the crashing bot's own (its seed from its own run time).
// - Someone else's claim: the bot waits APPLY_WAIT_MS for the session to drop that id from the
//   schedule, then calls Simulation.applyClaim itself if the simulation has it (B), and records when the
//   id left the schedule (traffic.isDetached).
// - Results: the latest non-null `results` of a room snapshot.
// - Stated exclusion: excludeCar(slot) leaves a car out of both jump measurements for the rest of the
//   run. The scenario calls it on every bot from opts.onCrash, in the frame the crashing bot detects its
//   own crash: before any other bot can draw the impact, which is a jump by design (and so is a wreck
//   that a room without Phase 4 keeps as driving, where traffic runs into it).
//
// Phase 5. The connection is the game's own (createMeshConnection): with BotOptions.createPeer the bots link to one
// another directly (tools/rtc.ts: real WebRTC in Node, with losses), without it everything goes through the room.
// Recorded: crashes told directly, and every time the game's crash code plays another car's crash.
//
// The bot owns no timers: whoever runs it calls advance(localNowMs) often.
import type { CarId, Tune } from '../src/vehicle/cars';
import type { SkyChoice } from '../src/world/conditions';
import { FixedStepper } from '../src/core/fixedStep';
import { FramePacer } from '../src/core/framePacer';
import { acceptSample, poseRunMs } from '../src/game/carState';
import { CrashDirector, type CrashFeedback, type DirectorContext } from '../src/game/crashDirector';
import { SimulationCrashApi } from '../src/game/crashPorts';
import { MultiplayerSession, type RunHost } from '../src/game/multiplayer';
import type { Tap } from '../src/game/copilot';
import type { Pedals } from '../src/game/pedals';
import { CRUISE, trafficOf, type RaceChoice } from '../src/game/race';
import type { TrafficLevel } from '../src/traffic/conveyor';
import { APART, placeBack, placeWith, type Other } from '../src/traffic/roomiest';
import { RaceRun } from '../src/game/raceRun';
import { laneAt } from '../src/game/spikes';
import { MAX_STEPS_PER_FRAME, START_Z, Simulation, type SimInput } from '../src/game/simulation';
import type { SimSnapshot } from '../src/game/snapshot';
import type {
  CarStateRecord, ConnectionState, HeadStateRecord, InterpolatedCarTracker, LinkInfo, PlaybackClock, RemoteCarTracker, RoomConnection,
  RoomConnectionEvents, RoomConnectionOptions, SessionClock,
} from '../src/net/contracts';
import {
  createInterpolatedCarTracker, createMeshConnection, createPlaybackClock, createRemoteCarTracker, newCarStateRecord,
} from '../src/net/index';
import {
  BUILD_ID, CRASH_DETECT_GRACE_MS, MAX_PLAYERS, PASSENGER_SEATS, ROAD_SEED, pickBodyState, pickCrashReport, spawnSlot,
  type BodyState, type ClientMessage, type ComeBack, type CrashReport, type PlayerRole, type PlayerStatus, type RoomSnapshot, type RunInfo,
  type SeatRef, type ServerMessage,
} from '../src/net/protocol';
import type { BumpMessage } from '../src/net/bumpMessage';
import { PHYSICS_DT } from '../src/physics/physics';
import { ghostWreckPose } from '../src/render/ghostWreck';
import { findPlayer, hasCar } from '../src/ui/lobbyState';
import { ROAD } from '../src/world/road';
import {
  CRASH_DV, CrashDetector, clampBodyState, launchesFor, newCrashReport, occupantsOf, ownLaunches, type StepState,
} from './crash';
import { BlindTeam } from './copilottrial';
import { BOT_CAR, BotDriver, steerToward, type CrashKind } from './driver';
import { HeadMotion } from './head';
import {
  BotMetrics, PoseHistory, type ClaimEventRecord, type CrashEventRecord, type Doer, type OwnCrash, type ResumeStats,
} from './metrics';
import { PlaybackView } from './viewer';

/** Frames after coming back from a hidden tab in which a snap is the intended resume. */
const RESUME_FRAMES = 3;
/** Hides longer than this get the stated jump-metric exclusion for EXCLUDE_FRAMES frames. */
export const LONG_HIDE_MS = 2000;
export const EXCLUDE_FRAMES = 3;
/** A car state stamped further than this behind the sender's run clock is counted (BotMetrics.backdated). */
export const BACKDATED_MS = 1000;
/** Phase 4: the bot sends `crash` / `claim` itself when the game session has not within this long. */
export const SESSION_SEND_WAIT_MS = 400;
/** With Simulation.snapshot.crash present, the bot waits this long for it after its own detector fired. */
export const SIM_CRASH_WAIT_MS = 500;
/**
 * On someone else's claim, the bot calls Simulation.applyClaim itself when the id is still scheduled this
 * long after. The game applies it when its timeline reaches the claim: at once for a driver, up to the
 * playback delay (PlaybackClock, at most 1000 ms) later for a rider or spectator.
 */
export const APPLY_WAIT_MS = 1500;
/** The game's feedback (shake, glass, sound, ragdoll colours): nothing to show headless. */
const NO_FEEDBACK: CrashFeedback = { hardHit: () => {}, ownCrash: () => {}, remoteCrash: () => {}, ragdollOf: () => {} };
/** The bot's own claims, at most this many a second (the room allows 5). */
const MAX_BOT_CLAIMS_PER_S = 4;
/** After its own detector fired, the bot measures the impact's peak Δv over this many more steps (300 ms). */
const PEAK_STEPS = 18;

/** What workstream B adds to the snapshot and the simulation (read structurally: absent before B is merged). */
type P4Snapshot = SimSnapshot & {
  crash?: (CrashReport & { runMs: number }) | null;
  newHits?: readonly { id: number; state: BodyState }[];
  newHitCount?: number;
};
type P4Sim = { applyClaim?: (id: number) => void };

type P4Message = Extract<ClientMessage, { t: 'crash' } | { t: 'claim' }>;

/** Network factories, injectable so the bot can be tested against fakes. */
export interface BotDeps {
  createConnection(opts: RoomConnectionOptions): RoomConnection;
  createTracker(): RemoteCarTracker;
  /** The passenger/spectator timeline (P3, workstream B). */
  createPlaybackClock(): PlaybackClock;
  createInterpolatedTracker(): InterpolatedCarTracker;
}

/** The real client network layer (src/net). */
export const netDeps: BotDeps = {
  createConnection: createMeshConnection,
  createTracker: createRemoteCarTracker,
  createPlaybackClock,
  createInterpolatedTracker: createInterpolatedCarTracker,
};

/** Police chase: a bot stays so far behind whom it is after, m. */
const TAIL_M = 13;

export interface BotOptions {
  /** Nickname (at most MAX_NICKNAME characters). */
  name: string;
  /** Stable per bot: a rejoin with the same id gets the same slot back. */
  clientId: string;
  /** Room code and WebSocket URL of the room. */
  code: string;
  url: string;
  /** Seed of the bot's driving decisions. */
  driveSeed: number;
  /** Cruise speed, m/s (default: seeded, 30-50). */
  cruise?: number;
  /** Frames per second the bot renders at (default 60). */
  fps?: number;
  /** Monotonic local clock, ms (the same one passed to advance()). */
  localNow: () => number;
  deps?: BotDeps;
  /** WebSocket constructor, e.g. withFaults(WebSocket, ...). */
  WebSocketImpl?: typeof WebSocket;
  /** Phase 5: makes this bot's direct links (default null: everything through the room). */
  createPeer?: (() => RTCPeerConnection) | null;
  /** Label for the report: this bot's socket has injected faults. */
  faults?: boolean;
  /** Build id for the hello (default BUILD_ID); a deployed server's build-id.txt for deployed runs. */
  build?: string;
  jumpLimit?: number;
  /** The recorded own pose of the driver in a slot (another bot), for the riders' near-miss metric. */
  truth?: (slot: number) => PoseHistory | null;
  /** Its car (default BOT_CAR). */
  car?: CarId;
  /** 'look' (default): glances and drift, as a player in the cockpit; 'still': straight ahead all the time. */
  head?: 'look' | 'still';
  /** Phase 4: called in the frame this bot's own crash is detected (before anyone else can see the impact). */
  onCrash?: (bot: Bot) => void;
  log?: (line: string) => void;
}

/** Counts what the session sends and keeps a handle on the clock, around the real connection. */
class CountingConnection implements RoomConnection {
  constructor(
    private readonly inner: RoomConnection,
    private readonly onSend: (rec: CarStateRecord) => void,
    private readonly onHead: () => void,
    /** P4: a `crash` or `claim` the game session sent. */
    private readonly onP4: (msg: P4Message) => void,
  ) {}

  get state(): ConnectionState { return this.inner.state; }
  get clock(): SessionClock { return this.inner.clock; }
  get room(): RoomSnapshot | null { return this.inner.room; }
  get you(): number { return this.inner.you; }
  connect(): void { this.inner.connect(); }
  close(): void { this.inner.close(); }
  sendControl(msg: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>): void {
    if ((msg.t === 'crash' || msg.t === 'claim') && this.inner.state === 'open') this.onP4(msg);
    this.inner.sendControl(msg);
  }

  /** A control message of the bot's own (not counted as the session's). */
  sendOwn(msg: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>): void { this.inner.sendControl(msg); }
  sendCarState(rec: CarStateRecord): void {
    if (this.inner.state === 'open') this.onSend(rec);
    this.inner.sendCarState(rec);
  }

  /** Head frames (the session sends them). */
  sendHeadState(rec: HeadStateRecord): void {
    if (this.inner.state === 'open') this.onHead();
    this.inner.sendHeadState(rec);
  }

  linkInfo(slot: number): LinkInfo | null { return this.inner.linkInfo?.(slot) ?? null; }
  relayAgeMs(slot: number): number { return this.inner.relayAgeMs?.(slot) ?? 0; }
  bothDirect(slot: number): boolean { return this.inner.bothDirect?.(slot) ?? false; }
  flush(): void { this.inner.flush?.(); }
  sendBump(bump: Readonly<BumpMessage>): void { this.inner.sendBump?.(bump); }
  sendTap(car: number, way: Tap): boolean { return this.inner.sendTap?.(car, way) ?? false; }
  pingEvery(ms: number): void { this.inner.pingEvery?.(ms); }
  sendPedals(car: number, pedals: Readonly<Pedals>, now?: boolean): void { this.inner.sendPedals?.(car, pedals, now); }
}

/** Lane (0..lanes-1, our side) whose centre is nearest to world (x, z). */
function nearestLane(sim: Simulation, x: number, z: number): number {
  const off = sim.road.offsetAt(x, z);
  let best = 0, bestD = Infinity;
  for (let l = 0; l < ROAD.lanes; l++) {
    const d = Math.abs(off - ROAD.laneOffset(l, -1));
    if (d < bestD) { bestD = d; best = l; }
  }
  return best;
}

/**
 * In a run without a car: the game shows these players the playback timeline (lobbyState.viewModeOf:
 * 'ride' or 'spectate', which includes waiting joiners and drivers who are out), so the bot watches and
 * measures them there too.
 */
const isViewerStatus = (s: PlayerStatus | null) => s === 'riding' || s === 'spectating' || s === 'waiting' || s === 'out';

export class Bot {
  readonly sim = new Simulation(ROAD_SEED);
  readonly driver: BotDriver;
  readonly metrics: BotMetrics;
  readonly fps: number;
  /** Own car's pose, every frame while driving (ground truth for the riders' near-miss metric). */
  readonly history = new PoseHistory();
  /** The passenger/spectator timeline. */
  readonly view: PlaybackView;
  connState: ConnectionState = 'closed';
  /** Emulated hidden tab: no frames until shown again. */
  hidden = false;
  /** Gone silent: connection closed on purpose, no frames. */
  silent = false;
  private session: MultiplayerSession | null = null;
  private conn: CountingConnection | null = null;
  private readonly deps: BotDeps;
  private readonly build: string;
  private readonly stepper = new FixedStepper(PHYSICS_DT, MAX_STEPS_PER_FRAME);
  private readonly pacer: FramePacer;
  private lastFrame = 0;
  private lastHits = 0;
  private exceptions = 0;
  private failureSeen = false;
  private inBeforeSteps = false;
  private startedThisFrame = false;
  // Hide / resume bookkeeping.
  private hiddenAt = 0;
  private hiddenSpeed = 0;
  private framesSinceResume = Infinity;
  private lastHideMs = 0;
  private resume: ResumeStats | null = null;
  private resumedAt = 0;
  /** Per remote slot: local time of its latest car state this run (NaN before the first). */
  private readonly lastCarAt: number[] = new Array<number>(MAX_PLAYERS).fill(Number.NaN);
  /** Per remote slot: frames of the stated exclusion still to go after it came back from silence. */
  private readonly excludeLeft: number[] = new Array<number>(MAX_PLAYERS).fill(0);
  private readonly input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };
  private readonly idle: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };
  private readonly host: RunHost;
  // ---- Phase 3
  private lastStatus: PlayerStatus | null = null;
  private wasViewing = false;
  private viewErrorSeen = false;
  private readonly showCar: boolean[] = new Array<boolean>(MAX_PLAYERS).fill(false);
  private readonly viewExcludeLeft: number[] = new Array<number>(MAX_PLAYERS).fill(0);
  private readonly truthPos = { x: 0, y: 0, z: 0 };
  /** Where this bot looks (written into the session's ownHead every frame). */
  readonly head: HeadMotion;
  /** Previous present-time measurement (render run time and wall time, ms) and this frame's dropped physics time. */
  private prevRenderMs = Number.NaN;
  private prevWallMs = Number.NaN;
  private frameDropMs = 0;
  /** The last car state this bot sent, and a copy of it taken when the bot dropped (goSilent). */
  private readonly lastSent = newCarStateRecord();
  private hasLastSent = false;
  private readonly sentBeforeDrop = newCarStateRecord();
  private hasSentBeforeDrop = false;
  /** The first car state for our own slot after the latest welcome, until it is applied. */
  private readonly ownState = newCarStateRecord();
  private ownPending = false;
  private ownSinceWelcome = false;
  private welcomeAt = 0;
  // ---- Phase 4
  /** Own crash in the current run (null: none). */
  private crash: OwnCrash | null = null;
  private readonly detector = new CrashDetector();
  private readonly stepState: StepState = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 };
  private readonly crashScratch = newCrashReport();
  /** Steps left in which the bot's own detector keeps measuring the impact's peak Δv. */
  private peakSteps = 0;
  /** The bot's own detector fired while the simulation has a detector: waiting SIM_CRASH_WAIT_MS for it. */
  private pendingOwn: { at: number; runMs: number; report: CrashReport; dv: number } | null = null;
  /** Run the sets below belong to; traffic ids already accounted for (own hits), and ids others claimed. */
  private p4RunId = -1;
  private readonly seenHits = new Set<number>();
  private readonly othersClaimed = new Set<number>();
  private seenRemovedSize = 0;
  /** Claim events by others this bot called applyClaim for. */
  private readonly botApplied = new Set<ClaimEventRecord>();
  private readonly botClaimTimes: number[] = [];
  /** The latest run the room told us about (kept after the room goes back to the lobby). */
  private lastRun: RunInfo | null = null;
  private resultsKey = '';
  /** Per slot: the run whose rest that car is left out of the jump measurements (stated exclusion), -1 none. */
  private readonly excludedRun: number[] = new Array<number>(MAX_PLAYERS).fill(-1);
  /** The game's crash side (workstream C), run as game.ts runs it: after own steps, and once a frame. */
  readonly director: CrashDirector;
  private readonly dctx: DirectorContext;
  private readonly ownSeats: number[] = [];
  private readonly ownOccupants: number[] = [];
  private directorRunId = -1;

  constructor(private readonly opts: BotOptions) {
    this.deps = opts.deps ?? netDeps;
    this.build = opts.build ?? BUILD_ID;
    this.fps = opts.fps ?? 60;
    this.pacer = new FramePacer(this.fps);
    this.driver = new BotDriver(this.sim, opts.driveSeed, 1, opts.cruise);
    this.metrics = new BotMetrics(opts.name, opts.faults ?? false, opts.jumpLimit ?? 1);
    this.metrics.fps = this.fps;
    this.view = new PlaybackView(this.deps, LONG_HIDE_MS);
    this.head = new HeadMotion(opts.driveSeed, opts.head === 'still');
    this.lastHits = this.sim.traffic.hits;
    this.director = new CrashDirector(new SimulationCrashApi(this.sim), {
      ...NO_FEEDBACK,
      remoteCrash: (car) => { this.metrics.plays.push({ runId: this.directorRunId, car }); },
    });
    this.dctx = {
      solo: false, you: 0, runSeed: 0, runActive: false, ownSeats: this.ownSeats, ownOccupants: this.ownOccupants,
      net: null, events: null, carOf: () => 'brz', lastDrawnPose: () => false,
      wreckModel: (s, t, rest, out, model) => ghostWreckPose(s, t, (z) => this.sim.road.elevation(z), out, rest, (z) => this.sim.road.lateral(z), model),
    };
    const sim = this.sim;
    // The game's session restores a rejoining driver through RunHost.restoreCar.
    const host: RunHost & { restoreCar(rec: CarStateRecord): void } = {
      snapshot: sim.snapshot,
      startRun: (seed, slot, car, sky, _race, tune, traffic) => this.startRun(seed, slot, car, sky, tune, traffic),
      retune: (tune, ghost) => sim.retune(tune, ghost),
      comeBack: (z, speed, beside, ghostMs) => this.comeBack(z, speed, beside, ghostMs),
      blowUp: () => { sim.blowUp(); },
      setBumps: (on) => {
        sim.setBumps(on);
        return sim.bumps;
      },
      setClockFrozen: (frozen) => sim.setClockFrozen(frozen),
      syncRunTime: (seconds) => this.syncRunTime(seconds),
      setPaused: (paused, pausedForSeconds) => sim.setPaused(paused, pausedForSeconds),
      restoreCar: (rec) => {
        sim.restoreCar(rec);
        this.restored(rec, true);
      },
    };
    this.host = host;
  }

  get name(): string {
    return this.opts.name;
  }

  /** Latest room snapshot. */
  get room(): RoomSnapshot | null {
    return this.session?.state.room ?? null;
  }

  /** Own slot (-1 until welcomed). */
  get you(): number {
    return this.session?.state.you ?? -1;
  }

  get welcomed(): boolean {
    const s = this.session?.state;
    return !!s && s.you >= 0 && s.room !== null && !s.failure;
  }

  /** Own status in the latest snapshot. */
  get status(): PlayerStatus | null {
    return findPlayer(this.room, this.you)?.status ?? null;
  }

  /** Own role and seat in the latest snapshot. */
  get role(): PlayerRole | null {
    return findPlayer(this.room, this.you)?.role ?? null;
  }

  get seat(): SeatRef | null {
    return findPlayer(this.room, this.you)?.seat ?? null;
  }

  /** In the current run with a car (as the game decides it). */
  get driving(): boolean {
    return !this.silent && !!this.session?.driving;
  }

  /** In the current run as a rider or spectator (as the room says). */
  get viewing(): boolean {
    return !this.silent && this.room?.phase === 'running' && isViewerStatus(this.status);
  }

  /** In the current run in any role. */
  get inRun(): boolean {
    return this.driving || this.viewing;
  }

  /** The run applied to the simulation, or watched as a rider or spectator, or null. */
  get run(): RunInfo | null {
    const run = this.room?.run;
    if (!run || !this.session) return null;
    return run.runId === this.session.appliedRunId || this.viewing ? run : null;
  }

  /** How this bot reaches the player in `slot` (P5). */
  linkTo(slot: number): LinkInfo | null {
    return this.conn?.linkInfo(slot) ?? null;
  }

  /** Run time on the session clock, s (NaN without an applied run or a synced clock). */
  /** Where our car is along the road, m. */
  get worldZ(): number {
    return this.sim.worldZ();
  }

  runTimeSec(): number {
    return (this.session?.runMs() ?? Number.NaN) / 1000;
  }

  statusOf(slot: number): PlayerStatus | null {
    return findPlayer(this.room, slot)?.status ?? null;
  }

  roleOf(slot: number): PlayerRole | null {
    return findPlayer(this.room, slot)?.role ?? null;
  }

  seatOf(slot: number): SeatRef | null {
    return findPlayer(this.room, slot)?.seat ?? null;
  }

  connectedOf(slot: number): boolean {
    return findPlayer(this.room, slot)?.connected ?? false;
  }

  connect(): void {
    this.open();
  }

  setReady(ready: boolean): void {
    this.conn?.sendControl({ t: 'car', car: this.opts.car ?? BOT_CAR }); // (in time for the run that starts when all are ready)
    this.conn?.sendControl({ t: 'ready', ready });
  }

  pressRestart(press: boolean): void {
    this.conn?.sendControl({ t: 'restart', press });
  }

  /** Ask for a role (P3): driver, passenger in `seat`, or spectator. The room answers with a snapshot or `denied`. */
  chooseRole(role: PlayerRole, seat?: SeatRef): void {
    this.conn?.sendControl(seat ? { t: 'role', role, seat } : { t: 'role', role });
  }

  /** Give up the car for this run (P3). */
  leaveCar(): void {
    const run = this.room?.run;
    if (run && this.driving) {
      this.metrics.leaves.push({ runId: run.runId, lastZ: this.hasLastSent ? this.lastSent.pz : Number.NaN, runMs: this.session!.runMs() });
    }
    this.conn?.sendControl({ t: 'leaveCar' });
  }

  // ---------------------------------------------------------------------------------- bumping

  /** Turn bumping on or off for the next run (only the room's leader's word counts). */
  /** Police chase: left behind, and may come back to the others; and R, which does it. */
  get farBehind(): boolean { return this.session?.farBehind ?? false; }
  /** Police: the runner we were behind as they crashed (-1: none). */
  get lostRunner(): number { return this.session?.lostRunner ?? -1; }
  catchUp(): void { this.session?.toggleRestart(); }

  chooseRace(race: RaceChoice): void {
    this.conn?.sendControl({ t: 'race', race });
  }

  chooseBumping(on: boolean): void {
    this.conn?.sendControl({ t: 'bumping', bumping: on });
  }

  /** Endless respawns from the next run on (the leader's word, too). */
  chooseEndless(on: boolean): void {
    this.conn?.sendControl({ t: 'endless', endless: on });
  }

  /** How full the road is from the next run on (the leader's word, too). */
  chooseTraffic(traffic: TrafficLevel): void {
    this.conn?.sendControl({ t: 'traffic', traffic });
  }

  /** Put our car `behind` metres behind `slot`'s and `faster` m/s faster. False: there is no such car to see right now. */
  driveInto(slot: number, behind = 8, faster = 4): boolean {
    const r = this.session?.remotes[slot];
    if (!r || !r.visible || !this.driving) return false;
    // (Along the road, at that car's height above it: uphill or downhill, eight metres back is higher or lower.)
    const p = r.pose, { road } = this.sim, fx = 2 * (p.qx * p.qz + p.qw * p.qy), fz = 1 - 2 * (p.qx * p.qx + p.qy * p.qy);
    const up = p.py - road.elevation(p.pz), at = road.pointAt(p.pz - behind, road.offsetAt(p.px, p.pz)), px = at.x, pz = at.z;
    this.sim.restoreCar({ ...p, px, py: road.elevation(pz) + up, pz, vx: p.vx + fx * faster, vz: p.vz + fz * faster, wx: 0, wy: 0, wz: 0 });
    return true;
  }

  /** Police chase: go after the car of `slot`, on its line and a car's length or three behind it, whatever is in the way (-1: drive as usual). */
  chase(slot: number): void { this.chasing = slot; this.rams = false; }
  /** Pass the Bomb: the same, but into it. */
  ram(slot: number): void { this.chasing = slot; this.rams = true; }
  private chasing = -1;
  private rams = false;
  /** Pass the Bomb: nobody is ahead for R (catchUp) to be of use. */
  get nobodyAhead(): boolean { return this.session?.nobodyAhead ?? false; }
  /** Two Drivers: what our part is; what whoever steers would do with the pedals (its own do nothing); and the pedals pressed by us in the other seat. */
  get duoPart(): string | null { return this.session?.duoPart ?? null; }
  get pedalsHeard(): boolean { return this.session?.pedalsHeard ?? false; }
  readonly wish = { throttle: 0, brake: 0, handbrake: false };
  press(p: Readonly<{ throttle: number; brake: number; handbrake: boolean }>): void { this.foot.throttle = p.throttle; this.foot.brake = p.brake; this.foot.handbrake = p.handbrake; }
  private readonly foot: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private preySlot = -1;
  private preyZ = 0;
  private preyAt = 0;
  private preySpeed = 0;

  /** Co-pilot, while our driver is blind: what a guide would say, a second late and roughly, is all this driver has (copilottrial.ts). */
  private pair: BlindTeam | null = null;
  private readonly gate = new RaceRun();
  /** Taps on the shoulder felt so far, and one from us (as the guide). */
  readonly felt: Tap[] = [];
  tap(way: Tap): boolean { return this.session?.tap(way) ?? false; }
  /** Police chase: a strip of spikes on the lane of the runner in front, as soon as one may be laid. */
  laySpikes(): boolean {
    const s = this.session, front = s && s.spikesInMs() === 0 ? s.frontRunner() : -1;
    return front >= 0 && s!.laySpikes(laneAt(this.sim.road.offsetAt(s!.remotes[front].pose.px, s!.remotes[front].pose.pz)));
  }
  peek(): boolean { return this.session?.peek() ?? false; }
  makeTeams(): void { this.conn?.sendControl({ t: 'teams' }); }
  get blindfold(): boolean { return this.session?.blindfold ?? false; }
  get guiding(): boolean { return this.session?.guiding ?? false; }


  private goAfter(session: MultiplayerSession, slot: number): void {
    const r = session.remotes[slot], { sim, input } = this;
    if (!r.visible) return;
    const q = sim.snapshot.carCurr, z = sim.worldZ(), v = Math.hypot(sim.snapshot.velocity.x, sim.snapshot.velocity.z), gap = r.pose.pz - z;
    const line = sim.road.offsetAt(r.pose.px, r.pose.pz), at = sim.road.pointAt(z + Math.max(12, 0.7 * v), line);
    input.steer = steerToward(q.x, z, q.qx, q.qy, q.qz, q.qw, at.x, at.z, 2.5);
    // (Drawn from places that come late, it rolls out between two of them and says that it is slower than it is: how fast it gets on counts.)
    const now = session.runMs(), speed = slot === this.preySlot ? ((r.pose.pz - this.preyZ) * 1000) / (now - this.preyAt) : Number.NaN;
    this.preySpeed = Math.abs(speed) < 100 ? this.preySpeed + (speed - this.preySpeed) * 0.05 : Math.hypot(r.pose.vx, r.pose.vz);
    this.preySlot = slot; this.preyZ = r.pose.pz; this.preyAt = now;
    const want = Math.max(5, Math.max(this.preySpeed, Math.hypot(r.pose.vx, r.pose.vz)) + (this.rams ? 0.35 * Math.max(0, gap) + 3 : 0.35 * (gap - TAIL_M))), off = want - v;
    input.throttle = Math.min(1, Math.max(0, 0.25 + 0.4 * off));
    input.brake = off < -1.5 ? Math.min(1, -0.15 * off) : 0;
    input.handbrake = false;
  }

  /** Where our own car is now, by our own simulation, for whoever checks the room's decisions. */
  ownPlace(out: { ms: number; x: number; z: number; vx: number; vz: number }): boolean {
    const s = this.sim.snapshot;
    if (!this.driving || this.session?.localCrashView || this.director.flow.crashed) return false;
    out.ms = poseRunMs(s); out.x = s.carCurr.x; out.z = s.carCurr.z + s.originZ; out.vx = s.velocity.x; out.vz = s.velocity.z;
    return true;
  }

  /** How often our own page has felt `slot`'s car touch ours. */
  touchesOf(slot: number): number {
    return this.sim.bumps?.friends[slot]?.touches ?? 0;
  }

  // ---------------------------------------------------------------------------------- Phase 4

  /** Crash on purpose (median barrier, or rear-ending traffic) while driving. */
  crashInto(kind: CrashKind): void {
    this.log(`crashing on purpose (${kind === 'median' ? 'into the median barrier' : 'into traffic ahead'})`);
    this.driver.crashInto(kind);
  }

  /** Stated exclusion: leave car `slot` out of the jump measurements for the rest of the room's current run. */
  excludeCar(slot: number): void {
    if (slot >= 0 && slot < MAX_PLAYERS) this.excludedRun[slot] = this.room?.run?.runId ?? -1;
  }

  /** Own crash in run `runId` (default: the current or last run), or null. */
  ownCrash(runId = this.lastRun?.runId ?? -1): OwnCrash | null {
    for (const c of this.metrics.ownCrashes) if (c.runId === runId) return c;
    return null;
  }

  /** The crash event of car `car` this bot received in run `runId`, or null. */
  crashEventFor(car: number, runId: number): CrashEventRecord | null {
    for (const e of this.metrics.crashEvents) if (e.car === car && e.runId === runId) return e;
    return null;
  }

  /** The claim event for traffic id `id` this bot received in run `runId`, or null. */
  claimEventFor(id: number, runId: number): ClaimEventRecord | null {
    for (const e of this.metrics.claimEvents) if (e.id === id && e.runId === runId) return e;
    return null;
  }

  horn(): void {
    this.conn?.sendControl({ t: 'horn' });
  }

  setHazards(on: boolean): void {
    this.conn?.sendControl({ t: 'hazards', on });
  }

  /**
   * Hide (true) or show (false) the tab, as the game's visibilitychange handler does
   * (session.setHidden). While hidden the bot runs no frames at all.
   */
  hide(hidden: boolean): void {
    if (hidden === this.hidden) return;
    const now = this.opts.localNow();
    if (hidden) {
      this.hiddenAt = now;
      this.hiddenSpeed = this.sim.snapshot.speed;
      this.finishResume();
      this.session?.setHidden(true);
      this.hidden = true;
      this.log(`tab hidden at ${this.hiddenSpeed.toFixed(1)} m/s (no frames until shown)`);
    } else {
      this.hidden = false;
      this.lastHideMs = now - this.hiddenAt;
      this.framesSinceResume = 0;
      this.resumedAt = now;
      this.resume = { hiddenMs: this.lastHideMs, speedAtHide: this.hiddenSpeed, speedAfterResume: Number.NaN, ghostMs: 0, done: false };
      this.metrics.resumes.push(this.resume);
      this.session?.setHidden(false);
      this.log(`tab visible again after ${(this.lastHideMs / 1000).toFixed(1)} s`);
    }
  }

  /** Close the connection on purpose and stop running frames (no automatic reconnect). */
  goSilent(): void {
    this.log('going silent (closing the connection)');
    this.silent = true;
    this.finishResume();
    if (this.hasLastSent) Object.assign(this.sentBeforeDrop, this.lastSent);
    this.hasSentBeforeDrop = this.hasLastSent;
    const s = this.session;
    this.session = null;
    this.conn = null;
    this.connState = 'closed';
    s?.close();
    for (let i = 0; i < MAX_PLAYERS; i++) {
      this.metrics.remote[i]?.break();
      this.metrics.view[i]?.break();
    }
  }

  /** Come back with a new connection and the same clientId (the server should return the same slot). */
  rejoin(): void {
    this.log('rejoining with the same clientId');
    this.silent = false;
    this.failureSeen = false;
    this.metrics.rejoins++;
    this.open();
  }

  /** The last position this bot sent before it went silent (null if it had sent none). */
  get positionBeforeDrop(): { x: number; y: number; z: number } | null {
    const r = this.sentBeforeDrop;
    return this.hasSentBeforeDrop ? { x: r.px, y: r.py, z: r.pz } : null;
  }

  close(): void {
    this.finishResume();
    const s = this.session;
    this.session = null;
    this.conn = null;
    s?.close();
  }

  dispose(): void {
    this.close();
    this.sim.dispose();
  }

  /** Run a frame if one is due at `localNow` (ms on the opts.localNow clock). */
  advance(localNow: number): void {
    if (this.hidden || this.silent || !this.session) return;
    if (!this.pacer.shouldRender(localNow)) return;
    try {
      this.frame(localNow);
    } catch (e) {
      this.recordException('frame', e);
    }
  }

  // ------------------------------------------------------------------------------------ internals

  private open(): void {
    const o = this.opts;
    const session = new MultiplayerSession({
      code: o.code,
      url: o.url,
      nickname: o.name,
      clientId: o.clientId,
      host: this.host,
      localNow: o.localNow,
      createTracker: () => this.deps.createTracker(),
      createConnection: (co) => this.wrapConnection(co, () => this.session === session),
    });
    this.session = session;
    session.onTap = (way) => { this.felt.push(way); };
    session.connect();
  }

  /**
   * The session's connection, with the bot listening in: counts, errors, reconnects, and exceptions
   * in the session's handlers (recorded as bot errors). The hello carries the bot's build; when that
   * is a deployed build (not this process's BUILD_ID), room snapshots are shown to the session with
   * build = BUILD_ID, since the server has already checked the build at the hello.
   */
  private wrapConnection(co: RoomConnectionOptions, current: () => boolean): RoomConnection {
    const ev = co.events;
    const presentBuild = (room: RoomSnapshot): RoomSnapshot =>
      (this.build !== BUILD_ID && room.build === this.build ? { ...room, build: BUILD_ID } : room);
    const events: RoomConnectionEvents = {
      onMessage: (msg: ServerMessage) => {
        if (!current()) return;
        if (msg.t === 'error') {
          this.metrics.errors.push(`${msg.code}: ${msg.message}`);
          this.log(`server error ${msg.code}: ${msg.message}`);
        } else if (msg.t === 'denied') {
          this.metrics.denied.push(msg.reason);
          this.log(`role request denied: ${msg.reason}`);
        } else if (msg.t === 'event' && msg.kind === 'horn') {
          this.metrics.horns.push({ car: msg.car, by: msg.by, at: msg.at });
        } else if (msg.t === 'event' && msg.kind === 'crash') {
          this.recordCrashEvent(msg);
        } else if (msg.t === 'event' && msg.kind === 'claim') {
          this.recordClaimEvent(msg);
        }
        if (msg.t === 'welcome' || msg.t === 'room') this.noteRoom(msg.room);
        if (msg.t === 'welcome') {
          this.metrics.slot = msg.you;
          this.welcomeAt = this.opts.localNow();
          this.ownPending = false;
          this.ownSinceWelcome = false;
          this.log(`welcome: slot ${msg.you}, ${msg.room.players.length} players, phase ${msg.room.phase}`);
          msg = { ...msg, room: presentBuild(msg.room) };
        } else if (msg.t === 'room') {
          msg = { ...msg, room: presentBuild(msg.room) };
        }
        this.guarded('onMessage', () => ev.onMessage(msg));
        this.noteStatus();
      },
      onCarState: (rec) => {
        if (!current()) return;
        this.metrics.received++;
        const run = this.run;
        const conn = this.conn;
        const id = rec.playerId;
        if (run && conn && conn.clock.synced && !acceptSample(rec.runMs, conn.clock.now() - run.t0)) {
          this.metrics.dropped++;
        } else if (id >= 0 && id < MAX_PLAYERS) {
          const now = this.opts.localNow();
          if (now - this.lastCarAt[id] > LONG_HIDE_MS) this.excludeLeft[id] = EXCLUDE_FRAMES;
          this.lastCarAt[id] = now;
          // A crashed car is out: the room relays none of its frames after the crash event.
          if (id !== this.you && run && this.crashEventFor(id, run.runId)) this.metrics.carsAfterCrash[id]++;
        }
        if (id === this.you && id >= 0) {
          // The room's stored state of our own car (a driver rejoining mid-run).
          this.metrics.ownStates++;
          if (!this.ownSinceWelcome) {
            this.ownSinceWelcome = true;
            Object.assign(this.ownState, rec);
            this.ownPending = true;
          }
        } else if (this.viewing) {
          this.viewPush(rec);
        }
        try { ev.onCarState(rec); } catch (e) { this.recordException('onCarState', e); }
      },
      onHeadState: (rec) => {
        if (!current()) return;
        if (rec.playerId >= 0 && rec.playerId < MAX_PLAYERS) this.metrics.headFrom[rec.playerId]++;
        try { ev.onHeadState(rec); } catch (e) { this.recordException('onHeadState', e); }
      },
      onStateChange: (state) => {
        if (!current()) return;
        const was = this.connState;
        this.connState = state;
        if (state === 'reconnecting' && was !== 'reconnecting') {
          this.metrics.reconnects++;
          this.log('connection lost, reconnecting');
        } else if (state === 'open' && was === 'reconnecting') {
          this.log('reconnected');
        }
        this.guarded('onStateChange', () => ev.onStateChange(state));
      },
      onFatal: (code, message) => {
        if (!current()) return;
        this.metrics.errors.push(`fatal ${code}: ${message}`);
        this.log(`fatal ${code}: ${message}`);
        this.guarded('onFatal', () => ev.onFatal(code, message));
      },
      correctionM: (slot) => ev.correctionM?.(slot) ?? Number.NaN,
      onDirectCrash: (crash) => {
        if (!current()) return;
        this.metrics.directCrashes.push({ runId: this.room?.run?.runId ?? -1, car: crash.car, runMs: crash.runMs, localAt: this.opts.localNow() });
        this.guarded('onDirectCrash', () => ev.onDirectCrash?.(crash));
      },
      onPedals: (pedals, direct) => {
        if (current()) this.guarded('onPedals', () => ev.onPedals?.(pedals, direct));
      },
      onTap: (from, way) => {
        if (current()) this.guarded('onTap', () => ev.onTap?.(from, way));
      },
      onBump: (from, bump) => {
        if (current()) this.guarded('onBump', () => ev.onBump?.(from, bump));
      },
    };
    const inner = this.deps.createConnection({ ...co, hello: { ...co.hello, build: this.build }, events, WebSocketImpl: this.opts.WebSocketImpl, createPeer: this.opts.createPeer ?? null });
    const conn = new CountingConnection(
      inner,
      (rec) => {
        this.metrics.sent++;
        Object.assign(this.lastSent, rec);
        this.hasLastSent = true;
        const c = this.crash;
        if (c && c.outSeen && c.runId === this.room?.run?.runId) c.sentAfterOut++;
        // A frame must carry the run time of its pose: one stamped far behind the run clock reaches
        // the others as an old sample with a new position.
        const behind = (this.session?.runMs() ?? Number.NaN) - rec.runMs;
        if (behind > BACKDATED_MS) {
          if (this.metrics.backdated === 0) {
            this.log(`sent a car state stamped ${behind.toFixed(0)} ms behind the run clock (run time ${rec.runMs} ms)`);
          }
          this.metrics.backdated++;
          if (behind > this.metrics.backdatedMs) this.metrics.backdatedMs = behind;
        }
      },
      () => { this.metrics.headSent++; },
      (msg) => this.sessionSent(msg),
    );
    this.conn = conn;
    return conn;
  }

  /** Run a session handler; an exception is a bot error, and so is a session that fails on its own. */
  private guarded(where: string, fn: () => void): void {
    try {
      fn();
    } catch (e) {
      this.recordException(where, e);
    }
    const f = this.session?.state.failure;
    if (f && !this.failureSeen && !this.silent) {
      this.failureSeen = true;
      this.metrics.errors.push(`session failed: ${f.kind}: ${f.message}`);
      this.log(`session failed: ${f.kind}: ${f.message}`);
    }
  }

  /** Remember each new status this bot gets in a run (not lobby or paused), for the report. */
  private noteStatus(): void {
    const s = this.status;
    if (!s || s === 'lobby' || s === 'paused' || s === this.lastStatus) return;
    this.lastStatus = s;
    this.metrics.statuses.push(s);
  }

  /** One frame, in Game.frame's order. */
  private frame(now: number): void {
    const session = this.session!;
    const frameSeconds = this.lastFrame ? (now - this.lastFrame) / 1000 : 0;
    this.lastFrame = now;
    this.metrics.frames++;
    const sim = this.sim;

    this.inBeforeSteps = true;
    this.startedThisFrame = false;
    session.beforeSteps(true);
    this.inBeforeSteps = false;
    this.applyOwnState(now);
    this.updateDirector(session);
    this.p4Frame(now);

    // As the game: no own physics while the session views (riding, spectating, and the epilogue: the run that
    // just ended stays on screen for RESULTS_DELAY_MS on the same playback timeline).
    if (session.duoPart === 'pedals') session.shareControls(this.foot, false);
    if (session.viewing || (!session.driving && this.viewing)) {
      if (!this.wasViewing) {
        // The present-time view stops here: its next frame (a new run) must not be measured against this one.
        for (let i = 0; i < MAX_PLAYERS; i++) this.metrics.remote[i]?.break();
      }
      this.viewFrame(session, now, frameSeconds * 1000);
      this.directorFrame(session, now);
      return;
    }
    if (this.wasViewing) {
      this.wasViewing = false;
      for (let i = 0; i < MAX_PLAYERS; i++) {
        this.metrics.view[i]?.break();
        this.metrics.remote[i]?.break();
      }
    }

    const plan = this.stepper.advance(frameSeconds);
    this.frameDropMs = plan.droppedSeconds * 1000;
    this.metrics.droppedMs += this.frameDropMs;
    const drive = session.driving;
    sim.spikes = drive ? session.chase?.spikes : undefined;
    for (let i = 0; i < plan.steps; i++) {
      let input = this.idle;
      if (drive && !sim.snapshot.frozen) {
        if (session.blindfold) (this.pair ??= new BlindTeam(sim, { late: 1, ahead: 0.6, top: 130 / 3.6 }, this.opts.driveSeed, Math.max(0, this.you) % ROAD.lanes)).control(this.input);
        else this.driver.control(PHYSICS_DT, this.input);
        if (this.chasing >= 0) this.goAfter(session, this.chasing);
        if (session.duoPart === 'steers') {
          this.wish.throttle = this.input.throttle; this.wish.brake = this.input.brake; this.wish.handbrake = this.input.handbrake;
          session.shareControls(this.input, true);
        }
        if (session.heldMs() > 0) { this.input.throttle = this.input.brake = 0; this.input.handbrake = true; }
        input = this.input;
      }
      sim.step(input);
      session.afterStep();
      if (drive && session.teams) { // (through the gate: as Game.raceStep)
        const at = this.gate.step(session.timelineRace.km, sim.worldZ(), sim.snapshot.runTime * 1000);
        if (at === at) session.reportFinish(at);
      }
      this.metrics.steps++;
      if (drive || session.blowing) { // (the bomb goes off in our car, and the room may have us out already)
        this.p4Step(session, now); // the bot's own records first, so the game's sends below are attributed to them
        this.guarded('crash director', () => this.director.afterStep(now, this.dctx, sim.snapshot.runTime * 1000));
      }
    }
    if (plan.steps === 0) sim.maintain();
    sim.takeShift();
    const hits = sim.traffic.hits;
    if (hits !== this.lastHits) {
      this.metrics.trafficHits += hits - this.lastHits;
      this.lastHits = hits;
    }
    // Render time: between the last two physics states, as Game.frame computes it.
    const tRender = sim.snapshot.runTime - PHYSICS_DT + plan.alpha * PHYSICS_DT;
    this.look(session, now);
    session.afterSteps(tRender);
    this.directorFrame(session, now);

    if (drive) {
      // After afterSteps: the run time the car state just sent carries, and the same pose.
      const s = sim.snapshot;
      if (!s.frozen && !s.paused) {
        const c = s.carCurr;
        this.history.record(session.appliedRunId, poseRunMs(s), c.x, c.y, c.z + s.originZ);
      }
    }

    this.trackResume(now);
    // The meter's wall clock leaves out the physics time our own stepper dropped (a frame later than its
    // step cap): that is a hitch of the whole view, reported as droppedMs, not a jump of one car.
    this.measureRemotes(session, tRender * 1000, now - this.metrics.droppedMs);
    if (this.framesSinceResume < Infinity) this.framesSinceResume++;
  }

  /** How our car came back: when it crashed (run time, ms; NaN: it was no crash), when it was back, how far behind that place, how fast it rolled and how fast it had been. */
  readonly backs: { crash: number; at: number; gap: number; speed: number; before: number }[] = [];

  private get back(): ComeBack | undefined { return this.room?.players.find((p) => p.id === this.you)?.back; }

  /** The room has our car off the road until its next life begins: from the crash on, or since we asked to go back to the others. */
  get offRoad(): boolean { return this.runTimeSec() * 1000 < (this.back?.ms ?? Number.NEGATIVE_INFINITY); }

  /** Our car is on the road again after a crash, as in the game. */
  private comeBack(z: number, speed: number, beside = -1, ghostMs?: number): void {
    const you = Math.max(0, this.you), { session, sim } = this, turn = session!.turnBack(), others: Other[] = [];
    for (let i = 0; i < session!.remotes.length; i++) { const r = session!.remotes[i], p = r.pose; if (i !== you && r.visible) others.push({ z: p.pz, offset: sim.road.offsetAt(p.px, p.pz), speed: p.vz }); }
    const p = beside >= 0 ? session!.remotes[beside].pose : null;
    const at = session!.blind ? { z: z - APART * turn, lane: 0 } : p ? placeWith(sim.trafficSeed, sim.runTime, z, sim.road.offsetAt(p.px, p.pz), turn) : placeBack(sim.trafficSeed, sim.runTime, z, speed, you, others, turn, ghostMs !== undefined), { lane } = at;
    const c = this.back?.far ? null : this.crash; // (back to the others: whatever happened to it on the way there never was)
    this.backs.push(c ? { crash: c.runMs, at: this.runTimeSec() * 1000, gap: c.state.pz - at.z, speed, before: Math.hypot(c.state.vx, c.state.vz) } : { crash: Number.NaN, at: this.runTimeSec() * 1000, gap: Number.NaN, speed, before: Number.NaN });
    this.sim.comeBack(at.z, ROAD.laneOffset(lane, -1), speed, ghostMs);
    this.stepper.reset();
    this.director.comeBack(you);
    this.driver.reset(lane);
    this.pair?.again(lane);
    this.history.clear();
    this.crash = null;
    this.pendingOwn = null;
    this.detector.reset();
    this.log(`back on the road at ${at.z.toFixed(0)} m, lane ${lane}, ${(speed * 3.6).toFixed(0)} km/h`);
  }

  private startRun(seed: number, slot: number, car: CarId, sky: SkyChoice, tune: Tune, traffic: TrafficLevel): void {
    const run = this.session?.state.room?.run;
    this.sim.takeRoad(seed);
    this.sim.restartRun(seed, slot, car, sky, trafficOf(run?.race ?? CRUISE), tune, traffic);
    this.stepper.reset();
    this.driver.reset(spawnSlot(slot).lane);
    this.pair = null;
    this.gate.reset();
    this.history.clear();
    this.startedThisFrame = true;
    if (this.crash && this.crash.runId !== run?.runId) this.crash = null; // (a crashed driver never gets its car back)
    this.pendingOwn = null;
    this.detector.reset();
    for (let i = 0; i < MAX_PLAYERS; i++) {
      this.metrics.remote[i]?.break();
      this.lastCarAt[i] = Number.NaN;
      this.excludeLeft[i] = 0;
    }
    this.metrics.runs.push({ runId: run?.runId ?? -1, seed });
    this.log(`run ${run?.runId ?? '?'} (seed ${seed}) from slot ${slot}`);
  }

  /**
   * A driver rejoining mid-run: once the session has applied the run (from the spawn slot), put the car
   * back where the room's stored state says, and resume it as a ghost with nothing braked (it was not
   * driving while away). Skipped if the game's session restored it itself.
   */
  private applyOwnState(now: number): void {
    if (!this.ownPending) return;
    const session = this.session;
    const conn = this.conn;
    if (!session || !conn || conn.state !== 'open' || !session.driving) return;
    const runMs = session.runMs();
    this.ownPending = false;
    if (!(runMs >= 0) || !acceptSample(this.ownState.runMs, runMs)) {
      this.log(`ignored a stored car state from run time ${this.ownState.runMs} ms (now ${runMs.toFixed(0)} ms)`);
      return;
    }
    this.sim.restoreCar(this.ownState);
    this.sim.setPaused(true);
    this.sim.setPaused(false, 0);
    this.restored(this.ownState, false, now);
  }

  /** Bookkeeping after the car was put back at a stored state (by the bot or by the game's session). */
  private restored(rec: CarStateRecord, bySession: boolean, now = this.opts.localNow()): void {
    this.ownPending = false;
    const sim = this.sim;
    this.driver.reset(nearestLane(sim, rec.px, rec.pz));
    this.history.clear();
    const s = sim.snapshot;
    const x = s.carCurr.x, y = s.carCurr.y, z = s.carCurr.z + s.originZ;
    const slot = spawnSlot(Math.max(0, this.you));
    const spawn = sim.road.levelAt(START_Z + slot.zOffset, ROAD.laneOffset(slot.lane, -1));
    const before = this.positionBeforeDrop;
    const fromLastSent = before ? Math.hypot(x - before.x, y - before.y, z - before.z) : Number.NaN;
    const fromSpawn = Math.hypot(x - spawn.x, z - spawn.z);
    this.metrics.restores.push({ fromLastSent, fromSpawn, afterWelcomeMs: now - this.welcomeAt, z, bySession });
    this.log(`car restored from the room's stored state${bySession ? ' (by the session)' : ''}: z ${z.toFixed(1)} m, `
      + `${fromLastSent.toFixed(1)} m from its last sent position, ${fromSpawn.toFixed(0)} m from its spawn`);
  }

  /** Where we look this frame, into the session's ownHead (as Game does from its camera before afterSteps). */
  private look(session: MultiplayerSession, now: number): void {
    this.head.update(now / 1000, session.ownHead);
  }

  /** Present run time on the session clock for the room's current run, ms (NaN if unknown). */
  private presentRunMs(): number {
    const run = this.room?.run;
    const conn = this.conn;
    if (!run || !conn || !conn.clock.synced) return Number.NaN;
    return conn.clock.now() - run.t0;
  }

  /** Start watching the room's current run if needed; false (error recorded once) if the view cannot run. */
  private viewBegin(): boolean {
    const run = this.room?.run;
    if (!run) return false;
    const before = this.view.runId;
    const ok = this.view.begin(run.runId);
    if (!ok) {
      if (!this.viewErrorSeen && this.view.error) {
        this.viewErrorSeen = true;
        this.metrics.errors.push(`playback view: ${this.view.error}`);
        this.log(`playback view failed: ${this.view.error}`);
      }
      return false;
    }
    if (before !== run.runId) {
      for (let i = 0; i < MAX_PLAYERS; i++) {
        this.metrics.view[i]?.break();
        this.viewExcludeLeft[i] = 0;
      }
    }
    return true;
  }

  private viewPush(rec: CarStateRecord): void {
    const present = this.presentRunMs();
    if (Number.isNaN(present) || !this.viewBegin()) return;
    this.view.push(rec, present);
    if (this.view.error) this.viewBegin(); // records the failure
  }

  /** A rider's or spectator's frame: no own physics; every car on the playback timeline. */
  private viewFrame(session: MultiplayerSession, now: number, frameMs: number): void {
    this.wasViewing = true;
    const status = this.status;
    const room = this.room;
    const run = room?.run;
    const present = this.presentRunMs();
    const viewOk = !!room && !!run && !Number.isNaN(present) && this.viewBegin();
    let playback = Number.NaN;
    if (viewOk) {
      const me = this.you;
      for (let i = 0; i < MAX_PLAYERS; i++) this.showCar[i] = i !== me && hasCar(findPlayer(room, i));
      playback = this.view.frame(present, frameMs, this.showCar);
    }
    // The session's own frame (its rider view, our head direction), whether or not the bot's view runs.
    this.look(session, now);
    const renderMs = Math.max(0, Number.isFinite(playback) ? playback : Number.isFinite(present) ? present : 0);
    this.guarded('afterSteps', () => session.afterSteps(renderMs / 1000));
    if (!viewOk || !room || !run) return;
    if (this.view.error) {
      this.viewBegin();
      return;
    }
    this.metrics.viewFrames++;
    if (present >= 0) {
      const d = this.view.delayMs;
      if (d < this.metrics.delayMin) this.metrics.delayMin = d;
      if (d > this.metrics.delayMax) this.metrics.delayMax = d;
    }
    const t = Math.max(0, playback);

    const hostCar = status === 'riding' ? this.seat?.car ?? -1 : -1;
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      const existing = this.metrics.view[slot];
      if (!this.view.drawn[slot]) {
        existing?.break();
        continue;
      }
      const m = existing ?? this.metrics.viewMeter(slot);
      const pose = this.view.poses[slot];
      if (findPlayer(room, slot)?.status !== 'driving') {
        m.break();
        this.viewExcludeLeft[slot] = 0;
        continue;
      }
      if (this.excludedRun[slot] === run.runId) {
        m.exclude(pose, t, now);
        continue;
      }
      if (this.view.inGap(slot, t)) {
        this.viewExcludeLeft[slot] = EXCLUDE_FRAMES;
        m.exclude(pose, t, now);
        continue;
      }
      if (this.viewExcludeLeft[slot] > 0) {
        this.viewExcludeLeft[slot]--;
        m.exclude(pose, t, now);
        continue;
      }
      const over = m.overLimit;
      m.observe(pose, t, run.runId, true, now);
      if (m.overLimit > over && m.overLimit <= 3) {
        const v = this.view;
        this.log(`playback: car ${slot} moved ${m.maxResidual.toFixed(2)} m beyond its motion at ${t.toFixed(0)} ms (present `
          + `${present.toFixed(0)} ms, delay ${v.delayMs.toFixed(0)} ms, newest sample ${v.newestMs[slot]} ms, last silence `
          + `${v.gapFrom[slot]}-${v.gapTo[slot]} ms, ${pose.stale ? 'stale' : 'fresh'})`);
      }
      if (slot === hostCar && present >= 0) {
        const truth = this.opts.truth?.(slot) ?? null;
        if (truth && truth.at(run.runId, t, this.truthPos)) {
          const p = this.truthPos;
          this.metrics.nearMiss.add(Math.hypot(pose.px - p.x, pose.py - p.y, pose.pz - p.z));
          if (pose.stale) this.metrics.nearMissStale++;
        }
      }
    }
  }

  // ------------------------------------------------------------------------------ Phase 4 internals

  /** The director's view of this frame, as game.ts's updateCrashContext builds it; a new run on our timeline resets it. */
  private updateDirector(session: MultiplayerSession): void {
    const c = this.dctx;
    c.net = session;
    c.events = session;
    c.you = Math.max(0, session.you);
    c.runSeed = session.timelineRunId >= 0 ? session.timelineSeed : this.sim.trafficSeed;
    const room = session.state.room;
    c.runActive = room?.phase === 'running';
    const seats = this.ownSeats, occupants = this.ownOccupants;
    seats.length = occupants.length = 1;
    seats[0] = 0;
    occupants[0] = c.you;
    if (room && room.phase === 'running') {
      for (let n = 1; n <= PASSENGER_SEATS; n++) {
        for (const p of room.players) {
          if (p.status === 'riding' && p.seat && p.seat.car === c.you && p.seat.seat === n) {
            seats.push(n);
            occupants.push(p.id);
          }
        }
      }
    }
    const runId = session.timelineRunId;
    if (runId !== this.directorRunId) {
      this.directorRunId = runId;
      this.director.resetRun();
    }
  }

  /** Once a frame, after the session's: other players' crashes and claims on our timeline (claims leave our schedule). */
  private directorFrame(session: MultiplayerSession, now: number): void {
    this.guarded('crash director', () => { this.director.frame(now, session.timelineMs(), this.dctx); });
  }

  /** The run the per-run sets belong to (run ids only grow: a late message of an older run changes nothing). */
  private p4Run(runId: number): void {
    if (runId <= this.p4RunId) return;
    this.p4RunId = runId;
    this.seenHits.clear();
    this.othersClaimed.clear();
    this.seenRemovedSize = 0;
  }

  /** After every physics step while driving: own traffic hits, and the crash (simulation's, else the bot's own detector). */
  private p4Step(session: MultiplayerSession, now: number): void {
    const s = this.sim.snapshot as P4Snapshot;
    const runId = session.appliedRunId;
    if (runId < 0) return;
    this.p4Run(runId);
    this.noteHits(s, runId, now);
    const own = this.crash;
    if (own && own.runId === runId) {
      // The detector fires on the first window over CRASH_DV; the impact's peak comes a few steps later.
      if (this.peakSteps > 0) {
        this.peakSteps--;
        own.dv = Math.max(own.dv, this.detector.push(this.fillStep(s)));
      }
      return;
    }
    const simCrash = s.crash;
    // The bot's own detector runs only during a deliberate crash (then it also measures the impact for the report).
    const armed = !s.frozen && !s.paused && !s.ghost && this.driver.crashing !== null;
    if (!armed) this.detector.reset();
    const dv = armed ? this.detector.push(this.fillStep(s)) : 0;
    if (simCrash) {
      this.crashDetected(runId, 'sim', simCrash.runMs, simCrash, armed ? Math.max(dv, this.pendingOwn?.dv ?? 0) : Number.NaN, now);
      if (armed) this.peakSteps = PEAK_STEPS;
      return;
    }
    if (!armed || dv < CRASH_DV || s.runTime * 1000 < CRASH_DETECT_GRACE_MS || this.pendingOwn) return;
    const runMs = Math.round(s.runTime * 1000);
    const report = pickCrashReport(this.detector.report(this.crashScratch));
    if (simCrash === undefined) {
      this.crashDetected(runId, 'bot', runMs, report, dv, now);
      this.peakSteps = PEAK_STEPS;
    } else {
      this.pendingOwn = { at: now, runMs, report, dv };
    }
  }

  /** The car's state this step, world coordinates, into the reused StepState. */
  private fillStep(s: SimSnapshot): StepState {
    const st = this.stepState, c = s.carCurr, v = s.velocity, w = s.angularVelocity;
    st.px = c.x; st.py = c.y; st.pz = c.z + s.originZ;
    st.qx = c.qx; st.qy = c.qy; st.qz = c.qz; st.qw = c.qw;
    st.vx = v.x; st.vy = v.y; st.vz = v.z;
    st.wx = w.x; st.wy = w.y; st.wz = w.z;
    return st;
  }

  /** Own traffic hits: snapshot.newHits (workstream B), else new ids in snapshot.removedIds that nobody else claimed. */
  private noteHits(s: P4Snapshot, runId: number, now: number): void {
    if (s.newHitCount !== undefined && s.newHits) {
      for (let i = 0; i < s.newHitCount; i++) {
        const h = s.newHits[i];
        if (this.seenHits.has(h.id)) continue;
        this.seenHits.add(h.id);
        this.addHit(runId, h.id, 'sim', clampBodyState(h.state), now);
      }
      return;
    }
    const removed = s.removedIds;
    if (removed.size < this.seenRemovedSize) this.seenRemovedSize = 0;
    if (removed.size === this.seenRemovedSize) return;
    this.seenRemovedSize = removed.size;
    for (const id of removed) {
      if (this.seenHits.has(id) || this.othersClaimed.has(id)) continue;
      this.seenHits.add(id);
      this.addHit(runId, id, 'bot', this.trafficState(id), now);
    }
  }

  private addHit(runId: number, id: number, by: 'sim' | 'bot', state: BodyState, now: number): void {
    const runMs = Math.round(this.sim.snapshot.runTime * 1000);
    this.metrics.ownHits.push({ runId, id, runMs, state, detectedBy: by, sentBy: null, detectedAt: now });
    this.log(`hit traffic car ${id} at run time ${runMs} ms`);
  }

  /** World state of a traffic body (the claim's state when the simulation does not report one). */
  private trafficState(id: number): BodyState {
    const e = this.sim.traffic.entries.get(id);
    if (!e) return clampBodyState({ px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 });
    const t = e.body.translation(), r = e.body.rotation(), v = e.body.linvel(), w = e.body.angvel();
    return clampBodyState({
      px: t.x, py: t.y, pz: t.z + this.sim.physics.originZ, qx: r.x, qy: r.y, qz: r.z, qw: r.w,
      vx: v.x, vy: v.y, vz: v.z, wx: w.x, wy: w.y, wz: w.z,
    });
  }

  private crashDetected(runId: number, by: 'sim' | 'bot', runMs: number, report: CrashReport, dv: number, now: number): OwnCrash {
    this.pendingOwn = null;
    const s = this.sim.snapshot;
    const accidental = this.driver.crashing === null;
    const cause = accidental ? this.describeImpact(report) : '';
    const c: OwnCrash = {
      runId, runMs, state: pickCrashReport(report), dv, detectedBy: by, sentBy: null, detectedAt: now, sentRunMs: Number.NaN,
      lastZ: Number.NaN, occupants: [], seats: [], seed: 0, launches: [], outSeen: false, sentAfterOut: 0, droveAgain: 0,
      accidental, cause,
    };
    this.crash = c;
    this.metrics.ownCrashes.push(c);
    this.driver.wreck();
    this.log(`crashed${accidental ? ' BY ACCIDENT' : ''} at run time ${runMs} ms (${Number.isFinite(dv) ? `Δv ${dv.toFixed(1)} m/s, ` : ''}`
      + `detected by ${by === 'sim' ? 'the simulation' : "the bot's own detector"}, ${s.speed.toFixed(1)} m/s${cause ? `; ${cause}` : ''})`);
    this.opts.onCrash?.(this);
    return c;
  }

  /**
   * What the car hit, for a crash the bot did not ask for: the lateral offset (barrier or guardrail?), the
   * impact direction, traffic it hit this step, and the nearest traffic body and ragdoll.
   */
  private describeImpact(report: CrashReport): string {
    const sim = this.sim, s = sim.snapshot, c = s.carCurr;
    const z = c.z + s.originZ;
    const off = sim.road.offsetAt(c.x, z);
    let near = '', best = Infinity;
    for (const e of sim.traffic.entries.values()) {
      const d = Math.hypot(e.curr.x - c.x, e.curr.z - c.z);
      if (d < best) { best = d; near = `traffic car ${e.id} (${e.mode}) ${d.toFixed(1)} m away, dz ${(e.curr.z - c.z).toFixed(1)} m`; }
    }
    let rag = Infinity;
    for (let i = 0; i < s.ragdollCount; i++) {
      const p = s.ragdolls[i].parts[0];
      if (p) rag = Math.min(rag, Math.hypot(p.x - c.x, p.z - c.z));
    }
    const hits: number[] = [];
    for (let i = 0; i < s.newHitCount; i++) hits.push(s.newHits[i].id);
    return `offset ${off.toFixed(1)} m from the median line, impact direction (${report.dx.toFixed(2)}, ${report.dz.toFixed(2)}), `
      + `hits this step [${hits.join(',')}], nearest ${near || 'traffic: none'}${Number.isFinite(rag) ? `, nearest ragdoll ${rag.toFixed(1)} m` : ''}, `
      + `${s.ragdollCount} ragdolls in its world`;
  }

  /** The game session sent `crash` or `claim`. */
  private sessionSent(msg: P4Message): void {
    const runId = this.session?.appliedRunId ?? -1;
    const now = this.opts.localNow();
    if (msg.t === 'crash') {
      const c = this.crash && this.crash.runId === runId ? this.crash : this.crashDetected(runId, 'sim', msg.runMs, msg.state, Number.NaN, now);
      if (c.sentBy === null) this.crashSent(c, 'game', msg.runMs, msg.state);
      else this.metrics.lateSessionCrashes++;
      return;
    }
    this.p4Run(runId);
    let h = this.metrics.ownHits.find((x) => x.runId === runId && x.id === msg.id);
    if (!h) {
      this.seenHits.add(msg.id);
      h = { runId, id: msg.id, runMs: msg.runMs, state: pickBodyState(msg.state), detectedBy: 'sim', sentBy: null, detectedAt: now };
      this.metrics.ownHits.push(h);
    }
    if (h.sentBy === null) h.sentBy = 'game';
  }

  /** The crash went out: what the crashing client computes for its own ejection (seed from its own run time). */
  private crashSent(c: OwnCrash, by: Doer, runMs: number, state: CrashReport): void {
    const run = this.room?.run ?? this.lastRun;
    c.sentBy = by;
    c.runMs = runMs;
    c.state = pickCrashReport(state);
    c.sentRunMs = this.session?.runMs() ?? Number.NaN;
    c.lastZ = this.hasLastSent ? this.lastSent.pz : Number.NaN;
    const occ = occupantsOf(this.room, this.you);
    c.occupants = occ.occupants;
    c.seats = occ.seats;
    const own = ownLaunches(run?.seed ?? 0, this.you, runMs, occ.seats, c.state);
    c.seed = own.seed;
    c.launches = own.launches;
    this.log(`crash sent by ${by === 'game' ? 'the game session' : 'the bot (the session had not sent it)'} at run time ${runMs} ms, `
      + `occupants ${c.occupants.join(',')} in seats ${c.seats.join(',')}`);
  }

  /** Every frame: the bot's fallbacks (detection, claims, crash), its status after a crash, others' claims dropped. */
  private p4Frame(now: number): void {
    const session = this.session, conn = this.conn;
    if (!session || !conn) return;
    const room = this.room;
    const run = room?.run ?? null;
    if (run) this.p4Run(run.runId);
    const pend = this.pendingOwn;
    if (pend && !this.crash) {
      const simCrash = (this.sim.snapshot as P4Snapshot).crash;
      if (simCrash) this.crashDetected(session.appliedRunId, 'sim', simCrash.runMs, simCrash, pend.dv, now);
      else if (now - pend.at >= SIM_CRASH_WAIT_MS) this.crashDetected(session.appliedRunId, 'bot', pend.runMs, pend.report, pend.dv, now);
    }
    const c = this.crash;
    const open = conn.state === 'open';
    const crashDue = open && !!c && c.sentBy === null && now - c.detectedAt >= SESSION_SEND_WAIT_MS;
    // Claims the session did not send: the bot's, before its crash (a claim from a driver who is out is ignored).
    if (open && run && (!c || c.sentBy === null) && hasCar(findPlayer(room, this.you))) {
      for (const h of this.metrics.ownHits) {
        if (h.sentBy !== null || h.runId !== run.runId || (now - h.detectedAt < SESSION_SEND_WAIT_MS && !crashDue)) continue;
        while (this.botClaimTimes.length > 0 && now - this.botClaimTimes[0] >= 1000) this.botClaimTimes.shift();
        if (this.botClaimTimes.length >= MAX_BOT_CLAIMS_PER_S) break;
        this.botClaimTimes.push(now);
        conn.sendOwn({ t: 'claim', id: h.id, runMs: h.runMs, state: h.state });
        h.sentBy = 'bot';
        this.log(`claim for traffic car ${h.id} sent by the bot (the session had not sent it)`);
      }
    }
    if (crashDue && c) {
      conn.sendOwn({ t: 'crash', runMs: c.runMs, state: c.state });
      this.crashSent(c, 'bot', c.runMs, c.state);
    }
    // After the crash: out (or the run is over: the last crash sends the room to the lobby), never driving again.
    if (c && c.sentBy !== null && room) {
      const st = this.status;
      if (!run || run.runId !== c.runId) {
        c.outSeen = true;
      } else if (st === 'driving' || st === 'paused') {
        if (c.outSeen) c.droveAgain++;
      } else if (st !== null) {
        c.outSeen = true;
      }
    }
    // Someone else's claim: dropped from this bot's schedule (by the game, else the bot calls applyClaim if it exists)?
    for (const e of this.metrics.claimEvents) {
      if (e.by === this.you || !Number.isNaN(e.droppedAt) || !run || e.runId !== run.runId) continue;
      if (this.sim.traffic.isDetached(e.id)) {
        e.droppedAt = now;
        e.droppedBy = this.botApplied.has(e) ? 'bot' : 'game';
      } else if (!this.botApplied.has(e) && now - e.localAt >= APPLY_WAIT_MS) {
        const apply = (this.sim as unknown as P4Sim).applyClaim;
        if (typeof apply === 'function') {
          this.botApplied.add(e);
          try {
            apply.call(this.sim, e.id);
          } catch (err) {
            this.recordException('applyClaim', err);
          }
        }
      }
    }
  }

  private recordCrashEvent(msg: Extract<ServerMessage, { t: 'event'; kind: 'crash' }>): void {
    const run = this.room?.run ?? this.lastRun;
    const state = pickCrashReport(msg.state);
    this.metrics.crashEvents.push({
      runId: run?.runId ?? -1, runSeed: run?.seed ?? Number.NaN, car: msg.car, at: msg.at, runMs: msg.runMs, seed: msg.seed,
      occupants: msg.occupants.slice(), seats: msg.seats.slice(), state, launches: launchesFor(msg.seed, msg.seats, state),
      localAt: this.opts.localNow(),
    });
    this.log(`crash event: car ${msg.car} at run time ${msg.runMs} ms, occupants ${msg.occupants.join(',')}, seed ${msg.seed}`);
  }

  private recordClaimEvent(msg: Extract<ServerMessage, { t: 'event'; kind: 'claim' }>): void {
    const run = this.room?.run ?? this.lastRun;
    const runId = run?.runId ?? -1;
    this.p4Run(runId);
    if (msg.by !== this.you) this.othersClaimed.add(msg.id);
    this.metrics.claimEvents.push({
      runId, id: msg.id, by: msg.by, at: msg.at, runMs: msg.runMs, state: pickBodyState(msg.state), localAt: this.opts.localNow(),
      droppedAt: Number.NaN, droppedBy: null,
    });
  }

  /** Every room snapshot: the latest run, and results when the room sends new ones. */
  private noteRoom(room: RoomSnapshot): void {
    if (room.run) this.lastRun = { ...room.run };
    const r = room.results;
    if (!r || r.length === 0) return;
    const key = JSON.stringify(r);
    if (key === this.resultsKey) return;
    this.resultsKey = key;
    this.metrics.results = { localAt: this.opts.localNow(), rows: r.map((x) => ({ ...x })) };
    this.log(`results: ${r.map((x) => `${x.id} ${x.outcome} ${x.distance.toFixed(0)} m ${(x.timeMs / 1000).toFixed(1)} s`).join(', ')}`);
  }

  /** Every sync goes through here: a snap is counted, and outside a resume or a join it is a failure. */
  private syncRunTime(seconds: number): void {
    const before = this.sim.runTime;
    const snaps = this.sim.clockSnaps;
    this.sim.syncRunTime(seconds);
    const delta = this.sim.runTime - before;
    if (this.sim.clockSnaps === snaps) return;
    if (this.inBeforeSteps && this.startedThisFrame) {
      this.metrics.joinSnaps++;
    } else if (this.framesSinceResume < RESUME_FRAMES) {
      this.metrics.resumeSnaps++;
    } else {
      this.metrics.clockSnaps++;
      if (this.metrics.snapLog.length < 5) {
        this.metrics.snapLog.push(`run ${this.run?.runId ?? '?'} at ${before.toFixed(3)} s: ${delta >= 0 ? '+' : ''}${(delta * 1000).toFixed(0)} ms`);
      }
    }
  }

  /** After coming back from a hidden tab: speed after the first frame, and how long the car stays a ghost. */
  private trackResume(now: number): void {
    const r = this.resume;
    if (!r || r.done) return;
    const s = this.sim.snapshot;
    if (Number.isNaN(r.speedAfterResume)) r.speedAfterResume = s.speed;
    if (s.ghost) {
      r.ghostMs = now - this.resumedAt;
    } else {
      r.done = true;
      this.log(`back from hiding: ${r.speedAfterResume.toFixed(1)} m/s after the first frame, ghost for ${r.ghostMs.toFixed(0)} ms`);
    }
  }

  private finishResume(): void {
    if (this.resume) this.resume.done = true;
  }

  /** Measure every remote car exactly as the session draws it this frame. */
  private measureRemotes(session: MultiplayerSession, nowMs: number, wallMs: number): void {
    const runId = this.run?.runId ?? -1;
    const room = this.room;
    const selfExcluded = this.framesSinceResume < EXCLUDE_FRAMES && this.lastHideMs > LONG_HIDE_MS;
    for (let s = 0; s < MAX_PLAYERS; s++) {
      if (s === this.you) continue;
      const r = session.remotes[s];
      const m = this.metrics.remote[s] ?? (r.visible ? this.metrics.meter(s) : null);
      if (!m) continue;
      if (!r.visible) {
        m.break();
        continue;
      }
      if (selfExcluded || this.excludeLeft[s] > 0 || this.excludedRun[s] === runId) {
        if (this.excludeLeft[s] > 0) this.excludeLeft[s]--;
        m.exclude(r.pose, nowMs, wallMs);
        continue;
      }
      // Stale time counts only while the other player is connected and driving (not paused or hidden).
      const p = findPlayer(room, s);
      const over = m.overLimit;
      m.observe(r.pose, nowMs, runId, !!p && p.connected && p.status === 'driving', wallMs);
      if (m.overLimit > over && m.overLimit <= 3) {
        this.log(`present time: car ${s} moved ${m.maxResidual.toFixed(2)} m beyond its motion at ${nowMs.toFixed(0)} ms (frame `
          + `${(wallMs - this.prevWallMs).toFixed(0)} ms, run time +${(nowMs - this.prevRenderMs).toFixed(0)} ms, physics dropped `
          + `${this.frameDropMs.toFixed(0)} ms this frame, status ${this.status}, session view ${session.viewMode})`);
      }
    }
    this.prevRenderMs = nowMs;
    this.prevWallMs = wallMs;
  }

  private recordException(where: string, e: unknown): void {
    this.exceptions++;
    if (this.exceptions > 20) return;
    const msg = `exception in ${where}: ${(e as Error)?.message ?? String(e)}`;
    this.metrics.errors.push(msg);
    this.log(msg);
  }

  private log(line: string): void {
    this.opts.log?.(`${this.opts.name}: ${line}`);
  }
}
