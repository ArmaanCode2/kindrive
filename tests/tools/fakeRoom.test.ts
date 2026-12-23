// The fake room's Phase 3 and Phase 4 rules (workstream A's, as the bots rely on them), checked directly.
import { describe, expect, it } from 'vitest';
import { ejectSeed } from '../../src/game/eject';
import { gateZ, RACE_ROLL_OUT_MS } from '../../src/game/race';
import type { CarStateRecord, HeadStateRecord, RoomConnection } from '../../src/net/contracts';
import { newCarStateRecord } from '../../src/net/index';
import {
  BUILD_ID, DRIVER_GRACE_MS, MAX_HEAD_STATES_PER_SECOND, PROTOCOL_VERSION, START_DELAY_MS,
  type BodyState, type CrashReport, type ServerMessage,
} from '../../src/net/protocol';
import { FRAME_MS, FakeEnv, HORN_SPACING_MS } from './fakeRoom';

interface Client {
  conn: RoomConnection;
  msgs: ServerMessage[];
  cars: CarStateRecord[];
  heads: HeadStateRecord[];
}

function join(env: FakeEnv, id: string): Client {
  const c: Client = { conn: null as unknown as RoomConnection, msgs: [], cars: [], heads: [] };
  c.conn = env.hub.connect({
    url: 'x',
    hello: { t: 'hello', v: PROTOCOL_VERSION, nickname: id, clientId: id, build: BUILD_ID },
    localNow: env.now,
    events: {
      onMessage: (m) => c.msgs.push(m),
      onCarState: (r) => c.cars.push({ ...r }),
      onHeadState: (r) => c.heads.push({ ...r }),
      onStateChange: () => {},
      onFatal: () => {},
    },
  });
  c.conn.connect();
  env.advance(50);
  return c;
}

const me = (env: FakeEnv, c: Client) => env.hub.player(c.conn.you)!;
const denials = (c: Client) => c.msgs.filter((m) => m.t === 'denied').map((m) => (m as { reason: string }).reason);

function car(slot: number, runMs: number, pz: number): CarStateRecord {
  const r = newCarStateRecord();
  Object.assign(r, { playerId: slot, runMs, tick: runMs / 50, pz, qw: 1 });
  return r;
}

