// MultiplayerSession, Phase 5: a crash that arrives directly from the crashing player's page, before the room has
// judged it. It plays at once; the room's copy confirms it, changes it (then the room's version plays instead), or
// never comes (then it is taken back). Whichever copy is first, every client plays the same crash once.
import { CRUISE, NO_CARS, RANDOM_SKY } from '../protocol6';
import { beforeEach, describe, expect, it } from 'vitest';
import { ejectSeed } from '../../src/game/eject';
import { CRASH_CONFIRM_MAX_MS, CRASH_CONFIRM_MS, MultiplayerSession, type RunHost, type SessionOptions } from '../../src/game/multiplayer';
import type { CrashEventRecord } from '../../src/game/runEvents';
import { createSnapshot } from '../../src/game/snapshot';
import type { CarStateRecord, ConnectionState, DirectCrash, RoomConnection, RoomConnectionOptions, SessionClock } from '../../src/net/contracts';
import { createRemoteCarTracker, newCarStateRecord } from '../../src/net/index';
import { BUILD_ID, DRIVER_GRACE_MS, type CrashReport, type PlayerInfo, type RoomSnapshot, type ServerMessage } from '../../src/net/protocol';

const T0 = 1_000_000;
let serverNow = 0, localNow = 0;

class FakeConnection implements RoomConnection {
  state: ConnectionState = 'connecting';
  readonly clock: SessionClock = { synced: true, rttMs: 40, now: () => serverNow, addSample: () => {} };
  room: RoomSnapshot | null = null;
  you = -1;
  constructor(readonly opts: RoomConnectionOptions) {}
  connect(): void {}
  close(): void {}
  sendControl(msg: { t: string }): void { this.controls.push(msg.t); }
  readonly controls: string[] = [];
  sendCarState(r: CarStateRecord): void { this.sent.push({ ...r }); }
  readonly sent: CarStateRecord[] = [];
  sendHeadState(): void {}
  setState(s: ConnectionState): void { this.state = s; this.opts.events.onStateChange(s); }
  message(msg: ServerMessage): void { this.opts.events.onMessage(msg); }
  direct(c: DirectCrash): void { this.opts.events.onDirectCrash!(c); }
}

const player = (id: number, over: Partial<PlayerInfo> = {}): PlayerInfo => ({
  id, nickname: `P${id}`, connected: true, ready: false, restart: false, status: 'driving', leader: id === 0, away: false,
  role: 'driver', seat: null, hazards: false, car: 'fortuner' as const, ...over,
});
const rider = (id: number, car: number, seat: number) => player(id, { status: 'riding', role: 'passenger', seat: { car, seat } });
const running = (players: PlayerInfo[], runId = 1): RoomSnapshot => ({
  code: 'ABC234', phase: 'running', players, run: { runId, seed: 500 + runId, t0: T0, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE }, build: BUILD_ID, sky: RANDOM_SKY, race: CRUISE,
});
const STATE: CrashReport = { px: 1, py: 0.6, pz: 900, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 25, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 };
const AFTER = { vx: 1, vy: 0, vz: 12, wy: 0.5 };

let conn: FakeConnection;
let session: MultiplayerSession;

function join(players: PlayerInfo[], you: number, more: Partial<SessionOptions> = {}): void {
  const host = {
    snapshot: createSnapshot(new Set()), startRun() {}, setClockFrozen() {}, syncRunTime() {}, setPaused() {}, restoreCar() {},
  } as RunHost;
  session = new MultiplayerSession({
    code: 'ABC234', url: 'ws://x', nickname: 'Ann', clientId: 'c-1', host, localNow: () => localNow,
    createConnection: (o) => (conn = new FakeConnection(o)), ...more,
  });
  session.connect();
  conn.setState('open');
  conn.message({ t: 'welcome', you, room: running(players), now: serverNow });
}
function frame(ms = 16): void {
  localNow += ms;
  serverNow += ms;
  session.beforeSteps(true);
  session.afterSteps((serverNow - T0) / 1000);
}
/** What plays now: the crash records whose time has come. */
function play(t = serverNow - T0): CrashEventRecord[] {
  const out: CrashEventRecord[] = [];
  session.crashes.drain(t, (r) => out.push({ ...r, state: { ...r.state }, after: { ...r.after }, occupants: r.occupants.slice(0, r.count), seats: r.seats.slice(0, r.count) }));
  return out;
}
const undone = () => session.undone.splice(0);

