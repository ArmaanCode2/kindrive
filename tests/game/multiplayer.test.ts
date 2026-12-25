import { CRUISE, NO_CARS, RANDOM_SKY } from '../protocol6';
import { beforeEach, describe, expect, it } from 'vitest';
import { MultiplayerSession, type RunHost } from '../../src/game/multiplayer';
import { createSnapshot } from '../../src/game/snapshot';
import type {
  CarStateRecord, ConnectionState, RemoteCarTracker, RemotePose, RoomConnection, RoomConnectionOptions, SessionClock,
} from '../../src/net/contracts';
import { newCarStateRecord } from '../../src/net/index';
import {
  BUILD_ID, CAR_FLAG, PROTOCOL_VERSION, type ClientMessage, type PlayerInfo, type RoomSnapshot, type ServerMessage,
} from '../../src/net/protocol';

// ---------------------------------------------------------------- fakes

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
  connected = false;
  closed = false;
  readonly controls: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>[] = [];
  readonly carStates: CarStateRecord[] = [];

  constructor(readonly opts: RoomConnectionOptions) {}

  connect(): void { this.connected = true; }
  close(): void { this.closed = true; }
  sendControl(msg: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>): void { this.controls.push(msg); }
  sendCarState(rec: CarStateRecord): void { this.carStates.push({ ...rec }); }
  sendHeadState(): void {}

  setState(s: ConnectionState): void {
    this.state = s;
    this.opts.events.onStateChange(s);
  }

  message(msg: ServerMessage): void {
    if (msg.t === 'welcome') { this.you = msg.you; this.room = msg.room; }
    if (msg.t === 'room') this.room = msg.room;
    this.opts.events.onMessage(msg);
  }
}

class FakeTracker implements RemoteCarTracker {
  readonly samples: CarStateRecord[] = [];
  stale = false;
  resets = 0;
  get lastRunMs(): number { return this.samples.length ? this.samples[this.samples.length - 1].runMs : -Infinity; }
  push(sample: CarStateRecord): void { this.samples.push({ ...sample }); }
  sample(_nowRunMs: number, out: RemotePose): boolean {
    const s = this.samples[this.samples.length - 1];
    if (!s) return false;
    out.px = s.px; out.py = s.py; out.pz = s.pz;
    out.qx = s.qx; out.qy = s.qy; out.qz = s.qz; out.qw = s.qw;
    out.vx = s.vx; out.vy = s.vy; out.vz = s.vz;
    out.steer = s.steer; out.flags = s.flags; out.stale = this.stale;
    return true;
  }
  newLife(): void {}
  reset(): void { this.samples.length = 0; this.resets++; }
}

class FakeHost implements RunHost {
  readonly snapshot = createSnapshot(new Set());
  readonly starts: { seed: number; slot: number }[] = [];
  frozen = false;
  paused = false;
  readonly syncs: number[] = [];
  /** Order of calls that change state (setPaused only when the value changes, like the simulation). */
  readonly log: string[] = [];
  startRun(seed: number, slot: number): void {
    this.starts.push({ seed, slot });
    this.log.push('start');
    this.paused = false; // the simulation's restartRun clears its paused state
  }
  setClockFrozen(frozen: boolean): void { this.frozen = frozen; }
  syncRunTime(seconds: number): void {
    this.syncs.push(seconds);
    this.log.push(`sync ${seconds}`);
  }
  /** Durations passed on resume (seconds; 0 when none was given). */
  readonly resumes: number[] = [];
  setPaused(paused: boolean, pausedForSeconds = 0): void {
    if (paused !== this.paused) this.log.push(`paused ${paused}`);
    if (!paused && this.paused) this.resumes.push(pausedForSeconds);
    this.paused = paused;
    this.snapshot.paused = paused;
    this.snapshot.ghost = paused;
  }
}

// ---------------------------------------------------------------- helpers

const player = (id: number, over: Partial<PlayerInfo> = {}): PlayerInfo => ({
  id, nickname: `P${id}`, connected: true, ready: false, restart: false, status: 'lobby', leader: id === 0, away: false, role: 'driver', seat: null, hazards: false, car: 'fortuner' as const, ...over,
});

const lobbyRoom = (players: PlayerInfo[] = [player(0), player(1)]): RoomSnapshot => ({
  code: 'ABC234', phase: 'lobby', players, run: null, build: BUILD_ID, sky: RANDOM_SKY, race: CRUISE,
});

