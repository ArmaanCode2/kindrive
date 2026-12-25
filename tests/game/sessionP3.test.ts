// MultiplayerSession, Phase 3: roles, the rider/spectator playback timeline, spectator targets, horn and
// hazards, head direction and the mid-run rejoin of a driver. Fakes stand in for the connection, the
// trackers and the playback clock (workstream B implements the real ones).
import { CRUISE, NO_CARS, RANDOM_SKY } from '../protocol6';
import { beforeEach, describe, expect, it } from 'vitest';
import { MultiplayerSession, VIEW_WAIT_LIVE_MS, type RunHost } from '../../src/game/multiplayer';
import { createSnapshot } from '../../src/game/snapshot';
import { TARGET_HOLD_MS } from '../../src/game/spectate';
import type {
  CarStateRecord, ConnectionState, HeadStateRecord, InterpolatedCarTracker, PlaybackClock, RemoteCarTracker, RemotePose,
  RoomConnection, RoomConnectionOptions, SessionClock,
} from '../../src/net/contracts';
import { newCarStateRecord } from '../../src/net/index';
import { EXTRAPOLATE_LIMIT_MS } from '../../src/net/phase3';
import {
  BUILD_ID, CAR_FLAG, HEAD_STATE_HZ, type ClientMessage, type PlayerInfo, type RoomSnapshot, type ServerMessage,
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
  readonly heads: HeadStateRecord[] = [];
  readonly carStates: CarStateRecord[] = [];
  constructor(readonly opts: RoomConnectionOptions) {}
  connect(): void {}
  close(): void {}
  sendControl(msg: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>): void { this.controls.push(msg); }
  sendCarState(rec: CarStateRecord): void { this.carStates.push({ ...rec }); }
  sendHeadState(rec: HeadStateRecord): void { this.heads.push({ ...rec }); }
  setState(s: ConnectionState): void { this.state = s; this.opts.events.onStateChange(s); }
  message(msg: ServerMessage): void { this.opts.events.onMessage(msg); }
}

function copyPose(s: CarStateRecord, out: RemotePose): void {
  out.px = s.px; out.py = s.py; out.pz = s.pz;
  out.qx = s.qx; out.qy = s.qy; out.qz = s.qz; out.qw = s.qw;
  out.vx = s.vx; out.vy = s.vy; out.vz = s.vz;
  out.steer = s.steer; out.flags = s.flags; out.stale = false;
}

class FakeTracker implements RemoteCarTracker {
  readonly samples: CarStateRecord[] = [];
  get lastRunMs(): number { return this.samples.length ? this.samples[this.samples.length - 1].runMs : -Infinity; }
  push(sample: CarStateRecord): void { this.samples.push({ ...sample }); }
  sample(_t: number, out: RemotePose): boolean {
    const s = this.samples[this.samples.length - 1];
    if (!s) return false;
    copyPose(s, out);
    return true;
  }
  reset(): void { this.samples.length = 0; }
}

/** Returns the newest sample at or before the playback time (records the times asked). */
class FakeInterp implements InterpolatedCarTracker {
  readonly samples: CarStateRecord[] = [];
  readonly asked: number[] = [];
  resets = 0;
  get lastRunMs(): number { return this.samples.length ? this.samples[this.samples.length - 1].runMs : -Infinity; }
  push(sample: CarStateRecord): void { this.samples.push({ ...sample }); }
  sample(t: number, out: RemotePose): boolean {
    this.asked.push(t);
    let best: CarStateRecord | null = null;
    for (const s of this.samples) if (s.runMs <= t) best = s;
    if (!best) return false;
    copyPose(best, out);
    return true;
  }
  readonly lives: number[] = [];
  newLife(runMs: number): void { this.lives.push(runMs); }
  reset(): void { this.samples.length = 0; this.resets++; }
}

const DELAY = 150;
class FakePlayback implements PlaybackClock {
  readonly observed: [number, number][] = [];
  readonly frames: number[] = [];
  delayMs = DELAY;
  observe(sampleRunMs: number, presentRunMs: number): void { this.observed.push([sampleRunMs, presentRunMs]); }
  /** The limit of the last frame (Infinity: none). */
  limit = Number.NaN;
  advance(presentRunMs: number, frameMs: number, limitRunMs = Infinity): number {
    this.frames.push(frameMs);
    this.limit = limitRunMs;
    return presentRunMs - DELAY;
  }
  reset(): void { this.observed.length = 0; }
  resyncs = 0;
  resync(): void { this.resyncs++; }
}

class FakeHost implements RunHost {
  readonly snapshot = createSnapshot(new Set());
  readonly log: string[] = [];
  paused = false;
  startRun(seed: number, slot: number): void { this.log.push(`start ${seed} ${slot}`); this.paused = false; }
  setClockFrozen(): void {}
  syncRunTime(seconds: number): void { this.log.push(`sync ${seconds}`); }
  setPaused(paused: boolean, pausedForSeconds = 0): void {
    if (paused !== this.paused) this.log.push(`paused ${paused}${paused ? '' : ` ${pausedForSeconds}`}`);
    this.paused = paused;
    this.snapshot.paused = paused;
  }
  restoreCar(s: CarStateRecord): void { this.log.push(`restore ${s.pz}`); }
}

