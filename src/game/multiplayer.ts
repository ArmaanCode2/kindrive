// One multiplayer session: the room connection, the lobby state (the pure reducer in
// ui/lobbyState.ts), remote car trackers, and what a shared run does to the simulation each frame:
//   beforeSteps: start a new run on our spawn slot (restartRun), hold the clock during the countdown,
//                hold the car (pause) whenever we are not driving or the connection is down, and put a
//                rejoining driver's car back where the room last saw it;
//   afterSteps:  keep the run clock on the session clock, send our car state at CAR_STATE_HZ and our head
//                direction at HEAD_STATE_HZ, sample every other car, and play due events (the horn).
//
// Two timelines (plan 5.9). A driver sees the other cars extrapolated to the present (RemoteCarTracker).
// Riders and spectators have no car of their own: they watch the whole world on the playback timeline
// (PlaybackClock, 80-1000 ms in the past, adapting to the link) with every car interpolated between real samples
// (InterpolatedCarTracker); the game draws traffic and plays events at that same time. The playback
// pieces are created the first time this client watches, never for a driver.
//
// No DOM and no three.js: the game passes visibility in and reads `remotes`, `heads` and the view.
// Per-frame paths do not allocate (reused records, preallocated poses, indexed loops).
import type {
  CarStateRecord, InterpolatedCarTracker, PlaybackClock, RemoteCarTracker, RemotePose, RoomConnection, RoomConnectionOptions,
} from '../net/contracts';
import {
  createInterpolatedCarTracker, createPlaybackClock, createRemoteCarTracker, createRoomConnection, newCarStateRecord,
  newHeadStateRecord,
} from '../net/index';
import {
  BUILD_ID, CAR_FLAG, CAR_STATE_HZ, HEAD_STATE_HZ, MAX_PLAYERS, PROTOCOL_VERSION, type PlayerRole, type RoomSnapshot,
  type SeatRef, type ServerMessage,
} from '../net/protocol';
import {
  findPlayer, hasCar, initialLobbyState, lobbyReducer, runToStart, viewModeOf, type LobbyAction, type LobbyState, type ViewMode,
} from '../ui/lobbyState';
import { acceptSample, fillCarState, SendSchedule } from './carState';
import { smoothAngle, type HeadAngles } from './look';
import type { SimSnapshot } from './snapshot';
import { driverIds, SpectatorTarget } from './spectate';
import { EventQueue, eventRunMs } from './timeline';

/** What the session drives: the game's simulation plus the game-level resets of a new run. */
export interface RunHost {
  readonly snapshot: SimSnapshot;
  /** sim.restartRun(seed, slot) plus the renderer's resets (chunks, stepper, cameras). */
  startRun(seed: number, slot: number): void;
  setClockFrozen(frozen: boolean): void;
  syncRunTime(seconds: number): void;
  /** On resume, `pausedForSeconds` is how long the pause lasted in real time (see Simulation.setPaused). */
  setPaused(paused: boolean, pausedForSeconds?: number): void;
  /**
   * P3 rejoin: put the car at the room's last known state of it (Simulation.restoreCar plus the
   * renderer's resets). Optional: without it a rejoining driver starts from the spawn slot.
   */
  restoreCar?(state: CarStateRecord): void;
}

export interface SessionOptions {
  code: string;
  /** Full WebSocket URL of the room. */
  url: string;
  nickname: string;
  clientId: string;
  host: RunHost;
  /** Monotonic local clock, ms (performance.now by default). */
  localNow?: () => number;
  createConnection?: (opts: RoomConnectionOptions) => RoomConnection;
  createTracker?: () => RemoteCarTracker;
  /** Riders and spectators (P3): one per watched car. Created only once this client watches. */
  createInterpolatedTracker?: () => InterpolatedCarTracker;
  /** Riders and spectators (P3): the delayed playback timeline. Created only once this client watches. */
  createPlaybackClock?: () => PlaybackClock;
  onChange?: (state: LobbyState) => void;
}

/** Another player's car as it should be drawn this frame. */
export interface RemoteCar {
  visible: boolean;
  /** Stale ("connection lost") or a ghost (paused, or just resumed). */
  faded: boolean;
  readonly pose: RemotePose;
}

