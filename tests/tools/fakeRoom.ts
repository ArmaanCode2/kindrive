// Test-only stand-ins for the room server and the client network layer, on a virtual clock:
// - FakeHub: the room rules the bots rely on (slots, ready -> run with t0 = now + START_DELAY_MS, restart
//   once every connected player pressed, pause, a dropped driver becomes `out` after DRIVER_GRACE_MS,
//   seat hold, car-state relay with the sender's slot), plus the Phase 3 rules of workstream A: roles and
//   seats (refusals answered with `denied`); the lobby choice is a standing role, a mid-run passenger or
//   spectator choice lasts one run, a mid-run 'driver' means "drive next run", and every new run starts
//   from the standing roles; leaveCar; riders made spectators when their driver goes out; horn events;
//   head-frame relay; each slot's last car state sent after a welcome. `p2Only` switches the Phase 3
//   rules off, as the server behaves before workstream A: P3 control messages and head frames are
//   ignored and no car state is kept. A run ends (back to the lobby, everyone's standing role, nobody
//   ready) when no driver is driving or paused, as the real room's settle() does.
//   Phase 4 rules of workstream A: `crash` (once per run per driver, driver out, riders spectate, the
//   crash event with ejectSeed and the occupants in seat order), `claim` (first claim per id per run
//   wins, MAX_CLAIMS_PER_RUN, 5 a second per socket), and `results` in the snapshot when a run ends
//   (cleared at the next start). `p3Only`: the server before Phase 4 workstream A, which answers crash
//   and claim with error BAD_MESSAGE (parseClientMessage's default) and sends no results.
//   Race mode: `race` (the leader's), `finish` at the gate, `touch` in a strict race, and the end of the race
//   (part of the Phase 4 rules, because it is made of results);
// - FakeConnection: RoomConnection over the hub, with optional delay, jitter and stalls per direction
//   (kept in order, like TCP), delivering every car state (and head frame) in ONE reused record
//   (catches bots that keep it);
// - RecordingTracker: the real remote car tracker, recording what is pushed into it;
// - FakeEnv: a ScenarioEnv whose sleep() advances virtual time in 60 Hz frames, ticking hub and bots.
//   Riders and spectators get the real playback clock and interpolated tracker (src/net) unless a
//   test replaces them.
import { RANDOM_SKY, type SkyChoice } from '../../src/world/conditions';
import { Rng } from '../../src/core/prng';
import type {
  CarStateRecord, ConnectionState, FaultOptions, HeadStateRecord, InterpolatedCarTracker, PlaybackClock, RemoteCarTracker,
  RemotePose, RoomConnection, RoomConnectionOptions, SessionClock,
} from '../../src/net/contracts';
import {
  createInterpolatedCarTracker, createPlaybackClock, createRemoteCarTracker, newCarStateRecord, newHeadStateRecord,
} from '../../src/net/index';
import { ejectSeed } from '../../src/game/eject';
import {
  compareStandings, CRUISE, gateZ, levelOf, officialMs, RACE_LAST_CALL_MS, RACE_ROLL_OUT_MS, raceShare, type RaceChoice,
} from '../../src/game/race';
import {
  BUILD_ID, DRIVER_GRACE_MS, MAX_CLAIMS_PER_RUN, MAX_HEAD_STATES_PER_SECOND, MAX_PLAYERS, MAX_TRAFFIC_ID, PASSENGER_SEATS,
  PROTOCOL_VERSION, RUN_START_Z, SEAT_HOLD_MS, START_DELAY_MS, isBodyState, isCrashReport, pickBodyState, pickCrashReport, spawnSlot,
  type ClientMessage, type DeniedReason, type ErrorCode, type PlayerInfo, type PlayerRole, type RoomPhase, type RoomSnapshot,
  type RunInfo, type RunOutcome, type RunResult, type SeatRef, type ServerMessage,
} from '../../src/net/protocol';
import { DEFAULT_TRAFFIC, type TrafficLevel } from '../../src/traffic/conveyor';
import type { BotDeps } from '../../tools/bot';
import type { ScenarioEnv } from '../../tools/scenario';