/** The room's event for the same crash (`over`: what it changed). */
const roomCopy = (runMs: number, occupants: number[], seats: number[], over: object = {}): ServerMessage => ({
  t: 'event', kind: 'crash', car: 0, at: T0 + runMs + 600, runMs, state: { ...STATE }, after: { ...AFTER }, seed: ejectSeed(501, 0, runMs), occupants, seats, ...over,
} as ServerMessage);
const direct = (over: Partial<DirectCrash> = {}): DirectCrash => ({ car: 0, runMs: 10_000, state: { ...STATE }, after: { ...AFTER }, ...over });

const pos = (runMs: number, over: Partial<CarStateRecord> = {}): CarStateRecord =>
  ({ ...newCarStateRecord(), playerId: 0, tick: Math.round(runMs / 16.7) & 0xffff, runMs, pz: 20 + runMs / 40, vz: 25, ...over });

beforeEach(() => {
  serverNow = T0 + 10_010;
  localNow = 50_000;
});

describe('a crash that arrives directly', () => {
  it('plays at once with the seed and the occupants the room will give it, and the room\'s copy changes nothing', () => {
    join([player(0), player(1), rider(2, 0, 3), rider(3, 0, 1)], 1);
    frame();
    conn.direct(direct());
    const [c] = play();
    expect(c).toMatchObject({ car: 0, runMs: 10_000, seed: ejectSeed(501, 0, 10_000), occupants: [0, 3, 2], seats: [0, 1, 3], hasAfter: true, past: false, again: false });
    expect(c.state).toEqual(STATE);
    frame(1200);
    conn.message(roomCopy(10_000, [0, 3, 2], [0, 1, 3]));
    frame();
    expect(play()).toEqual([]);
    expect(undone()).toEqual([]);
    for (let i = 0; i < 2 * CRASH_CONFIRM_MS / 100; i++) frame(100);
    expect(undone()).toEqual([]); // confirmed for good
  });

  it('after the room\'s copy it is ignored, and so is a second one', () => {
    join([player(0), player(1)], 1);
    conn.message(roomCopy(10_000, [0], [0]));
    conn.direct(direct());
    conn.direct(direct({ runMs: 10_005 }));
    expect(play()).toHaveLength(1);
    frame(CRASH_CONFIRM_MS + 100);
    expect(undone()).toEqual([]);
  });

  it.each<[string, object, number[], number[]]>([
    ['the run time (and so the seed)', { runMs: 9900, seed: ejectSeed(501, 0, 9900) }, [0], [0]],
    ['the position', { state: { ...STATE, pz: 880 } }, [0], [0]],
    ['the speed', { state: { ...STATE, vz: 3 } }, [0], [0]],
    ['the motion after the impact', { after: undefined }, [0], [0]],
    ['who was in the car', {}, [0, 2], [0, 1]],
  ])('the room changed %s: what played is taken back and the room\'s version plays, marked as a repeat', (_what, over, occupants, seats) => {
    join([player(0), player(1), player(2, { status: 'spectating', role: 'spectator' })], 1);
    conn.direct(direct());
    expect(play()).toHaveLength(1);
    frame(1000);
    conn.message(roomCopy(10_000, occupants, seats, over));
    expect(undone()).toEqual([0]);
    const [c] = play();
    expect(c).toMatchObject({ occupants, seats, again: true, ...('runMs' in over ? { runMs: 9900 } : {}) });
    if ('state' in over) expect(c.state).toEqual((over as { state: CrashReport }).state);
    if ('after' in over) expect(c.hasAfter).toBe(false);
    frame(CRASH_CONFIRM_MS + 100);
    expect(undone()).toEqual([]);
  });

  it('changed before it played (a viewer behind the present): only the room\'s version ever plays, as the first', () => {
    join([player(0), player(1, { status: 'spectating', role: 'spectator' })], 1);
    conn.direct(direct());
    expect(play(9000)).toEqual([]);
    conn.message(roomCopy(10_000, [0], [0], { state: { ...STATE, pz: 880 } }));
    const got = play(10_000);
    expect(got).toHaveLength(1);
    expect(got[0].state.pz).toBe(880);
    expect(got[0].again).toBe(false);
  });

  it('never confirmed while the room still shows that driver driving: taken back, and the car is there again', () => {
    join([player(0), player(1)], 1);
    frame();
    conn.opts.events.onCarState(pos(9950));
    frame();
    expect(session.remotes[0].visible).toBe(true);
    conn.direct(direct());
    play();
    frame();
    expect(session.remotes[0].visible).toBe(false); // the wreck stands in for it, though the room shows it driving
    for (let i = 0; i < CRASH_CONFIRM_MS / 50 - 4; i++) {
      frame(50);
      conn.opts.events.onCarState(pos(serverNow - T0 - 20)); // (it goes on sending: still not drawn)
    }
    expect(undone()).toEqual([]);
    expect(session.remotes[0].visible).toBe(false);
    frame(300);
    expect(undone()).toEqual([0]);
    conn.opts.events.onCarState(pos(serverNow - T0 - 20));
    frame();
    expect(session.remotes[0].visible).toBe(true);
    expect(session.remotes[0].pose.pz).toBeCloseTo(20 + (serverNow - T0) / 40, 0);
    // and a real crash later plays as usual
    conn.message(roomCopy(serverNow - T0, [0], [0]));
    expect(play()).toHaveLength(1);
  });

  it('a driver who goes in and out of pause does not keep a crash alive that the room never confirms', () => {
    join([player(0), player(1)], 1);
    conn.direct(direct());
    play();
    let at = 0;
    for (let t = 0; t < CRASH_CONFIRM_MAX_MS + 1000 && !at; t += 500) {
      if (t % 5000 === 0) conn.message({ t: 'room', room: running([player(0, { status: t % 10_000 === 0 ? 'paused' : 'driving' }), player(1)]) });
      frame(500);
      if (undone().length > 0) at = t;
    }
    expect(at).toBeGreaterThan(CRASH_CONFIRM_MS);
    expect(DRIVER_GRACE_MS).toBeLessThan(CRASH_CONFIRM_MAX_MS);
  });

  it('back after a lost connection: the player list says "out" before the room\'s other version comes, and that version counts', () => {
    join([player(0), player(1)], 1);
    conn.direct(direct());
    play();
    conn.setState('reconnecting');
    frame(1000);
    conn.setState('open');
    conn.message({ t: 'welcome', you: 1, room: running([player(0, { status: 'out' }), player(1)]), now: serverNow });
    frame();
    conn.message(roomCopy(9900, [0], [0], { seed: ejectSeed(501, 0, 9900) }));
    frame();
    expect(undone()).toEqual([0]);
    expect(play()).toMatchObject([{ runMs: 9900, again: true }]);
  });

  it('waits longer while that driver\'s or our own connection to the room is down', () => {
    join([player(0), player(1)], 1);
    conn.direct(direct());
    play();
    conn.message({ t: 'room', room: running([player(0, { status: 'paused', connected: false }), player(1)]) });
    for (let i = 0; i < 30; i++) frame(500);
    expect(undone()).toEqual([]);
    conn.message({ t: 'room', room: running([player(0), player(1)]) });
    conn.setState('reconnecting');
    for (let i = 0; i < 30; i++) frame(500);
    expect(undone()).toEqual([]);
    conn.setState('open');
    conn.message(roomCopy(10_000, [0], [0]));
    for (let i = 0; i < 30; i++) frame(500);
    expect(undone()).toEqual([]);
    expect(play()).toEqual([]);
  });

  it('the driver is out without the room ever telling of a crash: what was seen stays', () => {
    join([player(0), player(1)], 1);
    conn.direct(direct());
    play();
    conn.message({ t: 'room', room: running([player(0, { status: 'out' }), player(1)]) });
    for (let i = 0; i < 30; i++) frame(500);
    expect(undone()).toEqual([]);
  });

  it('a new run forgets it', () => {
    join([player(0), player(1)], 1);
    conn.direct(direct());
    conn.message({ t: 'room', room: { ...running([player(0), player(1)], 2), run: { runId: 2, seed: 9, t0: T0 + 11_000, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE } } });
    expect(play(Infinity)).toEqual([]);
    for (let i = 0; i < 30; i++) frame(500);
    expect(undone()).toEqual([]);
  });

  it('is ignored for ourselves, for somebody without a car, and outside a run', () => {
    join([player(0, { status: 'spectating', role: 'spectator' }), player(1)], 1);
    conn.direct(direct());
    conn.direct(direct({ car: 1 }));
    conn.direct(direct({ car: 7 }));
    expect(play(Infinity)).toEqual([]);
    conn.message({ t: 'room', room: { ...running([player(0), player(1)]), phase: 'lobby', run: null } });
    localNow += 60_000;
    frame();
    conn.direct(direct());
    expect(play(Infinity)).toEqual([]);
  });

  it('a spectator of that car is not held at its last position until the room confirms', () => {
    join([player(0), player(1, { status: 'spectating', role: 'spectator' })], 1);
    for (let t = 8000; t <= 9990; t += 50) { serverNow = T0 + t + 20; localNow += 50; conn.opts.events.onCarState(pos(t)); session.beforeSteps(true); session.afterSteps(0); }
    conn.direct(direct());
    for (let i = 0; i < 60; i++) frame(16);
    expect(session.watchedCar).toBe(0);
    expect(session.playbackMs).toBeGreaterThan(10_500);
  });
});