/** Don't repeat the same pause message more often than this while the room catches up. */
const PAUSE_RESEND_MS = 1000;
const FADE_FLAGS = CAR_FLAG.GHOST | CAR_FLAG.PAUSED;
/**
 * A remote car is drawn faded ("connection lost") only once its tracker has reported stale this long
 * without a break: under ordinary latency `stale` flips on and off, and the car would flicker.
 */
const STALE_FADE_MS = 300;
/** The room drops honks closer together than this; so do we, so a local honk is always one others hear. */
const HORN_GAP_MS = 300;
/**
 * A rejoining driver's stored car state is applied up to this long after the run was put on the
 * simulation; later, the car has been driven from the spawn slot and a jump back would be worse.
 */
const RESTORE_WINDOW_MS = 1500;
/** Head direction: at most HEAD_STATE_HZ (1 ms slack for frame timestamps), and re-sent this often unchanged. */
const HEAD_MIN_GAP_MS = 1000 / HEAD_STATE_HZ - 1;
const HEAD_KEEPALIVE_MS = 2000;
/** A joining viewer waits this long for a live car sample before drawing cars at their stored states. */
export const VIEW_WAIT_LIVE_MS = 1000;
/** Steps of the HEAD_STATE frame's i8 angles (protocol.ts): a change smaller than one step isn't sent. */
const HEAD_YAW_STEPS = 127 / Math.PI;
const HEAD_PITCH_STEPS = 127 / (Math.PI / 2);

const newPose = (): RemotePose => ({
  px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false,
});

export class MultiplayerSession {
  state: LobbyState;
  /** Called after every state change (not every frame). */
  onChange: (state: LobbyState) => void;
  /** A car honked (player id of its driver): play the horn now. Own honks are played on the press. */
  onHorn: (car: number) => void = () => {};
  /** Indexed by slot. Own slot and empty slots stay invisible. */
  readonly remotes: RemoteCar[];
  /** Every player's head direction as drawn (smoothed toward what they send), by slot. */
  readonly heads: HeadAngles[] = [];
  /** Own head direction, set by the game every frame; sent at HEAD_STATE_HZ while driving or riding. */
  readonly ownHead: HeadAngles = { yaw: 0, pitch: 0 };
  /** Run currently applied to the simulation (-1: none). */
  appliedRunId = -1;
  /** Playback run time of this frame (riders and spectators), ms; NaN otherwise. */
  playbackMs = Number.NaN;
  private conn: RoomConnection | null = null;
  private readonly trackers: (RemoteCarTracker | null)[] = [];
  private hidden = false;
  private readonly localNow: () => number;
  private readonly schedule = new SendSchedule(CAR_STATE_HZ);
  private readonly record: CarStateRecord = newCarStateRecord();
  private lastPauseSent: boolean | null = null;
  private lastPauseAt = -Infinity;
  /** Paused state last given to the simulation, and since when (local ms). */
  private simPaused = false;
  private simPausedSince = 0;
  /** Per slot: local time the remote car turned stale (-1: not stale). */
  private readonly staleSince: number[] = [];
  // ---- P3
  private mode: ViewMode = 'none';
  private readonly target = new SpectatorTarget();
  private readonly drivers: number[] = [];
  private driverCount = 0;
  /** Playback pieces, created the first time this client watches. */
  private playback: PlaybackClock | null = null;
  /** The playback clock has observed a live sample this run (its time is meaningful). */
  private liveSeen = false;
  /** Local time the viewer started waiting for a live sample (NaN: not waiting). */
  private viewWaitSince = Number.NaN;
  private readonly interps: InterpolatedCarTracker[] = [];
  /** The playback pieces could not be created: viewers fall back to the present-time trackers. */
  private playbackFailed = false;
  private lastFrameAt = Number.NaN;
  private readonly events = new EventQueue();
  private readonly playHorn = (car: number): void => this.onHorn(car);
  private hornAt = -Infinity;
  private readonly headTargets: HeadAngles[] = [];
  private readonly headRecord = newHeadStateRecord();
  /** Head direction last sent, in the frame's i8 steps (NaN: send at the next chance), and when. */
  private headSentYaw = Number.NaN;
  private headSentPitch = Number.NaN;
  private headSentAt = -Infinity;
  /**
   * Other cars' states that arrived before the clock synced (the room replays every car's last state
   * right after a welcome; a paused or disconnected driver sends nothing newer): the newest per slot,
   * with the run it belongs to (-1: none kept). Pushed to the trackers once the clock is known.
   */
  private readonly keptRecords: CarStateRecord[] = [];
  private readonly keptRunIds: number[] = [];
  private keptCount = 0;
  // Rejoin: the room's last state of our own car, waiting to be applied.
  private restoreRunId = -1;
  private restoreDeadline = Number.NaN;
  private restorePending = false;
  private readonly restoreRecord: CarStateRecord = newCarStateRecord();