describe('FakeHub Phase 3 rules', () => {
  it('seats: a free seat in a driver\'s car, refused when taken or not a car; run start by role', () => {
    const env = new FakeEnv();
    const [d, a, b, s] = ['d', 'a', 'b', 's'].map((id) => join(env, id));
    a.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: d.conn.you, seat: 1 } });
    env.advance(50);
    expect(me(env, a).seat).toEqual({ car: d.conn.you, seat: 1 });
    b.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: d.conn.you, seat: 1 } });
    b.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: a.conn.you, seat: 2 } });
    b.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: d.conn.you, seat: 4 } });
    env.advance(50);
    expect(denials(b)).toEqual(['seat-taken', 'no-such-car', 'no-such-car']);
    expect(me(env, b).role).toBe('driver');
    b.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: d.conn.you, seat: 2 } });
    s.conn.sendControl({ t: 'role', role: 'spectator' });
    env.advance(50);
    for (const c of [a, b, s]) c.conn.sendControl({ t: 'ready', ready: true });
    env.advance(50);
    expect(env.hub.phase).toBe('lobby'); // the driver is not ready yet
    d.conn.sendControl({ t: 'ready', ready: true });
    env.advance(50);
    expect([d, a, b, s].map((c) => me(env, c).status)).toEqual(['driving', 'riding', 'riding', 'spectating']);
    // Mid-run: drivers cannot switch; a spectator may take the free seat for this run; 'driver' means
    // "drive next run".
    d.conn.sendControl({ t: 'role', role: 'spectator' });
    s.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: d.conn.you, seat: 3 } });
    s.conn.sendControl({ t: 'role', role: 'driver' });
    env.advance(50);
    expect(denials(d)).toEqual(['not-now']);
    expect(denials(s)).toEqual([]);
    expect(me(env, s).status).toBe('riding');
    // A new run starts from the standing roles: the lobby's, or a mid-run "drive next run".
    for (const c of [d, a, b, s]) c.conn.sendControl({ t: 'restart', press: true });
    env.advance(50);
    expect(env.hub.run!.runId).toBe(2);
    expect([d, a, b, s].map((c) => me(env, c).status)).toEqual(['driving', 'riding', 'riding', 'driving']);
  });

  it('a driver who leaves the car is out, and their riders become spectators; the grace does the same', () => {
    const env = new FakeEnv();
    const [d, e, f, a, b] = ['d', 'e', 'f', 'a', 'b'].map((id) => join(env, id));
    a.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: d.conn.you, seat: 1 } });
    b.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: e.conn.you, seat: 1 } });
    env.advance(50);
    for (const c of [d, e, f, a, b]) c.conn.sendControl({ t: 'ready', ready: true });
    env.advance(50);
    d.conn.sendControl({ t: 'leaveCar' });
    env.advance(50);
    expect(me(env, d).status).toBe('out');
    expect(me(env, a)).toMatchObject({ role: 'spectator', seat: null, status: 'spectating' });
    expect(me(env, b).status).toBe('riding');
    e.conn.close();
    env.advance(DRIVER_GRACE_MS + 100);
    expect(me(env, e).status).toBe('out');
    expect(me(env, b)).toMatchObject({ role: 'spectator', status: 'spectating' });
    // Freed for one run only: the next run puts a back in its seat (f still drives, so the run goes on).
    for (const c of [d, f, a, b]) c.conn.sendControl({ t: 'restart', press: true });
    env.advance(50);
    expect(me(env, a)).toMatchObject({ role: 'passenger', seat: { car: d.conn.you, seat: 1 }, status: 'riding' });
    expect(me(env, d).status).toBe('driving');
  });

  it('a run ends when no driver is left (back to the lobby, standing roles, nobody ready), as the real room', () => {
    const env = new FakeEnv();
    const [d, a] = ['d', 'a'].map((id) => join(env, id));
    a.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: d.conn.you, seat: 1 } });
    env.advance(50);
    for (const c of [d, a]) c.conn.sendControl({ t: 'ready', ready: true });
    env.advance(50);
    expect(env.hub.phase).toBe('running');
    d.conn.sendControl({ t: 'leaveCar' });
    env.advance(50);
    expect(env.hub.phase).toBe('lobby');
    expect(env.hub.run).toBeNull();
    expect([me(env, d), me(env, a)].map((p) => [p.status, p.role, p.ready])).toEqual([['lobby', 'driver', false], ['lobby', 'passenger', false]]);
    expect(me(env, a).seat).toEqual({ car: d.conn.you, seat: 1 });
  });

  it('horn: from someone in a car, to everyone, at most one per 300 ms', () => {
    const env = new FakeEnv();
    const [d, a, s] = ['d', 'a', 's'].map((id) => join(env, id));
    a.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: d.conn.you, seat: 1 } });
    s.conn.sendControl({ t: 'role', role: 'spectator' });
    env.advance(50);
    for (const c of [d, a, s]) c.conn.sendControl({ t: 'ready', ready: true });
    env.advance(50);
    a.conn.sendControl({ t: 'horn' });
    a.conn.sendControl({ t: 'horn' }); // too soon
    s.conn.sendControl({ t: 'horn' }); // not in a car
    env.advance(HORN_SPACING_MS);
    d.conn.sendControl({ t: 'horn' });
    env.advance(50);
    for (const c of [d, a, s]) {
      const horns = c.msgs.filter((m) => m.t === 'event');
      expect(horns.map((m) => [(m as { car: number }).car, (m as { by: number }).by]))
        .toEqual([[d.conn.you, a.conn.you], [d.conn.you, d.conn.you]]);
    }
  });

  it('head frames: only while running, from drivers and riders, rate limited, sender slot written in, relayed to the others', () => {
    const env = new FakeEnv();
    const [d, a, s] = ['d', 'a', 's'].map((id) => join(env, id));
    const head = (playerId: number) => ({ playerId, yaw: 0.5, pitch: 0 });
    a.conn.sendHeadState(head(7));
    env.advance(50);
    expect(d.heads).toEqual([]); // lobby
    a.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: d.conn.you, seat: 1 } });
    s.conn.sendControl({ t: 'role', role: 'spectator' });
    env.advance(50);
    for (const c of [d, a, s]) c.conn.sendControl({ t: 'ready', ready: true });
    env.advance(50);
    a.conn.sendHeadState(head(7));
    s.conn.sendHeadState(head(7)); // spectators have no head in a car
    env.advance(50);
    expect(d.heads.map((h) => h.playerId)).toEqual([a.conn.you]);
    expect(s.heads.map((h) => h.playerId)).toEqual([a.conn.you]);
    expect(a.heads).toEqual([]);
    env.advance(1000);
    for (let i = 0; i < MAX_HEAD_STATES_PER_SECOND + 5; i++) d.conn.sendHeadState(head(d.conn.you));
    env.advance(50);
    expect(a.heads.length).toBe(MAX_HEAD_STATES_PER_SECOND);
    expect(env.hub.headDropped).toBe(5);
  });

  it("keeps each slot's last car frame and sends them all after a welcome mid-run, the joiner's own included", () => {
    const env = new FakeEnv();
    const [d, e] = ['d', 'e'].map((id) => join(env, id));
    for (const c of [d, e]) c.conn.sendControl({ t: 'ready', ready: true });
    env.advance(50);
    d.conn.sendCarState(car(9, 1000, 40));
    d.conn.sendCarState(car(9, 1050, 42));
    e.conn.sendCarState(car(9, 1050, 80));
    env.advance(50);
    d.conn.close();
    env.advance(3000);
    expect(me(env, d).status).toBe('paused');
    const back = join(env, 'd');
    const welcomeAt = back.msgs.findIndex((m) => m.t === 'welcome');
    expect(welcomeAt).toBeGreaterThanOrEqual(0);
    expect(back.cars.map((r) => [r.playerId, r.pz])).toEqual([[d.conn.you, 42], [e.conn.you, 80]]);
    expect(me(env, back).status).toBe('paused'); // until its frames flow again
    back.conn.sendCarState(car(0, 4100, 43));
    env.advance(50);
    expect(me(env, back).status).toBe('driving');
    back.conn.sendControl({ t: 'leaveCar' });
    env.advance(50);
    expect(env.hub.lastCar[back.conn.you]).toBeNull();
    const late = join(env, 'late');
    expect(late.cars.map((r) => r.playerId)).toEqual([e.conn.you]);
    expect(me(env, late).status).toBe('waiting');
  });

  it('p2Only: the server before workstream A ignores P3 messages and head frames and keeps no car state', () => {
    const env = new FakeEnv();
    env.hub.p2Only = true;
    const [d, a] = ['d', 'a'].map((id) => join(env, id));
    a.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: d.conn.you, seat: 1 } });
    env.advance(50);
    expect(me(env, a).role).toBe('driver');
    expect(denials(a)).toEqual([]);
    for (const c of [d, a]) c.conn.sendControl({ t: 'ready', ready: true });
    env.advance(50);
    expect(me(env, a).status).toBe('driving');
    a.conn.sendControl({ t: 'horn' });
    a.conn.sendHeadState({ playerId: 0, yaw: 0, pitch: 0 });
    a.conn.sendCarState(car(1, 100, 5));
    a.conn.sendControl({ t: 'leaveCar' });
    env.advance(50);
    expect(d.msgs.some((m) => m.t === 'event')).toBe(false);
    expect(d.heads).toEqual([]);
    expect(me(env, a).status).toBe('driving');
    expect(env.hub.lastCar.every((r) => r === null)).toBe(true);
  });
});

