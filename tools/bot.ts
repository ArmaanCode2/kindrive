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
// - remote cars are measured exactly as drawn (session.remotes at the render time).
// Stated exclusion from the jump metric, for EXCLUDE_FRAMES frames: (a) after a bot comes back from
// a hide longer than LONG_HIDE_MS, it does not measure the cars it draws (its own clock has just
// jumped by the hidden time); (b) when a car's first sample arrives after more than LONG_HIDE_MS of
// silence (a hidden or dropped player coming back), the others do not measure that car (it was drawn
// faded all that time, and the tracker snaps it on purpose after 2 s of silence).
//
// Phase 3 roles. The bot does what the room says it is (its status), whatever it asked for:
// - driving: as above. It also sends its head direction at HEAD_STATE_HZ, with a deliberately wrong
//   playerId (the room must overwrite it with the sender's slot), unless the game's own session
//   already sends head frames (after workstream C is merged); and it records its own pose every frame
//   (PoseHistory), the ground truth for the riders' "near miss" metric.
// - riding / spectating: no own physics. A PlaybackView (tools/viewer.ts) runs the playback clock and
//   one interpolated tracker per car, as the game does, and every car is measured on the playback
//   timeline (residual, limit VIEW_RESIDUAL_LIMIT); a rider also compares its host car with the host
//   driver's recorded pose at the same run time. Riders send head frames too; spectators do not.
//   Stated exclusion on the playback timeline: a car is not measured while its driver is not
//   'driving' (paused, out), nor between its last sample before a silence over LONG_HIDE_MS and its
//   first sample after it, nor EXCLUDE_FRAMES frames after that.
// - Rejoining mid-run as a driver: the room sends back the last car state of the bot's own slot after
//   the welcome; the car is restored there (Simulation.restoreCar, then resumed as a ghost) instead of
//   at the spawn slot. The game's MultiplayerSession does not do this yet (workstream C), so the bot
//   does it itself after the session has applied the run, unless the session already did it through
//   RunHost.restoreCar.
//
// The bot owns no timers: whoever runs it calls advance(localNowMs) often.
import { FixedStepper } from '../src/core/fixedStep';
import { FramePacer } from '../src/core/framePacer';
import { acceptSample, SendSchedule } from '../src/game/carState';
import { MultiplayerSession, type RunHost } from '../src/game/multiplayer';
import { MAX_STEPS_PER_FRAME, START_Z, Simulation, type SimInput } from '../src/game/simulation';
import type {
  CarStateRecord, ConnectionState, HeadStateRecord, InterpolatedCarTracker, PlaybackClock, RemoteCarTracker, RoomConnection,
  RoomConnectionEvents, RoomConnectionOptions, SessionClock,
} from '../src/net/contracts';
import {
  createInterpolatedCarTracker, createPlaybackClock, createRemoteCarTracker, createRoomConnection, newCarStateRecord,
  newHeadStateRecord,
} from '../src/net/index';
import {
  BUILD_ID, HEAD_STATE_HZ, MAX_PLAYERS, ROAD_SEED, spawnSlot,
  type ClientMessage, type PlayerRole, type PlayerStatus, type RoomSnapshot, type RunInfo, type SeatRef, type ServerMessage,
} from '../src/net/protocol';
import { PHYSICS_DT } from '../src/physics/physics';
import { findPlayer, hasCar } from '../src/ui/lobbyState';
import { ROAD } from '../src/world/road';
import { BotDriver } from './driver';
import { BotMetrics, PoseHistory, type ResumeStats } from './metrics';
import { PlaybackView } from './viewer';

/** Frames after coming back from a hidden tab in which a snap is the intended resume. */
const RESUME_FRAMES = 3;
/** Hides longer than this get the stated jump-metric exclusion for EXCLUDE_FRAMES frames. */
export const LONG_HIDE_MS = 2000;
export const EXCLUDE_FRAMES = 3;
/** The bot sends its own head frames only if the game's session has sent none for this long. */
const SESSION_HEAD_QUIET_MS = 1000;
/** A car state stamped further than this behind the sender's run clock is counted (BotMetrics.backdated). */
export const BACKDATED_MS = 1000;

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
  createConnection: createRoomConnection,
  createTracker: createRemoteCarTracker,
  createPlaybackClock,
  createInterpolatedTracker: createInterpolatedCarTracker,
};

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
  /** Label for the report: this bot's socket has injected faults. */
  faults?: boolean;
  /** Build id for the hello (default BUILD_ID); a deployed server's build-id.txt for deployed runs. */
  build?: string;
  jumpLimit?: number;
  /** The recorded own pose of the driver in a slot (another bot), for the riders' near-miss metric. */
  truth?: (slot: number) => PoseHistory | null;
  log?: (line: string) => void;
}

