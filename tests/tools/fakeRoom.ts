// Test-only stand-ins for the room server and the client network layer, on a virtual clock:
// - FakeHub: the room rules the bots rely on (slots, ready -> run with t0 = now + START_DELAY_MS, restart
//   once every connected player pressed, pause, a dropped driver becomes `out` after DRIVER_GRACE_MS,
//   seat hold, car-state relay with the sender's slot);
// - FakeConnection: RoomConnection over the hub, with optional delay, jitter and stalls per direction
//   (kept in order, like TCP), delivering every car state in ONE reused record (catches bots that keep it);
// - FakeTracker: extrapolation capped at 250 ms plus a decaying correction offset;
// - FakeEnv: a ScenarioEnv whose sleep() advances virtual time in 60 Hz frames, ticking hub and bots.
import { Rng } from '../../src/core/prng';
import type {
  CarStateRecord, ConnectionState, FaultOptions, RemoteCarTracker, RemotePose, RoomConnection, RoomConnectionOptions,
  SessionClock,
} from '../../src/net/contracts';
import { newCarStateRecord } from '../../src/net/index';
import {
  BUILD_ID, CAR_FLAG, DRIVER_GRACE_MS, MAX_PLAYERS, PROTOCOL_VERSION, SEAT_HOLD_MS, START_DELAY_MS,
  type ClientMessage, type ErrorCode, type PlayerInfo, type RoomPhase, type RoomSnapshot, type RunInfo, type ServerMessage,
} from '../../src/net/protocol';
import type { BotDeps } from '../../tools/bot';
import type { ScenarioEnv } from '../../tools/scenario';

export const FRAME_MS = 1000 / 60;

/** A WebSocketImpl stand-in that only carries fault options; FakeConnection reads them. */
export function fakeFaultSocket(faults: FaultOptions): typeof WebSocket {
  const cls = class FakeFaultSocket {};
  Object.assign(cls, { faults });
  return cls as unknown as typeof WebSocket;
}

interface Pending { at: number; seq: number; fn: () => void }

interface FakePlayer extends PlayerInfo {
  clientId: string;
  conn: FakeConnection | null;
  hidden: boolean;
  /** When the player was dropped or hid (for the grace and the seat hold). */
  lostAt: number;
}

export class FakeHub {
  time = 0;
  readonly code = 'TESTQQ';
  phase: RoomPhase = 'lobby';
  run: RunInfo | null = null;
  build = BUILD_ID;
  readonly players: FakePlayer[] = [];
  /** Car-state frames relayed, by sender slot. */
  readonly relayedFrom: number[] = new Array<number>(MAX_PLAYERS).fill(0);
  /** Server time of the first relayed frame per run id. */
  readonly firstRelayAt = new Map<number, number>();
  /** Every relayed frame's (sender slot, runMs, pz), for assertions. */
  readonly relayLog: { slot: number; runMs: number; pz: number; flags: number; at: number }[] = [];
  /** Hooks for tests: called for every control message the hub receives. */
  onControlHook: ((slot: number, msg: ClientMessage) => void) | null = null;
  private readonly queue: Pending[] = [];
  private seq = 0;
  private readonly rng = new Rng(1234);
  private runCounter = 0;

  readonly connect = (opts: RoomConnectionOptions): RoomConnection => new FakeConnection(this, opts);

  schedule(at: number, fn: () => void): void {
    const item = { at, seq: this.seq++, fn };
    let i = this.queue.length;
    while (i > 0 && this.queue[i - 1].at > at) i--;
    this.queue.splice(i, 0, item);
  }

  /** Advance the server clock to `now`, deliver everything due, check expiries. */
  tick(now: number): void {
    this.time = now;
    while (this.queue.length > 0 && this.queue[0].at <= now) this.queue.shift()!.fn();
    this.checkExpiries();
  }

  player(slot: number): FakePlayer | undefined {
    return this.players.find((p) => p.id === slot);
  }

  snapshot(): RoomSnapshot {
    return {
      code: this.code,
      phase: this.phase,
      players: this.players.map((p) => ({
        id: p.id, nickname: p.nickname, connected: p.connected, ready: p.ready, restart: p.restart, status: p.status, leader: p.leader, away: p.away,
      })),
      run: this.run ? { ...this.run } : null,
      build: this.build,
    };
  }

  broadcast(): void {
    const room = this.snapshot();
    for (const p of this.players) p.conn?.deliver({ t: 'room', room });
  }