const player = (id: number, over: Partial<PlayerInfo> = {}): PlayerInfo => ({
  id, nickname: `P${id}`, connected: true, ready: false, restart: false, status: 'driving', leader: id === 0, away: false,
  role: 'driver', seat: null, hazards: false, car: 'fortuner' as const, ...over,
});

const T0 = 1_000_000;
const running = (players: PlayerInfo[], runId = 1, t0 = T0): RoomSnapshot => ({
  code: 'ABC234', phase: 'running', players, run: { runId, seed: 500 + runId, t0, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE }, build: BUILD_ID, sky: RANDOM_SKY, race: CRUISE,
});
const lobby = (players: PlayerInfo[]): RoomSnapshot => ({ code: 'ABC234', phase: 'lobby', players, run: null, build: BUILD_ID, sky: RANDOM_SKY, race: CRUISE });

const rider = (id: number, car: number, seat: number, over: Partial<PlayerInfo> = {}) =>
  player(id, { status: 'riding', role: 'passenger', seat: { car, seat }, ...over });
const watcher = (id: number, over: Partial<PlayerInfo> = {}) => player(id, { status: 'spectating', role: 'spectator', ...over });

let conn: FakeConnection;
let host: FakeHost;
let session: MultiplayerSession;
let interps: FakeInterp[];
let playback: FakePlayback | null;
let made: { interp: number; playback: number };

function makeSession(): MultiplayerSession {
  return new MultiplayerSession({
    code: 'ABC234', url: 'ws://x/ws/ABC234', nickname: 'Ann', clientId: 'c-1', host,
    localNow: () => localNow,
    createConnection: (o) => (conn = new FakeConnection(o)),
    createTracker: () => new FakeTracker(),
    createInterpolatedTracker: () => {
      made.interp++;
      const t = new FakeInterp();
      interps.push(t);
      return t;
    },
    createPlaybackClock: () => {
      made.playback++;
      return (playback = new FakePlayback());
    },
  });
}

function join(room: RoomSnapshot, you = 1): void {
  session.connect();
  conn.setState('open');
  conn.message({ t: 'welcome', you, room, now: serverNow });
}

/** One game frame, `ms` after the previous one. */
function frame(ms = 16): void {
  localNow += ms;
  serverNow += ms;
  session.beforeSteps(true);
  session.afterSteps(host.snapshot.runTime);
}

const car = (playerId: number, runMs: number, over: Partial<CarStateRecord> = {}): CarStateRecord =>
  ({ ...newCarStateRecord(), playerId, runMs, pz: 1000 + runMs / 10, ...over });

beforeEach(() => {
  serverNow = T0 + 10_000; // 10 s into the run
  localNow = 50_000;
  host = new FakeHost();
  interps = [];
  playback = null;
  made = { interp: 0, playback: 0 };
  session = makeSession();
});

describe('roles', () => {
  it('sends role requests and clears an earlier refusal', () => {
    join(lobby([player(0, { status: 'lobby' }), player(1, { status: 'lobby' })]));
    conn.message({ t: 'denied', reason: 'seat-taken' });
    expect(session.state.denied).toBe('seat-taken');
    session.chooseRole('passenger', { car: 0, seat: 2 });
    session.chooseRole('spectator');
    session.chooseRole('driver');
    expect(conn.controls).toEqual([
      { t: 'role', role: 'passenger', seat: { car: 0, seat: 2 } },
      { t: 'role', role: 'spectator' },
      { t: 'role', role: 'driver' },
    ]);
    expect(session.state.denied).toBeNull();
  });

  it('keeps a refusal that arrives while the request is being sent (it is cleared before sending)', () => {
    join(lobby([player(0, { status: 'lobby' }), player(1, { status: 'lobby' })]));
    const send = conn.sendControl.bind(conn);
    conn.sendControl = (msg) => {
      send(msg);
      conn.message({ t: 'denied', reason: 'seat-taken' });
    };
    session.chooseRole('passenger', { car: 0, seat: 1 });
    expect(session.state.denied).toBe('seat-taken');
  });

  it('mid-run, "drive next run" goes out as a driver role request and is remembered', () => {
    join(running([player(0), watcher(1)]));
    session.chooseRole('driver');
    expect(conn.controls).toEqual([{ t: 'role', role: 'driver' }]);
    expect(session.state.standingRole).toBe('driver');
  });

  it('sends no restart press during the countdown', () => {
    serverNow = T0 - 2000;
    join(running([player(0), player(1)]));
    frame();
    session.toggleRestart();
    expect(conn.controls.filter((c) => c.t === 'restart')).toEqual([]);
    serverNow = T0 + 100;
    session.toggleRestart();
    expect(conn.controls.filter((c) => c.t === 'restart')).toEqual([{ t: 'restart', press: true }]);
  });

  it('leaves the car only while driving', () => {
    join(running([player(0), player(1)]));
    session.leaveCar();
    join(running([player(0), watcher(1)]));
    session.leaveCar();
    expect(conn.controls.filter((c) => c.t === 'leaveCar')).toHaveLength(1);
  });
});

