// Phase 4 room rules: crashes (eject event, out with outcome crashed, passengers to spectators), traffic
// claims (first claim per id per run wins, never stored) and run results. Abuse cases first: every
// client frame is hostile until validated.
import { describe, expect, it } from 'vitest';
import {
  CLAIM_BURST, CLAIM_MAX_OFFSET_M, CLAIMS_PER_SECOND, CRASH_SPEED_FRAMES, MAX_RESULT_SPEED,
  RUN_GAP_MS, SAVE_COALESCE_MS, parseClientMessage,
} from '../../server/room';
import { ejectSeed } from '../../src/game/eject';
import {
  CAR_STATE_BYTES, CAR_STATE_HZ, CAR_STATE_TYPE, DRIVER_GRACE_MS, MAX_CLAIMS_PER_DRIVER, MAX_CLAIMS_PER_RUN, MAX_TRAFFIC_ID, SEAT_HOLD_MS,
  type BodyState, type CrashReport, type PlayerRole, type SeatRef,
} from '../../src/net/protocol';
import { Harness, Sock, expectClosed } from './harness';

// ------------------------------------------------------------------ helpers

/** A body at world z 100, where most tests drive their cars (claims must be near the claimer's car). */
const BODY: BodyState = {
  px: 1.5, py: 0.6, pz: 100, qx: 0, qy: 0.1, qz: 0, qw: 0.995, vx: 0.5, vy: 0, vz: 30, wx: 0, wy: 0.2, wz: 0,
};
const CRASH: CrashReport = { ...BODY, dx: 0, dy: 0, dz: 1 };

const seat = (car: number, n: number): SeatRef => ({ car, seat: n });

function pick(h: Harness, s: Sock, role: PlayerRole, at?: SeatRef): void {
  h.send(s, at === undefined ? { t: 'role', role } : { t: 'role', role, seat: at });
}

/** n players in the lobby (slots 0..n-1, all drivers), their sent lists cleared. */
function lobby(h: Harness, n: number): Sock[] {
  const socks: Sock[] = [];
  for (let i = 0; i < n; i++) socks.push(h.join());
  for (const s of socks) s.clear();
  return socks;
}

function readyAll(h: Harness, socks: Sock[]): void {
  for (const s of socks) h.send(s, { t: 'ready', ready: true });
}

/**
 * A car-state frame at world z `zMetres`, with the position x, y and the velocity of BODY (so a crash
 * report of BODY's x, y and velocity at that z is plausible). Layout in protocol.ts.
 */
function carFrame(zMetres: number, v: readonly [number, number, number] = [BODY.vx, BODY.vy, BODY.vz]): ArrayBuffer {
  const b = new Uint8Array(CAR_STATE_BYTES);
  const dv = new DataView(b.buffer);
  b[0] = CAR_STATE_TYPE;
  b[5] = 6; // a spoofed playerId: the room overwrites it
  dv.setInt32(9, Math.round(BODY.px * 100), true);
  dv.setInt32(13, Math.round(zMetres * 100), true);
  dv.setInt16(17, Math.round(BODY.py * 100), true);
  for (let i = 0; i < 3; i++) dv.setInt16(23 + 2 * i, Math.round(v[i] * 100), true);
  return b.buffer;
}

/** CRASH at world z `z` (where the car's frames put it). */
const crashAt = (z: number, over: Partial<CrashReport> = {}): CrashReport => ({ ...CRASH, pz: z, ...over });

/** Advances time in CAR_STATE_HZ steps; each [sock, z] sends a car-state frame at that z every step. */
function driveAt(h: Harness, ms: number, cars: [Sock, number][]): void {
  const step = 1000 / CAR_STATE_HZ;
  for (let done = 0; done + step <= ms; done += step) {
    h.advance(step);
    for (const [s, z] of cars) h.room.message(s, carFrame(z));
    h.sync();
  }
}

/** Index in `sent` of the first text message of type t (-1 if none). */
function indexOf(s: Sock, t: string): number {
  return s.sent.findIndex((d) => typeof d === 'string' && (JSON.parse(d) as { t: string }).t === t);
}

/** The current run time on the server clock, ms. */
function runMs(h: Harness): number {
  return h.t - (h.room.snapshot()?.run?.t0 ?? h.t);
}

function crash(runTime: number, state: unknown = CRASH): unknown {
  return { t: 'crash', runMs: runTime, state };
}

function claim(id: unknown, runTime: number, state: unknown = BODY): unknown {
  return { t: 'claim', id, runMs: runTime, state };
}

const without = (o: object, k: string): Record<string, unknown> => {
  const c: Record<string, unknown> = { ...o };
  delete c[k];
  return c;
};

const rawCrash = (stateJson: string, run = '3000'): string => `{"t":"crash","runMs":${run},"state":${stateJson}}`;

// ------------------------------------------------------------------ abuse: validation

