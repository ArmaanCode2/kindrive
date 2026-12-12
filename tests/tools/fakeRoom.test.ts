// The fake room's Phase 3 rules (workstream A's, as the bots rely on them), checked directly.
import { describe, expect, it } from 'vitest';
import type { CarStateRecord, HeadStateRecord, RoomConnection } from '../../src/net/contracts';
import { newCarStateRecord } from '../../src/net/index';
import { BUILD_ID, DRIVER_GRACE_MS, MAX_HEAD_STATES_PER_SECOND, PROTOCOL_VERSION, type ServerMessage } from '../../src/net/protocol';
import { FakeEnv, HORN_SPACING_MS } from './fakeRoom';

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
    const [d, e, a, b] = ['d', 'e', 'a', 'b'].map((id) => join(env, id));
    a.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: d.conn.you, seat: 1 } });
    b.conn.sendControl({ t: 'role', role: 'passenger', seat: { car: e.conn.you, seat: 1 } });
    env.advance(50);
    for (const c of [d, e, a, b]) c.conn.sendControl({ t: 'ready', ready: true });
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
    // Freed for one run only: the next run puts a back in its seat.
    for (const c of [d, a, b]) c.conn.sendControl({ t: 'restart', press: true });
    env.advance(50);
    expect(me(env, a)).toMatchObject({ role: 'passenger', seat: { car: d.conn.you, seat: 1 }, status: 'riding' });
    expect(me(env, d).status).toBe('driving');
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