  constructor(private readonly opts: SessionOptions) {
    this.state = initialLobbyState(opts.code);
    this.onChange = opts.onChange ?? (() => {});
    this.localNow = opts.localNow ?? (() => performance.now());
    this.remotes = [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      this.remotes.push({ visible: false, faded: false, pose: newPose() });
      this.trackers.push(null);
      this.staleSince.push(-1);
      this.heads.push({ yaw: 0, pitch: 0 });
      this.headTargets.push({ yaw: 0, pitch: 0 });
      this.drivers.push(-1);
      this.keptRecords.push(newCarStateRecord());
      this.keptRunIds.push(-1);
    }
  }

  get code(): string { return this.opts.code; }
  get you(): number { return this.state.you; }

  /** True while the local car is in the current run (input goes to the car). */
  get driving(): boolean {
    const s = this.state;
    const run = s.room?.run;
    return !s.failure && s.room?.phase === 'running' && !!run && run.runId === this.appliedRunId && hasCar(findPlayer(s.room, s.you));
  }

  /** How this client takes part in the run: drive, ride, spectate, or none (lobby). */
  get viewMode(): ViewMode { return this.mode; }

  /** Riding or spectating: no car of our own; the world is drawn on the playback timeline. */
  get viewing(): boolean { return this.mode === 'ride' || this.mode === 'spectate'; }

  /** The car the camera follows: our own (drive), the host car (ride), the target (spectate); -1 none. */
  get watchedCar(): number {
    switch (this.mode) {
      case 'drive': return this.state.you;
      case 'ride': return findPlayer(this.state.room, this.state.you)?.seat?.car ?? -1;
      case 'spectate': return this.target.target;
      default: return -1;
    }
  }

  /** Seat the camera sits in when in cockpit view: ours when riding, the driver's otherwise. */
  get watchedSeat(): number {
    return this.mode === 'ride' ? findPlayer(this.state.room, this.state.you)?.seat?.seat ?? 0 : 0;
  }

  /** Spectator: the camera holds on a car whose driver just went out. */
  get holdingTarget(): boolean { return this.mode === 'spectate' && this.target.holding; }

  /** The car we are in (driver id): our own while driving, the host car while riding; -1 otherwise. */
  myCar(): number {
    const me = findPlayer(this.state.room, this.state.you);
    if (!me || this.state.room?.phase !== 'running') return -1;
    if (hasCar(me)) return me.id;
    if (me.status === 'riding' && me.seat && hasCar(findPlayer(this.state.room, me.seat.car))) return me.seat.car;
    return -1;
  }

  /** Hazard lights of driver `car`'s car, from the room. */
  carHazards(car: number): boolean {
    return findPlayer(this.state.room, car)?.hazards ?? false;
  }

  connect(): void {
    if (this.conn) return;
    const o = this.opts;
    try {
      this.conn = (o.createConnection ?? createRoomConnection)({
        url: o.url,
        hello: { t: 'hello', v: PROTOCOL_VERSION, nickname: o.nickname, clientId: o.clientId, build: BUILD_ID },
        localNow: this.localNow,
        events: {
          onMessage: (msg) => {
            if (msg.t === 'event') this.onEvent(msg);
            else this.dispatch({ type: 'message', msg });
          },
          onCarState: (rec) => this.onCarState(rec),
          onHeadState: (rec) => {
            const id = rec.playerId;
            if (id === this.state.you || id < 0 || id >= MAX_PLAYERS) return;
            const h = this.headTargets[id];
            h.yaw = Number.isFinite(rec.yaw) ? rec.yaw : 0;
            h.pitch = Number.isFinite(rec.pitch) ? rec.pitch : 0;
          },
          onStateChange: (state) => {
            this.dispatch({ type: 'connection', state });
            if (state === 'open') {
              this.syncPause(true); // the room may have marked us paused while away
              this.forgetHeadSent(); // others get our head direction again at once
            }
          },
          onFatal: (code, message) => this.dispatch({ type: 'fatal', code, message }),
        },
      });
      this.conn.connect();
    } catch (err) {
      const conn = this.conn;
      this.conn = null;
      try { conn?.close(); } catch { /* already broken */ }
      this.dispatch({ type: 'failed', message: err instanceof Error ? err.message : String(err) });
    }
  }