describe('abuse: crash and claim message validation', () => {
  const crashJson = JSON.stringify(CRASH);
  const bad: [string, unknown][] = [
    ['a crash without runMs', { t: 'crash', state: CRASH }],
    ['a string runMs', crash('3000' as unknown as number)],
    ['a null runMs', crash(null as unknown as number)],
    ['an infinite runMs', rawCrash(crashJson, '1e999')],
    ['a crash without state', { t: 'crash', runMs: 3000 }],
    ['a null state', crash(3000, null)],
    ['an array state', crash(3000, Object.values(CRASH))],
    ['a string state', crash(3000, crashJson)],
    ['a state without dx', crash(3000, without(CRASH, 'dx'))],
    ['a state without qw', crash(3000, without(CRASH, 'qw'))],
    ['a body state with no impact direction', crash(3000, BODY)],
    ['a NaN position (sent as null)', crash(3000, { ...CRASH, px: NaN })],
    ['an infinite position', rawCrash(crashJson.replace('"pz":100', '"pz":1e999'))],
    ['a string position', crash(3000, { ...CRASH, py: '0.6' })],
    ['a boolean velocity', crash(3000, { ...CRASH, vz: true })],
    ['a position beyond 1e7 m', crash(3000, { ...CRASH, pz: 1e7 + 1 })],
    ['a zero quaternion', crash(3000, { ...CRASH, qx: 0, qy: 0, qz: 0, qw: 0 })],
    ['a quaternion of length 1.8', crash(3000, { ...CRASH, qx: 0.9, qy: 0.9, qz: 0.9, qw: 0.9 })],
    ['a quaternion component of 3', crash(3000, { ...CRASH, qw: 3 })],
    ['a speed over 150 m/s', crash(3000, { ...CRASH, vz: 151 })],
    ['a spin over 100 rad/s', crash(3000, { ...CRASH, wy: -101 })],
    ['a zero impact direction', crash(3000, { ...CRASH, dx: 0, dy: 0, dz: 0 })],
    ['an impact direction of length 1.7', crash(3000, { ...CRASH, dx: 1, dy: 1, dz: 1 })],
    ['a NaN impact direction (sent as null)', crash(3000, { ...CRASH, dz: NaN })],
    ['a claim without id', { t: 'claim', runMs: 3000, state: BODY }],
    ['a negative id', claim(-1, 3000)],
    ['a fractional id', claim(1.5, 3000)],
    ['id 2^32', claim(2 ** 32, 3000)],
    ['a huge id', claim(2 ** 53 + 2, 3000)],
    ['a string id', claim('5', 3000)],
    ['a null id', claim(null, 3000)],
    ['an infinite id', `{"t":"claim","id":1e999,"runMs":3000,"state":${JSON.stringify(BODY)}}`],
    ['a claim without runMs', { t: 'claim', id: 5, state: BODY }],
    ['a NaN claim runMs (sent as null)', claim(5, NaN)],
    ['a claim without state', { t: 'claim', id: 5, runMs: 3000 }],
    ['a claim state with a bad quaternion', claim(5, 3000, { ...BODY, qx: 0, qy: 0, qz: 0, qw: 0.2 })],
    ['a claim state with a NaN velocity (sent as null)', claim(5, 3000, { ...BODY, vx: NaN })],
    ['a claim state over the speed bound', claim(5, 3000, { ...BODY, vy: -150.5 })],
    ['a claim state over the spin bound', claim(5, 3000, { ...BODY, wz: 1e6 })],
  ];

  it.each(bad)('answers %s with BAD_MESSAGE, keeps the socket and changes nothing', (_what, msg) => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    h.advance(3000);
    const before = h.room.snapshot();
    const w0 = h.writes;
    const al0 = h.setAlarms;
    h.send(a, msg);
    expect(a.messages).toEqual([{ t: 'error', code: 'BAD_MESSAGE', message: 'Bad message.' }]);
    expect(a.closed).toBeNull();
    expect(b.sent).toHaveLength(0);
    expect(h.room.snapshot()).toEqual(before);
    expect(h.writes).toBe(w0);
    expect(h.setAlarms).toBe(al0);
  });

  it.each([crash(3000), claim(5, 3000)])('closes a socket whose first message is %o', (msg) => {
    const h = new Harness();
    const a = h.startRun(1)[0];
    h.toT0();
    h.advance(3000);
    const s = h.connect();
    h.send(s, msg);
    expectClosed(s, 'BAD_MESSAGE');
    expect(a.sent).toHaveLength(0);
    expect(h.player(0)?.status).toBe('driving');
  });

  it('closes a socket that sends an oversized crash or claim (padding in the state)', () => {
    const h = new Harness();
    const [a, b, c] = h.startRun(3);
    h.toT0();
    h.advance(3000);
    h.send(a, crash(3000, { ...CRASH, pad: 'x'.repeat(1100) }));
    expectClosed(a, 'BAD_MESSAGE');
    h.send(b, claim(5, 3000, { ...BODY, pad: 'x'.repeat(1100) }));
    expectClosed(b, 'BAD_MESSAGE');
    expect(c.all('event')).toHaveLength(0);
    expect(h.player(0)?.status).toBe('paused'); // a dropped connection, not a crash
  });

  it('a near-limit valid crash fits the control-frame size limit', () => {
    // Every number at full double precision: what a client sends without rounding.
    const s: Record<string, number> = {};
    for (const [k, v] of Object.entries(CRASH)) s[k] = v === 0 ? -1.2345678901234567e-7 : v * (1 + 1e-15) - 1e-13;
    s.dx = -0.7071067811865476; s.dy = -1.2345678901234567e-7; s.dz = 0.7071067811865475;
    const text = JSON.stringify(crash(123456.78901234567, s));
    expect(text.length).toBeLessThan(1024);
  });
});

describe('parsing crash and claim', () => {
  it('keeps only the contract fields: extra keys, __proto__ and unknown fields are dropped', () => {
    const state = JSON.stringify({ ...CRASH, evil: 1 }).replace('{', '{"__proto__":{"isAdmin":true},');
    const r = parseClientMessage(`{"t":"crash","runMs":3000.4,"admin":true,"state":${state}}`);
    expect(r).toEqual({ ok: true, msg: { t: 'crash', runMs: 3000.4, state: CRASH } });
    if (!r.ok || r.msg.t !== 'crash') throw new Error('unreachable');
    expect(Object.keys(r.msg.state).sort()).toEqual(Object.keys(CRASH).sort());
    expect(Object.getPrototypeOf(r.msg.state)).toBe(Object.prototype);
    const c = parseClientMessage(JSON.stringify({ ...(claim(MAX_TRAFFIC_ID, 10, { ...BODY, x: 1 }) as object), by: 7 }));
    expect(c).toEqual({ ok: true, msg: { t: 'claim', id: MAX_TRAFFIC_ID, runMs: 10, state: BODY } });
  });

  it('accepts id 0 and the largest traffic id, and edge-of-bound states', () => {
    expect(parseClientMessage(JSON.stringify(claim(0, 0))).ok).toBe(true);
    expect(parseClientMessage(JSON.stringify(claim(MAX_TRAFFIC_ID, 0))).ok).toBe(true);
    const edge = { ...CRASH, vz: 150, wy: -100, pz: 1e7, dx: 0, dy: 0, dz: 1.5 };
    expect(parseClientMessage(JSON.stringify(crash(0, edge))).ok).toBe(true);
  });
});

// ------------------------------------------------------------------ abuse: crash rules

/** Every socket got no crash event (and no error). */
function noCrash(...socks: Sock[]): void {
  for (const s of socks) {
    expect(s.all('event').filter((e) => e.kind === 'crash')).toHaveLength(0);
    expect(s.all('error')).toHaveLength(0);
  }
}

