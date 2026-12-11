// A headless KinDrive player: joins a room over RoomConnection, follows the room's runs exactly as the
// game client does (restartRun with its slot, countdown with the clock frozen until run time 0, run
// clock kept on the session clock every step), drives with BotDriver at 60 Hz simulated steps, sends
// its car state at CAR_STATE_HZ and draws (samples) every other player's car from a RemoteCarTracker
// each step, measuring how far each remote car jumps between frames.
//
// The bot owns no timers: whoever runs it calls advance(localNowMs) often (the scenario's shared
// loop in real time, or a test's virtual clock), and it catches up the 60 Hz steps that are due.
import { Simulation, type SimInput } from '../src/game/simulation';
import type {
  CarStateRecord, ConnectionState, RemoteCarTracker, RemotePose, RoomConnection, RoomConnectionOptions,
} from '../src/net/contracts';
import { createRemoteCarTracker, createRoomConnection, newCarStateRecord } from '../src/net/index';
import {
  BUILD_ID, CAR_STATE_HZ, MAX_PLAYERS, PROTOCOL_VERSION, spawnSlot,
  type ErrorCode, type PlayerStatus, type RoomSnapshot, type RunInfo, type ServerMessage,
} from '../src/net/protocol';
import { PHYSICS_DT } from '../src/physics/physics';
import { fillCarState } from '../src/game/carState';
import { BotDriver, ROAD_SEED } from './driver';
import { BotMetrics } from './metrics';

export const STEP_MS = 1000 / 60;
/** Steps between car-state sends (60 Hz / 20 Hz). */
const SEND_EVERY = Math.max(1, Math.round(60 / CAR_STATE_HZ));
/** At most this many steps per advance() call; beyond that the bot skips time (and counts it). */
const MAX_CATCHUP_STEPS = 30;
/**
 * Car-state frames carry no run id. After a restart, frames of the previous run can still arrive;
 * their run time is far ahead of the new run's, so drop any sample more than this far in the future.
 */
const FUTURE_TOLERANCE_MS = 1000;
/** A run-clock change this big in one sync is a snap, not a slew (the slew is at most 2 ms). */
const SNAP_DETECT_S = 0.1;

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
  /** WebSocket URL of the room, e.g. ws://127.0.0.1:8787/ws/ABC234. */
  url: string;
  /** Seed of the bot's driving decisions. */
  driveSeed: number;
  /** Monotonic local clock, ms (the same one passed to advance()). */
  localNow: () => number;
  deps?: BotDeps;
  /** WebSocket constructor, e.g. withFaults(WebSocket, ...). */
  WebSocketImpl?: typeof WebSocket;
  /** Label for the report: this bot's socket has injected faults. */
  faults?: boolean;
  build?: string;
  jumpLimit?: number;
  log?: (line: string) => void;
}

const isDriving = (s: PlayerStatus | null): boolean => s === 'driving' || s === 'paused';