  close(): void {
    const conn = this.conn;
    this.conn = null;
    conn?.close();
    for (const r of this.remotes) r.visible = false;
  }

  /** Run time now on the session clock, ms (negative during the countdown); NaN without an applied run. */
  runMs(): number {
    const run = this.state.room?.run;
    if (!run || run.runId !== this.appliedRunId) return Number.NaN;
    return this.presentRunMs();
  }

  /** Present run time of the room's current run on the session clock (any role), ms; NaN without one. */
  presentRunMs(): number {
    const run = this.state.room?.run;
    const conn = this.conn;
    if (!run || this.state.room?.phase !== 'running' || !conn || !conn.clock.synced) return Number.NaN;
    return conn.clock.now() - run.t0;
  }

  /** Run time for the countdown label: drivers on their applied run, riders and spectators on the room's. */
  countdownRunMs(): number {
    if (this.driving) return this.runMs();
    return this.viewing ? this.presentRunMs() : Number.NaN;
  }

  /** The run time the world is drawn at: playback for riders and spectators, the present for drivers. */
  timelineMs(): number {
    return this.viewing ? this.playbackMs : this.runMs();
  }

  /** Tab hidden or shown. Acts at once: a hidden tab gets no more animation frames. */
  setHidden(hidden: boolean): void {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    this.applyPaused();
    this.syncPause(true); // every change goes out, even if the room hasn't confirmed the previous one
    const conn = this.conn;
    if (hidden && conn && conn.state === 'open' && this.driving) {
      // One last frame with the PAUSED flag, so the others stop extrapolating our car.
      fillCarState(this.opts.host.snapshot, this.state.you, this.record);
      conn.sendCarState(this.record);
    }
  }

  toggleReady(): void {
    const s = this.state;
    const me = findPlayer(s.room, s.you);
    if (!me || !this.conn || s.failure || s.room?.phase !== 'lobby') return;
    this.conn.sendControl({ t: 'ready', ready: !me.ready });
  }

  /**
   * R in multiplayer: press restart, or take the press back. The room decides; we only ask. Not during
   * the countdown (the room ignores presses then).
   */
  toggleRestart(): void {
    const s = this.state;
    const me = findPlayer(s.room, s.you);
    if (!me || !this.conn || s.failure || s.room?.phase !== 'running') return;
    if (this.presentRunMs() < 0) return;
    this.conn.sendControl({ t: 'restart', press: !me.restart });
  }

  /** Ask for a role (P3): driver (lobby only), a seat in a driver's car, or spectator. The room may refuse. */
  chooseRole(role: PlayerRole, seat?: SeatRef): void {
    const conn = this.conn;
    if (!conn || this.state.failure) return;
    // Clear the old refusal first: a refusal of this request may arrive before sendControl returns.
    this.dispatch({ type: 'roleRequested', role });
    conn.sendControl(role === 'passenger' && seat ? { t: 'role', role, seat: { car: seat.car, seat: seat.seat } } : { t: 'role', role });
  }

  /** Give up the car for this run (P3): out until the next run; passengers become spectators. */
  leaveCar(): void {
    const me = findPlayer(this.state.room, this.state.you);
    if (!this.conn || this.state.failure || this.state.room?.phase !== 'running' || !hasCar(me)) return;
    this.conn.sendControl({ t: 'leaveCar' });
  }

  /** H: honk the car we drive or ride in. Plays at once locally; false if there is no car or too soon. */
  horn(): boolean {
    const conn = this.conn;
    const car = this.myCar();
    if (car < 0 || !conn || conn.state !== 'open') return false;
    const now = this.localNow();
    if (now - this.hornAt < HORN_GAP_MS) return false;
    this.hornAt = now;
    conn.sendControl({ t: 'horn' });
    this.onHorn(car);
    return true;
  }