describe('riding: the delayed playback timeline', () => {
  it('watches the host car from its seat, without stepping its own car', () => {
    join(running([player(0), rider(1, 0, 2)]));
    frame();
    expect(session.viewMode).toBe('ride');
    expect(session.viewing).toBe(true);
    expect(session.watchedCar).toBe(0);
    expect(session.watchedSeat).toBe(2);
    expect(host.log.filter((l) => l.startsWith('start'))).toEqual([]); // no car of its own in this run
    expect(host.paused).toBe(true);
  });

  it('interpolates every car at the playback time and feeds the clock with each sample', () => {
    join(running([player(0), rider(1, 0, 1), player(2)]));
    frame(); // creates the viewer pieces
    const present = serverNow - T0;
    conn.opts.events.onCarState(car(0, present - 200));
    conn.opts.events.onCarState(car(0, present - 140));
    conn.opts.events.onCarState(car(2, present - 60));
    expect(playback!.observed).toEqual([[present - 200, present], [present - 140, present], [present - 60, present]]);
    frame(20); // playback: present + 20 - 150
    expect(playback!.frames[playback!.frames.length - 1]).toBe(20);
    expect(session.playbackMs).toBe(serverNow - T0 - DELAY);
    expect(session.timelineMs()).toBe(session.playbackMs);
    expect(session.remotes[0].visible).toBe(true);
    expect(session.remotes[0].pose.pz).toBeCloseTo(1000 + (present - 140) / 10, 9); // newest at or before playback
    expect(session.remotes[2].visible).toBe(false); // its only sample is still ahead of playback
    expect(session.remotes[1].visible).toBe(false); // own slot
    const asked = interps[0].asked;
    expect(asked[asked.length - 1]).toBe(serverNow - T0 - DELAY);
  });

  it('does not judge the link by countdown samples: they all carry run time 0, however late they are', () => {
    serverNow = T0 - 2000;
    join(running([player(0), rider(1, 0, 1)]));
    frame();
    for (let i = 0; i < 40; i++) {
      conn.opts.events.onCarState(car(0, 0));
      frame(50);
    }
    expect(playback!.observed).toEqual([]);
    expect(session.remotes[0].visible).toBe(true); // the car stands on the start line meanwhile
    frame(1200);
    const present = serverNow - T0;
    conn.opts.events.onCarState(car(0, present - 1200)); // the first real one on a very slow link
    expect(playback!.observed).toEqual([[present - 1200, present]]);
  });

  it('says how late its picture is, but not while it does not know yet: before a live sample, and in the first seconds of a run', () => {
    join(running([player(0), rider(1, 0, 1)]));
    frame();
    expect(session.pictureLateMs).toBe(0);
    conn.opts.events.onCarState(car(0, serverNow - T0 - 100));
    frame();
    expect(session.pictureLateMs).toBe(DELAY);
    conn.message({ t: 'room', room: running([player(0), rider(1, 0, 1)], 2, serverNow - 1000) }); // the next run, a second old
    conn.opts.events.onCarState(car(0, 900));
    frame();
    expect(session.pictureLateMs).toBe(0);
  });

  it('holds the view a little past the newest sample of the car it watches, and only of that one', () => {
    join(running([player(0), rider(1, 0, 1), player(2)]));
    frame();
    expect(playback!.limit).toBe(Infinity); // nothing received yet: nothing to wait at
    const present = serverNow - T0;
    conn.opts.events.onCarState(car(2, present - 900));
    conn.opts.events.onCarState(car(0, present - 100));
    frame();
    expect(playback!.limit).toBe(present - 100 + EXTRAPOLATE_LIMIT_MS);
  });

  it('does not hold the view for a car that sends nothing on purpose: paused, out, or the run is over', () => {
    join(running([player(0), watcher(1)]));
    frame();
    conn.opts.events.onCarState(car(0, serverNow - T0 - 100, { flags: CAR_FLAG.PAUSED }));
    frame();
    expect(playback!.limit).toBe(Infinity); // a hidden tab: its last frame says so
    conn.opts.events.onCarState(car(0, serverNow - T0 - 50));
    frame();
    expect(playback!.limit).toBeLessThan(Infinity);
    conn.message({ t: 'room', room: running([player(0, { status: 'paused' }), watcher(1)]) }); // its link is down
    frame();
    expect(playback!.limit).toBe(Infinity);
    conn.message({ t: 'room', room: running([player(0, { status: 'out' }), watcher(1)]) }); // it crashed
    frame();
    expect(playback!.limit).toBe(Infinity);
    conn.message({ t: 'room', room: lobby([player(0, { status: 'lobby' }), watcher(1, { status: 'lobby' })]) });
    frame();
    expect(playback!.limit).toBe(Infinity);
  });

  it('after our own connection was lost for a few seconds, cars are right again soon after it is back', () => {
    session = new MultiplayerSession({
      code: 'ABC234', url: 'ws://x', nickname: 'Ann', clientId: 'c-1', host, localNow: () => localNow,
      createConnection: (o) => (conn = new FakeConnection(o)),
    }); // the real playback clock and interpolation
    join(running([player(0), watcher(1)]));
    const LATE = 100;
    const V = 30;
    let sent = 0;
    let wrongSince = 0;
    for (let ms = 0; ms < 14_000; ms += 10) {
      const lost = ms >= 5000 && ms < 7500; // what is sent meanwhile never arrives
      if (ms === 6000) conn.setState('reconnecting');
      if (ms === 7500) {
        conn.setState('open');
        conn.message({ t: 'welcome', you: 1, room: running([player(0), watcher(1)]), now: serverNow });
      }
      const present = serverNow - T0;
      if (ms % 50 === 0 && !lost) {
        const runMs = present - LATE;
        conn.opts.events.onCarState(car(0, runMs, { tick: ++sent, px: 0, py: 0.6, pz: 100 + (V * runMs) / 1000, vz: V, qw: 1 }));
      }
      frame(10);
      const r = session.remotes[0];
      const real = 100 + (V * (serverNow - T0 - 300)) / 1000; // where it was at a normal delay
      if (ms > 7600 && (!r.visible || Math.abs(r.pose.pz - real) > 6)) wrongSince = ms;
    }
    expect(wrongSince - 7500).toBeLessThan(600);
  });

  it('a state the room repeats after a welcome, of a driver whose link is down too, says nothing about ours', () => {
    join(running([player(0), watcher(1)]));
    frame();
    conn.opts.events.onCarState(car(0, serverNow - T0 - 100, { tick: 1 }));
    expect(playback!.observed).toHaveLength(1);
    conn.message({ t: 'welcome', you: 1, room: running([player(0, { status: 'paused' }), watcher(1)]), now: serverNow });
    conn.opts.events.onCarState(car(0, serverNow - T0 - 2600, { tick: 2 }));
    expect(playback!.observed).toHaveLength(1);
  });

  it('does not hold the view while our own link is down, and skips a gap nothing arrived for', () => {
    join(running([player(0), watcher(1)]));
    frame();
    conn.opts.events.onCarState(car(0, serverNow - T0 - 100, { tick: 1 }));
    frame();
    expect(playback!.limit).toBeLessThan(Infinity);
    conn.setState('reconnecting');
    frame();
    expect(playback!.limit).toBe(Infinity);
    conn.setState('open');
    conn.opts.events.onCarState(car(0, serverNow - T0 - 50, { tick: 2 }));
    expect(playback!.resyncs).toBe(0);
    frame(3000);
    conn.opts.events.onCarState(car(0, serverNow - T0 - 50, { tick: 60 }));
    expect(playback!.resyncs).toBe(1);
  });

  it('never builds the playback pieces for a driver (they exist only once someone watches)', () => {
    join(running([player(0), player(1)]));
    frame();
    conn.opts.events.onCarState(car(0, 9_990));
    frame();
    expect(made).toEqual({ interp: 0, playback: 0 });
    expect(session.viewing).toBe(false);
    expect(session.timelineMs()).toBe(serverNow - T0);
  });

  it('falls back to the present-time view if the playback pieces cannot be created', () => {
    session = new MultiplayerSession({
      code: 'ABC234', url: 'ws://x', nickname: 'Ann', clientId: 'c-1', host, localNow: () => localNow,
      createConnection: (o) => (conn = new FakeConnection(o)),
      createTracker: () => new FakeTracker(),
      createInterpolatedTracker: () => { throw new Error('not yet'); },
      createPlaybackClock: () => { throw new Error('not yet'); },
    });
    join(running([player(0), rider(1, 0, 1)]));
    expect(() => frame()).not.toThrow();
    conn.opts.events.onCarState(car(0, serverNow - T0 - 30));
    frame();
    expect(session.remotes[0].visible).toBe(true);
    expect(session.playbackMs).toBe(serverNow - T0);
  });

  it('shows the countdown to riders and spectators too', () => {
    serverNow = T0 - 2500;
    join(running([player(0), rider(1, 0, 1)]));
    frame();
    expect(session.countdownRunMs()).toBeLessThan(0);
    expect(session.countdownRunMs()).toBeGreaterThan(-2600);
  });
});

