// MultiplayerSession, Phase 4: crash and claim events into the timeline queues, sending our crash and
// claims, viewers drawing a crashed car until their playback reaches the crash, the run-end epilogue
// (keep watching for RESULTS_DELAY_MS, then the results), and the local crash view. Fakes stand in for
// the connection, the trackers and the playback clock.
import { LOOK_IDS } from '../../src/game/characters';
import type { CarId } from '../../src/vehicle/cars';
import type { SkyChoice } from '../../src/world/conditions';
import { CRUISE, NO_CARS, RANDOM_SKY } from '../protocol6';
import { beforeEach, describe, expect, it } from 'vitest';
import { CRASH_RESEND_MS, CRASH_STORE_PREFIX, MultiplayerSession, type RunHost } from '../../src/game/multiplayer';
import type { CrashEventRecord, ClaimEventRecord } from '../../src/game/runEvents';
import { createSnapshot } from '../../src/game/snapshot';
import type {
  CarStateRecord, ConnectionState, HeadStateRecord, PlaybackClock, RemoteCarTracker, RemotePose,
  RoomConnection, RoomConnectionOptions, SessionClock,
} from '../../src/net/contracts';
import { TARGET_HOLD_MS } from '../../src/game/spectate';
import { newCarStateRecord } from '../../src/net/index';
import {
  BUILD_ID, RESULTS_DELAY_MS, START_DELAY_MS, type BodyState, type ClientMessage, type CrashReport, type PlayerInfo, type RoomSnapshot, type RunResult,
} from '../../src/net/protocol';

let serverNow = 0;
let localNow = 0;

class FakeClock implements SessionClock {
  synced = true;
  rttMs = 40;
  now(): number { return serverNow; }
  addSample(): void {}
}

class FakeConnection implements RoomConnection {
  state: ConnectionState = 'connecting';
  readonly clock = new FakeClock();
  room: RoomSnapshot | null = null;
  you = -1;
  readonly controls: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>[] = [];
  constructor(readonly opts: RoomConnectionOptions) {}
  connect(): void {}
  close(): void {}
  sendControl(msg: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>): void {
    if (this.state === 'open') this.controls.push(msg); // like the real one: nothing goes out while down
  }
  carStates = 0;
  sendCarState(): void { if (this.state === 'open') this.carStates++; }
  sendHeadState(_rec: HeadStateRecord): void {}
  setState(s: ConnectionState): void { this.state = s; this.opts.events.onStateChange(s); }
  message(msg: Parameters<RoomConnectionOptions['events']['onMessage']>[0]): void { this.opts.events.onMessage(msg); }
}

function copyPose(s: CarStateRecord, out: RemotePose): void {
  out.px = s.px; out.py = s.py; out.pz = s.pz;
  out.qx = s.qx; out.qy = s.qy; out.qz = s.qz; out.qw = s.qw;
  out.vx = s.vx; out.vy = s.vy; out.vz = s.vz;
  out.steer = s.steer; out.flags = s.flags; out.stale = false;
}

class FakeTracker implements RemoteCarTracker {
  readonly samples: CarStateRecord[] = [];
  resets = 0;
  get lastRunMs(): number { return this.samples.length ? this.samples[this.samples.length - 1].runMs : -Infinity; }
  push(sample: CarStateRecord): void { this.samples.push({ ...sample }); }
  sample(t: number, out: RemotePose): boolean {
    let best: CarStateRecord | null = null;
    for (const s of this.samples) if (s.runMs <= t) best = s;
    if (!best) return false;
    copyPose(best, out);
    return true;
  }
  newLife(): void {}
  reset(): void { this.samples.length = 0; this.resets++; }
}

const AFTER = { vx: 1, vy: 0, vz: 12, wy: 0.5 };
const DELAY = 150;
let playback: FakePlayback | null = null;
class FakePlayback implements PlaybackClock {
  delayMs = DELAY;
  observe(): void {}
  lag = DELAY;
  advance(presentRunMs: number): number { return presentRunMs - this.lag; }
  resync(): void {}
  reset(): void {}
}

class FakeHost implements RunHost {
  readonly snapshot = createSnapshot(new Set());
  readonly log: string[] = [];
  /** Car and weather each run started with. */
  readonly runs: string[] = [];
  startRun(seed: number, slot: number, car: string, sky: SkyChoice): void {
    this.log.push(`start ${seed} ${slot}`);
    this.runs.push(`${car} ${sky.weather}`);
  }
  setClockFrozen(): void {}
  syncRunTime(): void {}
  setPaused(): void {}
  restoreCar(s: CarStateRecord): void { this.log.push(`restore ${s.pz}`); }
}