describe('the room connection is lost, the links are not', () => {
  it('our own crash goes out while our way to the room is down: once a second, not with every frame', () => {
    join([player(0), player(1)], 1);
    frame();
    conn.setState('reconnecting');
    session.reportCrash(10_000, { ...STATE }, AFTER);
    const crashes = () => conn.controls.filter((t) => t === 'crash').length;
    expect(crashes()).toBe(1); // (net/meshConnection.ts tells the friends it still reaches)
    for (let i = 0; i < 125; i++) frame(16);
    expect(crashes()).toBe(2);
  });

  it('our positions go on: the connection has other ways to send them', () => {
    join([player(0), player(1)], 1);
    for (let i = 0; i < 20; i++) frame();
    conn.setState('reconnecting');
    conn.sent.length = 0;
    for (let i = 0; i < 60; i++) frame();
    expect(conn.sent.length).toBeGreaterThan(15);
  });

  it('how late positions come through the room is passed on to the car\'s tracker', () => {
    join([player(0), player(1)], 1);
    (conn as unknown as { relayAgeMs: (slot: number) => number }).relayAgeMs = (slot) => (slot === 0 ? 900 : 0);
    let z = 0;
    for (let i = 0; i < 40; i++) { frame(50); conn.opts.events.onCarState(pos(serverNow - T0 - 20)); }
    for (let i = 0; i < 16; i++) { frame(50); z = session.remotes[0].pose.pz; }
    expect(Math.abs(z - (20 + (serverNow - T0) / 40))).toBeLessThan(1); // 800 ms on: still at full speed
  });
});