describe('spectating: targets', () => {
  it('watches the first driver, steps with [ and ], and only to drivers', () => {
    join(running([player(0), watcher(1), player(3), player(5, { status: 'paused' })]));
    frame();
    expect(session.viewMode).toBe('spectate');
    expect(session.watchedCar).toBe(0);
    session.cycleTarget(1);
    expect(session.watchedCar).toBe(3);
    session.cycleTarget(1);
    expect(session.watchedCar).toBe(5);
    session.cycleTarget(1);
    expect(session.watchedCar).toBe(0);
    session.cycleTarget(-1);
    expect(session.watchedCar).toBe(5);
    session.watchTarget(3);
    expect(session.watchedCar).toBe(3);
    session.watchTarget(1); // a spectator, not a car
    expect(session.watchedCar).toBe(3);
  });

  it('holds on a target that went out for 3 s, then moves to the next driver', () => {
    join(running([player(0), watcher(1), player(3)]));
    frame();
    session.watchTarget(3);
    conn.message({ t: 'room', room: running([player(0), watcher(1), player(3, { status: 'out' })]) });
    frame();
    expect(session.watchedCar).toBe(3);
    frame(TARGET_HOLD_MS + DELAY - 100); // on screen they go out DELAY later
    expect(session.watchedCar).toBe(3);
    frame(200);
    expect(session.watchedCar).toBe(0);
  });

  it('keeps showing the gone car during the hold (its last sample)', () => {
    join(running([player(0), watcher(1), player(3)]));
    frame();
    session.watchTarget(3);
    conn.opts.events.onCarState(car(3, serverNow - T0 - 400));
    frame();
    expect(session.remotes[3].visible).toBe(true);
    conn.message({ t: 'room', room: running([player(0), watcher(1), player(3, { status: 'out' })]) });
    frame();
    expect(session.remotes[3].visible).toBe(true);
    frame(TARGET_HOLD_MS + DELAY + 100);
    expect(session.remotes[3].visible).toBe(false);
  });

  it('a rider whose driver goes out keeps watching that car, then the next driver', () => {
    join(running([player(0), rider(1, 2, 1), player(2)]));
    frame();
    expect(session.watchedCar).toBe(2);
    // The room makes the rider a spectator when the driver leaves the car.
    conn.message({ t: 'room', room: running([player(0), watcher(1), player(2, { status: 'out' })]) });
    frame();
    expect(session.viewMode).toBe('spectate');
    expect(session.watchedCar).toBe(2);
    frame(TARGET_HOLD_MS + DELAY + 50);
    expect(session.watchedCar).toBe(0);
  });

  it('starts every new run with no target (the first driver of that run)', () => {
    join(running([player(0), watcher(1), player(3)]));
    frame();
    session.watchTarget(3);
    conn.message({ t: 'room', room: running([player(0), watcher(1), player(3)], 2, serverNow - 1000) });
    frame();
    expect(session.watchedCar).toBe(0);
  });

  it('keeps other cars\' states that arrive before the clock syncs (a paused driver sends nothing new)', () => {
    session.connect();
    conn.clock.synced = false;
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: running([player(0), watcher(1), player(2, { status: 'paused' })]), now: serverNow });
    // The room replays every car's last state right after the welcome, before the first pong.
    conn.opts.events.onCarState(car(2, 4_000, { pz: 555, flags: CAR_FLAG.PAUSED }));
    conn.opts.events.onCarState(car(0, 9_950, { pz: 666 }));
    conn.opts.events.onCarState(car(0, 9_990, { pz: 777 })); // the newest per car is kept
    frame();
    conn.clock.synced = true;
    frame();
    expect(interps[2].samples.map((s) => s.pz)).toEqual([555]);
    expect(interps[0].samples.map((s) => s.pz)).toEqual([777]);
    // Replayed states say nothing about how late live samples arrive: not fed to the playback clock.
    expect(playback!.observed).toEqual([]);
    // With no live sample the playback time means nothing yet: no car is drawn...
    expect(session.remotes[2].visible).toBe(false);
    // ...until VIEW_WAIT_LIVE_MS without one: then each car at its stored state (the frozen car shows).
    frame(VIEW_WAIT_LIVE_MS);
    expect(session.remotes[2].visible).toBe(true);
    expect(session.remotes[2].pose.pz).toBe(555);
    expect(interps[2].asked.at(-1)).toBe(4_000);
  });

  it('a joining viewer draws no car until the playback clock has seen a live sample (no jump from a placeholder timeline)', () => {
    session.connect();
    conn.clock.synced = false;
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: running([player(0), watcher(1), player(2, { status: 'paused' })]), now: serverNow });
    conn.opts.events.onCarState(car(2, 4_000, { pz: 555, flags: CAR_FLAG.PAUSED })); // replayed before the first pong
    frame();
    conn.clock.synced = true;
    frame();
    frame();
    expect(session.remotes[0].visible).toBe(false);
    expect(session.remotes[2].visible).toBe(false);
    const present = serverNow - T0;
    conn.opts.events.onCarState(car(0, present - 400, { pz: 100 })); // live: the clock learns the link
    frame();
    expect(playback!.observed.length).toBe(1);
    expect(session.remotes[2].visible).toBe(true); // held where it froze
    expect(interps[0].asked.at(-1)).toBeLessThan(present); // drawn on the playback timeline, not at its stored time
  });

  it('a viewer whose clock syncs before its first frame still gets the kept states into its playback trackers', () => {
    session.connect();
    conn.clock.synced = false;
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: running([player(0), watcher(1), player(2, { status: 'paused' })]), now: serverNow });
    conn.opts.events.onCarState(car(2, 4_000, { pz: 555, flags: CAR_FLAG.PAUSED }));
    conn.clock.synced = true;
    conn.opts.events.onCarState(car(0, 10_000, { pz: 888 })); // a live frame before the first game frame
    frame();
    expect(interps[2].samples.map((s) => s.pz)).toEqual([555]);
    // That frame came before the playback clock existed; the next live one starts the view.
    conn.opts.events.onCarState(car(0, 10_050, { pz: 889 }));
    frame();
    expect(session.remotes[2].visible).toBe(true);
  });

  it('drops kept states of a run that ended before the clock synced', () => {
    session.connect();
    conn.clock.synced = false;
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: running([player(0), watcher(1)]), now: serverNow });
    conn.opts.events.onCarState(car(0, 9_990, { pz: 777 }));
    conn.message({ t: 'room', room: running([player(0), watcher(1)], 2, serverNow + 3000) });
    conn.clock.synced = true;
    frame();
    expect(interps[0].samples).toEqual([]);
  });

  it('a rejoining driver gets the other cars\' kept states too', () => {
    session.connect();
    conn.clock.synced = false;
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: running([player(0, { status: 'paused' }), player(1, { status: 'paused' })]), now: serverNow });
    conn.opts.events.onCarState(car(0, 5_000, { pz: 432, flags: CAR_FLAG.PAUSED }));
    conn.clock.synced = true;
    frame();
    frame();
    expect(session.remotes[0].visible).toBe(true);
    expect(session.remotes[0].pose.pz).toBe(432);
  });

  it('out and waiting players watch too, with no control of any car', () => {
    join(running([player(0), player(1, { status: 'out' })]));
    frame();
    expect(session.viewMode).toBe('spectate');
    expect(session.driving).toBe(false);
    expect(session.myCar()).toBe(-1);
  });
});