describe('abuse: who may crash, and when', () => {
  it('ignored from a passenger, a spectator, a waiting player, and in the lobby; nothing changes', () => {
    const h = new Harness();
    const [a, b, c, d] = lobby(h, 4);
    h.send(a, crash(0)); // lobby
    pick(h, c, 'passenger', seat(0, 1));
    pick(h, d, 'spectator');
    readyAll(h, [a, b, c, d]);
    const w = h.join('w'); // waiting
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    for (const s of [a, b, c, d, w]) s.clear();
    const before = h.room.snapshot();
    const w0 = h.writes;
    for (const s of [c, d, w]) h.send(s, crash(runMs(h)));
    noCrash(a, b, c, d, w);
    expect(h.room.snapshot()).toEqual(before);
    expect(h.writes).toBe(w0);
  });

  it('ignored from an out driver, and once per run: a second crash is ignored', () => {
    const h = new Harness();
    const [a, b, c] = h.startRun(3);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100], [c, 100]]);
    h.send(c, { t: 'leaveCar' });
    h.send(c, crash(runMs(h))); // out (left the car)
    noCrash(a, b, c);
    h.send(a, crash(runMs(h)));
    expect(b.all('event')).toHaveLength(1);
    a.clear();
    b.clear();
    driveAt(h, 500, [[b, 120]]);
    for (let i = 0; i < 5; i++) h.send(a, crash(runMs(h)));
    noCrash(a, b);
    expect(h.player(0)?.status).toBe('out');
  });

  it('ignored during the countdown, before run time 0', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.advance(1000);
    h.send(a, crash(0));
    h.send(a, crash(500));
    noCrash(a, b);
    expect(h.player(0)?.status).toBe('driving');
  });

  it.each([
    ['-1', (_t: number) => -1, (_t: number) => 0],
    ['-0.6 (rounds to -1)', (_t: number) => -0.6, (_t: number) => 0],
    ['now - t0 + 2001', (t: number) => t + 2001, (t: number) => t + 2000],
    ['2^53', (_t: number) => 2 ** 53, (t: number) => t + 2000],
    ['1e300', (_t: number) => 1e300, (t: number) => t + 2000],
  ])('a run time of %s is clamped into the window, not ignored: the driver did crash', (_what, at, want) => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    const seed = h.room.snapshot()?.run?.seed ?? -1;
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    const now = runMs(h);
    h.send(a, crash(at(now), crashAt(100)));
    expect(b.last('event')).toMatchObject({ kind: 'crash', car: 0, runMs: want(now), seed: ejectSeed(seed, 0, want(now)) });
    expect(h.player(0)?.status).toBe('out');
  });

  it('accepts the edges of the run-time window: 0, and now - t0 + 2000', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    h.send(a, crash(0));
    expect(b.last('event')).toMatchObject({ kind: 'crash', car: 0, runMs: 0 });
    const edge = runMs(h) + 2000;
    h.send(b, crash(edge));
    expect(a.last('event')).toMatchObject({ kind: 'crash', car: 1, runMs: edge });
  });

  it('a paused driver (hidden tab) can crash', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    h.send(a, { t: 'pause', paused: true });
    expect(h.player(0)?.status).toBe('paused');
    h.send(a, crash(runMs(h)));
    expect(b.last('event')).toMatchObject({ kind: 'crash', car: 0 });
    expect(h.player(0)?.status).toBe('out');
  });

  it('a crash is not limited by the state-change bucket (toggles just before still let it through)', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    for (let i = 0; i < 8; i++) h.send(a, { t: 'hazards', on: i % 2 === 0 });
    h.send(a, crash(runMs(h)));
    expect(b.last('event')).toMatchObject({ kind: 'crash', car: 0 });
    expect(a.closed).toBeNull();
  });

  it('a crash flood: one event; the socket is throttled like any control flood', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    const w0 = h.writes;
    for (let i = 0; i < 15; i++) h.send(a, crash(runMs(h)));
    expect(b.all('event')).toHaveLength(1);
    expect(h.writes).toBe(w0 + 1); // the one that counted
    for (let i = 0; i < 400 && !a.closed; i++) {
      h.advance(10);
      h.send(a, crash(runMs(h)));
    }
    expectClosed(a, 'RATE_LIMITED');
    expect(b.all('event').filter((e) => e.kind === 'crash')).toHaveLength(1);
  });
});

// ------------------------------------------------------------------ abuse: a crash must not get lost

describe('a crash report is never lost to the control bucket', () => {
  it('a drained control bucket (pings, claims, hazards) still lets the crash through', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    for (let i = 0; i < 5; i++) h.send(a, claim(i, runMs(h)));
    for (let i = 0; i < 4; i++) h.send(a, { t: 'hazards', on: i % 2 === 0 });
    for (let i = 0; i < 15; i++) h.send(a, { t: 'ping', t1: i });
    a.clear();
    h.send(a, { t: 'ping', t1: 99 });
    expect(a.all('pong')).toHaveLength(0); // the bucket is empty: other controls are dropped
    h.send(a, crash(runMs(h), crashAt(100)));
    expect(b.last('event')).toMatchObject({ kind: 'crash', car: 0 });
    expect(h.player(0)?.status).toBe('out');
    expect(a.closed).toBeNull();
  });

  it('a driver who reconnects resends the crash behind hello, 8 pings and pause: it counts', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    h.drop(a); // the crash was sent while the link was down
    const a2 = h.connect('p0'); // same clientId: the same slot
    h.hello(a2);
    for (let i = 0; i < 8; i++) h.send(a2, { t: 'ping', t1: i });
    h.send(a2, { t: 'pause', paused: false });
    for (let i = 0; i < 12; i++) h.send(a2, { t: 'ping', t1: i }); // and then some
    h.send(a2, crash(runMs(h) - 500, crashAt(100)));
    expect(b.last('event')).toMatchObject({ kind: 'crash', car: 0 });
    expect(h.player(0)?.status).toBe('out');
  });

  it('over the rate, everything else is still dropped: other controls, a malformed or an oversized crash', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    for (let i = 0; i < 20; i++) h.send(a, { t: 'ping', t1: i });
    a.clear();
    h.send(a, { t: 'hazards', on: true });
    h.send(a, crash(runMs(h), { ...CRASH, qw: 0, qy: 0 })); // malformed: dropped without a reply
    h.send(a, crash(runMs(h), { ...crashAt(100), pad: 'x'.repeat(1100) })); // oversized: dropped
    expect(a.sent).toHaveLength(0);
    expect(a.closed).toBeNull();
    expect(h.player(0)).toMatchObject({ status: 'driving', hazards: false });
    noCrash(b);
  });

  it('the last driver\'s crash with an out-of-window run time still ends the run', () => {
    const h = new Harness();
    const [a] = h.startRun(1);
    h.toT0();
    driveAt(h, 3000, [[a, 100]]);
    h.send(a, crash(1e300, crashAt(100)));
    expect(h.room.snapshot()?.phase).toBe('lobby');
    expect(h.room.snapshot()?.results).toEqual([expect.objectContaining({ id: 0, outcome: 'crashed', distance: 80 })]);
  });
});

// ------------------------------------------------------------------ abuse: crash plausibility