describe('a page that sees nothing for a while (a hidden tab)', () => {
  const claim = (id: number, runMs: number): ServerMessage => ({ t: 'event', kind: 'claim', id, by: 0, at: T0 + runMs + 50, runMs, state: { px: 1, py: 0.6, pz: 900, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 25, wx: 0, wy: 0, wz: 0 } });
  const now = (runMs: number): void => { localNow += T0 + runMs - serverNow; serverNow = T0 + runMs; };

  it('hears of more hits than can wait: the cars beyond that leave the schedule all the same, each once', () => {
    join([player(0), player(1), player(2, { status: 'spectating', role: 'spectator' })], 2);
    frame();
    now(20_000);
    for (let id = 0; id < 300; id++) conn.message(claim(id, 10_000 + id));
    for (const id of [3, 299]) conn.message(claim(id, 10_000 + id));
    const played: number[] = [];
    session.claims.drain(20_000, (r) => played.push(r.id));
    expect(played).toHaveLength(256);
    expect([...played, ...session.gone].sort((a, b) => a - b)).toEqual(Array.from({ length: 300 }, (_, i) => i));
  });

  for (const seen of [0, 1]) {
    it(`whose driver crashed three times meanwhile is back on the road, not at an old crash (${seen ? 'the first one was on the screen' : 'none was on the screen'})`, () => {
      join([player(0), rider(1, 0, 1)], 1);
      frame();
      const crash = (life: number, runMs: number): void => {
        now(runMs + 100);
        conn.message(roomCopy(runMs, [0, 1], [0, 1], life > 0 ? { life } : {}));
        conn.message({ t: 'room', room: running([player(0, { back: { life: life + 1, ms: runMs + 3500, z: 900 } }), rider(1, 0, 1)]) });
      };
      crash(0, 10_000);
      if (seen) expect(play(10_100)).toHaveLength(1);
      crash(1, 20_000); crash(2, 30_000);
      now(60_000);
      for (let i = 0; i < 100; i++) frame(100);
      expect(session.timelineMs()).toBeGreaterThan(40_000);
      expect(undone()).toEqual([0]);
      expect(play(session.timelineMs())).toEqual([]);
      // The next one plays as ever.
      crash(3, 80_000);
      expect(play(80_000)).toMatchObject([{ car: 0, runMs: 80_000 }]);
    });
  }

  it('of forty crashes the newest are kept', () => {
    join([player(0), player(1), player(2, { status: 'spectating', role: 'spectator' })], 2);
    frame();
    for (let n = 0; n < 40; n++) { now(10_100 + 5000 * n); conn.message(roomCopy(10_000 + 5000 * n, [0], [0], n > 0 ? { life: n } : {})); }
    expect(play(1e6).at(-1)).toMatchObject({ runMs: 10_000 + 5000 * 39 });
  });
});