const crashState = (over: Partial<CrashReport> = {}): CrashReport => ({
  px: 3, py: 0.6, pz: 400, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 35, wx: 0, wy: 0, wz: 0, dx: 0.3, dy: 0, dz: 0.95, ...over,
});
const body = (over: Partial<BodyState> = {}): BodyState => ({
  px: 5, py: 0.7, pz: 420, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 25, wx: 0, wy: 0, wz: 0, ...over,
});
type CrashEvent = Extract<ServerMessage, { t: 'event'; kind: 'crash' }>;
type ClaimEvent = Extract<ServerMessage, { t: 'event'; kind: 'claim' }>;
const crashEvents = (c: Client) => c.msgs.filter((m): m is CrashEvent => m.t === 'event' && m.kind === 'crash');
const claimEvents = (c: Client) => c.msgs.filter((m): m is ClaimEvent => m.t === 'event' && m.kind === 'claim');
const lastRoom = (c: Client) => (c.msgs.filter((m) => m.t === 'room').at(-1) as Extract<ServerMessage, { t: 'room' }>).room;

/** d drives with a and b in seats 2 and 1, e drives alone, s spectates; the run's clock has started. */
function p4Room(env: FakeEnv) {
  const [d, e, a, b, s] = ['d', 'e', 'a', 'b', 's'].map((id) => join(env, id));
  a.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: d.conn.you, seat: 2 } });
  b.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: d.conn.you, seat: 1 } });
  s.conn.sendControl({ t: 'role', role: 'spectator' });
  env.advance(50);
  for (const c of [d, e, a, b, s]) c.conn.sendControl({ t: 'ready', ready: true });
  env.advance(START_DELAY_MS + 1000);
  return { d, e, a, b, s, all: [d, e, a, b, s] };
}