/** This tab's sessionStorage (survives a "reload": a new session in the same test). */
let tabStore: Map<string, string>;

const player = (id: number, over: Partial<PlayerInfo> = {}): PlayerInfo => ({
  id, nickname: `P${id}`, connected: true, ready: false, restart: false, status: 'driving', leader: id === 0, away: false,
  role: 'driver', seat: null, hazards: false, car: 'fortuner' as const, ...over,
});
const rider = (id: number, car: number, seat: number, over: Partial<PlayerInfo> = {}) =>
  player(id, { status: 'riding', role: 'passenger', seat: { car, seat }, ...over });
const watcher = (id: number, over: Partial<PlayerInfo> = {}) => player(id, { status: 'spectating', role: 'spectator', ...over });

const T0 = 1_000_000;
const running = (players: PlayerInfo[], runId = 1, t0 = T0): RoomSnapshot => ({
  code: 'ABC234', phase: 'running', players, run: { runId, seed: 500 + runId, t0, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE }, build: BUILD_ID, sky: RANDOM_SKY, race: CRUISE,
});
const lobby = (players: PlayerInfo[], results: RunResult[] | null = null): RoomSnapshot => ({
  code: 'ABC234', phase: 'lobby', players, run: null, build: BUILD_ID, sky: RANDOM_SKY, race: CRUISE, results,
});

const body = (over: Partial<BodyState> = {}): BodyState => ({
  px: 1, py: 0.6, pz: 900, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 25, wx: 0, wy: 0, wz: 0, ...over,
});
const report = (over: Partial<CrashReport> = {}): CrashReport => ({ ...body(), dx: 0, dy: 0, dz: 1, ...over });

let conn: FakeConnection;
let host: FakeHost;
let session: MultiplayerSession;
let interps: FakeTracker[];
let changes: number;

function makeSession(over: Partial<ConstructorParameters<typeof MultiplayerSession>[0]> = {}): MultiplayerSession {
  const s = new MultiplayerSession({
    ...over,
    code: 'ABC234', url: 'ws://x/ws/ABC234', nickname: 'Ann', clientId: 'c-1', host,
    localNow: () => localNow,
    createConnection: (o) => (conn = new FakeConnection(o)),
    createTracker: () => new FakeTracker(),
    createInterpolatedTracker: () => {
      const t = new FakeTracker();
      interps.push(t);
      return t;
    },
    createPlaybackClock: () => (playback = new FakePlayback()),
    store: { getItem: (k) => tabStore.get(k) ?? null, setItem: (k, v) => { tabStore.set(k, v); } },
  });
  s.onChange = () => { changes++; };
  return s;
}

function join(room: RoomSnapshot, you = 1): void {
  session.connect();
  conn.setState('open');
  conn.message({ t: 'welcome', you, room, now: serverNow });
}

function frame(ms = 16): void {
  localNow += ms;
  serverNow += ms;
  session.beforeSteps(true);
  session.afterSteps(host.snapshot.runTime);
}

const car = (playerId: number, runMs: number, over: Partial<CarStateRecord> = {}): CarStateRecord =>
  ({ ...newCarStateRecord(), playerId, runMs, pz: 1000 + runMs / 10, ...over });

const crashEvent = (car: number, runMs: number, occupants = [car], seats = [0]) =>
  ({ t: 'event' as const, kind: 'crash' as const, car, at: T0 + runMs, runMs, state: report(), seed: 77, occupants, seats });
const claimEvent = (id: number, by: number, runMs: number) =>
  ({ t: 'event' as const, kind: 'claim' as const, id, by, at: T0 + runMs, runMs, state: body() });

function drainCrashes(t: number): CrashEventRecord[] {
  const out: CrashEventRecord[] = [];
  session.crashes.drain(t, (r) => out.push({ ...r, state: { ...r.state }, occupants: r.occupants.slice(0, r.count), seats: r.seats.slice(0, r.count) }));
  return out;
}

function drainClaims(t: number): ClaimEventRecord[] {
  const out: ClaimEventRecord[] = [];
  session.claims.drain(t, (r) => out.push({ ...r, state: { ...r.state } }));
  return out;
}

beforeEach(() => {
  serverNow = T0 + 10_000;
  localNow = 50_000;
  host = new FakeHost();
  interps = [];
  changes = 0;
  tabStore = new Map();
  session = makeSession();
});