const runRoom = (runId: number, t0: number, statuses: PlayerInfo['status'][] = ['driving', 'driving', 'driving'], over: Partial<PlayerInfo>[] = []): RoomSnapshot => ({
  code: 'ABC234', phase: 'running',
  players: statuses.map((status, id) => player(id, { status, ...(over[id] ?? {}) })),
  run: { runId, seed: 1000 + runId, t0, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE }, build: BUILD_ID, sky: RANDOM_SKY, race: CRUISE,
});

let conn: FakeConnection;
let trackers: FakeTracker[];
let host: FakeHost;
let session: MultiplayerSession;

function makeSession(createConnection?: (o: RoomConnectionOptions) => RoomConnection): MultiplayerSession {
  return new MultiplayerSession({
    code: 'ABC234', url: 'ws://127.0.0.1:5173/ws/ABC234', nickname: 'Ann', clientId: 'client-1', host,
    localNow: () => localNow,
    createConnection: createConnection ?? ((o) => (conn = new FakeConnection(o))),
    createTracker: () => {
      const t = new FakeTracker();
      trackers.push(t);
      return t;
    },
    // Out and waiting players watch on the playback timeline (P3; see sessionP3.test.ts).
    createInterpolatedTracker: () => new FakeTracker(),
    createPlaybackClock: () => ({ delayMs: 150, observe() {}, advance: (present: number) => present - 150, resync() {}, reset() {} }),
  });
}

/** One game frame: before the steps, then after them (render time = snapshot run time). */
function frame(canStart = true, handbrake = false): void {
  session.beforeSteps(canStart);
  host.snapshot.handbrake = handbrake;
  session.afterSteps(host.snapshot.runTime);
}

function remoteState(playerId: number, runMs: number, over: Partial<CarStateRecord> = {}): CarStateRecord {
  return { ...newCarStateRecord(), playerId, runMs, px: playerId, pz: 100 + runMs / 1000, ...over };
}

let t0Run1 = 0;

/** Join as slot 1 and start run 1 with t0 three seconds from now. */
function joinAndStartRun(): void {
  session.connect();
  conn.setState('open');
  conn.message({ t: 'welcome', you: 1, room: lobbyRoom(), now: serverNow });
  t0Run1 = serverNow + 3000;
  conn.message({ t: 'room', room: runRoom(1, t0Run1) });
}

beforeEach(() => {
  serverNow = 1_000_000;
  localNow = 5_000;
  trackers = [];
  host = new FakeHost();
  session = makeSession();
});

// ---------------------------------------------------------------- tests

describe('MultiplayerSession: joining', () => {
  it('connects to the room URL with a hello carrying nickname, client id, build and protocol version', () => {
    session.connect();
    expect(conn.connected).toBe(true);
    expect(conn.opts.url).toBe('ws://127.0.0.1:5173/ws/ABC234');
    expect(conn.opts.hello).toEqual({ t: 'hello', v: PROTOCOL_VERSION, nickname: 'Ann', clientId: 'client-1', build: BUILD_ID });
  });

  it('reports state changes to the lobby UI', () => {
    const seen: string[] = [];
    session.onChange = (s) => seen.push(s.room ? 'room' : s.connection);
    session.connect();
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: lobbyRoom(), now: serverNow });
    expect(seen).toEqual(['open', 'room']);
  });

  it('shows the error state when the connection cannot even be created', () => {
    session = makeSession(() => { throw new Error('createRoomConnection is not implemented yet'); });
    session.connect();
    expect(session.state.failure?.message).toMatch(/not implemented/);
    expect(() => frame()).not.toThrow();
    expect(() => session.setHidden(true)).not.toThrow();
    expect(host.starts).toHaveLength(0);
  });

  it('closes the connection when the room turns out to be on another build', () => {
    session.connect();
    conn.message({ t: 'welcome', you: 1, room: { ...lobbyRoom(), build: `${BUILD_ID}-old` }, now: 0 });
    expect(conn.closed).toBe(true);
  });

  it('sends ready toggles from the latest snapshot', () => {
    session.connect();
    conn.message({ t: 'welcome', you: 1, room: lobbyRoom(), now: 0 });
    session.toggleReady();
    expect(conn.controls).toEqual([{ t: 'ready', ready: true }]);
    conn.message({ t: 'room', room: lobbyRoom([player(0), player(1, { ready: true })]) });
    session.toggleReady();
    expect(conn.controls[1]).toEqual({ t: 'ready', ready: false });
  });

  it('holds the car (paused, traffic still running) while in the lobby', () => {
    session.connect();
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: lobbyRoom(), now: 0 });
    frame();
    expect(host.paused).toBe(true);
    expect(host.frozen).toBe(false);
    expect(session.driving).toBe(false);
  });
});