describe('FakeHub Phase 4 rules (workstream A)', () => {
  it('crash: the driver goes out, riders spectate, everyone gets the event with ejectSeed and the occupants by seat', () => {
    const env = new FakeEnv();
    const { d, e, a, b, all } = p4Room(env);
    const run = env.hub.run!;
    const state = crashState();
    d.conn.sendControl({ t: 'crash', runMs: 900, state: { ...state, extra: 1 } as CrashReport });
    env.advance(50);
    for (const c of all) {
      const ev = crashEvents(c);
      expect(ev).toHaveLength(1);
      expect(ev[0]).toEqual({
        t: 'event', kind: 'crash', car: d.conn.you, at: ev[0].at, runMs: 900, state, seed: ejectSeed(run.seed, d.conn.you, 900),
        occupants: [d.conn.you, b.conn.you, a.conn.you], seats: [0, 1, 2],
      });
    }
    expect(crashEvents(d)[0]).not.toBe(crashEvents(e)[0]); // a copy per recipient, as off the wire
    expect(me(env, d).status).toBe('out');
    expect([me(env, a), me(env, b)].map((p) => [p.role, p.status])).toEqual([['spectator', 'spectating'], ['spectator', 'spectating']]);
    // Once per run.
    d.conn.sendControl({ t: 'crash', runMs: 950, state });
    env.advance(50);
    expect(crashEvents(e)).toHaveLength(1);
    expect(env.hub.phase).toBe('running'); // e still drives
  });

  it('crash: refused from a non-driver, before run time 0, with a run time out of range or a bad report', () => {
    const env = new FakeEnv();
    const [d, e, s] = ['d', 'e', 's'].map((id) => join(env, id));
    s.conn.sendControl({ t: 'role', role: 'spectator' });
    env.advance(50);
    for (const c of [d, e, s]) c.conn.sendControl({ t: 'ready', ready: true });
    env.advance(50);
    d.conn.sendControl({ t: 'crash', runMs: 0, state: crashState() }); // in the countdown
    env.advance(START_DELAY_MS + 950);
    s.conn.sendControl({ t: 'crash', runMs: 500, state: crashState() }); // not a driver
    d.conn.sendControl({ t: 'crash', runMs: -1, state: crashState() });
    d.conn.sendControl({ t: 'crash', runMs: 1000 + 2000 + 500, state: crashState() }); // too far ahead of the run clock
    d.conn.sendControl({ t: 'crash', runMs: 500, state: crashState({ dx: 0, dy: 0, dz: 0 }) });
    d.conn.sendControl({ t: 'crash', runMs: 500, state: crashState({ vz: 400 }) });
    env.advance(50);
    expect(crashEvents(e)).toEqual([]);
    expect(me(env, d).status).toBe('driving');
    d.conn.sendControl({ t: 'crash', runMs: 2900, state: crashState() }); // within now - t0 + 2000
    env.advance(50);
    expect(crashEvents(e)).toHaveLength(1);
  });

  it('claim: from a driver, the first claim per id wins, at most 5 a second per socket, broadcast to everyone', () => {
    const env = new FakeEnv();
    const { d, e, s, all } = p4Room(env);
    d.conn.sendControl({ t: 'claim', id: 77, runMs: 900, state: body() });
    e.conn.sendControl({ t: 'claim', id: 77, runMs: 905, state: body({ vz: 1 }) }); // too late (uses one of e's five)
    s.conn.sendControl({ t: 'claim', id: 78, runMs: 900, state: body() }); // not a driver
    e.conn.sendControl({ t: 'claim', id: -1, runMs: 900, state: body() });
    e.conn.sendControl({ t: 'claim', id: 1.5, runMs: 900, state: body() });
    e.conn.sendControl({ t: 'claim', id: 79, runMs: 900, state: body({ qw: 0 }) });
    env.advance(50);
    for (const c of all) expect(claimEvents(c).map((m) => [m.id, m.by, m.runMs, m.state])).toEqual([[77, d.conn.you, 900, body()]]);
    for (let i = 0; i < 8; i++) e.conn.sendControl({ t: 'claim', id: 100 + i, runMs: 1000, state: body() });
    env.advance(50);
    expect(claimEvents(s).map((m) => m.id)).toEqual([77, 100, 101, 102, 103]);
    env.advance(1000);
    e.conn.sendControl({ t: 'claim', id: 200, runMs: 2000, state: body() });
    env.advance(50);
    expect(claimEvents(s).at(-1)!.id).toBe(200);
  });

  it('results: when the last driver goes out, one row per driver (crashed, left, lost), back to the lobby; cleared at the next run', () => {
    const env = new FakeEnv();
    const [d, e, f, s] = ['d', 'e', 'f', 's'].map((id) => join(env, id));
    s.conn.sendControl({ t: 'role', role: 'spectator' });
    env.advance(50);
    for (const c of [d, e, f, s]) c.conn.sendControl({ t: 'ready', ready: true });
    env.advance(START_DELAY_MS + 1000);
    const t0 = env.hub.run!.t0;
    d.conn.sendCarState(car(0, 900, 20 + 150)); // slots 0-2 spawn at RUN_START_Z
    e.conn.sendCarState(car(1, 900, 20 + 300));
    f.conn.sendCarState(car(2, 900, 20 + 10));
    env.advance(50);
    const dOut = env.hub.time;
    d.conn.sendControl({ t: 'crash', runMs: 1000, state: crashState() });
    env.advance(200);
    const eOut = env.hub.time;
    e.conn.sendControl({ t: 'leaveCar' });
    env.advance(50);
    expect(env.hub.phase).toBe('running');
    expect(lastRoom(s).results).toBeNull();
    const fGone = env.hub.time;
    f.conn.close();
    env.advance(DRIVER_GRACE_MS + 50);
    expect(env.hub.phase).toBe('lobby');
    const room = lastRoom(s);
    expect(room.phase).toBe('lobby');
    const rows = room.results!;
    expect(rows.map((r) => [r.id, r.nickname, r.distance, r.outcome])).toEqual([
      [d.conn.you, 'd', 150, 'crashed'], [e.conn.you, 'e', 300, 'left'], [2, 'f', 10, 'lost'],
    ]);
    // Out when the room handled it: the next hub tick after the send.
    const within = (got: number, from: number) => got >= from - t0 && got <= from - t0 + FRAME_MS + 1e-6;
    expect(within(rows[0].timeMs, dOut), `crashed at ${rows[0].timeMs}`).toBe(true);
    expect(within(rows[1].timeMs, eOut), `left at ${rows[1].timeMs}`).toBe(true);
    expect(rows[2].timeMs).toBeGreaterThanOrEqual(fGone + DRIVER_GRACE_MS - t0);
    expect(rows[2].timeMs).toBeLessThan(fGone + DRIVER_GRACE_MS + 50 - t0);
    expect(lastRoom(d).results).toEqual(rows);
    for (const c of [d, e, s]) c.conn.sendControl({ t: 'ready', ready: true });
    env.advance(50);
    expect(env.hub.phase).toBe('running');
    expect(lastRoom(s).results).toBeNull();
  });

  it('race: the leader\'s choice, a finish at the gate, touches in a strict one, and the end a little after the last car is in', () => {
    const env = new FakeEnv();
    const [d, e, f] = ['d', 'e', 'f'].map((id) => join(env, id));
    const race = { km: 5, strict: true } as const;
    d.conn.sendControl({ t: 'race', race });
    e.conn.sendControl({ t: 'race', race: { km: 20, strict: false } }); // not the leader
    for (const c of [d, e, f]) c.conn.sendControl({ t: 'ready', ready: true });
    env.advance(START_DELAY_MS + 60_000);
    expect(env.hub.run!.race).toEqual(race);
    d.conn.sendControl({ t: 'finish', runMs: 60_000 }); // not there yet
    env.advance(50);
    expect(me(env, d).finish).toBeUndefined();
    d.conn.sendCarState(car(0, 60_000, gateZ(5)));
    e.conn.sendCarState(car(1, 60_000, 1020));
    d.conn.sendControl({ t: 'finish', runMs: 60_000 });
    env.advance(50);
    expect(me(env, d)).toMatchObject({ status: 'driving', finish: 60_000 });
    expect(lastRoom(e).raceEnds).toBeGreaterThan(env.hub.time + RACE_ROLL_OUT_MS);
    for (const c of [d, e, f]) c.conn.sendControl({ t: 'touch' }); // (d is through the gate: no matter)
    env.advance(50);
    expect([d, e, f].map((c) => me(env, c).status)).toEqual(['driving', 'out', 'out']);
    expect(lastRoom(e).raceEnds).toBeLessThanOrEqual(env.hub.time + RACE_ROLL_OUT_MS);
    env.advance(RACE_ROLL_OUT_MS + 50);
    const room = lastRoom(e);
    expect(room).toMatchObject({ phase: 'lobby', raced: race });
    expect(room.raceEnds).toBeUndefined();
    expect(room.results!.map((r) => [r.id, r.outcome, r.raceMs, Math.round(r.distance)])).toEqual([[0, 'finished', 60_000, 5000], [1, 'touched', undefined, 1000], [2, 'touched', undefined, 0]]);
  });

  it('p3Only: the server before Phase 4 answers crash and claim with BAD_MESSAGE, sends no events and no results', () => {
    const env = new FakeEnv();
    env.hub.p3Only = true;
    const { d, e, all } = p4Room(env);
    d.conn.sendControl({ t: 'claim', id: 5, runMs: 900, state: body() });
    d.conn.sendControl({ t: 'crash', runMs: 900, state: crashState() });
    env.advance(50);
    expect(d.msgs.filter((m) => m.t === 'error').map((m) => (m as { code: string }).code)).toEqual(['BAD_MESSAGE', 'BAD_MESSAGE']);
    for (const c of all) expect(c.msgs.some((m) => m.t === 'event')).toBe(false);
    expect(me(env, d).status).toBe('driving');
    for (const c of [d, e]) c.conn.sendControl({ t: 'leaveCar' });
    env.advance(50);
    expect(env.hub.phase).toBe('lobby');
    expect('results' in lastRoom(d)).toBe(false);
  });
});