describe('crash and claim events', () => {
  it('queues crashes and claims (every car, ours too) for the timeline', () => {
    join(running([player(0), player(1), rider(2, 0, 1)]));
    conn.message(crashEvent(0, 9_000, [0, 2], [0, 1]));
    conn.message(claimEvent(4242, 0, 9_500));
    conn.message(claimEvent(5555, 1, 9_600)); // our own: a ghost for when we watch instead of driving
    conn.message(crashEvent(1, 9_900));
    expect(drainCrashes(9_500).map((c) => [c.car, c.runMs, c.seed, c.occupants, c.seats])).toEqual([[0, 9_000, 77, [0, 2], [0, 1]]]);
    expect(drainCrashes(1e9).map((c) => c.car)).toEqual([1]);
    expect(drainClaims(1e9).map((c) => [c.id, c.by, c.runMs])).toEqual([[4242, 0, 9_500], [5555, 1, 9_600]]);
  });

  it('drops events stamped before this run started (late ones from the previous run) and repeats per car', () => {
    join(running([player(0), player(1)], 2, T0));
    conn.message({ ...crashEvent(0, 100), at: T0 - START_DELAY_MS - 5 }); // before this run's countdown
    conn.message({ ...claimEvent(1, 0, 100), at: T0 - START_DELAY_MS - 5 }); // before this run's countdown
    conn.message(crashEvent(0, 200));
    conn.message(crashEvent(0, 300)); // the room sends one per car per run; a repeat is ignored
    expect(drainCrashes(1e9).map((c) => c.runMs)).toEqual([200]);
    expect(drainClaims(1e9)).toEqual([]);
  });

  it('marks what the room tells again to whoever joins or reloads as past; what comes later is not', () => {
    join(running([player(0), player(1), player(2), player(3)])); // at run time 10 s
    conn.message(crashEvent(0, 9_900)); // a moment before we came
    serverNow += 4_000;
    conn.message({ ...crashEvent(2, 9_950), at: serverNow }); // crashed before too, but their link was down: news to all
    conn.message(crashEvent(3, 13_900));
    expect(drainCrashes(1e9).map((c) => [c.car, c.past])).toEqual([[0, true], [2, false], [3, false]]);
  });

  it('a crash that happened while our link was down is news, though the room tells it after the welcome', () => {
    join(running([player(0), rider(1, 0, 1), player(2)]));
    conn.message(crashEvent(2, 9_000));
    conn.setState('reconnecting');
    serverNow += 5_000;
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: running([player(0, { status: 'out' }), watcher(1), player(2, { status: 'out' })]), now: serverNow });
    conn.message(crashEvent(2, 9_000));
    conn.message(crashEvent(0, 12_000, [0, 1], [0, 1]));
    expect(drainCrashes(1e9).map((c) => [c.car, c.past])).toEqual([[2, true], [0, false]]);
  });

  it('claims told again after every reconnect do not push out new ones', () => {
    const claims = Array.from({ length: 130 }, (_, i) => claimEvent(i, 0, 5_000 + i));
    join(running([player(0), player(1)]));
    for (const c of claims) conn.message(c);
    for (let k = 0; k < 3; k++) {
      conn.message({ t: 'welcome', you: 1, room: running([player(0), player(1)]), now: serverNow });
      for (const c of claims) conn.message(c);
    }
    conn.message(claimEvent(900, 0, 9_990));
    const got = drainClaims(1e9).map((c) => c.id);
    expect(got).toHaveLength(131);
    expect(got).toContain(900);
    conn.message({ t: 'room', room: running([player(0), player(1)], 2, serverNow + 3000) });
    conn.message({ ...claimEvent(900, 0, 100), at: serverNow + 3100 }); // the same car in the next run
    expect(drainClaims(1e9).map((c) => c.id)).toEqual([900]);
  });

  it('ignores events outside a run', () => {
    join(lobby([player(0, { status: 'lobby' }), player(1, { status: 'lobby' })]));
    conn.message(crashEvent(0, 100));
    expect(session.crashes.size).toBe(0);
  });

  it('a new run clears what was still waiting', () => {
    join(running([player(0), player(1)]));
    conn.message(crashEvent(0, 20_000));
    conn.message(claimEvent(3, 0, 20_000));
    conn.message({ t: 'room', room: running([player(0), player(1)], 2, serverNow + 3000) });
    expect(session.crashes.size).toBe(0);
    expect(session.claims.size).toBe(0);
  });
});