  /** G: hazard lights of the car we drive or ride in, on <-> off. */
  toggleHazards(): void {
    const car = this.myCar();
    if (car < 0 || !this.conn) return;
    this.conn.sendControl({ t: 'hazards', on: !this.carHazards(car) });
  }

  /** Spectators: `]` (1) or `[` (-1) to the next or previous driver. */
  cycleTarget(dir: 1 | -1): void {
    if (this.mode === 'spectate') this.target.cycle(this.drivers, this.driverCount, dir);
  }

  /** Spectators: watch driver `id` (a click on their name). Ignored for players without a car. */
  watchTarget(id: number): void {
    if (this.mode !== 'spectate') return;
    for (let i = 0; i < this.driverCount; i++) {
      if (this.drivers[i] === id) {
        this.target.set(id);
        return;
      }
    }
  }

  /**
   * Before the frame's physics steps. `canStart` is false while the game can't take a run yet
   * (the start-up benchmark); the run is applied on the first frame it can be.
   */
  beforeSteps(canStart: boolean): void {
    const host = this.opts.host;
    const conn = this.conn;
    const run = runToStart(this.state, this.appliedRunId);
    if (run && canStart && conn && conn.clock.synced) {
      host.startRun(run.seed, this.state.you);
      this.appliedRunId = run.runId;
      this.schedule.reset();
      this.simPaused = false; // restartRun cleared the simulation's pause
      if (run.runId === this.restoreRunId) this.restoreDeadline = this.localNow() + RESTORE_WINDOW_MS;
      const ms = this.runMs();
      if (ms > 0) {
        // A run already under way (reload, or applied late): jump to the shared time first, then
        // pause and resume, so the car comes in as a ghost (RESUME_GHOST_MS, and until no traffic is
        // near) instead of solid among traffic re-created at the new time.
        host.setClockFrozen(false);
        host.syncRunTime(ms / 1000);
        host.setPaused(true);
        host.setPaused(false);
      }
    }
    this.applyRestore();
    const driving = this.driving;
    host.setClockFrozen(driving && this.runMs() < 0);
    this.applyPaused();
  }

  /** After the physics steps. `renderRunSeconds` is the run time the frame is drawn at (drivers). */
  afterSteps(renderRunSeconds: number): void {
    const conn = this.conn;
    const now = this.localNow();
    const frameMs = Number.isFinite(this.lastFrameAt) ? Math.max(0, now - this.lastFrameAt) : 0;
    this.lastFrameAt = now;
    if (conn && this.driving) {
      const host = this.opts.host;
      const runMs = this.runMs();
      if (runMs >= 0) host.syncRunTime(runMs / 1000);
      if (conn.state === 'open' && this.schedule.due(now)) {
        fillCarState(host.snapshot, this.state.you, this.record);
        conn.sendCarState(this.record);
      }
    }
    if (this.mode === 'spectate') this.target.update(this.drivers, this.driverCount, now);
    if (this.viewing) this.ensurePlayback();
    this.flushKept();
    if (this.viewing) this.sampleForViewer(frameMs);
    else {
      this.playbackMs = Number.NaN;
      this.sampleRemotes(renderRunSeconds * 1000);
    }
    this.sendHead(now);
    this.smoothHeads(frameMs / 1000);
    this.events.drain(this.timelineMs(), this.playHorn);
  }

  private wantPaused(): boolean {
    return this.hidden || !this.driving || !this.conn || this.conn.state !== 'open';
  }

  /**
   * Pause or resume the simulation's car. A resume carries how long the pause lasted (local clock),
   * so the simulation can brake the part it never stepped through (a hidden tab runs no frames).
   */
  private applyPaused(): void {
    const want = this.wantPaused();
    const host = this.opts.host;
    if (want === this.simPaused) {
      host.setPaused(want); // a no-op unless something reset the simulation behind our back
      return;
    }
    const now = this.localNow();
    this.simPaused = want;
    if (want) {
      this.simPausedSince = now;
      host.setPaused(true);
    } else {
      host.setPaused(false, Math.max(0, now - this.simPausedSince) / 1000);
    }
  }