describe('MultiplayerSession: run start, countdown and clock', () => {
  it('starts the run from the room on its own spawn slot and freezes the clock until t0', () => {
    joinAndStartRun();
    frame();
    expect(host.starts).toEqual([{ seed: 1001, slot: 1 }]);
    expect(host.frozen).toBe(true);
    expect(host.paused).toBe(false);
    expect(session.driving).toBe(true);
    expect(session.runMs()).toBe(-3000);
    serverNow += 1000;
    frame();
    expect(host.starts).toHaveLength(1); // applied once
    expect(host.frozen).toBe(true);
    expect(host.syncs).toEqual([]);
  });

  it('releases the clock at t0 and keeps it on the shared clock every frame', () => {
    joinAndStartRun();
    frame();
    serverNow += 3000;
    frame();
    expect(host.frozen).toBe(false);
    expect(host.syncs).toEqual([0]);
    serverNow += 16;
    frame();
    expect(host.syncs[1]).toBeCloseTo(0.016, 9);
  });

  it('waits for the start-up benchmark and for the first clock sample before starting', () => {
    joinAndStartRun();
    frame(false);
    expect(host.starts).toHaveLength(0);
    conn.clock.synced = false;
    frame(true);
    expect(host.starts).toHaveLength(0);
    conn.clock.synced = true;
    frame(true);
    expect(host.starts).toHaveLength(1);
  });

  it('joining a run already under way (reload): jumps to the shared time, then comes in as a ghost', () => {
    session.connect();
    conn.setState('open');
    // Reload 60 s into the run: the room held the seat and shows the driver paused.
    conn.message({ t: 'welcome', you: 1, room: runRoom(1, serverNow - 60_000, ['driving', 'paused']), now: 0 });
    frame();
    expect(host.starts).toHaveLength(1);
    // Clock first, then pause/resume, so the simulation's resume ghost (and its traffic clearance
    // check) is measured from the snapped run time: the car is never solid inside traffic.
    expect(host.log.slice(0, 4)).toEqual(['start', 'sync 60', 'paused true', 'paused false']);
    expect(host.frozen).toBe(false);
    expect(host.paused).toBe(false);
  });

  it('a run applied during its countdown starts solid, with no resume ghost', () => {
    joinAndStartRun();
    frame();
    expect(host.log).toEqual(['start']); // no clock jump, no pause/resume
  });

  it('starts again on every new run (restart)', () => {
    joinAndStartRun();
    frame();
    conn.message({ t: 'room', room: runRoom(2, serverNow + 3000) });
    frame();
    expect(host.starts).toEqual([{ seed: 1001, slot: 1 }, { seed: 1002, slot: 1 }]);
  });

  it('does not start a run for a player who joined mid-run (waiting)', () => {
    session.connect();
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: runRoom(1, serverNow - 60_000, ['driving', 'waiting']), now: 0 });
    frame();
    expect(host.starts).toHaveLength(0);
    expect(host.paused).toBe(true);
    expect(session.driving).toBe(false);
  });
});

describe('MultiplayerSession: own car state', () => {
  it('sends car state at 20 Hz with world z and its own slot, from the countdown on', () => {
    joinAndStartRun();
    host.snapshot.carCurr.z = -400;
    host.snapshot.originZ = 2000;
    for (let i = 0; i < 60; i++) {
      frame();
      localNow += 1000 / 60;
    }
    expect(conn.carStates.length).toBeGreaterThanOrEqual(19);
    expect(conn.carStates.length).toBeLessThanOrEqual(21);
    expect(conn.carStates[0].pz).toBe(1600);
    expect(conn.carStates[0].playerId).toBe(1);
  });

  it('flags the handbrake from the snapshot', () => {
    joinAndStartRun();
    frame(true, true);
    expect(conn.carStates[0].flags & CAR_FLAG.HANDBRAKE).toBeTruthy();
  });

  it('sends nothing while not driving (lobby, out); with the room connection down only that we are paused (P5: over the links)', () => {
    session.connect();
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: lobbyRoom(), now: 0 });
    frame();
    expect(conn.carStates).toHaveLength(0);
    conn.message({ t: 'room', room: runRoom(1, serverNow + 3000) });
    conn.setState('reconnecting');
    frame();
    expect(conn.carStates.length).toBeGreaterThan(0);
    expect(conn.carStates.every((r) => (r.flags & CAR_FLAG.PAUSED) !== 0)).toBe(true);
    conn.setState('open');
    conn.carStates.length = 0;
    conn.message({ t: 'room', room: runRoom(1, serverNow - 20_000, ['driving', 'out']) });
    localNow += 100;
    frame();
    expect(conn.carStates).toHaveLength(0);
  });
});