describe('horn and hazards', () => {
  it('honks the own car at once and ignores the echo from the room', () => {
    join(running([player(0), player(1)]));
    frame();
    const honks: number[] = [];
    session.onHorn = (c) => honks.push(c);
    expect(session.horn()).toBe(true);
    expect(conn.controls).toContainEqual({ t: 'horn' });
    expect(honks).toEqual([1]);
    conn.message({ t: 'event', kind: 'horn', car: 1, by: 1, at: serverNow });
    frame();
    expect(honks).toEqual([1]);
  });

  it('limits honking to one every 300 ms, like the room', () => {
    join(running([player(0), player(1)]));
    frame();
    expect(session.horn()).toBe(true);
    localNow += 100;
    expect(session.horn()).toBe(false);
    localNow += 250;
    expect(session.horn()).toBe(true);
  });

  it('a passenger honks the car they ride in; a spectator cannot honk', () => {
    join(running([player(0), rider(1, 0, 3)]));
    frame();
    const honks: number[] = [];
    session.onHorn = (c) => honks.push(c);
    expect(session.horn()).toBe(true);
    expect(honks).toEqual([0]);
    join(running([player(0), watcher(1)]));
    frame(400);
    expect(session.horn()).toBe(false);
  });

  it('a driver hears another car\'s horn on the present timeline (at once)', () => {
    join(running([player(0), player(1)]));
    frame();
    const honks: number[] = [];
    session.onHorn = (c) => honks.push(c);
    conn.message({ t: 'event', kind: 'horn', car: 0, by: 0, at: serverNow - 40 });
    frame();
    expect(honks).toEqual([0]);
  });

  it('a rider hears it when the playback time reaches it (delayed by the playback delay)', () => {
    join(running([player(0), rider(1, 0, 1), player(2)]));
    frame();
    const honks: number[] = [];
    session.onHorn = (c) => honks.push(c);
    conn.message({ t: 'event', kind: 'horn', car: 2, by: 2, at: serverNow - 40 });
    frame();
    expect(honks).toEqual([]);
    frame(100); // playback is 150 - 40 = 110 ms behind the honk
    expect(honks).toEqual([2]);
  });

  it('toggles the hazards of the car it is in from the room\'s state', () => {
    join(running([player(0, { hazards: true }), rider(1, 0, 1)]));
    frame();
    session.toggleHazards(); // the host car's are on: off
    join(running([player(0), player(1)])); // a new welcome on the same connection
    session.toggleHazards(); // own car: on
    join(running([player(0), watcher(1)]));
    session.toggleHazards(); // no car: nothing
    expect(conn.controls.filter((c) => c.t === 'hazards')).toEqual([{ t: 'hazards', on: false }, { t: 'hazards', on: true }]);
  });

  it('turns its own hazards on and tells who has them on', () => {
    join(running([player(0), player(1)]));
    frame();
    session.toggleHazards();
    expect(conn.controls).toContainEqual({ t: 'hazards', on: true });
    conn.message({ t: 'room', room: running([player(0, { hazards: true }), player(1)]) });
    expect(session.carHazards(0)).toBe(true);
    expect(session.carHazards(1)).toBe(false);
  });
});