  /**
   * Rejoin: once the run is on the simulation, put the car at the room's last state of it and resume it
   * as a ghost (pause, then resume with no paused time to brake). Only within RESTORE_WINDOW_MS.
   */
  private applyRestore(): void {
    if (this.restoreRunId < 0 || this.appliedRunId !== this.restoreRunId) return;
    const host = this.opts.host;
    if (this.restorePending && host.restoreCar && this.driving) {
      // The run is applied, so the clock is synced: a frame from an earlier, longer run is dropped here.
      const present = this.presentRunMs();
      if (acceptSample(this.restoreRecord.runMs, present)) {
        host.restoreCar(this.restoreRecord);
        // Resume as a ghost, braking for the time the car was away (as after a hidden tab).
        host.setPaused(true);
        host.setPaused(false, Math.max(0, (present - this.restoreRecord.runMs) / 1000));
        this.simPaused = false;
      }
      this.endRestore();
    } else if (this.localNow() > this.restoreDeadline) {
      this.endRestore();
    }
  }

  private endRestore(): void {
    this.restoreRunId = -1;
    this.restorePending = false;
    this.restoreDeadline = Number.NaN;
  }

  private dispatch(action: LobbyAction): void {
    const prev = this.state;
    if (action.type === 'message' && action.msg.t === 'welcome') this.onWelcome(action.msg);
    const next = lobbyReducer(prev, action);
    if (next === prev) return;
    this.state = next;
    if (runIdOf(next.room) !== runIdOf(prev.room)) this.resetTrackers();
    if (next.failure && !prev.failure) this.conn?.close();
    if (next.room !== prev.room) this.driverCount = next.room ? driverIds(next.room.players, this.drivers) : 0;
    const prevMode = this.mode;
    this.mode = viewModeOf(next);
    if (this.mode !== prevMode) this.forgetHeadSent();
    if (prevMode === 'ride' && this.mode === 'spectate') {
      // The host car went out: keep watching it (the 3 s hold), then the next driver.
      const seat = findPlayer(prev.room, prev.you)?.seat;
      if (seat) this.target.set(seat.car);
    }
    this.syncPause(false);
    this.onChange(next);
  }

  /** A welcome into a run this session has not applied yet: the room may send our own car's state next. */
  private onWelcome(msg: Extract<ServerMessage, { t: 'welcome' }>): void {
    const run = msg.room.run;
    this.endRestore();
    if (msg.room.phase === 'running' && run && run.runId !== this.appliedRunId) this.restoreRunId = run.runId;
  }

  /** Tell the room when our pause state differs from what it shows for us. */
  private syncPause(force: boolean): void {
    const conn = this.conn;
    const s = this.state;
    if (!conn || conn.state !== 'open' || s.failure || s.room?.phase !== 'running') return;
    const me = findPlayer(s.room, s.you);
    if (!me || !hasCar(me)) return;
    const want = this.hidden;
    if (!force && want === (me.status === 'paused')) return;
    const now = this.localNow();
    if (!force && want === this.lastPauseSent && now - this.lastPauseAt < PAUSE_RESEND_MS) return;
    conn.sendControl({ t: 'pause', paused: want });
    this.lastPauseSent = want;
    this.lastPauseAt = now;
  }

  private onEvent(msg: Extract<ServerMessage, { t: 'event' }>): void {
    const run = this.state.room?.run;
    if (msg.kind !== 'horn' || !run || msg.by === this.state.you) return; // own honks played on the press
    if (msg.car < 0 || msg.car >= MAX_PLAYERS) return;
    this.events.push(eventRunMs(msg.at, run.t0), msg.car);
  }

  private onCarState(rec: CarStateRecord): void {
    const s = this.state;
    const room = s.room;
    const run = room?.run;
    const conn = this.conn;
    if (!room || !run || room.phase !== 'running' || !conn) return;
    const id = rec.playerId;
    if (id < 0 || id >= MAX_PLAYERS) return;
    if (id === s.you) {
      // Sent right after the welcome, before the first pong: kept now, checked against the clock later.
      this.keepForRestore(rec, run.runId);
      return;
    }
    if (!conn.clock.synced) {
      this.keepRecord(rec, run.runId);
      return;
    }
    this.flushKept();
    this.ingest(rec, true);
  }