export const FRAME_MS = 1000 / 60;
/** Minimum time between two accepted horns of one player (workstream A's rule). */
export const HORN_SPACING_MS = 300;
/** Claims accepted per socket per second (workstream A's rule; extra ones are dropped). */
export const CLAIMS_PER_SECOND = 5;
/** A crash's run time may be this far ahead of the room's run clock (clock error), ms. */
export const CRASH_AHEAD_MS = 2000;
/** A finish counts from a car whose last position is this close to the gate, m. */
export const GATE_SLACK_M = 8;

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
  /** Server time of the last accepted horn. */
  hornAt: number;
  /** Head frames accepted in the current one-second window, and when that window started. */
  headCount: number;
  headWindow: number;
  /** The lobby choice (or a mid-run "drive next run"): every new run starts from it. */
  standingRole: PlayerRole;
  standingSeat: SeatRef | null;
  /** Claims accepted in the current one-second window, and when it started. */
  claimCount: number;
  claimWindow: number;
}

/** A driver of the current run: when and how they went out or through the gate (outAt NaN: neither yet), for the results. */
interface Drove { outAt: number; outcome: RunOutcome; raceMs?: number }

/** Has a car in the current run. */
const inCar = (p: PlayerInfo) => p.status === 'driving' || p.status === 'paused';