  /** Start a run now (as the server does once everyone is ready or pressed restart). */
  startRun(): void {
    this.run = { runId: ++this.runCounter, seed: Math.floor(this.rng.next() * 4294967296) >>> 0, t0: this.time + START_DELAY_MS };
    this.phase = 'running';
    for (const p of this.players) {
      p.restart = false;
      p.status = !p.connected ? 'out' : p.hidden ? 'paused' : 'driving';
      if (p.hidden) p.lostAt = this.time;
    }
    this.broadcast();
  }

  // ------------------------------------------------------------ server side of a connection

  hello(c: FakeConnection, h: Extract<ClientMessage, { t: 'hello' }>): void {
    if (h.v !== PROTOCOL_VERSION || h.build !== this.build) return c.fatal('VERSION_MISMATCH', 'Your friend is on a different version');
    let p = this.players.find((q) => q.clientId === h.clientId);
    if (p) {
      if (p.conn && p.conn !== c) p.conn.fatal('BAD_MESSAGE', 'replaced by a new connection');
      p.conn = c;
      p.connected = true;
      if (p.status === 'paused' && !p.hidden) p.status = 'driving';
    } else {
      if (this.players.length >= MAX_PLAYERS) return c.fatal('ROOM_FULL', 'This room is full');
      let slot = 0;
      while (this.player(slot)) slot++;
      p = {
        id: slot, nickname: h.nickname, clientId: h.clientId, connected: true, ready: false, restart: false,
        status: this.phase === 'running' ? 'waiting' : 'lobby', leader: !this.players.some((q) => q.leader), away: false,
        conn: c, hidden: false, lostAt: 0,
      };
      this.players.push(p);
      this.players.sort((a, b) => a.id - b.id);
    }
    c.player = p;
    c.deliver({ t: 'welcome', you: p.id, room: this.snapshot(), now: this.time });
    this.broadcast();
  }

  control(c: FakeConnection, msg: ClientMessage): void {
    const p = c.player;
    if (!p || p.conn !== c) return;
    this.onControlHook?.(p.id, msg);
    switch (msg.t) {
      case 'ready':
        p.ready = msg.ready;
        if (this.phase === 'lobby') {
          const connected = this.players.filter((q) => q.connected);
          if (connected.length > 0 && connected.every((q) => q.ready)) return this.startRun();
        }
        break;
      case 'restart':
        if (this.phase !== 'running') return;
        p.restart = msg.press;
        if (this.players.filter((q) => q.connected).every((q) => q.restart)) return this.startRun();
        break;
      case 'pause':
        p.hidden = msg.paused;
        if (msg.paused && p.status === 'driving') {
          p.status = 'paused';
          p.lostAt = this.time;
        } else if (!msg.paused && p.status === 'paused' && p.connected) {
          p.status = 'driving';
        }
        break;
      default:
        return;
    }
    this.broadcast();
  }

  dropped(c: FakeConnection): void {
    const p = c.player;
    if (!p || p.conn !== c) return;
    p.conn = null;
    p.connected = false;
    p.lostAt = this.time;
    if (p.status === 'driving') p.status = 'paused';
    this.broadcast();
  }

  carState(c: FakeConnection, rec: CarStateRecord): void {
    const p = c.player;
    if (!p || p.conn !== c || (p.status !== 'driving' && p.status !== 'paused')) return;
    rec.playerId = p.id;
    this.relayedFrom[p.id]++;
    if (this.run && !this.firstRelayAt.has(this.run.runId)) this.firstRelayAt.set(this.run.runId, this.time);
    this.relayLog.push({ slot: p.id, runMs: rec.runMs, pz: rec.pz, flags: rec.flags, at: this.time });
    for (const q of this.players) if (q !== p && q.conn) q.conn.deliverCar(rec);
  }

  private checkExpiries(): void {
    let changed = false;
    for (const p of [...this.players]) {
      if (p.status === 'paused' && this.time - p.lostAt >= DRIVER_GRACE_MS) {
        p.status = 'out';
        changed = true;
      }
      if (!p.connected && this.time - p.lostAt >= SEAT_HOLD_MS) {
        this.players.splice(this.players.indexOf(p), 1);
        changed = true;
      }
    }
    if (changed) this.broadcast();
  }
}

class FakeClock implements SessionClock {
  synced = false;
  rttMs = 0;
  constructor(private readonly hub: FakeHub) {}
  now(): number { return this.hub.time; }
  addSample(): void { this.synced = true; }
}