describe('head direction', () => {
  it('sends its head direction when it changes, at most HEAD_STATE_HZ, while driving or riding', () => {
    join(running([player(0), player(1)]));
    let yaw = 0;
    for (let i = 0; i < 60; i++) {
      yaw += 0.05; // more than one i8 step (PI / 127) every frame
      session.ownHead.yaw = yaw;
      session.ownHead.pitch = -0.2;
      frame(1000 / 60);
    }
    expect(conn.heads.length).toBeGreaterThanOrEqual(HEAD_STATE_HZ - 1);
    expect(conn.heads.length).toBeLessThanOrEqual(HEAD_STATE_HZ + 1);
    expect(conn.heads[0].playerId).toBe(1);
    expect(conn.heads[0].pitch).toBe(-0.2);
    const driving = conn.heads.length;
    join(running([player(0), rider(1, 0, 1)]));
    frame(1000 / 60);
    expect(conn.heads.length).toBe(driving + 1); // a new role in a car: sent at once
  });

  it('a head that does not move (chase view: straight ahead) is only re-sent every 2 s', () => {
    join(running([player(0), player(1)]));
    session.ownHead.yaw = 0;
    session.ownHead.pitch = 0;
    for (let i = 0; i < 300; i++) frame(1000 / 60); // 5 s
    expect(conn.heads.length).toBeGreaterThanOrEqual(3); // at once, then about 2 s and 4 s
    expect(conn.heads.length).toBeLessThanOrEqual(4);
    // A change smaller than one step of the frame is not a change.
    const before = conn.heads.length;
    session.ownHead.yaw = 0.005;
    for (let i = 0; i < 30; i++) frame(1000 / 60);
    expect(conn.heads.length).toBe(before);
    session.ownHead.yaw = 0.3;
    frame(1000 / 60);
    expect(conn.heads.length).toBe(before + 1);
  });

  it('sends no head direction while spectating', () => {
    join(running([player(0), watcher(1)]));
    for (let i = 0; i < 300; i++) {
      session.ownHead.yaw = i * 0.05;
      frame(1000 / 60);
    }
    expect(conn.heads).toHaveLength(0);
  });

  it('turns other players\' heads smoothly toward what they send; ignores its own slot', () => {
    join(running([player(0), player(1)]));
    frame();
    conn.opts.events.onHeadState({ playerId: 0, yaw: 1, pitch: 0.3 });
    conn.opts.events.onHeadState({ playerId: 1, yaw: 2, pitch: 0 });
    frame();
    expect(session.heads[0].yaw).toBeGreaterThan(0);
    expect(session.heads[0].yaw).toBeLessThan(1);
    for (let i = 0; i < 60; i++) frame();
    expect(session.heads[0].yaw).toBeCloseTo(1, 3);
    expect(session.heads[0].pitch).toBeCloseTo(0.3, 3);
    expect(session.heads[1].yaw).toBe(0);
  });

  it('whoever looked over their shoulder when the run ended looks ahead again in the lobby', () => {
    const [ann, ben] = [player(0), player(1)];
    join(running([ann, ben])); frame();
    conn.opts.events.onHeadState({ playerId: 0, yaw: -3.1, pitch: -0.4 });
    for (let i = 0; i < 60; i++) frame();
    expect(session.heads[0].yaw).toBeCloseTo(-3.1, 3);
    // In the last seconds of the run everybody still sees them as they were.
    conn.message({ t: 'room', room: lobby([{ ...ann, status: 'lobby' }, { ...ben, status: 'lobby' }]) });
    for (let i = 0; i < 30; i++) frame();
    expect(session.inEpilogue).toBe(true); expect(session.heads[0].yaw).toBeCloseTo(-3.1, 3);
    conn.opts.events.onHeadState({ playerId: 0, yaw: -3.1, pitch: -0.4 }); // (a late one)
    for (let i = 0; i < 600; i++) frame();
    expect(session.inEpilogue).toBe(false); expect(session.heads[0].yaw).toBeCloseTo(0, 6); expect(session.heads[0].pitch).toBeCloseTo(0, 6);
    conn.opts.events.onHeadState({ playerId: 0, yaw: -3.1, pitch: 0 });
    for (let i = 0; i < 60; i++) frame();
    expect(session.heads[0].yaw).toBeCloseTo(0, 6);
  });

  it('whoever comes into a slot does not take over where the one before them looked', () => {
    const turn = (id: number) => { conn.opts.events.onHeadState({ playerId: id, yaw: 2.9, pitch: 0.3 }); for (let i = 0; i < 60; i++) frame(); expect(session.heads[id].yaw).toBeCloseTo(2.9, 3); };
    const straight = { yaw: 0, pitch: 0 }, cid = player(2, { nickname: 'Cid', link: 7 }), others = [player(0), player(1)];
    join(running([...others, cid])); frame(); turn(2);
    // News about the same one changes nothing.
    conn.message({ t: 'room', room: running([...others, { ...cid, hazards: true, status: 'paused' }]) }); expect(session.heads[2].yaw).toBeCloseTo(2.9, 3);
    // They leave, and somebody else comes; or both at once, with another name or only another page.
    conn.message({ t: 'room', room: running(others) }); expect(session.heads[2]).toEqual(straight);
    conn.message({ t: 'room', room: running([...others, { ...cid, nickname: 'Dee' }]) }); frame(); expect(session.heads[2]).toEqual(straight);
    turn(2); conn.message({ t: 'room', room: running([...others, cid]) }); frame(); expect(session.heads[2]).toEqual(straight);
    turn(2); conn.message({ t: 'room', room: running([...others, { ...cid, link: 8 }]) }); frame(); expect(session.heads[2]).toEqual(straight);
  });
});