export class FakeHub {
  time = 0;
  /** Added to every client's session clock (a test can make the clock jump). */
  clockOffset = 0;
  readonly code = 'TESTQQ';
  phase: RoomPhase = 'lobby';
  run: RunInfo | null = null;
  build = BUILD_ID;
  /** The server before workstream A: role/leaveCar/horn/hazards and head frames ignored, no car states kept. */
  p2Only = false;
  /** The server before Phase 4 workstream A: crash and claim answered with BAD_MESSAGE, no results. */
  p3Only = false;
  /** Weather and time of day of the next run (protocol 6). */
  sky: SkyChoice = { ...RANDOM_SKY };
  /** Race or cruise of the next run, what the run in `results` was, and when the race ends (null: nobody at the gate yet). */
  race: RaceChoice = { ...CRUISE };
  /** Whether the cars can bump into each other in the next run. */
  bumping = false;
  /** How full the road is from the next run on. */
  traffic: TrafficLevel = DEFAULT_TRAFFIC;
  endless = false;
  raced: RaceChoice | null = null;
  raceEnds: number | null = null;
  /** Results of the run that ended last (null: none, or a run is under way). */
  results: RunResult[] | null = null;
  /** Every crash and claim event broadcast. */
  readonly crashEvents: Extract<ServerMessage, { t: 'event'; kind: 'crash' }>[] = [];
  readonly claimEvents: Extract<ServerMessage, { t: 'event'; kind: 'claim' }>[] = [];
  /** Drivers of the current run (results), traffic ids claimed this run, each slot's last relayed z this run. */
  private readonly drove = new Map<number, Drove>();
  private readonly claimed = new Set<number>();
  private readonly lastZ: number[] = new Array<number>(MAX_PLAYERS).fill(Number.NaN);
  readonly players: FakePlayer[] = [];
  /** Car-state frames relayed, by sender slot. */
  readonly relayedFrom: number[] = new Array<number>(MAX_PLAYERS).fill(0);
  /** Head frames relayed, by sender slot, and head frames dropped by the rate limit. */
  readonly headRelayedFrom: number[] = new Array<number>(MAX_PLAYERS).fill(0);
  headDropped = 0;
  /** Each slot's last relayed car frame this run (cleared on a new run and when that driver goes out). */
  readonly lastCar: (CarStateRecord | null)[] = new Array<CarStateRecord | null>(MAX_PLAYERS).fill(null);
  /** Every horn event broadcast. */
  readonly horns: { car: number; by: number; at: number }[] = [];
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
        id: p.id, nickname: p.nickname, connected: p.connected, ready: p.ready, restart: p.restart, status: p.status,
        leader: p.leader, away: p.away, role: p.role, seat: p.seat ? { ...p.seat } : null, hazards: p.hazards, car: p.car, ...(p.look ? { look: p.look } : {}),
        ...(p.finish === undefined ? {} : { finish: p.finish }),
      })),
      run: this.run ? { ...this.run } : null,
      build: this.build,
      sky: { ...this.sky },
      race: { ...this.race },
      ...(this.bumping ? { bumping: true } : {}),
      ...(this.traffic === DEFAULT_TRAFFIC ? {} : { traffic: this.traffic }),
      ...(this.endless ? { endless: true } : {}),
      ...(this.raceEnds === null ? {} : { raceEnds: this.raceEnds }),
      ...(this.p4 ? { results: this.results ? this.results.map((r) => ({ ...r })) : null } : {}),
      ...(this.p4 && this.results && this.raced ? { raced: { ...this.raced } } : {}),
    };
  }

  /** The Phase 4 rules are on (neither p2Only nor p3Only). */
  get p4(): boolean {
    return !this.p2Only && !this.p3Only;
  }

  /** Send to everyone in the room, each a copy as decoded from the wire. */
  private toAll(msg: ServerMessage): void {
    const text = JSON.stringify(msg);
    for (const p of this.players) p.conn?.deliver(JSON.parse(text) as ServerMessage);
  }

  broadcast(): void {
    const room = this.snapshot();
    for (const p of this.players) p.conn?.deliver({ t: 'room', room });
  }

  /**
   * Start a run now (as the server does once everyone is ready or pressed restart): everyone goes back to
   * their standing role; drivers drive, passengers of a driver ride, everyone else spectates.
   */
  startRun(): void {
    const traffic = levelOf(this.race, this.traffic);
    this.run = { runId: ++this.runCounter, seed: Math.floor(this.rng.next() * 4294967296) >>> 0, t0: this.time + START_DELAY_MS, sky: { ...this.sky }, cars: Array.from({ length: MAX_PLAYERS }, (_, i) => this.player(i)?.car ?? null), race: { ...this.race }, ...(this.bumping ? { bumping: true } : {}), ...(traffic === DEFAULT_TRAFFIC ? {} : { traffic }) };
    this.phase = 'running';
    this.lastCar.fill(null);
    this.results = null;
    this.raced = null;
    this.raceEnds = null;
    this.drove.clear();
    this.claimed.clear();
    this.lastZ.fill(Number.NaN);
    for (const p of this.players) {
      p.role = p.standingRole;
      p.seat = p.standingSeat ? { ...p.standingSeat } : null;
    }
    for (const p of this.players) {
      p.restart = false;
      p.finish = undefined;
      if (p.role === 'driver') {
        p.status = !p.connected ? 'out' : p.hidden ? 'paused' : 'driving';
        if (p.hidden) p.lostAt = this.time;
        if (p.connected) this.drove.set(p.id, { outAt: Number.NaN, outcome: 'lost' });
      } else if (p.role === 'passenger' && p.seat && this.player(p.seat.car)?.role === 'driver') {
        p.status = 'riding';
      } else {
        p.role = 'spectator';
        p.seat = null;
        p.status = 'spectating';
      }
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
      // As the real room: a paused driver stays paused until its car-state frames flow again.
      p.hidden = false;
    } else {
      if (this.players.length >= MAX_PLAYERS) return c.fatal('ROOM_FULL', 'This room is full');
      let slot = 0;
      while (this.player(slot)) slot++;
      p = {
        id: slot, nickname: h.nickname, clientId: h.clientId, connected: true, ready: false, restart: false,
        status: this.phase === 'running' ? 'waiting' : 'lobby', leader: !this.players.some((q) => q.leader), away: false,
        role: 'driver', seat: null, hazards: false, car: 'fortuner',
        conn: c, hidden: false, lostAt: 0, hornAt: -Infinity, headCount: 0, headWindow: -Infinity,
        standingRole: 'driver', standingSeat: null, claimCount: 0, claimWindow: -Infinity,
      };
      this.players.push(p);
      this.players.sort((a, b) => a.id - b.id);
    }
    c.player = p;
    // The welcome and, during a run, every stored car frame (the joiner's own slot's included) go out
    // back to back, so they arrive together, as on one TCP stream.
    const stored = this.phase === 'running' ? this.lastCar.filter((r): r is CarStateRecord => r !== null) : [];
    c.deliverWelcome({ t: 'welcome', you: p.id, room: this.snapshot(), now: this.time }, stored);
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
          if (connected.length > 0 && connected.every((q) => q.ready) && connected.some((q) => q.role === 'driver')) {
            return this.startRun();
          }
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
      case 'role':
        if (this.p2Only) return;
        return this.role(p, msg);
      case 'sky':
        if (p.leader) { this.sky = { ...msg.sky }; this.broadcast(); }
        return;
      case 'race':
        if (p.leader) { this.race = { ...msg.race }; this.broadcast(); }
        return;
      case 'bumping':
        if (p.leader) { this.bumping = msg.bumping; this.broadcast(); }
        return;
      case 'traffic':
        if (p.leader) { this.traffic = msg.traffic; this.broadcast(); }
        return;
      case 'endless':
        if (p.leader) { this.endless = msg.endless; this.broadcast(); }
        return;
      case 'finish':
        if (!this.finish(p, msg.runMs)) return;
        break;
      case 'touch':
        if (!this.p4 || this.phase !== 'running' || !this.run?.race.strict || this.time < this.run.t0 || !inCar(p) || p.finish !== undefined) return;
        p.status = 'out';
        this.wentOut(p, 'touched');
        break;
      case 'car':
        p.car = msg.car;
        this.broadcast();
        return;
      case 'look':
        p.look = msg.look;
        this.broadcast();
        return;
      case 'leaveCar':
        if (this.p2Only || this.phase !== 'running' || !inCar(p)) return;
        p.status = 'out';
        this.wentOut(p, 'left');
        break;
      case 'crash':
        if (!this.p4) return c.deliver({ t: 'error', code: 'BAD_MESSAGE', message: 'Bad message.' });
        return this.crash(p, msg);
      case 'claim':
        if (!this.p4) return c.deliver({ t: 'error', code: 'BAD_MESSAGE', message: 'Bad message.' });
        return this.claim(p, msg);
      case 'wreck':
        this.toAll({ t: 'event', kind: 'wreck', id: msg.id, by: p.id, at: this.time, runMs: msg.runMs, state: pickBodyState(msg.state) });
        return;
      case 'horn': {
        if (this.p2Only || this.phase !== 'running') return;
        const car = inCar(p) ? p.id : p.status === 'riding' && p.seat ? p.seat.car : -1;
        if (car < 0 || this.time - p.hornAt < HORN_SPACING_MS) return;
        p.hornAt = this.time;
        this.horns.push({ car, by: p.id, at: this.time });
        for (const q of this.players) q.conn?.deliver({ t: 'event', kind: 'horn', car, by: p.id, at: this.time });
        return;
      }
      case 'hazards': {
        if (this.p2Only || this.phase !== 'running') return;
        const car = inCar(p) ? p : p.status === 'riding' && p.seat ? this.player(p.seat.car) : undefined;
        if (!car || car.hazards === msg.on) return;
        car.hazards = msg.on;
        break;
      }
      default:
        return;
    }
    if (this.runOver()) return this.toLobby();
    this.rollOut();
    this.broadcast();
  }

  /** Race: through the gate, once per run, from a car that is there; the result stands, the car drives on. False: ignored. */
  private finish(p: FakePlayer, reported: number): boolean {
    const run = this.run, d = this.drove.get(p.id);
    if (!this.p4 || this.phase !== 'running' || !run || run.race.km === 0 || this.time < run.t0 || !Number.isFinite(reported)) return false;
    if (!inCar(p) || !d || !Number.isNaN(d.outAt) || !(this.lastZ[p.id] >= gateZ(run.race.km) - GATE_SLACK_M)) return false;
    const runMs = Math.round(Math.min(Math.max(reported, 0), this.time - run.t0 + CRASH_AHEAD_MS));
    p.finish = Math.round(officialMs(runMs, p.id, run.race.km));
    Object.assign(d, { outAt: run.t0 + runMs, outcome: 'finished', raceMs: p.finish } satisfies Drove);
    this.raceEnds ??= this.time + RACE_LAST_CALL_MS;
    return true;
  }

  /** Race: once every car on the road is through the gate, it ends a little later. */
  private rollOut(): void {
    const cars = this.players.filter(inCar);
    if (cars.length === 0 || cars.some((p) => p.finish === undefined)) return;
    this.raceEnds = Math.min(this.raceEnds ?? Infinity, this.time + RACE_ROLL_OUT_MS);
  }

  /**
   * A driver's crash (workstream A): driving or paused, at or after run time 0, runMs in 0..now-t0+2000,
   * a valid report, once per run. The driver goes out (crashed), the riders spectate, everyone gets the
   * event (occupants: the driver, then the riders in seat order), then the room.
   */
  private crash(p: FakePlayer, msg: Extract<ClientMessage, { t: 'crash' }>): void {
    const run = this.run;
    if (this.phase !== 'running' || !run || !inCar(p) || this.time < run.t0) return;
    const runMs = msg.runMs;
    if (typeof runMs !== 'number' || !Number.isFinite(runMs) || runMs < 0 || runMs > this.time - run.t0 + CRASH_AHEAD_MS) return;
    if (!isCrashReport(msg.state)) return;
    const riders = this.players
      .filter((q) => q.role === 'passenger' && q.status === 'riding' && q.seat?.car === p.id)
      .sort((a, b) => a.seat!.seat - b.seat!.seat);
    const event: ServerMessage = {
      t: 'event', kind: 'crash', car: p.id, at: this.time, runMs, state: pickCrashReport(msg.state), ...(msg.after ? { after: msg.after } : {}),
      seed: ejectSeed(run.seed, p.id, runMs), occupants: [p.id, ...riders.map((q) => q.id)], seats: [0, ...riders.map((q) => q.seat!.seat)],
    };
    p.status = 'out';
    this.wentOut(p, 'crashed');
    this.crashEvents.push(event);
    this.toAll(event);
    if (this.runOver()) return this.toLobby();
    this.rollOut();
    this.broadcast();
  }

  /** A traffic claim (workstream A): from a driver in a car; the first claim per id per run wins; 5 a second per socket. */
  private claim(p: FakePlayer, msg: Extract<ClientMessage, { t: 'claim' }>): void {
    const run = this.run;
    if (this.phase !== 'running' || !run || !inCar(p)) return;
    const id = msg.id;
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id > MAX_TRAFFIC_ID || !isBodyState(msg.state)) return;
    if (typeof msg.runMs !== 'number' || !Number.isFinite(msg.runMs)) return;
    if (this.time - p.claimWindow >= 1000) {
      p.claimWindow = this.time;
      p.claimCount = 0;
    }
    if (++p.claimCount > CLAIMS_PER_SECOND) return;
    if (this.claimed.has(id) || this.claimed.size >= MAX_CLAIMS_PER_RUN) return;
    this.claimed.add(id);
    const event: ServerMessage = { t: 'event', kind: 'claim', id, by: p.id, at: this.time, runMs: msg.runMs, state: pickBodyState(msg.state) };
    this.claimEvents.push(event);
    this.toAll(event);
  }

  /** A run is over when no driver is driving or paused (the real room's settle()). */
  private runOver(): boolean {
    return this.phase === 'running' && !this.players.some(inCar);
  }

  /** Back to the lobby (the real room's toLobby): standing roles, nobody ready; Phase 4: the run's results. */
  private toLobby(): void {
    const run = this.run;
    if (this.p4 && run) {
      const results: RunResult[] = [];
      for (const [id, d] of [...this.drove].sort((a, b) => a[0] - b[0])) {
        const z = this.lastZ[id], km = run.race.km;
        results.push({
          id, nickname: this.player(id)?.nickname ?? '?',
          distance: d.raceMs !== undefined ? km * 1000 : !Number.isFinite(z) ? 0
            : km > 0 ? Math.min(km * 1000 - 10, raceShare(z, id, km) * km * 1000) : Math.max(0, z - (RUN_START_Z + spawnSlot(id).zOffset)),
          timeMs: Number.isFinite(d.outAt) ? d.outAt - run.t0 : this.time - run.t0, outcome: d.outcome,
          ...(d.raceMs === undefined ? {} : { raceMs: d.raceMs }),
        });
      }
      // (A cruise stays in the order of the slots.)
      if (run.race.km > 0) {
        const standing = (r: RunResult) => ({ id: r.id, ms: r.raceMs ?? null, share: r.distance });
        results.sort((a, b) => compareStandings(standing(a), standing(b)));
      }
      this.results = results;
      this.raced = { ...run.race };
    }
    this.phase = 'lobby';
    this.run = null;
    this.raceEnds = null;
    this.lastCar.fill(null);
    for (const p of this.players) {
      p.role = p.standingRole;
      p.seat = p.standingSeat ? { ...p.standingSeat } : null;
      p.status = 'lobby';
      p.ready = false;
      p.restart = false;
      p.finish = undefined;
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
    if (!p || p.conn !== c || !inCar(p)) return;
    rec.playerId = p.id;
    if (p.status === 'paused' && !p.hidden) {
      p.status = 'driving'; // frames flow again after a reconnect
      this.broadcast();
    }
    if (!this.p2Only) this.lastCar[p.id] = { ...rec };
    this.lastZ[p.id] = rec.pz;
    this.relayedFrom[p.id]++;
    if (this.run && !this.firstRelayAt.has(this.run.runId)) this.firstRelayAt.set(this.run.runId, this.time);
    this.relayLog.push({ slot: p.id, runMs: rec.runMs, pz: rec.pz, flags: rec.flags, at: this.time });
    for (const q of this.players) if (q !== p && q.conn) q.conn.deliverCar(rec);
  }

  /** A head frame: only while running, from drivers and riders, at most MAX_HEAD_STATES_PER_SECOND; relayed to the others. */
  headState(c: FakeConnection, rec: HeadStateRecord): void {
    const p = c.player;
    if (this.p2Only || !p || p.conn !== c || this.phase !== 'running' || !(inCar(p) || p.status === 'riding')) return;
    if (this.time - p.headWindow >= 1000) {
      p.headWindow = this.time;
      p.headCount = 0;
    }
    if (++p.headCount > MAX_HEAD_STATES_PER_SECOND) {
      this.headDropped++;
      return;
    }
    rec.playerId = p.id; // never trust the sender's playerId
    this.headRelayedFrom[p.id]++;
    for (const q of this.players) if (q !== p && q.conn) q.conn.deliverHead(rec);
  }

  /**
   * A role request (workstream A's rules); a refused one gets `denied` and changes nothing. In the lobby
   * it sets the standing role; during a run, passenger or spectator applies to this run only, and
   * 'driver' means "drive next run" (the standing role).
   */
  private role(p: FakePlayer, msg: Extract<ClientMessage, { t: 'role' }>): void {
    const deny = (reason: DeniedReason) => p.conn?.deliver({ t: 'denied', reason });
    const running = this.phase === 'running';
    if (running && msg.role === 'driver') {
      p.standingRole = 'driver';
      p.standingSeat = null;
      return this.broadcast();
    }
    if (running && inCar(p)) return deny('not-now');
    if (msg.role === 'passenger') {
      const seat = msg.seat;
      const host = seat ? this.player(seat.car) : undefined;
      if (!seat || !host || host === p || host.role !== 'driver' || (running && !inCar(host))) return deny('no-such-car');
      if (!Number.isInteger(seat.seat) || seat.seat < 1 || seat.seat > PASSENGER_SEATS) return deny('no-such-car');
      if (this.players.some((q) => q !== p && q.role === 'passenger' && q.seat?.car === seat.car && q.seat.seat === seat.seat)) {
        return deny('seat-taken');
      }
      if (p.role === 'driver') this.freePassengers(p, !running);
      p.role = 'passenger';
      p.seat = { car: seat.car, seat: seat.seat };
      if (running) p.status = 'riding';
    } else if (msg.role === 'spectator') {
      if (p.role === 'driver') this.freePassengers(p, !running);
      p.role = 'spectator';
      p.seat = null;
      if (running) p.status = 'spectating';
    } else {
      p.role = 'driver';
      p.seat = null;
    }
    if (!running) {
      p.standingRole = p.role;
      p.standingSeat = p.seat ? { ...p.seat } : null;
    }
    this.broadcast();
  }

  /** The passengers of `driver` become spectators (for good when it happens in the lobby, else for this run). */
  private freePassengers(driver: FakePlayer, standing: boolean): void {
    for (const q of this.players) {
      if (q.role !== 'passenger' || q.seat?.car !== driver.id) continue;
      q.role = 'spectator';
      q.seat = null;
      if (q.status === 'riding') q.status = 'spectating';
      if (standing) {
        q.standingRole = 'spectator';
        q.standingSeat = null;
      }
    }
  }

  /** A driver lost the car for this run: their stored frame goes and their riders become spectators. */
  private wentOut(p: FakePlayer, outcome: RunOutcome): void {
    this.lastCar[p.id] = null;
    const d = this.drove.get(p.id);
    if (d && Number.isNaN(d.outAt)) {
      d.outAt = this.time;
      d.outcome = outcome;
    }
    if (!this.p2Only) this.freePassengers(p, false);
  }

  private checkExpiries(): void {
    let changed = false;
    for (const p of [...this.players]) {
      if (p.status === 'paused' && this.time - p.lostAt >= DRIVER_GRACE_MS) {
        p.status = 'out';
        this.wentOut(p, 'lost');
        changed = true;
      }
      if (!p.connected && this.time - p.lostAt >= SEAT_HOLD_MS) {
        this.players.splice(this.players.indexOf(p), 1);
        changed = true;
      }
    }
    // The end of the race: whoever is still on the road goes out, late unless they are through the gate.
    if (this.raceEnds !== null && this.time >= this.raceEnds) {
      for (const p of this.players.filter(inCar)) {
        p.status = 'out';
        this.wentOut(p, 'late');
      }
      changed = true;
    }
    if (changed && this.runOver()) return this.toLobby();
    if (changed) {
      this.rollOut();
      this.broadcast();
    }
  }
}