export class Bot {
  readonly sim = new Simulation(ROAD_SEED);
  readonly driver: BotDriver;
  readonly metrics: BotMetrics;
  /** Latest room snapshot. */
  room: RoomSnapshot | null = null;
  /** Own slot (-1 until the first welcome). */
  you = -1;
  welcomed = false;
  /** Own status in the latest snapshot. */
  status: PlayerStatus | null = null;
  connState: ConnectionState = 'closed';
  /** Emulated hidden tab (pause sent, car braking as a ghost). */
  hidden = false;
  /** Gone silent: connection closed on purpose, nothing stepped or sent. */
  silent = false;
  /** The run being driven (restartRun called for it), or null. */
  run: RunInfo | null = null;
  private conn: RoomConnection | null = null;
  private readonly deps: BotDeps;
  private frozen = false;
  private runSteps = 0;
  private nextStepAt = NaN;
  private lastHits = 0;
  private exceptions = 0;
  private readonly input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };
  private readonly idle: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };
  private readonly rec: CarStateRecord = newCarStateRecord();
  private readonly trackers: (RemoteCarTracker | null)[] = new Array<RemoteCarTracker | null>(MAX_PLAYERS).fill(null);
  private readonly pose: RemotePose = {
    px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false,
  };
  private readonly statusBySlot: (PlayerStatus | null)[] = new Array<PlayerStatus | null>(MAX_PLAYERS).fill(null);
  private readonly connectedBySlot: boolean[] = new Array<boolean>(MAX_PLAYERS).fill(false);

  constructor(private readonly opts: BotOptions) {
    this.deps = opts.deps ?? netDeps;
    this.driver = new BotDriver(this.sim, opts.driveSeed, 1);
    this.metrics = new BotMetrics(opts.name, opts.faults ?? false, opts.jumpLimit ?? 1);
    this.lastHits = this.sim.traffic.hits;
  }

  get name(): string {
    return this.opts.name;
  }

  /** Connected and in the current run (driving or paused). */
  get driving(): boolean {
    return !this.silent && this.run !== null && isDriving(this.status);
  }

  /** Run time on the session clock, s (NaN without a run or a synced clock). */
  runTimeSec(): number {
    const c = this.conn;
    if (!c || !this.run || !c.clock.synced) return NaN;
    return (c.clock.now() - this.run.t0) / 1000;
  }

  /** Statuses of other players as this bot last saw them. */
  statusOf(slot: number): PlayerStatus | null {
    return this.statusBySlot[slot] ?? null;
  }

  connectedOf(slot: number): boolean {
    return this.connectedBySlot[slot] ?? false;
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

  /** Emulate the tab being hidden (true) or shown again (false). */
  hide(hidden: boolean): void {
    this.hidden = hidden;
    this.conn?.sendControl({ t: 'pause', paused: hidden });
    this.applyPause();
    this.log(hidden ? 'tab hidden (pause)' : 'tab visible again (resume)');
  }

  /** Stop sending and close the connection (no automatic reconnect). */
  goSilent(): void {
    this.log('going silent (closing the connection)');
    this.silent = true;
    const c = this.conn;
    this.conn = null;
    this.connState = 'closed';
    c?.close();
    for (let s = 0; s < MAX_PLAYERS; s++) this.metrics.remote[s]?.break();
  }

  /** Come back with a new connection and the same clientId (the server should return the same slot). */
  rejoin(): void {
    this.log('rejoining with the same clientId');
    this.silent = false;
    this.welcomed = false;
    this.metrics.rejoins++;
    this.open();
  }

  close(): void {
    const c = this.conn;
    this.conn = null;
    c?.close();
  }

  dispose(): void {
    this.close();
    this.sim.dispose();
  }

  /** Run every 60 Hz step due by `localNow` (ms on the opts.localNow clock). */
  advance(localNow: number): void {
    if (Number.isNaN(this.nextStepAt)) this.nextStepAt = localNow;
    let n = 0;
    while (this.nextStepAt <= localNow) {
      try {
        this.stepAt(this.nextStepAt);
      } catch (e) {
        this.recordException('step', e);
      }
      this.nextStepAt += STEP_MS;
      if (++n >= MAX_CATCHUP_STEPS && this.nextStepAt <= localNow) {
        this.metrics.lagMs += localNow - this.nextStepAt;
        this.nextStepAt = localNow + STEP_MS;
        break;
      }
    }
  }

  // ------------------------------------------------------------------------------------ internals

  private open(): void {
    const o = this.opts;
    let conn: RoomConnection | null = null;
    const current = () => conn !== null && this.conn === conn;
    conn = this.deps.createConnection({
      url: o.url,
      hello: { t: 'hello', v: PROTOCOL_VERSION, nickname: o.name, clientId: o.clientId, build: o.build ?? BUILD_ID },
      localNow: o.localNow,
      WebSocketImpl: o.WebSocketImpl,
      // Each handler runs inside the connection's socket callbacks: an exception there is a bot error,
      // recorded instead of escaping into the network layer.
      events: {
        onMessage: (msg) => {
          if (!current()) return;
          try { this.onMessage(msg); } catch (e) { this.recordException('onMessage', e); }
        },
        onCarState: (rec) => {
          if (!current()) return;
          try { this.onCarState(rec); } catch (e) { this.recordException('onCarState', e); }
        },
        onStateChange: (state) => {
          if (!current()) return;
          try { this.onStateChange(state); } catch (e) { this.recordException('onStateChange', e); }
        },
        onFatal: (code, message) => {
          if (!current()) return;
          try { this.onFatal(code, message); } catch (e) { this.recordException('onFatal', e); }
        },
      },
    });
    this.conn = conn;
    conn.connect();
  }

  private onMessage(msg: ServerMessage): void {
    switch (msg.t) {
      case 'welcome':
        if (this.you >= 0 && msg.you !== this.you) this.log(`slot changed from ${this.you} to ${msg.you}`);
        this.welcomed = true;
        this.you = msg.you;
        this.metrics.slot = msg.you;
        this.log(`welcome: slot ${msg.you}, ${msg.room.players.length} players, phase ${msg.room.phase}`);
        this.onRoom(msg.room);
        break;
      case 'room':
        this.onRoom(msg.room);
        break;
      case 'error':
        this.metrics.errors.push(`${msg.code}: ${msg.message}`);
        this.log(`server error ${msg.code}: ${msg.message}`);
        break;
      default:
        break;
    }
  }

  private onRoom(room: RoomSnapshot): void {
    this.room = room;
    this.statusBySlot.fill(null);
    this.connectedBySlot.fill(false);
    for (const p of room.players) {
      if (p.id < 0 || p.id >= MAX_PLAYERS) continue;
      this.statusBySlot[p.id] = p.status;
      this.connectedBySlot[p.id] = p.connected;
    }
    const me = this.you >= 0 ? this.statusBySlot[this.you] : null;
    if (me !== this.status) {
      this.log(`status ${this.status ?? 'none'} -> ${me ?? 'none'}`);
      this.status = me;
    }
    const run = room.run;
    if (!run) {
      this.run = null;
    } else if (isDriving(me) && (!this.run || this.run.runId !== run.runId)) {
      this.startRun(run);
    }
  }

  /** As the game does on room.run: restartRun(seed, slot), countdown frozen until run time 0. */
  private startRun(run: RunInfo): void {
    this.run = { runId: run.runId, seed: run.seed, t0: run.t0 };
    this.sim.restartRun(run.seed, this.you);
    this.sim.setClockFrozen(true);
    this.frozen = true;
    this.applyPause();
    this.driver.reset(spawnSlot(this.you).lane);
    this.runSteps = 0;
    for (let s = 0; s < MAX_PLAYERS; s++) {
      this.trackers[s]?.reset();
      this.metrics.remote[s]?.break();
    }
    this.metrics.runs.push({ runId: run.runId, seed: run.seed });
    const inMs = this.conn && this.conn.clock.synced ? (run.t0 - this.conn.clock.now()).toFixed(0) : '?';
    this.log(`run ${run.runId} (seed ${run.seed}) from slot ${this.you}, starts in ${inMs} ms`);
  }

  private onCarState(rec: CarStateRecord): void {
    this.metrics.received++;
    const c = this.conn;
    const id = rec.playerId;
    if (!c || !this.run || id < 0 || id >= MAX_PLAYERS || id === this.you) {
      this.metrics.dropped++;
      return;
    }
    if (c.clock.synced && rec.runMs > c.clock.now() - this.run.t0 + FUTURE_TOLERANCE_MS) {
      this.metrics.dropped++; // a frame from the previous run
      return;
    }
    const t = this.trackers[id] ?? (this.trackers[id] = this.deps.createTracker());
    t.push(rec);
  }

  private onStateChange(state: ConnectionState): void {
    const was = this.connState;
    this.connState = state;
    if (state === 'reconnecting' && was !== 'reconnecting') {
      this.metrics.reconnects++;
      this.log('connection lost, reconnecting');
    } else if (state === 'open' && was === 'reconnecting') {
      this.log('reconnected');
    }
    this.applyPause();
  }

  private onFatal(code: ErrorCode, message: string): void {
    this.metrics.errors.push(`fatal ${code}: ${message}`);
    this.log(`fatal ${code}: ${message}`);
  }

  /** The car is paused while the tab is hidden or the connection is down (as in the game). */
  private applyPause(): void {
    this.sim.setPaused(this.hidden || (this.connState !== 'open' && !this.silent));
  }

  private stepAt(tLocal: number): void {
    const c = this.conn;
    const run = this.run;
    if (this.silent || !c || !run || !isDriving(this.status) || !c.clock.synced) return;
    const sessionNow = c.clock.now() - (this.opts.localNow() - tLocal);
    const runSec = (sessionNow - run.t0) / 1000;
    if (this.frozen && runSec >= 0) {
      this.sim.setClockFrozen(false);
      this.frozen = false;
    }
    let input = this.idle;
    if (!this.frozen) {
      const before = this.sim.runTime;
      this.sim.syncRunTime(runSec);
      if (Math.abs(this.sim.runTime - before) > SNAP_DETECT_S) {
        this.metrics.clockSnaps++;
        for (let s = 0; s < MAX_PLAYERS; s++) this.metrics.remote[s]?.break();
      }
      this.driver.control(PHYSICS_DT, this.input);
      input = this.input;
    }
    this.sim.step(input);
    this.metrics.steps++;
    const hits = this.sim.traffic.hits;
    if (hits !== this.lastHits) {
      this.metrics.trafficHits += hits - this.lastHits;
      this.lastHits = hits;
    }
    // Nothing is sent or drawn during the countdown: run time is negative there, and the wire's
    // run time is an unsigned 32-bit field.
    if (this.frozen) return;
    this.runSteps++;
    if (this.runSteps % SEND_EVERY === 0 && c.state === 'open') {
      fillCarState(this.sim.snapshot, this.you, this.rec);
      c.sendCarState(this.rec);
      this.metrics.sent++;
    }
    this.sampleRemotes(run.runId);
  }

  /** Draw every other car at the present run time (60 Hz), as the game does each frame. */
  private sampleRemotes(runId: number): void {
    const nowMs = this.sim.runTime * 1000;
    for (let s = 0; s < MAX_PLAYERS; s++) {
      const t = this.trackers[s];
      if (!t || s === this.you) continue;
      const m = this.metrics.meter(s);
      if (!isDriving(this.statusBySlot[s]) || !t.sample(nowMs, this.pose)) {
        m.break();
        continue;
      }
      m.observe(this.pose, nowMs, runId, this.connectedBySlot[s]);
    }
  }

  /** An exception in a step or a connection callback is a bot error (the first 20 are kept). */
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