describe('rejoining a run as a driver', () => {
  const rejoinRoom = () => running([player(0), player(1, { status: 'paused' })]);

  it('puts the car back where the room last saw it, then resumes as a ghost', () => {
    join(rejoinRoom());
    // The room's stored state of our own car arrives right after the welcome, before any frame.
    conn.opts.events.onCarState(car(1, 9_900, { pz: 4321 }));
    frame();
    const at = host.log.indexOf('restore 4321');
    expect(at).toBeGreaterThan(0);
    expect(host.log[0]).toBe('start 501 1');
    expect(host.log.slice(1, at).some((l) => l.startsWith('sync'))).toBe(true);
    // Resumed as a ghost, braking the time the car was away (present 10 016 ms - the state's 9 900 ms).
    expect(host.log.slice(at + 1, at + 3)).toEqual(['paused true', 'paused false 0.116']);
    frame();
    expect(host.log.filter((l) => l.startsWith('restore'))).toHaveLength(1);
  });

  it('keeps the state that arrives before the clock is synced (a reload: the first pong comes a round trip later)', () => {
    session.connect();
    conn.clock.synced = false;
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: rejoinRoom(), now: serverNow });
    conn.opts.events.onCarState(car(1, 9_900, { pz: 2468 }));
    frame(); // no clock yet: the run cannot be applied
    expect(host.log.filter((l) => l.startsWith('restore'))).toEqual([]);
    conn.clock.synced = true; // the first pong
    frame();
    expect(host.log).toContain('restore 2468');
    expect(host.log.indexOf('restore 2468')).toBeGreaterThan(host.log.indexOf('start 501 1'));
  });

  it('drops a kept state that turns out to be from another run once the clock is known', () => {
    session.connect();
    conn.clock.synced = false;
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: rejoinRoom(), now: serverNow });
    conn.opts.events.onCarState(car(1, 500_000, { pz: 1357 })); // far ahead of this run's clock
    conn.clock.synced = true;
    frame();
    expect(host.log.filter((l) => l.startsWith('restore'))).toEqual([]);
  });

  it('also restores when the state arrives a few frames after the run was applied', () => {
    join(rejoinRoom());
    frame();
    frame();
    conn.opts.events.onCarState(car(1, 9_950, { pz: 777 }));
    frame();
    expect(host.log).toContain('restore 777');
  });

  it('ignores a late state (after the rejoin window) and frames from a previous run', () => {
    join(rejoinRoom());
    frame();
    conn.opts.events.onCarState(car(1, 200_000, { pz: 1 })); // far in the future: an earlier, longer run
    frame();
    frame(3000);
    conn.opts.events.onCarState(car(1, 9_990, { pz: 2 }));
    frame();
    expect(host.log.filter((l) => l.startsWith('restore'))).toEqual([]);
  });

  it('does not restore after a reconnect within the same session (the car is still where it was)', () => {
    join(running([player(0), player(1)]));
    frame();
    conn.message({ t: 'welcome', you: 1, room: rejoinRoom(), now: serverNow });
    conn.opts.events.onCarState(car(1, 9_990, { pz: 3 }));
    frame();
    expect(host.log.filter((l) => l.startsWith('restore'))).toEqual([]);
  });

  it('works without a restoreCar on the host (stays at the spawn slot)', () => {
    host = new FakeHost();
    (host as { restoreCar?: unknown }).restoreCar = undefined;
    session = makeSession();
    join(rejoinRoom());
    conn.opts.events.onCarState(car(1, 9_900));
    expect(() => frame()).not.toThrow();
  });
});