describe('sending our crash and claims', () => {
  it('reports the crash once, with only the CrashReport fields', () => {
    join(running([player(0), player(1)]));
    session.reportCrash(9_876, { ...report(), extra: 1 } as CrashReport, AFTER);
    session.reportCrash(9_900, report(), AFTER);
    const crashes = conn.controls.filter((c) => c.t === 'crash');
    expect(crashes).toEqual([{ t: 'crash', runMs: 9_876, state: report(), after: AFTER }]);
  });

  it('re-sends a crash that went out while the link was down, until the room has us out', () => {
    join(running([player(0), player(1)]));
    conn.setState('reconnecting');
    session.reportCrash(9_000, report(), AFTER);
    expect(conn.controls.filter((c) => c.t === 'crash')).toEqual([]);
    conn.setState('open');
    expect(conn.controls.filter((c) => c.t === 'crash')).toHaveLength(1);
    conn.message({ t: 'room', room: running([player(0), player(1, { status: 'out' })]) });
    conn.setState('reconnecting');
    conn.setState('open');
    expect(conn.controls.filter((c) => c.t === 'crash')).toHaveLength(1);
  });

  it('keeps re-sending the crash every CRASH_RESEND_MS while the room still shows us with a car', () => {
    join(running([player(0), player(1)]));
    session.reportCrash(9_000, report(), AFTER);
    const crashes = () => conn.controls.filter((c) => c.t === 'crash').length;
    expect(crashes()).toBe(1);
    frame(CRASH_RESEND_MS - 20);
    expect(crashes()).toBe(1);
    frame(40); // the first one was lost: the room still has us driving
    expect(crashes()).toBe(2);
    conn.message({ t: 'room', room: running([player(0), player(1, { status: 'out' })]) });
    frame(CRASH_RESEND_MS * 3);
    expect(crashes()).toBe(2);
  });

  it('a reload during the run neither restores nor restarts the crashed car, and tells the room again', () => {
    join(running([player(0), player(1)]));
    frame();
    conn.setState('reconnecting'); // the crash never reaches the room
    session.reportCrash(9_000, report({ pz: 1234 }), AFTER);
    expect([...tabStore.keys()]).toEqual([`${CRASH_STORE_PREFIX}ABC234`]);
    // Reload: a new session in the same tab; the room still has us driving and replays our last car state.
    host = new FakeHost();
    session = makeSession();
    join(running([player(0), player(1)]));
    conn.opts.events.onCarState(car(1, 9_500));
    frame();
    frame();
    expect(host.log).toEqual([]); // no restore of the wreck, no fresh car at the spawn
    expect(session.driving).toBe(false);
    const crashes = conn.controls.filter((c) => c.t === 'crash');
    expect(crashes).toEqual([{ t: 'crash', runMs: 9_000, state: report({ pz: 1234 }), after: AFTER }]);
  });

  it('car and weather of a run are the ones the room wrote into it, whatever is chosen here now, also after a reload', () => {
    const room = (runId: number, mine: CarId, weather: 'rain' | 'fog', t0 = T0) => {
      const r = running([player(0), player(1, { car: 'swift' })], runId, t0);
      return { ...r, run: { ...r.run!, sky: { weather, time: 'day' as const }, cars: ['fortuner', mine, null, null, null, null, null, null] as (CarId | null)[] } };
    };
    session.chooseCar('swift');
    join(room(1, 'brz', 'rain'));
    frame();
    host = new FakeHost();
    session = makeSession();
    session.chooseCar('swift');
    join(room(1, 'brz', 'rain'));
    frame();
    expect(host.runs).toEqual(['brz rain']);
    expect(session.carOf(1)).toBe('brz');
    expect(session.timelineSky.weather).toBe('rain');
    conn.message({ t: 'room', room: room(2, 'swift', 'fog', serverNow + 3000) });
    frame();
    expect(host.runs.at(-1)).toBe('swift fog');
  });

  it('tells the room our car until it has it, and only then', () => {
    session.chooseCar('brz');
    join(lobby([player(0), player(1)]));
    const asked = () => conn.controls.filter((c) => c.t === 'car');
    expect(asked()).toEqual([{ t: 'car', car: 'brz' }]);
    conn.message({ t: 'room', room: lobby([player(0, { ready: true }), player(1)]) }); // not yet
    expect(asked()).toHaveLength(1);
    conn.message({ t: 'room', room: lobby([player(0), player(1, { car: 'brz' })]) });
    session.chooseCar('brz');
    expect(asked()).toHaveLength(1);
    session.chooseCar('swift');
    frame(1000);
    expect(asked().at(-1)).toEqual({ t: 'car', car: 'swift' });
  });

  it('clicking quickly through characters and cars sends few messages, and the last pick arrives', () => {
    join(lobby([player(0), player(1)]));
    const sent = () => conn.controls.filter((c) => c.t === 'car' || c.t === 'look'), looks = LOOK_IDS.slice(1);
    // Five clicks a second for four seconds. The room throws out who sends every one of them (STATE_CHANGES_PER_SECOND).
    for (let i = 0; i < 20; i++) { session.chooseLook(looks[i % looks.length]); if (i % 4 === 0) session.chooseCar(i % 8 ? 'swift' : 'porsche'); for (let k = 0; k < 10; k++) frame(20); }
    expect(sent().length).toBeLessThanOrEqual(8);
    session.chooseLook('sage'); session.chooseCar('swift'); // (not the one the room still says: that needs no message)
    for (let k = 0; k < 100; k++) frame(20);
    expect(sent().filter((c) => c.t === 'look').at(-1)).toEqual({ t: 'look', look: 'sage' });
    expect(sent().filter((c) => c.t === 'car').at(-1)).toEqual({ t: 'car', car: 'swift' });
  });

  it('asks again for car and weather when the room did not take them, without anything else happening', () => {
    const storm = { weather: 'storm', time: 'night' } as const, rain = { weather: 'rain', time: 'day' } as const;
    const leader = (over = {}) => ({ ...lobby([player(0, { leader: false }), player(1, { leader: true, ...over })]) });
    const sent = (t: string) => conn.controls.filter((c) => c.t === t).length;
    join(leader()); session.chooseCar('brz'); session.chooseSky(rain); session.chooseSky(storm);
    expect(session.sky).toEqual(storm); // the picker shows the pick, not what the room still says
    const cars = sent('car'), skies = sent('sky');
    const wait = (ms: number) => { for (let t = 0; t < ms; t += 100) { serverNow += 100; localNow += 100; frame(); } };
    wait(3000);
    expect(sent('car')).toBeGreaterThan(cars); expect(sent('sky')).toBeGreaterThan(skies); expect(sent('sky')).toBeLessThan(skies + 4);
    expect(conn.controls.filter((c) => c.t === 'sky').at(-1)).toEqual({ t: 'sky', sky: storm });
    conn.message({ t: 'room', room: { ...leader({ car: 'brz' }), sky: storm } });
    const done = conn.controls.length;
    wait(6000);
    expect(conn.controls.slice(done).filter((c) => c.t === 'car' || c.t === 'sky')).toEqual([]);
  });

  it('a pick taken back before the room answered the first one is the one that counts', () => {
    const start = { weather: 'random', time: 'random' } as const, rain = { weather: 'rain', time: 'random' } as const;
    const leader = (sky: SkyChoice) => ({ ...lobby([player(0, { leader: false }), player(1, { leader: true })]), sky });
    const skies = () => conn.controls.filter((c) => c.t === 'sky').map((c) => (c as { sky: SkyChoice }).sky.weather);
    join(leader(start)); session.chooseSky(rain); frame(100); session.chooseSky(start); frame(100);
    expect(skies()).toEqual(['rain', 'random']);
    conn.message({ t: 'room', room: leader(rain) }); // the answer to the first
    expect(session.sky).toEqual(start); // the picker does not jump back
    for (let i = 0; i < 40; i++) frame(100); // the second one was lost: asked again
    expect(skies().at(-1)).toBe('random'); expect(skies().length).toBeGreaterThan(2);
  });

  it('forgets a pick of weather when somebody else leads', () => {
    const storm = { weather: 'storm', time: 'night' } as const;
    join(lobby([player(0, { leader: false }), player(1, { leader: true })])); session.chooseSky(storm);
    conn.message({ t: 'room', room: lobby([player(0, { leader: true }), player(1, { leader: false })]) });
    expect(session.sky).toEqual(session.state.room!.sky);
  });

  it('a room we made starts with the weather of the menu, until the leader picks another', () => {
    const storm = { weather: 'storm', time: 'night' } as const, fog = { weather: 'fog', time: 'day' } as const, skies = () => conn.controls.filter((c) => c.t === 'sky');
    const leader = (sky: SkyChoice) => ({ ...lobby([player(0, { leader: false }), player(1, { leader: true })]), sky });
    session = makeSession({ sky: storm });
    join(leader(RANDOM_SKY));
    expect(skies()).toEqual([{ t: 'sky', sky: storm }]); expect(session.sky).toEqual(storm);
    conn.message({ t: 'room', room: leader(storm) }); for (let i = 0; i < 40; i++) frame(100);
    session.chooseSky(fog); conn.message({ t: 'room', room: leader(fog) }); for (let i = 0; i < 40; i++) frame(100);
    expect(skies().at(-1)).toEqual({ t: 'sky', sky: fog }); expect(session.sky).toEqual(fog);
  });

  it('the weather of the menu changes nothing in a room somebody else leads', () => {
    session = makeSession({ sky: { weather: 'storm', time: 'night' } });
    join(lobby([player(0, { leader: true }), player(1, { leader: false })]));
    for (let i = 0; i < 40; i++) frame(100);
    expect(conn.controls.filter((c) => c.t === 'sky')).toEqual([]); expect(session.sky).toEqual(RANDOM_SKY);
  });

  it('only the leader sends a choice of weather', () => {
    const storm = { weather: 'storm', time: 'night' } as const;
    join(lobby([player(0), player(1)])); // we are player 1
    session.chooseSky(storm);
    expect(conn.controls.filter((c) => c.t === 'sky')).toEqual([]);
    conn.message({ t: 'room', room: lobby([player(0, { leader: false }), player(1, { leader: true })]) });
    session.chooseSky(storm);
    expect(conn.controls.filter((c) => c.t === 'sky')).toEqual([{ t: 'sky', sky: storm }]);
  });

  it('the saved crash belongs to its run only: the next run starts as usual', () => {
    join(running([player(0), player(1)]));
    session.reportCrash(9_000, report(), AFTER);
    host = new FakeHost();
    session = makeSession();
    join(running([player(0), player(1)], 2, serverNow + 3000));
    frame();
    expect(host.log).toEqual(['start 502 1']);
  });

  it('does not report a crash without a car, or an invalid one', () => {
    join(running([player(0), watcher(1)]));
    session.reportCrash(9_000, report(), AFTER);
    join(running([player(0), player(1)]));
    session.reportCrash(9_000, report({ dx: 0, dy: 0, dz: 0 }), AFTER);
    expect(conn.controls.filter((c) => c.t === 'crash')).toEqual([]);
  });

  it('sends claims only while we have a car, with only the BodyState fields', () => {
    join(running([player(0), player(1)]));
    expect(session.sendClaim(12, 9_000, { ...body(), dx: 3 } as BodyState)).toBe(true);
    expect(conn.controls.filter((c) => c.t === 'claim')).toEqual([{ t: 'claim', id: 12, runMs: 9_000, state: body() }]);
    conn.message({ t: 'room', room: running([player(0), player(1, { status: 'out' })]) });
    expect(session.sendClaim(13, 9_100, body())).toBe(true); // handled: it can never be sent now
    expect(conn.controls.filter((c) => c.t === 'claim')).toHaveLength(1);
  });

  it('says a claim was not sent while the connection is down (the director keeps it pending)', () => {
    join(running([player(0), player(1)]));
    conn.setState('reconnecting');
    expect(session.sendClaim(12, 9_000, body())).toBe(false);
    conn.setState('open');
    expect(session.sendClaim(12, 9_000, body())).toBe(true);
    expect(conn.controls.filter((c) => c.t === 'claim')).toHaveLength(1);
  });
});