describe('abuse: a crash report is checked against the car\'s last relayed frame', () => {
  type V = [number, number, number];
  /**
   * Drives a at z 500 (3 s at velocity v, then one frame per entry of `then`) and b, then a reports
   * `state`; returns the state in the event everyone got.
   */
  function report(state: CrashReport, v?: V, then: V[] = []): CrashReport | undefined {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    for (let i = 0; i < 60 + then.length; i++) {
      h.advance(50);
      h.room.message(a, carFrame(500, i < 60 ? v : then[i - 60]));
      h.room.message(b, carFrame(500));
      h.sync();
    }
    h.send(a, crash(runMs(h), state));
    expect(h.player(0)?.status).toBe('out'); // the crash always counts
    const ev = b.last('event');
    expect(a.last('event')).toEqual(ev);
    return ev?.kind === 'crash' ? ev.state : undefined;
  }

  const AT_FRAME = { px: BODY.px, py: BODY.py, pz: 500 };

  it.each([
    ['at the frame', crashAt(500)],
    ['29 m ahead', crashAt(529)],
    ['21 m left and 21 m back (29.7 m)', crashAt(479, { px: BODY.px + 21 })],
    ['29 m up', crashAt(500, { py: BODY.py + 29 })],
    ['25 m/s faster than the frame', crashAt(500, { vz: BODY.vz + 25 })],
    ['25 m/s slower than the frame', crashAt(500, { vz: BODY.vz - 25 })],
  ])('a plausible report (%s) is relayed as sent', (_what, state) => {
    expect(report(state)).toEqual(state);
  });

  it.each([
    ['31 m ahead', crashAt(531)],
    ['far away', crashAt(-9e6, { px: 9e6 })],
    ['22 m left and 22 m back (31.1 m)', crashAt(478, { px: BODY.px + 22 })],
    ['31 m up (ragdolls in the sky)', crashAt(500, { py: BODY.py + 31 })],
  ])('a report %s keeps the crash but takes the frame\'s position', (_what, state) => {
    expect(report(state)).toEqual({ ...state, ...AT_FRAME });
  });

  it.each([
    ['26 m/s faster', crashAt(500, { vz: BODY.vz + 26 })],
    ['the speed limit sideways', crashAt(500, { vx: 150, vz: 0 })],
    ['standing still while the car does 30 m/s', crashAt(500, { vx: 0, vy: 0, vz: 0 })],
  ])('a report %s keeps the crash but takes the frame\'s velocity', (_what, state) => {
    expect(report(state)).toEqual({ ...state, vx: BODY.vx, vy: BODY.vy, vz: BODY.vz });
  });

  it('a report wrong in both takes both, and keeps its rotation, spin and impact direction', () => {
    const state = crashAt(9000, { vy: 140, qx: 0.7071, qy: 0, qw: 0.7071, wz: -50, dx: 1, dz: 0 });
    expect(report(state)).toEqual({ ...state, ...AT_FRAME, vx: BODY.vx, vy: BODY.vy, vz: BODY.vz });
  });

  it('the speed check uses the frame\'s own velocity (a car stopped against a wall)', () => {
    expect(report(crashAt(500, { vx: 0, vy: 0, vz: 3 }), [0, 0, 0])).toEqual(crashAt(500, { vx: 0, vy: 0, vz: 3 }));
    expect(report(crashAt(500), [0, 0, 0])).toEqual(crashAt(500, { vx: 0, vy: 0, vz: 0 }));
  });

  it('frames sent after the impact (already slowed) arrive before the crash report: the pre-impact speed is kept', () => {
    // The detector reports the car from before the first contact but decides up to 100 ms later.
    const pre = crashAt(500, { vx: 0, vy: 0, vz: 40 });
    expect(report(pre, [0, 0, 40], [[0, 0, 12], [0, 0, 2]])).toEqual(pre);
  });

  it('hit from behind: frames after the impact are faster than the reported pre-impact speed, which is kept', () => {
    const pre = crashAt(500, { vx: 0, vy: 0, vz: 8 });
    expect(report(pre, [0, 0, 8], [[0, 0, 36], [0, 0, 41]])).toEqual(pre);
  });

  it(`the range covers only the last ${CRASH_SPEED_FRAMES} frames (~0.5 s): a car stopped longer reports no 40 m/s`, () => {
    const stopped: V[] = Array.from({ length: CRASH_SPEED_FRAMES }, () => [0, 0, 1]);
    const state = crashAt(500, { vx: 0, vy: 0, vz: 40 });
    expect(report(state, [0, 0, 40], stopped)).toEqual({ ...state, vz: 1 });
    expect(report(state, [0, 0, 40], stopped.slice(1))).toEqual(state); // one 40 m/s frame still in range
  });

  // P5: a driver whose friends are all linked directly sends only 5 frames a second. The range is about time then.
  it.each([
    [5, 200, 2, true], [5, 200, 3, false], [20, 50, 9, true], [20, 50, 10, false],
  ])('at %i frames a second (every %i ms), stopped for %i frames: a 40 m/s report is kept: %s', (_hz, gap, stoppedFrames, kept) => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    const frames = 3000 / gap + stoppedFrames;
    for (let i = 0; i < frames; i++) {
      h.advance(gap);
      const f = carFrame(500, i < 3000 / gap ? [0, 0, 40] : [0, 0, 1]);
      new DataView(f).setInt32(1, runMs(h), true);
      h.room.message(a, f);
      h.room.message(b, carFrame(500));
      h.sync();
    }
    const state = crashAt(500, { vx: 0, vy: 0, vz: 40 });
    h.send(a, crash(runMs(h), state));
    const ev = b.last('event');
    expect(ev?.kind === 'crash' && ev.state).toEqual(kept ? state : { ...state, vz: 1 });
  });

  it('a 150 m/s report is still replaced when every recent frame says 30', () => {
    const state = crashAt(500, { vx: 0, vy: 0, vz: 150 });
    expect(report(state, [0, 0, 30], [[0, 0, 31], [0, 0, 29]])).toEqual({ ...state, vz: 29 });
  });

  it('a hostile frame\'s velocity (i16: up to 327 m/s) is clamped to the report bounds when it replaces the report\'s', () => {
    expect(report(crashAt(500), [-327.68, 327.67, 0])).toEqual(crashAt(500, { vx: -150, vy: 150, vz: 0 }));
  });

  it('no frame of this run to check against: the crash is ignored until one arrives', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[b, 100]]);
    h.send(a, crash(runMs(h), crashAt(20)));
    noCrash(a, b);
    expect(h.player(0)?.status).toBe('driving');
    driveAt(h, 50, [[a, 30], [b, 100]]);
    h.send(a, crash(runMs(h), crashAt(20)));
    expect(b.last('event')).toMatchObject({ kind: 'crash', car: 0, state: crashAt(20) });
  });
});

// ------------------------------------------------------------------ crash