  /** A car state with the clock known: into the trackers (and, when `live`, the playback clock's lateness). */
  private ingest(rec: CarStateRecord, live: boolean): void {
    const s = this.state;
    const room = s.room;
    const run = room?.run;
    const conn = this.conn;
    if (!room || !run || !conn) return;
    const id = rec.playerId;
    const present = conn.clock.now() - run.t0;
    const me = findPlayer(room, s.you);
    if (!me || me.status === 'lobby') return;
    if (!acceptSample(rec.runMs, present)) return; // a late frame from the previous run
    let tracker = this.trackers[id];
    if (!tracker) tracker = this.trackers[id] = (this.opts.createTracker ?? createRemoteCarTracker)();
    tracker.push(rec);
    const playback = this.playback;
    if (playback) {
      this.interps[id].push(rec);
      // A replayed state can be seconds old (a paused driver's): it says nothing about the link.
      if (live) {
        playback.observe(rec.runMs, present);
        this.liveSeen = true;
      }
    }
  }

  /** Before the clock syncs: keep the newest state per car of this run. */
  private keepRecord(rec: CarStateRecord, runId: number): void {
    const i = rec.playerId;
    const kept = this.keptRecords[i];
    if (this.keptRunIds[i] === runId && rec.runMs < kept.runMs) return;
    if (this.keptRunIds[i] < 0) this.keptCount++;
    Object.assign(kept, rec);
    this.keptRunIds[i] = runId;
  }