describe('viewers: a crashed car stays until the playback reaches its crash', () => {
  it('draws the out driver from its samples until the crash time, then not', () => {
    join(running([player(0), watcher(1), player(2)]));
    frame();
    const present = serverNow - T0;
    conn.opts.events.onCarState(car(2, present - 200));
    // Driver 2 crashes at present - 50; the room already has them out.
    conn.message({ t: 'room', room: running([player(0), watcher(1), player(2, { status: 'out' })]) });
    conn.message(crashEvent(2, present - 50));
    frame(16); // playback = present - 134: before the crash
    expect(session.remotes[2].visible).toBe(true);
    frame(200); // playback = present + 66: past the crash
    expect(session.remotes[2].visible).toBe(false);
  });
});

describe('the run-end epilogue', () => {
  it('keeps a spectator watching the ended run for RESULTS_DELAY_MS, then the lobby with the results', () => {
    join(running([player(0), watcher(1)]));
    frame();
    conn.opts.events.onCarState(car(0, serverNow - T0 - 100));
    frame();
    expect(session.watchedCar).toBe(0);
    const results: RunResult[] = [{ id: 0, nickname: 'P0', distance: 1234, timeMs: 10_000, outcome: 'crashed' }];
    conn.message(crashEvent(0, serverNow - T0 - 20));
    conn.message({ t: 'room', room: lobby([player(0, { status: 'lobby' }), watcher(1, { status: 'lobby' })], results) });
    expect(session.inEpilogue).toBe(true);
    expect(session.viewMode).toBe('spectate');
    expect(session.viewing).toBe(true);
    expect(session.watchedCar).toBe(0);
    expect(session.timelineRunId).toBe(1);
    expect(session.timelineSeed).toBe(501);
    expect(session.resultsReady).toBe(false);
    expect(session.crashes.size).toBe(1); // still to play on the playback timeline
    const before = changes;
    frame(200);
    expect(session.playbackMs).toBe(serverNow - T0 - DELAY); // the timeline keeps running, past the crash
    expect(drainCrashes(session.timelineMs()).map((c) => c.car)).toEqual([0]);
    frame(RESULTS_DELAY_MS + DELAY);
    expect(session.inEpilogue).toBe(false);
    expect(session.viewMode).toBe('none');
    expect(session.resultsReady).toBe(true);
    expect(changes).toBeGreaterThan(before); // the app re-renders: results now
    expect(session.state.room?.results).toEqual(results);
  });

  it('a viewer far behind the present still sees the last crash for the full time', () => {
    join(running([player(0), watcher(1)]));
    frame();
    playback!.lag = 2000; // held by a stall: they see everything 2 s later
    frame();
    conn.message({ t: 'room', room: lobby([player(0, { status: 'lobby' }), watcher(1, { status: 'lobby' })]) });
    frame(RESULTS_DELAY_MS + 1900);
    expect(session.inEpilogue).toBe(true);
    frame(200);
    expect(session.inEpilogue).toBe(false);
  });

  it('the spectator camera stays on a crashed car longer when the view is behind', () => {
    join(running([player(0), watcher(1), player(2)]));
    frame();
    playback!.lag = 2000;
    frame();
    conn.message({ t: 'room', room: running([player(0, { status: 'out' }), watcher(1), player(2)]) });
    frame();
    frame(TARGET_HOLD_MS + 1500);
    expect(session.watchedCar).toBe(0);
    frame(1000);
    expect(session.watchedCar).toBe(2);
  });

  it('keeps a rider on the host car and seat', () => {
    join(running([player(0), rider(1, 0, 3)]));
    frame();
    conn.message({ t: 'room', room: lobby([player(0, { status: 'lobby' }), rider(1, 0, 3, { status: 'lobby' })]) });
    expect(session.viewMode).toBe('ride');
    expect(session.watchedCar).toBe(0);
    expect(session.watchedSeat).toBe(3);
  });

  it('does not reset the trackers at the run end, only when the next run starts', () => {
    join(running([player(0), watcher(1)]));
    frame();
    conn.opts.events.onCarState(car(0, serverNow - T0 - 100));
    conn.message({ t: 'room', room: lobby([player(0, { status: 'lobby' }), watcher(1, { status: 'lobby' })]) });
    expect(interps[0].resets).toBe(0);
    frame(RESULTS_DELAY_MS + DELAY + 10);
    conn.message({ t: 'room', room: running([player(0), watcher(1)], 2, serverNow + 3000) });
    expect(interps[0].resets).toBe(1);
    expect(session.resultsReady).toBe(false);
  });

  it('a new run during the epilogue ends it at once', () => {
    join(running([player(0), watcher(1)]));
    frame();
    conn.message({ t: 'room', room: lobby([player(0, { status: 'lobby' }), watcher(1, { status: 'lobby' })]) });
    conn.message({ t: 'room', room: running([player(0), watcher(1)], 2, serverNow + 3000) });
    expect(session.inEpilogue).toBe(false);
    expect(session.timelineRunId).toBe(2);
  });

  it('the last driver, whose crash ends the run in the same snapshot, watches too before the results', () => {
    // The room sends the crash event, then one snapshot with the driver out and the run over.
    join(running([player(0, { status: 'out' }), player(1)]));
    frame();
    session.reportCrash(9_900, report(), AFTER);
    conn.message(crashEvent(1, 9_900));
    conn.message({ t: 'room', room: lobby([player(0, { status: 'lobby' }), player(1, { status: 'lobby' })], [
      { id: 1, nickname: 'P1', distance: 900, timeMs: 9_900, outcome: 'crashed' },
    ]) });
    expect(session.inEpilogue).toBe(true);
    expect(session.viewMode).toBe('drive'); // still our own car (and ragdoll) on screen
    expect(session.viewing).toBe(false);
    expect(session.driving).toBe(false);
    expect(session.timelineRunId).toBe(1);
    expect(session.timelineMs()).toBe(serverNow - T0);
    expect(session.resultsReady).toBe(false);
    frame(RESULTS_DELAY_MS - 20);
    expect(session.resultsReady).toBe(false);
    frame(40);
    expect(session.resultsReady).toBe(true);
    expect(session.timelineRunId).toBe(-1);
  });

  it('takes a crash event that arrives just after the run-end snapshot (the epilogue run)', () => {
    join(running([player(0), watcher(1)]));
    frame();
    conn.message({ t: 'room', room: lobby([player(0, { status: 'lobby' }), watcher(1, { status: 'lobby' })]) });
    conn.message(crashEvent(0, serverNow - T0 - 30));
    expect(session.crashes.size).toBe(1);
  });

  it('players in the lobby when nothing was watched get no epilogue but still the results', () => {
    join(running([player(0), player(1, { status: 'out' })]));
    conn.message({ t: 'room', room: lobby([player(0, { status: 'lobby' }), player(1, { status: 'lobby' })]) });
    // An out player is a spectator (P3): it watched, so it gets the epilogue too.
    expect(session.inEpilogue).toBe(true);
    const fresh = makeSession();
    session = fresh;
    join(lobby([player(0, { status: 'lobby' }), player(1, { status: 'lobby' })], [{ id: 0, nickname: 'P0', distance: 1, timeMs: 1, outcome: 'left' }]));
    expect(session.resultsReady).toBe(false); // joined after the run: not its results to show
  });
});