describe('crash', () => {
  it('everyone gets the event with the room seed, the state and the occupants in seat order; out; riders spectate', () => {
    const h = new Harness();
    const [a, b, c, d, e] = lobby(h, 5);
    pick(h, c, 'passenger', seat(0, 3));
    pick(h, d, 'passenger', seat(0, 1));
    pick(h, e, 'spectator');
    readyAll(h, [a, b, c, d, e]);
    const run = h.room.snapshot()?.run;
    if (!run) throw new Error('no run');
    h.toT0();
    driveAt(h, 4000, [[a, 150], [b, 140]]);
    for (const s of [a, b, c, d, e]) s.clear();
    const at = runMs(h) - 40;
    h.send(a, crash(at, { ...crashAt(140), extra: 'dropped' })); // 10 m behind the last frame: plausible
    const ev = {
      t: 'event', kind: 'crash', car: 0, at: h.t, runMs: at, state: crashAt(140), seed: ejectSeed(run.seed, 0, at),
      occupants: [0, 3, 2], seats: [0, 1, 3],
    };
    for (const s of [a, b, c, d, e]) {
      expect(s.all('event')).toEqual([ev]);
      // The event comes before the room update that shows the statuses.
      expect(indexOf(s, 'event')).toBeLessThan(indexOf(s, 'room'));
    }
    expect(h.player(0)).toMatchObject({ role: 'driver', status: 'out' });
    expect(h.player(1)).toMatchObject({ status: 'driving' });
    expect(h.player(2)).toMatchObject({ role: 'spectator', seat: null, status: 'spectating' });
    expect(h.player(3)).toMatchObject({ role: 'spectator', seat: null, status: 'spectating' });
    expect(h.player(4)).toMatchObject({ role: 'spectator', status: 'spectating' });
    expect(h.room.snapshot()?.phase).toBe('running');
  });

  it('a crash with nobody else in the car has only the driver as occupant', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    h.send(b, crash(runMs(h)));
    expect(a.last('event')).toMatchObject({ kind: 'crash', car: 1, occupants: [1], seats: [0] });
  });

  it('a disconnected passenger still in the seat is ejected too', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, c, 'passenger', seat(0, 2));
    readyAll(h, [a, b, c]);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    h.drop(c);
    h.send(a, crash(runMs(h)));
    expect(b.last('event')).toMatchObject({ kind: 'crash', car: 0, occupants: [0, 2], seats: [0, 2] });
  });

  it('a fractional run time is rounded: the event carries an integer and the seed uses it', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    const seed = h.room.snapshot()?.run?.seed ?? -1;
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    h.send(a, crash(2999.6));
    expect(b.last('event')).toMatchObject({ kind: 'crash', runMs: 3000, seed: ejectSeed(seed, 0, 3000) });
    expect(ejectSeed(seed, 0, 2999.6)).toBe(ejectSeed(seed, 0, 3000)); // the crasher's own seed matches
  });

  it('the crash out is saved at once (one write): a restarted room must not give the car back', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2); // the start saves at once
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    const w0 = h.writes;
    h.send(a, crash(runMs(h)));
    expect(h.writes).toBe(w0 + 1);
    expect(h.stored?.players[0]?.status).toBe('out');
    driveAt(h, SAVE_COALESCE_MS, [[b, 200]]);
    expect(h.writes).toBe(w0 + 1); // nothing left to flush
  });

  it('a crashed driver never drives again that run: frames are not relayed, driver only sets the standing role', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    h.send(a, crash(runMs(h)));
    b.clear();
    driveAt(h, 500, [[a, 110], [b, 110]]);
    expect(b.binaries).toHaveLength(0);
    pick(h, a, 'driver');
    expect(h.player(0)?.status).toBe('out');
    pick(h, a, 'passenger', seat(1, 1)); // rides with a driver who has a free seat
    expect(h.player(0)).toMatchObject({ role: 'passenger', status: 'riding' });
    h.send(a, crash(runMs(h)));
    expect(b.all('event').filter((e) => e.kind === 'crash')).toHaveLength(0);
  });

  it('the last driver\'s crash ends the run; the passenger hears the event first', () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    pick(h, b, 'passenger', seat(0, 1));
    readyAll(h, [a, b]);
    h.toT0();
    driveAt(h, 3000, [[a, 100]]);
    b.clear();
    h.send(a, crash(runMs(h)));
    expect(b.last('event')).toMatchObject({ kind: 'crash', car: 0, occupants: [0, 1], seats: [0, 1] });
    expect(indexOf(b, 'event')).toBeLessThan(indexOf(b, 'room'));
    expect(h.room.snapshot()?.phase).toBe('lobby');
  });
});

// ------------------------------------------------------------------ abuse: claims

function claimEvents(s: Sock) {
  return s.all('event').filter((e) => e.kind === 'claim');
}