describe('MultiplayerSession: other players', () => {
  it('draws each other driver from its tracker at the render time', () => {
    joinAndStartRun();
    frame();
    conn.opts.events.onCarState(remoteState(2, 0));
    conn.opts.events.onCarState(remoteState(0, 0));
    frame();
    expect(session.remotes[2].visible).toBe(true);
    expect(session.remotes[2].pose.px).toBe(2);
    expect(session.remotes[0].visible).toBe(true);
    expect(session.remotes[1].visible).toBe(false); // own slot
    expect(session.remotes[2].faded).toBe(false);
  });

  it('ignores frames claiming to be from its own slot', () => {
    joinAndStartRun();
    frame();
    conn.opts.events.onCarState(remoteState(1, 0));
    expect(trackers).toHaveLength(0);
  });

  it('fades a ghost at once', () => {
    joinAndStartRun();
    frame();
    conn.opts.events.onCarState(remoteState(2, 0, { flags: CAR_FLAG.GHOST }));
    frame();
    expect(session.remotes[2].faded).toBe(true);
  });

  it('fades a stale car only after it has stayed stale for 300 ms, and un-fades it at once', () => {
    joinAndStartRun();
    frame();
    conn.opts.events.onCarState(remoteState(0, 0));
    const tracker = trackers.find((t) => t.samples[0]?.playerId === 0)!;
    tracker.stale = true;
    frame();
    expect(session.remotes[0].faded).toBe(false); // a short gap under latency: no flicker
    localNow += 200;
    frame();
    expect(session.remotes[0].faded).toBe(false);
    tracker.stale = false; // a frame arrives
    localNow += 50;
    frame();
    tracker.stale = true;
    localNow += 250;
    frame();
    expect(session.remotes[0].faded).toBe(false); // the stale timer started over
    localNow += 300;
    frame();
    expect(session.remotes[0].faded).toBe(true);
    tracker.stale = false;
    localNow += 16;
    frame();
    expect(session.remotes[0].faded).toBe(false);
  });

  it('hides players who are out, waiting or gone', () => {
    joinAndStartRun();
    frame();
    conn.opts.events.onCarState(remoteState(2, 0));
    frame();
    expect(session.remotes[2].visible).toBe(true);
    conn.message({ t: 'room', room: runRoom(1, t0Run1, ['driving', 'driving', 'out']) });
    frame();
    expect(session.remotes[2].visible).toBe(false);
  });

  it('resets the trackers on a new run and drops late frames from the previous one', () => {
    joinAndStartRun();
    serverNow += 3000 + 40_000; // 40 s into run 1
    frame();
    conn.opts.events.onCarState(remoteState(2, 40_000));
    expect(trackers[0].samples).toHaveLength(1);
    conn.message({ t: 'room', room: runRoom(2, serverNow + 3000) });
    expect(trackers[0].resets).toBe(1);
    expect(trackers[0].samples).toHaveLength(0);
    conn.opts.events.onCarState(remoteState(2, 40_050)); // in flight before the restart
    expect(trackers[0].samples).toHaveLength(0);
    conn.opts.events.onCarState(remoteState(2, 0)); // new run, countdown
    expect(trackers[0].samples).toHaveLength(1);
  });

  it('does not track anyone before a run is applied', () => {
    session.connect();
    conn.message({ t: 'welcome', you: 1, room: lobbyRoom(), now: 0 });
    conn.opts.events.onCarState(remoteState(0, 0));
    expect(trackers).toHaveLength(0);
  });
});

