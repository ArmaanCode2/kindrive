// One multiplayer session: the room connection, the lobby state (the pure reducer in
// ui/lobbyState.ts), a remote car tracker per other player, and what a shared run does to the
// simulation each frame:
//   beforeSteps: start a new run on our spawn slot (restartRun), hold the clock during the countdown,
//                hold the car (pause) whenever we are not driving or the connection is down;
//   afterSteps:  keep the run clock on the session clock, send our car state at CAR_STATE_HZ, and
//                sample every other driver's car at the render time.
// No DOM and no three.js: the game passes visibility in and reads `remotes` to draw the other cars.
// Per-frame paths do not allocate (one reused record, preallocated poses, indexed loops).
import type {
  CarStateRecord, RemoteCarTracker, RemotePose, RoomConnection, RoomConnectionOptions,
} from '../net/contracts';
import { createRemoteCarTracker, createRoomConnection, newCarStateRecord } from '../net/index';
import { BUILD_ID, CAR_FLAG, CAR_STATE_HZ, MAX_PLAYERS, PROTOCOL_VERSION, type RoomSnapshot } from '../net/protocol';
import { findPlayer, hasCar, initialLobbyState, lobbyReducer, runToStart, type LobbyAction, type LobbyState } from '../ui/lobbyState';
import { acceptSample, fillCarState, SendSchedule } from './carState';
import type { SimSnapshot } from './snapshot';

/** What the session drives: the game's simulation plus the game-level resets of a new run. */
export interface RunHost {
  readonly snapshot: SimSnapshot;
  /** sim.restartRun(seed, slot) plus the renderer's resets (chunks, stepper, cameras). */
  startRun(seed: number, slot: number): void;
  setClockFrozen(frozen: boolean): void;
  syncRunTime(seconds: number): void;
  /** On resume, `pausedForSeconds` is how long the pause lasted in real time (see Simulation.setPaused). */
  setPaused(paused: boolean, pausedForSeconds?: number): void;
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

const newPose = (): RemotePose => ({
  px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false,
});

export class MultiplayerSession {
  state: LobbyState;
  /** Called after every state change (not every frame). */
  onChange: (state: LobbyState) => void;
  /** Indexed by slot. Own slot and empty slots stay invisible. */
  readonly remotes: RemoteCar[];
  /** Run currently applied to the simulation (-1: none). */
  appliedRunId = -1;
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

  constructor(private readonly opts: SessionOptions) {
    this.state = initialLobbyState(opts.code);
    this.onChange = opts.onChange ?? (() => {});
    this.localNow = opts.localNow ?? (() => performance.now());
    this.remotes = [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      this.remotes.push({ visible: false, faded: false, pose: newPose() });
      this.trackers.push(null);
      this.staleSince.push(-1);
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

  connect(): void {
    if (this.conn) return;
    const o = this.opts;
    try {
      this.conn = (o.createConnection ?? createRoomConnection)({
        url: o.url,
        hello: { t: 'hello', v: PROTOCOL_VERSION, nickname: o.nickname, clientId: o.clientId, build: BUILD_ID },
        localNow: this.localNow,
        events: {
          onMessage: (msg) => this.dispatch({ type: 'message', msg }),
          onCarState: (rec) => this.onCarState(rec),
          onHeadState: () => {}, // P3: workstream C
          onStateChange: (state) => {
            this.dispatch({ type: 'connection', state });
            if (state === 'open') this.syncPause(true); // the room may have marked us paused while away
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
    const conn = this.conn;
    if (!run || run.runId !== this.appliedRunId || !conn || !conn.clock.synced) return Number.NaN;
    return conn.clock.now() - run.t0;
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

  /** R in multiplayer: press restart, or take the press back. The room decides; we only ask. */
  toggleRestart(): void {
    const s = this.state;
    const me = findPlayer(s.room, s.you);
    if (!me || !this.conn || s.failure || s.room?.phase !== 'running') return;
    this.conn.sendControl({ t: 'restart', press: !me.restart });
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
    const driving = this.driving;
    host.setClockFrozen(driving && this.runMs() < 0);
    this.applyPaused();
  }

  /** After the physics steps. `renderRunSeconds` is the run time the frame is drawn at. */
  afterSteps(renderRunSeconds: number): void {
    const conn = this.conn;
    if (conn && this.driving) {
      const host = this.opts.host;
      const runMs = this.runMs();
      if (runMs >= 0) host.syncRunTime(runMs / 1000);
      if (conn.state === 'open' && this.schedule.due(this.localNow())) {
        fillCarState(host.snapshot, this.state.you, this.record);
        conn.sendCarState(this.record);
      }
    }
    this.sampleRemotes(renderRunSeconds * 1000);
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

  private dispatch(action: LobbyAction): void {
    const prev = this.state;
    const next = lobbyReducer(prev, action);
    if (next === prev) return;
    this.state = next;
    if (runIdOf(next.room) !== runIdOf(prev.room)) this.resetTrackers();
    if (next.failure && !prev.failure) this.conn?.close();
    this.syncPause(false);
    this.onChange(next);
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

  private onCarState(rec: CarStateRecord): void {
    const s = this.state;
    const room = s.room;
    const run = room?.run;
    const conn = this.conn;
    if (!room || !run || room.phase !== 'running' || !conn || !conn.clock.synced) return;
    const id = rec.playerId;
    if (id === s.you || id < 0 || id >= MAX_PLAYERS) return;
    const me = findPlayer(room, s.you);
    if (!me || !(hasCar(me) || me.status === 'out')) return;
    if (!acceptSample(rec.runMs, conn.clock.now() - run.t0)) return; // a late frame from the previous run
    let tracker = this.trackers[id];
    if (!tracker) tracker = this.trackers[id] = (this.opts.createTracker ?? createRemoteCarTracker)();
    tracker.push(rec);
  }

  private resetTrackers(): void {
    for (const t of this.trackers) t?.reset();
  }

  private sampleRemotes(nowRunMs: number): void {
    const remotes = this.remotes;
    for (let i = 0; i < remotes.length; i++) remotes[i].visible = false;
    const s = this.state;
    const room = s.room;
    if (room && room.run && room.run.runId === this.appliedRunId && this.conn) {
      const t = Math.max(0, nowRunMs);
      const now = this.localNow();
      const players = room.players;
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (p.id === s.you || p.id < 0 || p.id >= MAX_PLAYERS || !hasCar(p)) continue;
        const tracker = this.trackers[p.id];
        const r = remotes[p.id];
        if (!tracker || !tracker.sample(t, r.pose)) continue;
        r.visible = true;
        // Ghosts fade at once; a stale car only once it has stayed stale (no flicker), un-fading at once.
        let since = this.staleSince[p.id];
        if (!r.pose.stale) since = -1;
        else if (since < 0) since = now;
        this.staleSince[p.id] = since;
        r.faded = (r.pose.flags & FADE_FLAGS) !== 0 || (since >= 0 && now - since >= STALE_FADE_MS);
      }
    }
    for (let i = 0; i < remotes.length; i++) if (!remotes[i].visible) this.staleSince[i] = -1;
  }
}

function runIdOf(room: RoomSnapshot | null): number {
  return room?.run ? room.run.runId : -1;
}