describe('abuse: claims', () => {
  it('ignored from a passenger, a spectator, a waiting or out player, and in the lobby', () => {
    const h = new Harness();
    const [a, b, c, d, e] = lobby(h, 5);
    h.send(a, claim(1, 0)); // lobby
    pick(h, c, 'passenger', seat(0, 1));
    pick(h, d, 'spectator');
    readyAll(h, [a, b, c, d, e]);
    const w = h.join('w'); // waiting
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100], [e, 100]]);
    h.send(e, { t: 'leaveCar' }); // out
    for (const s of [a, b, c, d, e, w]) s.clear();
    const before = h.room.snapshot();
    for (const s of [c, d, e, w]) h.send(s, claim(2, runMs(h)));
    for (const s of [a, b, c, d, e, w]) {
      expect(claimEvents(s)).toHaveLength(0);
      expect(s.all('error')).toHaveLength(0);
    }
    expect(h.room.snapshot()).toEqual(before);
  });

  it.each([
    ['-1', (_t: number) => -1],
    ['now - t0 + 2001', (t: number) => t + 2001],
    ['2^53', (_t: number) => 2 ** 53],
  ])('ignored with a run time of %s; the id stays claimable', (_what, at) => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    h.send(a, claim(9, at(runMs(h))));
    expect(claimEvents(b)).toHaveLength(0);
    h.send(a, claim(9, runMs(h)));
    expect(claimEvents(b)).toHaveLength(1);
  });

  it('the first claim for an id wins; later ones (anyone\'s, the winner\'s too) are ignored', () => {
    const h = new Harness();
    const [a, b, c] = h.startRun(3);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100], [c, 100]]);
    h.send(b, claim(7, runMs(h)));
    h.send(a, claim(7, runMs(h)));
    h.send(b, claim(7, runMs(h)));
    h.send(c, claim(7, runMs(h), { ...BODY, px: -3 }));
    for (const s of [a, b, c]) expect(claimEvents(s)).toEqual([expect.objectContaining({ id: 7, by: 1 })]);
  });

  it('a burst of 100 claims at once: 5 relayed (the claim bucket), never closed', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    for (let i = 0; i < 100; i++) h.send(a, claim(1000 + i, runMs(h)));
    expect(claimEvents(b)).toHaveLength(CLAIM_BURST);
    expect(a.closed).toBeNull();
  });

  it(`8 claims a second for 4 s: throttled to about ${CLAIMS_PER_SECOND} a second, never closed`, () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    for (let i = 0; i < 32; i++) {
      driveAt(h, 100, [[a, 100], [b, 100]]); // whole 50 ms steps only
      h.advance(25);
      h.send(a, claim(i, runMs(h)));
    }
    const n = claimEvents(b).length;
    expect(n).toBeLessThan(MAX_CLAIMS_PER_DRIVER); // the rate limits here, not the budget
    expect(n).toBeGreaterThanOrEqual(CLAIMS_PER_SECOND * 4);
    expect(n).toBeLessThanOrEqual(CLAIM_BURST + CLAIMS_PER_SECOND * 4 + 1);
    expect(a.closed).toBeNull();
  });

  it('a sustained claim flood (20 a second) is closed with RATE_LIMITED within a few seconds', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    const t0 = h.t;
    for (let i = 0; i < 400 && !a.closed; i++) {
      driveAt(h, 50, [[b, 100]]);
      h.send(a, claim(i, runMs(h)));
    }
    expectClosed(a, 'RATE_LIMITED');
    expect(h.t - t0).toBeLessThanOrEqual(5000);
    expect(b.closed).toBeNull();
  });

  it(`at most ${MAX_CLAIMS_PER_DRIVER} wrecks of one driver lie there: the oldest goes for the next one, and one player cannot use up the room's`, () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    for (let i = 0; i < 45; i++) {
      driveAt(h, 250, [[a, 100], [b, 100]]);
      h.send(a, claim(i, runMs(h)));
    }
    expect(claimEvents(b).map((e) => e.id)).toEqual(Array.from({ length: 45 }, (_, i) => i));
    expect(claimEvents(h.join('late')).map((e) => e.id)).toEqual(Array.from({ length: MAX_CLAIMS_PER_DRIVER }, (_, i) => 45 - MAX_CLAIMS_PER_DRIVER + i));
    h.send(b, claim(1000, runMs(h))); // the other driver still can
    expect(claimEvents(a).at(-1)).toMatchObject({ id: 1000, by: 1 });
    expect(a.closed).toBeNull();
  });

  it(`8 drivers at their budget fill the room's ${MAX_CLAIMS_PER_RUN} exactly; later ones take the place of their own oldest; the next run starts afresh`, () => {
    const h = new Harness();
    const socks = h.startRun(8);
    h.toT0();
    const all = socks.map((s): [Sock, number] => [s, 100]);
    driveAt(h, 3000, all);
    let id = 0;
    for (let round = 0; round < MAX_CLAIMS_PER_DRIVER + 3; round++) {
      driveAt(h, 250, all);
      for (const s of socks) h.send(s, claim(id++, runMs(h)));
    }
    expect(claimEvents(socks[0])).toHaveLength(id);
    socks[7] = h.join(socks[7].name); // (hears what lies there now)
    expect(claimEvents(socks[7])).toHaveLength(MAX_CLAIMS_PER_RUN);
    for (let i = 0; i < 8; i++) {
      expect(claimEvents(socks[7]).filter((e) => e.by === i)).toHaveLength(MAX_CLAIMS_PER_DRIVER);
    }
    // A restart: a new run, the same ids claimable again, the budgets full again.
    h.toRestartable();
    for (const s of socks) h.send(s, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    h.toT0();
    driveAt(h, 1000, all);
    socks[0].clear();
    h.send(socks[1], claim(0, runMs(h)));
    expect(claimEvents(socks[0])).toEqual([expect.objectContaining({ id: 0, by: 1 })]);
  });

  it(`a claimed car more than ${CLAIM_MAX_OFFSET_M} m (horizontally) from the claimer's last frame is ignored; the id stays claimable`, () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 300]]);
    h.send(a, claim(7, runMs(h), { ...BODY, pz: 161 }));
    h.send(a, claim(7, runMs(h), { ...BODY, px: BODY.px + 45, pz: 140 })); // 60.2 m
    h.send(a, claim(7, runMs(h), { ...BODY, pz: 1e6 }));
    expect(claimEvents(b)).toHaveLength(0);
    h.send(a, claim(7, runMs(h), { ...BODY, pz: 159, py: 40 })); // height is not checked
    expect(claimEvents(b)).toEqual([expect.objectContaining({ id: 7, by: 0 })]);
    h.send(b, claim(8, runMs(h), { ...BODY, pz: 300 })); // near its own car
    expect(claimEvents(a).at(-1)).toMatchObject({ id: 8, by: 1 });
  });

  it('a driver with no frame this run cannot claim', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[b, 100]]);
    h.send(a, claim(7, runMs(h)));
    expect(claimEvents(b)).toHaveLength(0);
  });
});

// ------------------------------------------------------------------ claims

describe('claims', () => {
  it('everyone gets the event: id, by, the server time, an integer run time and only the BodyState fields', () => {
    const h = new Harness();
    const [a, b, c, d] = lobby(h, 4);
    pick(h, c, 'passenger', seat(0, 2));
    pick(h, d, 'spectator');
    readyAll(h, [a, b, c, d]);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    for (const s of [a, b, c, d]) s.clear();
    const at = runMs(h) - 20.4;
    h.send(b, claim(MAX_TRAFFIC_ID, at, { ...BODY, by: 3, id: 5 }));
    const ev = { t: 'event', kind: 'claim', id: MAX_TRAFFIC_ID, by: 1, at: h.t, runMs: Math.round(at), state: BODY };
    for (const s of [a, b, c, d]) expect(s.messages).toEqual([ev]); // no room update: nothing visible changed
  });

  it('a paused driver can claim; claims during the countdown need a run time inside the window', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.room.message(a, carFrame(100)); // frames flow in the countdown too
    h.sync();
    h.send(a, claim(1, 0)); // 3 s before run time 0: outside the window
    expect(claimEvents(b)).toHaveLength(0);
    h.toT0();
    h.send(a, { t: 'pause', paused: true });
    h.send(a, claim(1, 0));
    expect(claimEvents(b)).toEqual([expect.objectContaining({ id: 1, by: 0, runMs: 0 })]);
  });

  it('claims are never stored, never in the snapshot, and a wake forgets them', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 100], [b, 100]]);
    const before = h.room.snapshot();
    const w0 = h.writes;
    const al0 = h.setAlarms;
    h.send(a, claim(42, runMs(h)));
    expect(h.room.snapshot()).toEqual(before);
    driveAt(h, SAVE_COALESCE_MS * 2, [[a, 100], [b, 100]]);
    expect(h.writes).toBe(w0);
    expect(h.setAlarms).toBe(al0);
    h.send(a, { t: 'leaveCar' });
    driveAt(h, SAVE_COALESCE_MS, [[b, 100]]);
    expect(h.stored?.players[0]?.status).toBe('out'); // a save happened since the claim
    expect(JSON.stringify(h.stored)).not.toContain('claim');
    h.hibernate([a, b]);
    driveAt(h, 100, [[b, 100]]);
    b.clear();
    h.send(b, claim(42, runMs(h)));
    expect(claimEvents(b)).toHaveLength(1);
  });
});

// ------------------------------------------------------------------ abuse: results

/** A car-state frame with a raw z in centimetres (any i32). */
function rawZFrame(zCm: number): ArrayBuffer {
  const buf = carFrame(0);
  new DataView(buf).setInt32(13, zCm, true);
  return buf;
}