describe('audit fixes', () => {
  it('BUG-002: car frames go out while the crash is pending, and stop once the room has us out', () => {
    join(running([player(0), player(1)]));
    frame();
    session.reportCrash(9_000, report(), AFTER);
    const before = conn.carStates;
    frame(100);
    expect(conn.carStates).toBeGreaterThan(before); // the room still shows us driving
    conn.message({ t: 'room', room: running([player(0), player(1, { status: 'out' })]) });
    const accepted = conn.carStates;
    for (let i = 0; i < 10; i++) frame(100);
    expect(conn.carStates).toBe(accepted);
  });

  it('BUG-003: dismissed results are per session (a run with the same id in another room shows its own)', () => {
    const endRun = () => {
      conn.message({ t: 'room', room: lobby([player(0, { status: 'lobby' }), watcher(1, { status: 'lobby' })], [
        { id: 0, nickname: 'P0', distance: 10, timeMs: 1000, outcome: 'crashed' },
      ]) });
      frame(RESULTS_DELAY_MS + DELAY + 10);
    };
    join(running([player(0), watcher(1)]));
    frame();
    endRun();
    expect(session.resultsReady).toBe(true);
    session.dismissResults();
    expect(session.resultsReady).toBe(false);
    session = makeSession(); // room B, whose run also has id 1
    join(running([player(0), watcher(1)]));
    frame();
    endRun();
    expect(session.resultsReady).toBe(true);
  });

  it('BUG-013: a horn during the countdown plays at once; a countdown claim is kept; older events still drop', () => {
    serverNow = T0 - 2000;
    join(running([player(0), player(1)]));
    const honks: number[] = [];
    session.onHorn = (car) => honks.push(car);
    conn.message({ t: 'event', kind: 'horn', car: 0, by: 0, at: T0 - 1500 });
    expect(honks).toEqual([0]);
    conn.message(claimEvent(7, 0, -1200));
    expect(session.claims.size).toBe(1);
    conn.message({ t: 'event', kind: 'horn', car: 0, by: 0, at: T0 - START_DELAY_MS - 1 }); // the run before
    conn.message({ ...claimEvent(8, 0, -3001), at: T0 - START_DELAY_MS - 1 });
    expect(honks).toEqual([0]);
    expect(session.claims.size).toBe(1);
  });

  it('BUG-014: "drive next run" counts only when it went out, and goes out again after a reconnect', () => {
    join(running([player(0), watcher(1)]));
    conn.setState('reconnecting');
    session.chooseRole('driver');
    expect(session.state.standingRole).toBeNull(); // dropped: not recorded
    conn.setState('open');
    expect(conn.controls.filter((c) => c.t === 'role')).toEqual([]);
    session.chooseRole('driver');
    expect(session.state.standingRole).toBe('driver');
    expect(conn.controls.filter((c) => c.t === 'role')).toHaveLength(1);
    conn.setState('reconnecting');
    conn.setState('open'); // the room may not have it (lost with the link): tell it again
    expect(conn.controls.filter((c) => c.t === 'role')).toEqual([{ t: 'role', role: 'driver' }, { t: 'role', role: 'driver' }]);
  });
});

describe('the local crash view', () => {
  it('a crashed driver keeps the present-time view while the game holds it, with the viewer pieces warm', () => {
    join(running([player(0), player(1)]));
    frame();
    conn.message({ t: 'room', room: running([player(0), player(1, { status: 'out' })]) });
    session.localCrashView = true;
    frame();
    expect(session.viewMode).toBe('spectate');
    expect(session.viewing).toBe(false);
    expect(session.timelineMs()).toBe(serverNow - T0);
    expect(interps.length).toBeGreaterThan(0); // built already, so the switch to watching is smooth
    session.localCrashView = false;
    frame();
    expect(session.viewing).toBe(true);
    expect(session.timelineMs()).toBe(serverNow - T0 - DELAY);
  });
});