/** Counts what the session sends and keeps a handle on the clock, around the real connection. */
class CountingConnection implements RoomConnection {
  constructor(
    private readonly inner: RoomConnection,
    private readonly onSend: (rec: CarStateRecord) => void,
    private readonly onSessionHead: () => void,
  ) {}

  get state(): ConnectionState { return this.inner.state; }
  get clock(): SessionClock { return this.inner.clock; }
  get room(): RoomSnapshot | null { return this.inner.room; }
  get you(): number { return this.inner.you; }
  connect(): void { this.inner.connect(); }
  close(): void { this.inner.close(); }
  sendControl(msg: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>): void { this.inner.sendControl(msg); }
  sendCarState(rec: CarStateRecord): void {
    if (this.inner.state === 'open') this.onSend(rec);
    this.inner.sendCarState(rec);
  }

  /** Head frames sent by the game's own session code. */
  sendHeadState(rec: HeadStateRecord): void {
    if (this.inner.state === 'open') this.onSessionHead();
    this.inner.sendHeadState(rec);
  }

  /** Head frames the bot sends itself. */
  sendBotHead(rec: HeadStateRecord): void {
    this.inner.sendHeadState(rec);
  }
}

/** Lane (0..lanes-1, our side) whose centre is nearest to world (x, z). */
function nearestLane(sim: Simulation, x: number, z: number): number {
  const off = x - sim.road.lateral(z);
  let best = 0, bestD = Infinity;
  for (let l = 0; l < ROAD.lanes; l++) {
    const d = Math.abs(off - ROAD.laneOffset(l, -1));
    if (d < bestD) { bestD = d; best = l; }
  }
  return best;
}