class FakeClock implements SessionClock {
  synced = false;
  rttMs = 0;
  constructor(private readonly hub: FakeHub) {}
  now(): number { return this.hub.time + this.hub.clockOffset; }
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
  /** Head frames this connection was asked to send (after the open check). */
  headSentCount = 0;
  private readonly faults: FaultOptions | null;
  private readonly rng: Rng;
  private upLast = 0;
  private downLast = 0;
  /** Every car state is delivered in this one record, overwritten each time. */
  private readonly carRec = newCarStateRecord();
  /** Every head frame is delivered in this one record, overwritten each time. */
  private readonly headRec = newHeadStateRecord();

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

  sendHeadState(rec: HeadStateRecord): void {
    if (this.state !== 'open') return;
    this.headSentCount++;
    const copy = { ...rec };
    this.up(() => this.hub.headState(this, copy));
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

  /** The welcome, then the stored car frames, in one delivery (sent back to back, they arrive together). */
  deliverWelcome(msg: Extract<ServerMessage, { t: 'welcome' }>, cars: readonly CarStateRecord[]): void {
    const copies = cars.map((r) => ({ ...r }));
    this.deliver(msg);
    this.hub.schedule(this.downLast, () => { for (const r of copies) this.receiveCar(r); });
  }

  deliverCar(rec: CarStateRecord): void {
    const copy = { ...rec };
    this.down(() => this.receiveCar(copy));
  }

  deliverHead(rec: HeadStateRecord): void {
    const copy = { ...rec };
    this.down(() => {
      if (this.state !== 'open') return;
      Object.assign(this.headRec, copy);
      this.opts.events.onHeadState(this.headRec);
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

  private receiveCar(copy: CarStateRecord): void {
    if (this.state !== 'open') return;
    Object.assign(this.carRec, copy);
    this.opts.events.onCarState(this.carRec);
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

/** The real tracker (src/net/remoteCars.ts), recording a copy of every sample pushed into it. */
export class RecordingTracker implements RemoteCarTracker {
  readonly pushed: CarStateRecord[] = [];
  private readonly inner = createRemoteCarTracker();
  get lastRunMs(): number { return this.inner.lastRunMs; }
  push(rec: CarStateRecord): void {
    this.pushed.push({ ...rec });
    this.inner.push(rec);
  }
  sample(nowRunMs: number, out: RemotePose): boolean { return this.inner.sample(nowRunMs, out); }
  reset(): void { this.inner.reset(); }
}

/** Optional replacements for the factories a FakeEnv hands its bots. */
export interface FakeEnvOptions {
  tracker?: () => RemoteCarTracker;
  playbackClock?: () => PlaybackClock;
  interpolatedTracker?: () => InterpolatedCarTracker;
}

/** A ScenarioEnv on virtual time over a FakeHub. */
export class FakeEnv implements ScenarioEnv {
  readonly hub = new FakeHub();
  readonly trackers: RecordingTracker[] = [];
  readonly lines: string[] = [];
  readonly deps: BotDeps;
  private readonly tickers = new Set<(now: number) => void>();

  /** A function argument replaces the present-time tracker factory (the Phase 2 form). */
  constructor(opts: FakeEnvOptions | (() => RemoteCarTracker) = {}) {
    const o: FakeEnvOptions = typeof opts === 'function' ? { tracker: opts } : opts;
    this.deps = {
      createConnection: this.hub.connect,
      createTracker: o.tracker ?? (() => {
        const t = new RecordingTracker();
        this.trackers.push(t);
        return t;
      }),
      createPlaybackClock: o.playbackClock ?? createPlaybackClock,
      createInterpolatedTracker: o.interpolatedTracker ?? createInterpolatedCarTracker,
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