export class FakeConnection implements RoomConnection {
  state: ConnectionState = 'closed';
  readonly clock: FakeClock;
  room: RoomSnapshot | null = null;
  you = -1;
  player: FakePlayer | null = null;
  /** Car states this connection was asked to send (after the open check). */
  sentCount = 0;
  private readonly faults: FaultOptions | null;
  private readonly rng: Rng;
  private upLast = 0;
  private downLast = 0;
  /** Every car state is delivered in this one record, overwritten each time. */
  private readonly carRec = newCarStateRecord();

  constructor(private readonly hub: FakeHub, private readonly opts: RoomConnectionOptions) {
    this.clock = new FakeClock(hub);
    this.faults = (opts.WebSocketImpl as unknown as { faults?: FaultOptions } | undefined)?.faults ?? null;
    this.rng = new Rng(this.faults?.seed ?? 1);
    this.clock.rttMs = this.faults ? 2 * this.faults.delayMs : 0;
  }

  connect(): void {
    this.setState('connecting');
    this.down(() => {
      this.setState('open');
      const hello = this.opts.hello;
      this.up(() => this.hub.hello(this, hello));
    });
  }

  close(): void {
    if (this.state === 'closed') return;
    this.setState('closed');
    this.up(() => this.hub.dropped(this));
  }

  /** The network drops this socket: the client reconnects after 1 s with the same hello. */
  dropNetwork(): void {
    this.setState('reconnecting');
    this.hub.dropped(this);
    this.hub.schedule(this.hub.time + 1000, () => {
      if (this.state !== 'reconnecting') return;
      this.connect();
    });
  }

  sendControl(msg: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>): void {
    if (this.state !== 'open') return;
    this.up(() => this.hub.control(this, msg));
  }

  sendCarState(rec: CarStateRecord): void {
    if (this.state !== 'open') return;
    this.sentCount++;
    const copy = { ...rec };
    this.up(() => this.hub.carState(this, copy));
  }

  // ------------------------------------------------------------ server -> client

  deliver(msg: ServerMessage): void {
    this.down(() => {
      if (this.state !== 'open') return;
      if (msg.t === 'welcome') {
        this.you = msg.you;
        this.room = msg.room;
        this.clock.addSample();
      } else if (msg.t === 'room') {
        this.room = msg.room;
      }
      this.opts.events.onMessage(msg);
    });
  }

  deliverCar(rec: CarStateRecord): void {
    const copy = { ...rec };
    this.down(() => {
      if (this.state !== 'open') return;
      Object.assign(this.carRec, copy);
      this.opts.events.onCarState(this.carRec);
    });
  }

  fatal(code: ErrorCode, message: string): void {
    this.down(() => {
      if (this.state === 'closed') return;
      this.opts.events.onMessage({ t: 'error', code, message });
      this.setState('closed');
      this.opts.events.onFatal(code, message);
    });
  }

  private setState(s: ConnectionState): void {
    this.state = s;
    this.opts.events.onStateChange(s);
  }

  private latency(): number {
    const f = this.faults;
    if (!f) return 0;
    let at = this.hub.time + f.delayMs + (this.rng.next() * 2 - 1) * f.jitterMs;
    if (f.stallEveryMs > 0) {
      const phase = at % f.stallEveryMs;
      if (phase < f.stallMs) at += f.stallMs - phase;
    }
    return Math.max(0, at - this.hub.time);
  }

  private up(fn: () => void): void {
    this.upLast = Math.max(this.upLast, this.hub.time + this.latency());
    this.hub.schedule(this.upLast, fn);
  }

  private down(fn: () => void): void {
    this.downLast = Math.max(this.downLast, this.hub.time + this.latency());
    this.hub.schedule(this.downLast, fn);
  }
}

/** Extrapolate the newest sample (at most 250 ms; not while PAUSED), smooth corrections over ~150 ms, rate-limited. */
export class FakeTracker implements RemoteCarTracker {
  lastRunMs = -Infinity;
  /** Every sample pushed (copied), for assertions. */
  readonly pushed: CarStateRecord[] = [];
  private readonly s = newCarStateRecord();
  private has = false;
  private fresh = false;
  private hasOut = false;
  private lastNow = 0;
  private lx = 0; private ly = 0; private lz = 0;
  private ox = 0; private oy = 0; private oz = 0;

  /**
   * maxCorrection: metres per frame the drawn pose may move beyond its own velocity. Infinity gives the
   * contract's text literally (extrapolate <= 250 ms + 150 ms decaying offset), which jumps ~1.1-1.4 m
   * after a 200 ms stall on a 150 ms link: the held pose is ~150 ms behind and the first frame of
   * decay closes 10% of that (see the report). The default keeps the fake well-behaved.
   */
  constructor(private readonly maxCorrection = 0.3) {}