const isViewerStatus = (s: PlayerStatus | null) => s === 'riding' || s === 'spectating';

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
  private readonly headSchedule = new SendSchedule(HEAD_STATE_HZ);
  private readonly headRec = newHeadStateRecord();
  private sessionHeadAt = -Infinity;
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

  constructor(private readonly opts: BotOptions) {
    this.deps = opts.deps ?? netDeps;
    this.build = opts.build ?? BUILD_ID;
    this.fps = opts.fps ?? 60;
    this.pacer = new FramePacer(this.fps);
    this.driver = new BotDriver(this.sim, opts.driveSeed, 1, opts.cruise);
    this.metrics = new BotMetrics(opts.name, opts.faults ?? false, opts.jumpLimit ?? 1);
    this.metrics.fps = this.fps;
    this.view = new PlaybackView(this.deps, LONG_HIDE_MS);
    this.lastHits = this.sim.traffic.hits;
    const sim = this.sim;
    // restoreCar is not part of RunHost yet: it is there for the game's session to call once it
    // restores a rejoining driver itself (workstream C).
    const host: RunHost & { restoreCar(rec: CarStateRecord): void } = {
      snapshot: sim.snapshot,
      startRun: (seed, slot) => this.startRun(seed, slot),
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

  /** Run time on the session clock, s (NaN without an applied run or a synced clock). */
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
    this.conn?.sendControl({ t: 'leaveCar' });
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
        } else if (msg.t === 'event') {
          this.metrics.horns.push({ car: msg.car, by: msg.by, at: msg.at });
        }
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
    };
    const inner = this.deps.createConnection({ ...co, hello: { ...co.hello, build: this.build }, events, WebSocketImpl: this.opts.WebSocketImpl });
    const conn = new CountingConnection(
      inner,
      (rec) => {
        this.metrics.sent++;
        Object.assign(this.lastSent, rec);
        this.hasLastSent = true;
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
      () => { this.sessionHeadAt = this.opts.localNow(); },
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

    if (!session.driving && this.viewing) {
      this.viewFrame(session, now, frameSeconds * 1000);
      return;
    }
    if (this.wasViewing) {
      this.wasViewing = false;
      for (let i = 0; i < MAX_PLAYERS; i++) this.metrics.view[i]?.break();
    }

    const plan = this.stepper.advance(frameSeconds);
    this.metrics.droppedMs += plan.droppedSeconds * 1000;
    const drive = session.driving;
    for (let i = 0; i < plan.steps; i++) {
      let input = this.idle;
      if (drive && !sim.snapshot.frozen) {
        this.driver.control(PHYSICS_DT, this.input);
        input = this.input;
      }
      sim.step(input);
      this.metrics.steps++;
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
    session.afterSteps(tRender);

    if (drive) {
      // After afterSteps: the run time the car state just sent carries, and the same pose.
      const s = sim.snapshot;
      if (!s.frozen && !s.paused) {
        const c = s.carCurr;
        this.history.record(session.appliedRunId, s.runTime * 1000, c.x, c.y, c.z + s.originZ);
      }
      if (this.status === 'driving') this.sendHead(now);
    }

    this.trackResume(now);
    this.measureRemotes(session, tRender * 1000, now);
    if (this.framesSinceResume < Infinity) this.framesSinceResume++;
  }

  private startRun(seed: number, slot: number): void {
    const run = this.session?.state.room?.run;
    this.sim.restartRun(seed, slot);
    this.stepper.reset();
    this.driver.reset(spawnSlot(slot).lane);
    this.history.clear();
    this.startedThisFrame = true;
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
    const spawn = sim.road.pointAt(START_Z + slot.zOffset, ROAD.laneOffset(slot.lane, -1));
    const before = this.positionBeforeDrop;
    const fromLastSent = before ? Math.hypot(x - before.x, y - before.y, z - before.z) : Number.NaN;
    const fromSpawn = Math.hypot(x - spawn.x, z - spawn.z);
    this.metrics.restores.push({ fromLastSent, fromSpawn, afterWelcomeMs: now - this.welcomeAt, z, bySession });
    this.log(`car restored from the room's stored state${bySession ? ' (by the session)' : ''}: z ${z.toFixed(1)} m, `
      + `${fromLastSent.toFixed(1)} m from its last sent position, ${fromSpawn.toFixed(0)} m from its spawn`);
  }

  /** Head direction at HEAD_STATE_HZ, unless the game's own session sends it. */
  private sendHead(now: number): void {
    const conn = this.conn;
    if (!conn || conn.state !== 'open' || now - this.sessionHeadAt < SESSION_HEAD_QUIET_MS) return;
    if (!this.headSchedule.due(now)) return;
    const t = now / 1000;
    const me = this.you;
    this.headRec.playerId = (me + 1) % MAX_PLAYERS; // deliberately not our slot: the room must overwrite it
    this.headRec.yaw = 0.8 * Math.sin(0.9 * t + me);
    this.headRec.pitch = 0.2 * Math.sin(0.5 * t + me);
    conn.sendBotHead(this.headRec);
    this.metrics.headSent++;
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
    if (status === 'riding') this.sendHead(now); // whether or not the view can run
    const room = this.room;
    const run = room?.run;
    const present = this.presentRunMs();
    if (!room || !run || Number.isNaN(present) || !this.viewBegin()) return;
    this.metrics.viewFrames++;
    const me = this.you;
    for (let i = 0; i < MAX_PLAYERS; i++) this.showCar[i] = i !== me && hasCar(findPlayer(room, i));
    const playback = this.view.frame(present, frameMs, this.showCar);
    if (this.view.error) {
      this.viewBegin();
      return;
    }
    if (present >= 0) {
      const d = this.view.delayMs;
      if (d < this.metrics.delayMin) this.metrics.delayMin = d;
      if (d > this.metrics.delayMax) this.metrics.delayMax = d;
    }
    const t = Math.max(0, playback);
    this.guarded('afterSteps', () => session.afterSteps(t / 1000));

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
      if (selfExcluded || this.excludeLeft[s] > 0) {
        if (this.excludeLeft[s] > 0) this.excludeLeft[s]--;
        m.exclude(r.pose, nowMs, wallMs);
        continue;
      }
      // Stale time counts only while the other player is connected and driving (not paused or hidden).
      const p = findPlayer(room, s);
      m.observe(r.pose, nowMs, runId, !!p && p.connected && p.status === 'driving', wallMs);
    }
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