describe('abuse: results', () => {
  it(`a hostile z (i32 max / min) gives at most ${MAX_RESULT_SPEED} m/s of run time and never below 0; the snapshot stays valid`, () => {
    const h = new Harness();
    const [a, b, c] = h.startRun(3);
    h.toT0();
    driveAt(h, 1000, [[a, 100], [b, 100], [c, 100]]);
    h.room.message(a, rawZFrame(0x7fffffff)); // 21,475 km
    h.room.message(b, rawZFrame(-0x80000000));
    h.sync();
    h.send(a, crash(runMs(h), crashAt(100)));
    h.send(b, { t: 'leaveCar' });
    h.send(c, { t: 'leaveCar' }); // the harness checks every room update with the client's validator
    const r = h.room.snapshot()?.results ?? [];
    expect(r.map((x) => [x.id, x.distance, x.timeMs])).toEqual([[0, 100, 1000], [2, 80, 1000], [1, 0, 1000]]);
  });

  it(`a spoofed far z is capped at ${MAX_RESULT_SPEED} m/s of the driver's run time`, () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 2000, [[a, 20 + 100_000], [b, 20 + 150]]); // a claims 100 km in 2 s
    h.send(a, { t: 'leaveCar' });
    driveAt(h, 1000, [[b, 20 + 250]]);
    h.send(b, { t: 'leaveCar' });
    expect(h.room.snapshot()?.results?.map((x) => [x.id, x.distance])).toEqual([[1, 250], [0, 200]]);
  });

  it('a driver who never sent a frame, or one behind the spawn, has distance 0', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 1000, [[b, 19.99]]); // spawn z of slot 1 is 20
    h.send(a, { t: 'leaveCar' });
    h.send(b, { t: 'leaveCar' });
    expect(h.room.snapshot()?.results?.map((x) => [x.id, x.distance])).toEqual([[0, 0], [1, 0]]);
  });
});

// ------------------------------------------------------------------ results

describe('results', () => {
  it('the run end gives every driver of the run a result: distance, time from t0, outcome; sorted by distance', () => {
    const h = new Harness();
    const [a, b, c, d, e] = lobby(h, 5);
    pick(h, d, 'passenger', seat(1, 1));
    pick(h, e, 'spectator');
    readyAll(h, [a, b, c, d, e]);
    const t0 = h.room.snapshot()?.run?.t0 ?? 0;
    const w = h.join('w'); // joined mid-run: waits, never drives
    h.toT0();
    driveAt(h, 5000, [[a, 220], [b, 520], [c, 320]]);
    h.drop(c); // lost when the grace runs out
    const droppedAt = h.t;
    driveAt(h, 5000, [[a, 520.5], [b, 1020]]);
    h.send(a, crash(runMs(h)));
    const crashedAt = h.t;
    driveAt(h, DRIVER_GRACE_MS, [[b, 1020]]);
    expect(h.player(2)?.status).toBe('out');
    for (const s of [a, b, d, e, w]) s.clear();
    h.send(b, { t: 'leaveCar' });
    const results = [
      { id: 1, nickname: 'p1', distance: 1000, timeMs: h.t - t0, outcome: 'left' },
      { id: 0, nickname: 'p0', distance: 500.5, timeMs: crashedAt - t0, outcome: 'crashed' },
      { id: 2, nickname: 'p2', distance: 300, timeMs: droppedAt + DRIVER_GRACE_MS - t0, outcome: 'lost' },
    ];
    expect(h.room.snapshot()?.phase).toBe('lobby');
    expect(h.room.snapshot()?.results).toEqual(results);
    for (const s of [a, b, d, e, w]) expect(s.last('room')?.room.results).toEqual(results);
  });

  it('distance counts from each slot\'s spawn: every row starts 12 m behind the one before', () => {
    const h = new Harness();
    const socks = h.startRun(5);
    h.toT0();
    driveAt(h, 3000, socks.map((s, i): [Sock, number] => [s, [120, 220, 20, 15, 108][i]]));
    for (const s of socks) h.send(s, { t: 'leaveCar' });
    expect(h.room.snapshot()?.results?.map((x) => [x.id, x.distance])).toEqual([
      [1, 200], [0, 100], [4, 100], [3, 7], [2, 0],
    ]);
  });

  it('a crashed driver who rides on keeps the crashed result', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 120], [b, 120]]);
    h.send(a, crash(runMs(h)));
    pick(h, a, 'passenger', seat(1, 1));
    driveAt(h, 3000, [[b, 420]]);
    h.send(b, { t: 'leaveCar' });
    expect(h.room.snapshot()?.results?.map((x) => [x.id, x.outcome, x.distance])).toEqual([
      [1, 'left', 400], [0, 'crashed', 100],
    ]);
  });

  it('results are cleared when the next run starts; a restart mid-run gives none', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 1000, [[a, 120], [b, 120]]);
    h.send(a, { t: 'leaveCar' });
    h.send(b, { t: 'leaveCar' });
    expect(h.room.snapshot()?.results).toHaveLength(2);
    h.advance(RUN_GAP_MS);
    readyAll(h, [a, b]);
    expect(h.room.snapshot()?.phase).toBe('running');
    expect(h.room.snapshot()?.results).toBeUndefined();
    expect(b.last('room')?.room.results).toBeUndefined();
    // A restart while a car is still on the road: a new run, no results for the old one.
    h.toRestartable();
    driveAt(h, 1000, [[a, 120], [b, 120]]);
    h.send(a, { t: 'leaveCar' });
    for (const s of [a, b]) h.send(s, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(3);
    expect(h.room.snapshot()?.results).toBeUndefined();
    // a's out in the replaced run is forgotten too: this run's results are this run's.
    h.toT0();
    const t0 = h.t;
    driveAt(h, 1000, [[a, 70], [b, 120]]);
    h.send(b, { t: 'leaveCar' });
    h.send(a, { t: 'leaveCar' });
    expect(h.room.snapshot()?.results).toEqual([
      { id: 1, nickname: 'p1', distance: 100, timeMs: h.t - t0, outcome: 'left' },
      { id: 0, nickname: 'p0', distance: 50, timeMs: h.t - t0, outcome: 'left' },
    ]);
  });

  it('a driver who left the room keeps the result, unless a newcomer takes the slot', () => {
    for (const newcomer of [false, true]) {
      const h = new Harness();
      const [a, b] = h.startRun(2);
      h.toT0();
      driveAt(h, 3000, [[a, 120], [b, 220]]);
      h.send(a, crash(runMs(h)));
      h.drop(a);
      driveAt(h, SEAT_HOLD_MS + 1000, [[b, 300]]);
      expect(h.player(0)).toBeUndefined();
      if (newcomer) expect(h.join('n') && h.player(0)?.nickname).toBe('n');
      h.send(b, { t: 'leaveCar' });
      expect(h.room.snapshot()?.results?.map((x) => [x.id, x.nickname])).toEqual(
        newcomer ? [[1, 'p1']] : [[1, 'p1'], [0, 'p0']],
      );
    }
  });

  it('a run end with results is saved at once (one write); a wake right after keeps them; the next start saves them cleared', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 120], [b, 220]]);
    h.send(a, { t: 'leaveCar' });
    const w0 = h.writes;
    h.send(b, { t: 'leaveCar' });
    expect(h.writes).toBe(w0 + 1); // at once: players are reading the results
    const results = h.room.snapshot()?.results;
    expect(results).toHaveLength(2);
    expect(h.stored?.phase).toBe('lobby');
    expect(h.stored?.results).toEqual(results);
    h.hibernate([a, b]);
    expect(h.room.snapshot()?.results).toEqual(results);
    h.send(a, { t: 'ping', t1: 0 });
    expect(h.room.snapshot()?.results).toEqual(results);
    h.advance(RUN_GAP_MS);
    readyAll(h, [a, b]);
    expect(h.room.snapshot()?.phase).toBe('running');
    expect(h.stored?.results).toBeNull();
    expect(h.stored?.outcomes).toEqual(new Array(8).fill(null));
  });

  it('a driver lost to the grace rule after a wake keeps the distance: the z is saved with the disconnect', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, SAVE_COALESCE_MS + 1000, [[a, 420], [b, 520]]); // past the joins' connection-save window
    const w0 = h.writes;
    h.drop(a);
    expect(h.writes).toBe(w0 + 1); // the disconnect saves at once (first connection change in the window)
    expect(h.stored?.players[0]?.lastZ).toBe(42_000);
    h.hibernate([b]); // the frames in memory are gone
    driveAt(h, DRIVER_GRACE_MS, [[b, 620]]);
    expect(h.player(0)?.status).toBe('out');
    h.send(b, { t: 'leaveCar' });
    expect(h.room.snapshot()?.results?.map((x) => [x.id, x.outcome, x.distance])).toEqual([
      [1, 'left', 600], [0, 'lost', 400],
    ]);
  });

  it('a hidden-tab driver lost after a wake keeps the distance: the z rides on the pause\'s save', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 3000, [[a, 320], [b, 520]]);
    h.send(a, { t: 'pause', paused: true }); // 6 s after the start's save
    driveAt(h, 14_500, [[b, 520]]); // b's frames flush the coalesced pause, before the grace runs out
    expect(h.player(0)?.status).toBe('paused');
    expect(h.stored?.players[0]?.lastZ).toBe(32_000);
    h.hibernate([a, b]);
    driveAt(h, DRIVER_GRACE_MS, [[b, 520]]);
    expect(h.player(0)?.status).toBe('out');
    h.send(b, { t: 'leaveCar' });
    expect(h.room.snapshot()?.results?.find((x) => x.id === 0)).toMatchObject({ outcome: 'lost', distance: 300 });
    expect(h.stored?.players[0]?.lastZ).toBeNull(); // cleared once used
  });

  it('a room saved by an older build (no outcomes, no results, no lastZ) upgrades on load and still gives results', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 2000, [[a, 120], [b, 220]]);
    const old = h.stored as unknown as Record<string, unknown>;
    delete old.outcomes;
    delete old.results;
    for (const p of h.stored?.players ?? []) if (p) delete (p as unknown as Record<string, unknown>).lastZ;
    h.hibernate([a, b]);
    driveAt(h, 1000, [[a, 130], [b, 230]]);
    h.send(a, { t: 'leaveCar' });
    h.send(b, { t: 'leaveCar' });
    expect(h.room.snapshot()?.results?.map((x) => [x.id, x.distance])).toEqual([[1, 210], [0, 110]]);
    h.advance(RUN_GAP_MS);
    readyAll(h, [a, b]);
    expect(h.room.snapshot()?.phase).toBe('running');
    expect(h.stored?.results).toBeNull();
    expect(h.stored?.outcomes).toHaveLength(8);
  });

  it('an empty room forgets the results', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    driveAt(h, 1000, [[a, 120], [b, 120]]);
    h.send(a, { t: 'leaveCar' });
    h.send(b, { t: 'leaveCar' });
    h.drop(a);
    h.drop(b);
    h.idle(h.t + SEAT_HOLD_MS + 1);
    expect(h.stored?.results).toBeNull();
    const n = h.join('n');
    expect(n.last('welcome')?.room.results).toBeUndefined();
  });
});