describe('a car in its next life', () => {
  it('whose places come over a link before the room has said so begins afresh all the same', () => {
    let resets = 0;
    join([player(0), player(1)], 1, { createTracker: () => { const t = createRemoteCarTracker(), reset = t.reset.bind(t); t.reset = () => { resets++; reset(); }; return t; } });
    frame();
    conn.opts.events.onCarState(pos(10_000));
    serverNow = T0 + 13_700;
    conn.opts.events.onCarState(pos(13_600, { pz: 3000 }));
    expect(resets).toBe(0);
    const back = player(0, { back: { life: 1, ms: 13_500, z: 900, far: true } });
    conn.message({ t: 'room', room: running([back, player(1)]) });
    expect(resets).toBe(1);
    conn.message({ t: 'room', room: running([back, player(1, { ready: true })]) });
    conn.opts.events.onCarState(pos(13_660, { pz: 3001 }));
    expect(resets).toBe(1);
  });

  it('police who come back with a runner: one behind the other, whoever asked first in front', () => {
    const cop = (ms: number, beside = 0) => ({ life: 1, ms, z: 1000, far: true as const, with: beside });
    const all = [player(0, { back: { life: 1, ms: 13_500, z: 900 } }), player(1, { back: cop(14_400) }), player(2, { back: cop(13_800) }), player(3, { back: cop(13_800) }), player(4, { back: cop(13_800, 5) })];
    for (const [you, before] of [[1, 2], [2, 0], [3, 1], [4, 0]]) {
      join(all, you);
      conn.message({ t: 'room', room: { ...running(all), play: { chase: { first: 0b11110, runners: 1, joined: [] } } } });
      expect(session.turnBack(), `player ${you}`).toBe(before);
    }
  });

  it('a runner comes back in front of the police who crashed beside them, whatever their numbers', () => {
    const back = { life: 1, ms: 13_500, z: 900 }, chase = { first: 0b001, runners: 2, joined: [] };
    for (const [you, before] of [[0, 2], [1, 0], [2, 1]]) {
      join([player(0, { back }), player(1, { back }), player(2, { back })], you);
      conn.message({ t: 'room', room: { ...running([player(0, { back }), player(1, { back }), player(2, { back })]), play: { chase } } });
      expect(session.turnBack(), `player ${you}`).toBe(before);
    }
  });
});