  push(rec: CarStateRecord): void {
    this.pushed.push({ ...rec });
    if (rec.runMs <= this.lastRunMs) return;
    Object.assign(this.s, rec);
    this.lastRunMs = rec.runMs;
    this.has = true;
    this.fresh = true;
  }

  sample(nowRunMs: number, out: RemotePose): boolean {
    if (!this.has) return false;
    const s = this.s;
    const age = (t: number) => ((s.flags & CAR_FLAG.PAUSED) !== 0 ? 0 : Math.max(0, Math.min(250, t - s.runMs)) / 1000);
    if (this.fresh && this.hasOut) {
      const a = age(this.lastNow);
      this.ox = this.lx - (s.px + s.vx * a);
      this.oy = this.ly - (s.py + s.vy * a);
      this.oz = this.lz - (s.pz + s.vz * a);
    }
    this.fresh = false;
    if (this.hasOut) {
      const k = Math.exp(-Math.max(0, nowRunMs - this.lastNow) / 150);
      this.ox *= k; this.oy *= k; this.oz *= k;
    }
    const a = age(nowRunMs);
    const rx = s.px + s.vx * a, ry = s.py + s.vy * a, rz = s.pz + s.vz * a;
    out.px = rx + this.ox;
    out.py = ry + this.oy;
    out.pz = rz + this.oz;
    if (this.hasOut && Number.isFinite(this.maxCorrection)) {
      // Limit how far the drawn pose may depart from the last one moved on by its velocity.
      const dt = Math.max(0, nowRunMs - this.lastNow) / 1000;
      const ex = out.px - (this.lx + s.vx * dt), ey = out.py - (this.ly + s.vy * dt), ez = out.pz - (this.lz + s.vz * dt);
      const e = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (e > this.maxCorrection) {
        const k = this.maxCorrection / e;
        out.px = this.lx + s.vx * dt + ex * k;
        out.py = this.ly + s.vy * dt + ey * k;
        out.pz = this.lz + s.vz * dt + ez * k;
        this.ox = out.px - rx; this.oy = out.py - ry; this.oz = out.pz - rz;
      }
    }
    out.qx = s.qx; out.qy = s.qy; out.qz = s.qz; out.qw = s.qw;
    out.vx = s.vx; out.vy = s.vy; out.vz = s.vz;
    out.steer = s.steer;
    out.flags = s.flags;
    out.stale = nowRunMs - s.runMs > 250;
    this.lx = out.px; this.ly = out.py; this.lz = out.pz;
    this.lastNow = nowRunMs;
    this.hasOut = true;
    return true;
  }

  reset(): void {
    this.has = false;
    this.fresh = false;
    this.hasOut = false;
    this.lastRunMs = -Infinity;
    this.ox = this.oy = this.oz = 0;
  }
}

/** A ScenarioEnv on virtual time over a FakeHub. */
export class FakeEnv implements ScenarioEnv {
  readonly hub = new FakeHub();
  readonly trackers: FakeTracker[] = [];
  readonly lines: string[] = [];
  readonly deps: BotDeps;
  private readonly tickers = new Set<(now: number) => void>();

  constructor(trackerFactory?: () => RemoteCarTracker) {
    this.deps = {
      createConnection: this.hub.connect,
      createTracker: trackerFactory ?? (() => {
        const t = new FakeTracker();
        this.trackers.push(t);
        return t;
      }),
    };
  }

  now = (): number => this.hub.time;

  /** Advance virtual time by `ms` in 60 Hz frames, ticking the hub then every ticker each frame. */
  advance(ms: number): void {
    const end = this.hub.time + ms;
    while (this.hub.time < end - 1e-9) {
      const t = Math.min(end, this.hub.time + FRAME_MS);
      this.hub.tick(t);
      for (const fn of this.tickers) fn(t);
    }
  }

  sleep(ms: number): Promise<void> {
    this.advance(ms);
    return Promise.resolve();
  }

  startTicker(fn: (now: number) => void): () => void {
    this.tickers.add(fn);
    return () => { this.tickers.delete(fn); };
  }

  createRoom(): Promise<string> {
    return Promise.resolve(this.hub.code);
  }

  wsUrl(code: string): string {
    return `ws://fake.invalid/ws/${code}`;
  }

  faultSocket(opts: FaultOptions): typeof WebSocket {
    return fakeFaultSocket(opts);
  }

  log(line: string): void {
    this.lines.push(line);
  }
}