// ------------------------------------------------------------------ storage write bounds

describe('write bounds: crash and claim traffic', () => {
  /** A minute-long run of two drivers and a spectator; with `spam`, crash and claim traffic of every kind. */
  function scenario(spam: boolean): { writes: number; alarms: number; claims: number } {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, c, 'spectator');
    readyAll(h, [a, b, c]);
    h.toT0();
    for (let i = 0; i < 200; i++) {
      driveAt(h, 300, i < 100 ? [[a, 100 + i], [b, 100 + i]] : [[b, 100 + i]]);
      if (i === 100) h.send(a, spam ? crash(runMs(h), crashAt(100 + i)) : { t: 'leaveCar' });
      if (!spam) continue;
      const near = { ...BODY, pz: 100 + i }; // by b's car
      h.send(b, claim(i, runMs(h), near)); // valid claims, under the rate (with the duplicates)
      if (i % 4 === 0) h.send(b, claim(i, runMs(h), near)); // a duplicate
      h.send(b, claim(5000 + i, runMs(h), { ...near, pz: 1e6 })); // far from b's car: ignored
      h.send(c, crash(runMs(h))); // a spectator's crash: ignored
      h.send(c, claim(1000 + i, runMs(h))); // a spectator's claim: ignored
      if (i % 10 === 0) h.send(a, crash(runMs(h), { ...CRASH, qw: 0, qy: 0 })); // malformed
    }
    h.send(b, { t: 'leaveCar' }); // the run ends
    h.advance(SAVE_COALESCE_MS);
    h.send(c, { t: 'ping', t1: 0 });
    for (const s of [a, b, c]) expect(s.closed).toBeNull();
    return { writes: h.writes, alarms: h.setAlarms, claims: claimEvents(c).length };
  }

  it('a crash instead of leaveCar, plus claims, duplicates, ignored and malformed messages: same writes and alarms', () => {
    const plain = scenario(false);
    const spam = scenario(true);
    expect(spam.claims).toBeGreaterThan(MAX_CLAIMS_PER_DRIVER); // (the oldest wrecks went)
    expect({ writes: spam.writes, alarms: spam.alarms }).toEqual({ writes: plain.writes, alarms: plain.alarms });
    // create, joins, start, the coalesced out, the run end with results (at once).
    expect(plain.writes).toBeLessThanOrEqual(7);
  });
});