  /**
   * Once the clock is known: push the kept states of the current run into the trackers. A viewer waits
   * for its first frame, which creates the playback trackers, so they get the kept states too.
   */
  private flushKept(): void {
    if (this.keptCount === 0) return;
    const run = this.state.room?.run;
    if (!run || !this.conn || !this.conn.clock.synced) return;
    if (this.viewing && !this.playback && !this.playbackFailed) return;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (this.keptRunIds[i] === run.runId) this.ingest(this.keptRecords[i], false);
      this.keptRunIds[i] = -1;
    }
    this.keptCount = 0;
  }

  /**
   * The playback clock and one interpolating tracker per slot, created together the first time this
   * client watches. If they cannot be created, viewers keep the present-time view (tried once).
   */
  private ensurePlayback(): PlaybackClock | null {
    if (this.playback || this.playbackFailed) return this.playback;
    try {
      const o = this.opts;
      const interps: InterpolatedCarTracker[] = [];
      for (let i = 0; i < MAX_PLAYERS; i++) interps.push((o.createInterpolatedTracker ?? createInterpolatedCarTracker)());
      const clock = (o.createPlaybackClock ?? createPlaybackClock)();
      this.interps.push(...interps);
      this.playback = clock;
    } catch {
      this.playbackFailed = true;
    }
    return this.playback;
  }

  /**
   * Our own car's state, sent by the room right after a welcome: keep it for the rejoin. The clock is
   * usually not synced yet (the first pong comes a round trip later), so the run-time check waits for
   * applyRestore.
   */
  private keepForRestore(rec: CarStateRecord, runId: number): void {
    if (runId !== this.restoreRunId) return;
    if (!hasCar(findPlayer(this.state.room, this.state.you))) return;
    if (this.appliedRunId === runId && this.localNow() > this.restoreDeadline) return;
    Object.assign(this.restoreRecord, rec);
    this.restorePending = true;
  }

  private resetTrackers(): void {
    for (const t of this.trackers) t?.reset();
    for (const t of this.interps) t.reset();
    this.playback?.reset();
    this.liveSeen = false;
    this.viewWaitSince = Number.NaN;
    this.events.clear();
    this.target.reset(); // a new run: watch its first driver
  }

  private sampleRemotes(nowRunMs: number): void {
    const remotes = this.remotes;
    for (let i = 0; i < remotes.length; i++) remotes[i].visible = false;
    const s = this.state;
    const room = s.room;
    if (room && room.run && room.run.runId === this.appliedRunId && this.conn) {
      const t = Math.max(0, nowRunMs);
      const players = room.players;
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (p.id === s.you || p.id < 0 || p.id >= MAX_PLAYERS || !hasCar(p)) continue;
        const tracker = this.trackers[p.id];
        if (tracker && tracker.sample(t, remotes[p.id].pose)) this.markVisible(p.id);
      }
    }
    this.clearStale();
  }

  /** Riders and spectators: every car on the playback timeline (and the watched car while held). */
  private sampleForViewer(frameMs: number): void {
    const remotes = this.remotes;
    for (let i = 0; i < remotes.length; i++) remotes[i].visible = false;
    const playback = this.ensurePlayback();
    const present = this.presentRunMs();
    const room = this.state.room;
    if (!room || !Number.isFinite(present)) {
      this.playbackMs = Number.NaN;
      this.clearStale();
      return;
    }
    const t = playback ? playback.advance(present, frameMs) : present;
    this.playbackMs = t;
    // Until the playback clock has seen one live sample its time is a placeholder (1 s behind), and it
    // jumps to the real delay when the first one arrives: drawing cars before that would show them
    // jumping 10-16 m. So draw none for up to VIEW_WAIT_LIVE_MS; if nothing live comes (every driver
    // paused), draw each car at its stored state, which the hold keeps once live samples start.
    let waiting = false;
    let fallback = false;
    if (playback && !this.liveSeen) {
      const now = this.localNow();
      if (!(this.viewWaitSince >= 0)) this.viewWaitSince = now;
      waiting = true;
      fallback = now - this.viewWaitSince >= VIEW_WAIT_LIVE_MS;
    }
    const watched = this.watchedCar;
    const players = room.players;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.id === this.state.you || p.id < 0 || p.id >= MAX_PLAYERS || !(hasCar(p) || p.id === watched)) continue;
      if (waiting && !fallback) continue;
      const pose = remotes[p.id].pose;
      const at = fallback ? this.interps[p.id].lastRunMs : Math.max(0, t);
      const ok = playback ? Number.isFinite(at) && this.interps[p.id].sample(at, pose) : !!this.trackers[p.id]?.sample(Math.max(0, t), pose);
      if (ok) this.markVisible(p.id);
    }
    this.clearStale();
  }

  private markVisible(id: number): void {
    const r = this.remotes[id];
    r.visible = true;
    // Ghosts fade at once; a stale car only once it has stayed stale (no flicker), un-fading at once.
    const now = this.localNow();
    let since = this.staleSince[id];
    if (!r.pose.stale) since = -1;
    else if (since < 0) since = now;
    this.staleSince[id] = since;
    r.faded = (r.pose.flags & FADE_FLAGS) !== 0 || (since >= 0 && now - since >= STALE_FADE_MS);
  }

  private clearStale(): void {
    const remotes = this.remotes;
    for (let i = 0; i < remotes.length; i++) if (!remotes[i].visible) this.staleSince[i] = -1;
  }

  /**
   * Our head direction while we sit in a car (driving or riding): when it changes by at least one step of
   * the frame's i8 encoding, at most HEAD_STATE_HZ, plus a keepalive every HEAD_KEEPALIVE_MS. A head
   * that doesn't move (chase views send straight ahead) costs one small frame every 2 s, not 10 a second.
   */
  private sendHead(now: number): void {
    const conn = this.conn;
    if (!conn || conn.state !== 'open' || (this.mode !== 'drive' && this.mode !== 'ride')) {
      this.forgetHeadSent();
      return;
    }
    if (now - this.headSentAt < HEAD_MIN_GAP_MS) return;
    const yawStep = Math.round(this.ownHead.yaw * HEAD_YAW_STEPS);
    const pitchStep = Math.round(this.ownHead.pitch * HEAD_PITCH_STEPS);
    const changed = yawStep !== this.headSentYaw || pitchStep !== this.headSentPitch;
    if (!changed && now - this.headSentAt < HEAD_KEEPALIVE_MS) return;
    const h = this.headRecord;
    h.playerId = this.state.you;
    h.yaw = this.ownHead.yaw;
    h.pitch = this.ownHead.pitch;
    conn.sendHeadState(h);
    this.headSentYaw = yawStep;
    this.headSentPitch = pitchStep;
    this.headSentAt = now;
  }

  /** Send the head direction at the next chance (a new role or a new connection). */
  private forgetHeadSent(): void {
    this.headSentYaw = this.headSentPitch = Number.NaN;
    this.headSentAt = -Infinity;
  }

  private smoothHeads(dt: number): void {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const h = this.heads[i], t = this.headTargets[i];
      h.yaw = smoothAngle(h.yaw, t.yaw, dt);
      h.pitch = smoothAngle(h.pitch, t.pitch, dt);
    }
  }
}

function runIdOf(room: RoomSnapshot | null): number {
  return room?.run ? room.run.runId : -1;
}
