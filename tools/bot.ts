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
// The bot owns no timers: whoever runs it calls advance(localNowMs) often.
import { FixedStepper } from '../src/core/fixedStep';
import { FramePacer } from '../src/core/framePacer';
import { acceptSample } from '../src/game/carState';
import { MultiplayerSession, type RunHost } from '../src/game/multiplayer';
import { MAX_STEPS_PER_FRAME, Simulation, type SimInput } from '../src/game/simulation';
import type {
  CarStateRecord, ConnectionState, RemoteCarTracker, RoomConnection, RoomConnectionEvents, RoomConnectionOptions,
  SessionClock,
 HeadStateRecord, } from '../src/net/contracts';
import { createRemoteCarTracker, createRoomConnection } from '../src/net/index';
import {
  BUILD_ID, MAX_PLAYERS, ROAD_SEED, spawnSlot,
  type ClientMessage, type PlayerStatus, type RoomSnapshot, type RunInfo, type ServerMessage,
} from '../src/net/protocol';
import { PHYSICS_DT } from '../src/physics/physics';
import { findPlayer } from '../src/ui/lobbyState';
import { BotDriver } from './driver';
import { BotMetrics, type ResumeStats } from './metrics';

/** Frames after coming back from a hidden tab in which a snap is the intended resume. */
const RESUME_FRAMES = 3;
/** Hides longer than this get the stated jump-metric exclusion for EXCLUDE_FRAMES frames. */
export const LONG_HIDE_MS = 2000;
export const EXCLUDE_FRAMES = 3;

/** Network factories, injectable so the bot can be tested against fakes. */
export interface BotDeps {
  createConnection(opts: RoomConnectionOptions): RoomConnection;
  createTracker(): RemoteCarTracker;
}

/** The real client network layer (src/net). */
export const netDeps: BotDeps = {
  createConnection: createRoomConnection,
  createTracker: createRemoteCarTracker,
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
  log?: (line: string) => void;
}

/** Counts what the session sends and keeps a handle on the clock, around the real connection. */
class CountingConnection implements RoomConnection {
  constructor(private readonly inner: RoomConnection, private readonly onSend: () => void) {}
  get state(): ConnectionState { return this.inner.state; }
  get clock(): SessionClock { return this.inner.clock; }
  get room(): RoomSnapshot | null { return this.inner.room; }
  get you(): number { return this.inner.you; }
  connect(): void { this.inner.connect(); }
  close(): void { this.inner.close(); }
  sendControl(msg: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>): void { this.inner.sendControl(msg); }
  sendCarState(rec: CarStateRecord): void {
    if (this.inner.state === 'open') this.onSend();
    this.inner.sendCarState(rec);
  }

  sendHeadState(rec: HeadStateRecord): void {
    this.inner.sendHeadState(rec);
  }
}

export class Bot {
  readonly sim = new Simulation(ROAD_SEED);
  readonly driver: BotDriver;
  readonly metrics: BotMetrics;
  readonly fps: number;
  connState: ConnectionState = 'closed';
  /** Emulated hidden tab: no frames until shown again. */
  hidden = false;
  /** Gone silent: connection closed on purpose, no frames. */
  silent = false;
  private session: MultiplayerSession | null = null;
  private conn: RoomConnection | null = null;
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

  constructor(private readonly opts: BotOptions) {
    this.deps = opts.deps ?? netDeps;
    this.build = opts.build ?? BUILD_ID;
    this.fps = opts.fps ?? 60;
    this.pacer = new FramePacer(this.fps);
    this.driver = new BotDriver(this.sim, opts.driveSeed, 1, opts.cruise);
    this.metrics = new BotMetrics(opts.name, opts.faults ?? false, opts.jumpLimit ?? 1);
    this.metrics.fps = this.fps;
    this.lastHits = this.sim.traffic.hits;
    const sim = this.sim;
    this.host = {
      snapshot: sim.snapshot,
      startRun: (seed, slot) => this.startRun(seed, slot),
      setClockFrozen: (frozen) => sim.setClockFrozen(frozen),
      syncRunTime: (seconds) => this.syncRunTime(seconds),
      setPaused: (paused, pausedForSeconds) => sim.setPaused(paused, pausedForSeconds),
    };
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

  /** In the current run with a car (as the game decides it). */
  get driving(): boolean {
    return !this.silent && !!this.session?.driving;
  }

  /** The run applied to the simulation, or null. */
  get run(): RunInfo | null {
    const run = this.room?.run;
    return run && this.session && run.runId === this.session.appliedRunId ? run : null;
  }

  /** Run time on the session clock, s (NaN without an applied run or a synced clock). */
  runTimeSec(): number {
    return (this.session?.runMs() ?? Number.NaN) / 1000;
  }

  statusOf(slot: number): PlayerStatus | null {
    return findPlayer(this.room, slot)?.status ?? null;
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
    const s = this.session;
    this.session = null;
    this.conn = null;
    this.connState = 'closed';
    s?.close();
    for (let i = 0; i < MAX_PLAYERS; i++) this.metrics.remote[i]?.break();
  }

  /** Come back with a new connection and the same clientId (the server should return the same slot). */
  rejoin(): void {
    this.log('rejoining with the same clientId');
    this.silent = false;
    this.failureSeen = false;
    this.metrics.rejoins++;
    this.open();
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
        }
        if (msg.t === 'welcome') {
          this.metrics.slot = msg.you;
          this.log(`welcome: slot ${msg.you}, ${msg.room.players.length} players, phase ${msg.room.phase}`);
          msg = { ...msg, room: presentBuild(msg.room) };
        } else if (msg.t === 'room') {
          msg = { ...msg, room: presentBuild(msg.room) };
        }
        this.guarded('onMessage', () => ev.onMessage(msg));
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
        try { ev.onCarState(rec); } catch (e) { this.recordException('onCarState', e); }
      },
      onHeadState: (rec) => {
        if (!current()) return;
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
    const conn = new CountingConnection(inner, () => { this.metrics.sent++; });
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

    this.trackResume(now);
    this.measureRemotes(session, tRender * 1000, now);
    if (this.framesSinceResume < Infinity) this.framesSinceResume++;
  }

  private startRun(seed: number, slot: number): void {
    const run = this.session?.state.room?.run;
    this.sim.restartRun(seed, slot);
    this.stepper.reset();
    this.driver.reset(spawnSlot(slot).lane);
    this.startedThisFrame = true;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      this.metrics.remote[i]?.break();
      this.lastCarAt[i] = Number.NaN;
      this.excludeLeft[i] = 0;
    }
    this.metrics.runs.push({ runId: run?.runId ?? -1, seed });
    this.log(`run ${run?.runId ?? '?'} (seed ${seed}) from slot ${slot}`);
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