describe('MultiplayerSession: restart and hidden tab', () => {
  it('R toggles a restart press from the latest snapshot', () => {
    joinAndStartRun();
    serverNow = t0Run1 - 500;
    expect(session.voting).toBe('soon');
    serverNow = t0Run1 + 500; // presses during the countdown are ignored by the room (and not sent)
    expect(session.voting).toBe('now');
    session.toggleRestart();
    expect(conn.controls).toContainEqual({ t: 'restart', press: true });
    conn.message({ t: 'room', room: runRoom(1, t0Run1, ['driving', 'driving', 'driving'], [{}, { restart: true }]) });
    session.toggleRestart();
    expect(conn.controls[conn.controls.length - 1]).toEqual({ t: 'restart', press: false });
  });

  it('does not send restart presses from the lobby', () => {
    session.connect();
    conn.message({ t: 'welcome', you: 1, room: lobbyRoom(), now: 0 });
    session.toggleRestart();
    expect(conn.controls).toHaveLength(0);
    expect(session.voting).toBe('none');
  });

  it('lets waiting and out players press restart too (every connected player counts)', () => {
    session.connect();
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: runRoom(1, serverNow - 60_000, ['driving', 'waiting']), now: 0 });
    session.toggleRestart();
    expect(conn.controls).toEqual([{ t: 'restart', press: true }]);
  });

  it('on hide: pauses the car at once, tells the room and sends a last PAUSED frame; on show: resumes', () => {
    joinAndStartRun();
    serverNow += 5000;
    frame();
    const before = conn.carStates.length;
    session.setHidden(true);
    expect(host.paused).toBe(true);
    expect(conn.controls).toContainEqual({ t: 'pause', paused: true });
    expect(conn.carStates.length).toBe(before + 1);
    expect(conn.carStates[conn.carStates.length - 1].flags & CAR_FLAG.PAUSED).toBeTruthy();
    // The server marks the player paused.
    conn.message({ t: 'room', room: runRoom(1, t0Run1,['driving', 'paused', 'driving']) });
    session.setHidden(false);
    expect(host.paused).toBe(false);
    expect(conn.controls[conn.controls.length - 1]).toEqual({ t: 'pause', paused: false });
  });

  it('tells the simulation how long a hidden tab was away, so it can brake what it missed', () => {
    joinAndStartRun();
    frame(); // applied during the countdown
    serverNow += 5000;
    frame();
    session.setHidden(true);
    localNow += 5000; // hidden: no frames at all
    serverNow += 5000;
    session.setHidden(false);
    expect(host.resumes).toEqual([5]);
    frame();
    expect(host.paused).toBe(false);
    expect(host.resumes).toEqual([5]); // resumed once
  });

  it('passes the real duration of a connection-lost pause too (the simulation subtracts the steps it ran)', () => {
    joinAndStartRun();
    frame(); // applied during the countdown
    serverNow += 5000;
    frame();
    conn.setState('reconnecting');
    frame();
    localNow += 2000;
    frame();
    conn.setState('open');
    frame();
    expect(host.resumes).toEqual([2]);
  });

  it('sends pause on every visibility change in a run, even before the room has confirmed the last one', () => {
    joinAndStartRun();
    serverNow += 5000;
    frame();
    session.setHidden(true);
    session.setHidden(false); // back before the room's "paused" broadcast arrives
    const pauses = conn.controls.filter((m) => m.t === 'pause');
    expect(pauses).toEqual([{ t: 'pause', paused: true }, { t: 'pause', paused: false }]);
    // The room's late broadcast of the first message does not trigger a third.
    conn.message({ t: 'room', room: runRoom(1, t0Run1, ['driving', 'paused', 'driving']) });
    expect(conn.controls.filter((m) => m.t === 'pause')).toHaveLength(2);
  });

  it('pauses the car while the connection is down and re-sends the pause state when it is back', () => {
    joinAndStartRun();
    serverNow += 5000;
    frame();
    conn.setState('reconnecting');
    frame();
    expect(host.paused).toBe(true);
    // Back: the server held the seat but marked the driver paused.
    conn.setState('open');
    conn.message({ t: 'room', room: runRoom(1, t0Run1,['driving', 'paused', 'driving']) });
    frame();
    expect(host.paused).toBe(false);
    expect(conn.controls).toContainEqual({ t: 'pause', paused: false });
  });

  it('tells the room right away when a run starts while the tab is hidden', () => {
    session.connect();
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: lobbyRoom(), now: 0 });
    session.setHidden(true); // in the lobby already: the room runs the away clock by it
    expect(conn.controls).toEqual([{ t: 'pause', paused: true }]);
    localNow += 2000;
    conn.message({ t: 'room', room: runRoom(1, serverNow + 3000) }); // shown as driving: said again
    expect(conn.controls).toEqual([{ t: 'pause', paused: true }, { t: 'pause', paused: true }]);
  });

  it('holds the car of a player who is out', () => {
    joinAndStartRun();
    serverNow += 5000;
    frame();
    expect(host.paused).toBe(false);
    conn.message({ t: 'room', room: runRoom(1, t0Run1,['driving', 'out', 'driving']) });
    frame();
    expect(host.paused).toBe(true);
    expect(session.driving).toBe(false);
  });

  it('closes the connection on close()', () => {
    session.connect();
    session.close();
    expect(conn.closed).toBe(true);
  });
});
