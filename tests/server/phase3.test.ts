// Phase 3 room rules: roles and passenger seats, leaving the car, horn and hazard events, head-direction
// relay, and the last car state per slot sent after a welcome. Abuse cases first: every client frame is
// hostile until validated.
import { describe, expect, it } from 'vitest';
import {
  DRIVER_SILENCE_MS, HORN_MIN_INTERVAL_MS, SAVE_COALESCE_MS, SHORT_RUN_MS, STATE_CHANGE_BURST, type RoomState,
} from '../../server/room';
import {
  CAR_STATE_BYTES, DRIVER_GRACE_MS, HEAD_STATE_BYTES, HEAD_STATE_HZ, MAX_HEAD_STATES_PER_SECOND, PASSENGER_SEATS,
  SEAT_HOLD_MS, type PlayerRole, type SeatRef,
} from '../../src/net/protocol';
import { Harness, Sock, expectClosed, frame, headFrame } from './harness';

// ------------------------------------------------------------------ helpers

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

/** Lets the coalescing window pass and flushes any pending save with a ping; clears what it sent. */
function flush(h: Harness, s: Sock): void {
  h.advance(SAVE_COALESCE_MS);
  h.send(s, { t: 'ping', t1: 0 });
  s.clear();
}

function heads(s: Sock): Uint8Array[] {
  return s.binaries.filter((b) => b.length === HEAD_STATE_BYTES);
}

function cars(s: Sock): Uint8Array[] {
  return s.binaries.filter((b) => b.length === CAR_STATE_BYTES);
}

/** Index in `sent` of the first text message of type t (-1 if none). */
function indexOf(s: Sock, t: string): number {
  return s.sent.findIndex((d) => typeof d === 'string' && (JSON.parse(d) as { t: string }).t === t);
}

// ------------------------------------------------------------------ abuse: validation

describe('abuse: role and hazards message validation', () => {
  const bad: [string, unknown][] = [
    ['no role', { t: 'role' }],
    ['an unknown role', { t: 'role', role: 'admin' }],
    ['a numeric role', { t: 'role', role: 1 }],
    ['a null role', { t: 'role', role: null }],
    ['a passenger without a seat', { t: 'role', role: 'passenger' }],
    ['a passenger with a null seat', { t: 'role', role: 'passenger', seat: null }],
    ['a seat array', { t: 'role', role: 'passenger', seat: [0, 1] }],
    ['a seat string', { t: 'role', role: 'passenger', seat: 'car0' }],
    ['car -1', { t: 'role', role: 'passenger', seat: { car: -1, seat: 1 } }],
    ['car 8', { t: 'role', role: 'passenger', seat: { car: 8, seat: 1 } }],
    ['a huge car', { t: 'role', role: 'passenger', seat: { car: 2 ** 53 + 2, seat: 1 } }],
    ['a fractional car', { t: 'role', role: 'passenger', seat: { car: 0.5, seat: 1 } }],
    ['a string car', { t: 'role', role: 'passenger', seat: { car: '0', seat: 1 } }],
    ['a boolean car', { t: 'role', role: 'passenger', seat: { car: true, seat: 1 } }],
    ['seat 0 (the driver seat)', { t: 'role', role: 'passenger', seat: { car: 0, seat: 0 } }],
    [`seat ${PASSENGER_SEATS + 1}`, { t: 'role', role: 'passenger', seat: { car: 0, seat: PASSENGER_SEATS + 1 } }],
    ['seat -1', { t: 'role', role: 'passenger', seat: { car: 0, seat: -1 } }],
    ['a fractional seat', { t: 'role', role: 'passenger', seat: { car: 0, seat: 1.5 } }],
    ['a string seat', { t: 'role', role: 'passenger', seat: { car: 0, seat: '1' } }],
    ['a seat without car', { t: 'role', role: 'passenger', seat: { seat: 1 } }],
    ['a seat without number', { t: 'role', role: 'passenger', seat: { car: 0 } }],
    ['an infinite car', '{"t":"role","role":"passenger","seat":{"car":1e400,"seat":1}}'],
    ['a driver with a seat', { t: 'role', role: 'driver', seat: { car: 0, seat: 1 } }],
    ['a spectator with a seat', { t: 'role', role: 'spectator', seat: { car: 0, seat: 1 } }],
    ['a spectator with seat 0', { t: 'role', role: 'spectator', seat: 0 }],
    ['hazards without on', { t: 'hazards' }],
    ['hazards on a string', { t: 'hazards', on: 'true' }],
    ['hazards on a number', { t: 'hazards', on: 1 }],
    ['hazards on null', { t: 'hazards', on: null }],
  ];

  it.each(bad)('answers %s with BAD_MESSAGE, keeps the socket and changes nothing', (_what, msg) => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    const before = h.room.snapshot();
    const w0 = h.writes;
    h.send(b, msg);
    expect(b.messages).toEqual([{ t: 'error', code: 'BAD_MESSAGE', message: 'Bad message.' }]);
    expect(b.closed).toBeNull();
    expect(a.sent).toHaveLength(0);
    expect(h.room.snapshot()).toEqual(before);
    expect(h.writes).toBe(w0);
  });

  it('accepts a missing or null seat for a driver or spectator, and ignores unknown fields', () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    h.send(b, { t: 'role', role: 'spectator', seat: null, admin: true });
    expect(h.player(1)).toMatchObject({ role: 'spectator', seat: null });
    h.send(b, { t: 'role', role: 'driver' });
    expect(h.player(1)).toMatchObject({ role: 'driver', seat: null });
    h.send(b, { t: 'role', role: 'passenger', seat: { car: 0, seat: 2, extra: 'x' } });
    expect(h.player(1)).toMatchObject({ role: 'passenger', seat: { car: 0, seat: 2 } });
    expect(JSON.stringify(a.last('room'))).not.toContain('extra');
  });

  it.each([
    { t: 'role', role: 'spectator' },
    { t: 'role', role: 'passenger', seat: { car: 0, seat: 1 } },
    { t: 'leaveCar' },
    { t: 'horn' },
    { t: 'hazards', on: true },
  ])('closes a socket whose first message is %o', (msg) => {
    const h = new Harness();
    const a = h.startRun(1)[0];
    const s = h.connect();
    h.send(s, msg);
    expectClosed(s, 'BAD_MESSAGE');
    expect(a.sent).toHaveLength(0);
    expect(h.room.snapshot()?.players).toHaveLength(1);
  });
});

// ------------------------------------------------------------------ abuse: seats

describe('abuse: seat requests', () => {
  it('seat stealing: a taken seat is denied in the lobby and mid-run, and the holder keeps it', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, b, 'passenger', seat(0, 1));
    expect(h.player(1)).toMatchObject({ role: 'passenger', seat: { car: 0, seat: 1 } });
    flush(h, a);
    const w0 = h.writes;
    for (const s of [a, b, c]) s.clear();
    pick(h, c, 'passenger', seat(0, 1));
    expect(c.messages).toEqual([{ t: 'denied', reason: 'seat-taken' }]);
    expect(a.sent).toHaveLength(0);
    expect(b.sent).toHaveLength(0);
    expect(h.player(1)?.seat).toEqual({ car: 0, seat: 1 });
    expect(h.player(2)).toMatchObject({ role: 'driver', seat: null });
    expect(h.writes).toBe(w0);
    // Mid-run: a joiner tries the same seat.
    readyAll(h, [a, b, c]);
    expect(h.player(1)?.status).toBe('riding');
    const d = h.join('d'); // waiting
    d.clear();
    pick(h, d, 'passenger', seat(0, 1));
    expect(d.messages).toEqual([{ t: 'denied', reason: 'seat-taken' }]);
    expect(h.player(1)).toMatchObject({ status: 'riding', seat: { car: 0, seat: 1 } });
  });

  it('a disconnected passenger keeps the seat for the hold, then it is free', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, b, 'passenger', seat(0, 1));
    h.drop(b);
    pick(h, c, 'passenger', seat(0, 1));
    expect(c.last('denied')?.reason).toBe('seat-taken');
    h.advance(SEAT_HOLD_MS);
    h.send(a, { t: 'ping', t1: 1 }); // the hold expires lazily
    expect(h.player(1)).toBeUndefined();
    pick(h, c, 'passenger', seat(0, 1));
    expect(h.player(2)).toMatchObject({ role: 'passenger', seat: { car: 0, seat: 1 } });
  });

  it('a seat in your own car, in an empty slot or in a non-driver\'s car is no-such-car', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, c, 'spectator');
    pick(h, b, 'passenger', seat(0, 1));
    a.clear();
    pick(h, a, 'passenger', seat(0, 2)); // own car
    pick(h, a, 'passenger', seat(5, 1)); // nobody in slot 5
    pick(h, a, 'passenger', seat(2, 1)); // c spectates
    pick(h, a, 'passenger', seat(1, 1)); // b is a passenger
    expect(a.all('denied').map((m) => m.reason)).toEqual(['no-such-car', 'no-such-car', 'no-such-car', 'no-such-car']);
    expect(a.all('room')).toHaveLength(0);
    expect(h.player(0)).toMatchObject({ role: 'driver', seat: null });
  });

  it('every seat of a car taken: further requests are seat-taken', () => {
    const h = new Harness();
    const socks = lobby(h, 5);
    for (let n = 1; n <= PASSENGER_SEATS; n++) pick(h, socks[n], 'passenger', seat(0, n));
    for (let n = 1; n <= PASSENGER_SEATS; n++) pick(h, socks[4], 'passenger', seat(0, n));
    expect(socks[4].all('denied').map((m) => m.reason)).toEqual(['seat-taken', 'seat-taken', 'seat-taken']);
    expect(h.player(4)?.role).toBe('driver');
  });

  it('moving to another seat in the same car frees the old one', () => {
    const h = new Harness();
    const [, b, c] = lobby(h, 3);
    pick(h, b, 'passenger', seat(0, 1));
    pick(h, b, 'passenger', seat(0, 2));
    expect(h.player(1)?.seat).toEqual({ car: 0, seat: 2 });
    pick(h, c, 'passenger', seat(0, 1));
    expect(h.player(2)?.seat).toEqual({ car: 0, seat: 1 });
    expect(c.all('denied')).toHaveLength(0);
  });
});

// ------------------------------------------------------------------ abuse: role changes mid-run

describe('abuse: role changes mid-run', () => {
  it('a driving or paused driver cannot change role (not-now), and nothing changes', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.send(b, { t: 'pause', paused: true });
    expect(h.player(1)?.status).toBe('paused');
    a.clear(); // (the pause's coalesced save is pending: no time passes, so none is flushed below)
    const w0 = h.writes;
    pick(h, a, 'spectator');
    pick(h, a, 'passenger', seat(1, 1));
    pick(h, a, 'driver'); // already the standing role: a free no-op
    b.clear();
    pick(h, b, 'spectator');
    pick(h, b, 'passenger', seat(0, 1));
    expect(a.messages).toEqual([{ t: 'denied', reason: 'not-now' }, { t: 'denied', reason: 'not-now' }]);
    expect(b.messages).toEqual([{ t: 'denied', reason: 'not-now' }, { t: 'denied', reason: 'not-now' }]);
    expect(a.all('room')).toHaveLength(0);
    expect(h.player(0)).toMatchObject({ role: 'driver', status: 'driving' });
    expect(h.player(1)).toMatchObject({ role: 'driver', status: 'paused' });
    expect(h.writes).toBe(w0);
  });

  it('nobody gets a car mid-run: driver only sets the standing role, for the next run', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    const w = h.join('w');
    h.toT0();
    h.send(b, { t: 'leaveCar' });
    expect(h.player(1)?.status).toBe('out');
    for (const s of [a, b, w]) s.clear();
    pick(h, w, 'driver'); // a joiner already stands as a driver: no-op
    pick(h, b, 'driver'); // so does an out driver
    pick(h, w, 'spectator');
    a.clear();
    pick(h, w, 'driver'); // spectating this run; standing driver already: no-op
    for (const s of [a, b, w]) expect(s.all('denied')).toHaveLength(0);
    expect(a.sent).toHaveLength(0);
    expect(h.player(2)).toMatchObject({ role: 'spectator', status: 'spectating' });
    expect(h.player(1)).toMatchObject({ role: 'driver', status: 'out' });
    expect(a.closed).toBeNull();
  });

  it('mid-run, a seat needs a car on the road', () => {
    const h = new Harness();
    const [, b] = h.startRun(2);
    h.toT0();
    h.send(b, { t: 'leaveCar' }); // b's car is gone
    const w = h.join('w');
    pick(h, w, 'passenger', seat(1, 1));
    expect(w.last('denied')?.reason).toBe('no-such-car');
    expect(h.player(2)).toMatchObject({ role: 'driver', status: 'waiting' });
    pick(h, w, 'passenger', seat(0, 1));
    expect(h.player(2)).toMatchObject({ role: 'passenger', seat: { car: 0, seat: 1 }, status: 'riding' });
  });
});

// ------------------------------------------------------------------ abuse: horn

describe('abuse: horn', () => {
  it(`horn spam: at most one honk per ${HORN_MIN_INTERVAL_MS} ms per socket; 10/s is never closed`, () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    for (let i = 0; i < 15; i++) h.send(a, { t: 'horn' });
    expect(a.all('event')).toHaveLength(1);
    expect(b.all('event')).toHaveLength(1);
    a.clear();
    b.clear();
    for (let i = 0; i < 100; i++) { // 10 s at 10 honks a second, both cars driving
      h.drive(100, [a, b]);
      h.send(a, { t: 'horn' });
    }
    const n = b.all('event').length;
    expect(n).toBeLessThanOrEqual(Math.ceil(10_000 / HORN_MIN_INTERVAL_MS) + 1);
    expect(n).toBeGreaterThanOrEqual(25);
    expect(a.closed).toBeNull();
    expect(a.all('error')).toHaveLength(0);
  });

  it('nobody outside a car can honk: lobby, waiting, spectating, out', () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    h.send(a, { t: 'horn' }); // lobby
    expect(a.sent).toHaveLength(0);
    readyAll(h, [a, b]);
    const w = h.join('w'); // waiting
    const s = h.join('s');
    pick(h, s, 'spectator');
    h.toT0();
    h.send(b, { t: 'leaveCar' }); // out
    for (const x of [a, b, w, s]) x.clear();
    h.advance(1000);
    for (const x of [w, s, b]) h.send(x, { t: 'horn' });
    for (const x of [a, b, w, s]) expect(x.all('event')).toHaveLength(0);
  });

  it('honks cost no write and no alarm', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    const w0 = h.writes;
    const a0 = h.setAlarms;
    for (let i = 0; i < 60; i++) {
      h.drive(1000, [a, b]);
      h.send(a, { t: 'horn' });
      h.send(b, { t: 'horn' });
    }
    expect(b.all('event')).toHaveLength(120);
    expect(h.writes).toBe(w0);
    expect(h.setAlarms).toBe(a0);
  });
});

// ------------------------------------------------------------------ abuse: head frames

describe('abuse: head-direction frames', () => {
  it('closes a socket that sends a head frame before hello', () => {
    const h = new Harness();
    const a = h.startRun(1)[0];
    const s = h.connect();
    h.room.message(s, headFrame());
    expectClosed(s, 'BAD_MESSAGE');
    expect(a.binaries).toHaveLength(0);
  });

  it('drops head frames in the lobby and from waiting, spectating or out players', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    h.room.message(a, headFrame());
    expect(b.binaries).toHaveLength(0);
    pick(h, c, 'spectator');
    readyAll(h, [a, b, c]);
    const w = h.join('w');
    h.toT0();
    h.send(b, { t: 'leaveCar' });
    for (const x of [a, b, c, w]) x.clear();
    for (const x of [b, c, w]) h.room.message(x, headFrame());
    for (const x of [a, b, c, w]) expect(x.binaries).toHaveLength(0);
  });

  it('drops a 4-byte frame of another type', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    for (const type of [0, 1, 3, 255]) h.room.message(a, headFrame(0, HEAD_STATE_BYTES, type));
    expect(b.binaries).toHaveLength(0);
    expect(a.closed).toBeNull();
  });

  it(`drops head frames beyond ${MAX_HEAD_STATES_PER_SECOND} a second and never closes; ${HEAD_STATE_HZ} Hz all pass`, () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    for (let i = 0; i < 1000; i++) h.room.message(a, headFrame());
    expect(heads(b)).toHaveLength(MAX_HEAD_STATES_PER_SECOND);
    expect(a.closed).toBeNull();
    h.advance(1000);
    b.clear();
    const n = 60 * HEAD_STATE_HZ;
    for (let i = 0; i < n; i++) {
      h.drive(1000 / HEAD_STATE_HZ, [a, b]);
      h.room.message(a, headFrame());
    }
    expect(heads(b)).toHaveLength(n);
    expect(a.closed).toBeNull();
  });

  it('a head frame is not a sign of life: a driver sending only head frames still falls silent', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    h.drive(1000, [a, b]);
    for (let t = 0; t <= DRIVER_SILENCE_MS; t += 100) {
      h.drive(100, [b]);
      h.room.message(a, headFrame());
    }
    expect(h.player(0)?.status).toBe('paused');
  });

  it('head frames are never stored: a joiner receives none', () => {
    const h = new Harness();
    const [a] = h.startRun(2);
    h.room.message(a, headFrame());
    const c = h.join('c');
    expect(heads(c)).toHaveLength(0);
  });
});

// ------------------------------------------------------------------ abuse: odd binary frames

describe('abuse: oversize and odd-sized binary frames', () => {
  it.each([0, 1, 2, 3, 5, 37, 39, 64 * 1024, 1024 * 1024])(
    'drops a %i-byte frame: not relayed, not stored, socket kept', (len) => {
      const h = new Harness();
      const [a, b] = h.startRun(2);
      h.room.message(a, frame(0)); // a valid frame first: the stored one
      b.clear();
      const junk = new Uint8Array(len);
      if (len > 0) junk[0] = 1;
      if (len > 1) junk[1] = 2;
      junk.fill(0xee, 2);
      h.room.message(a, junk.buffer);
      expect(b.binaries).toHaveLength(0);
      expect(a.closed).toBeNull();
      const c = h.join('c');
      const got = cars(c).filter((f) => f[5] === 0);
      expect(got).toHaveLength(1);
      expect(Array.from(got[0])).toEqual(Array.from(new Uint8Array(frame(0))));
      expect(c.binaries.every((f) => f.length === CAR_STATE_BYTES)).toBe(true);
    });
});

// ------------------------------------------------------------------ abuse: no-ops and the tight bucket

describe('abuse: no-op requests cost nothing; changes use the tight bucket', () => {
  it('repeating the current role, seat or hazards, or leaving a car you are not in, sends and writes nothing', () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    pick(h, b, 'passenger', seat(0, 1));
    flush(h, a);
    h.advance(5000); // both buckets full
    a.clear();
    b.clear();
    const w0 = h.writes;
    const a0 = h.setAlarms;
    for (let i = 0; i < 6; i++) { // no time passes: these would empty the tight bucket if they counted
      pick(h, a, 'driver');
      pick(h, b, 'passenger', seat(0, 1));
      h.send(a, { t: 'leaveCar' });
      h.send(b, { t: 'hazards', on: false }); // lobby: not in a car
    }
    expect(a.sent).toHaveLength(0);
    expect(b.sent).toHaveLength(0);
    expect(h.writes).toBe(w0);
    expect(h.setAlarms).toBe(a0);
    // The tokens are all still there: STATE_CHANGE_BURST changes pass at once.
    for (let i = 0; i < STATE_CHANGE_BURST; i++) {
      if (i % 2 === 0) pick(h, b, 'spectator');
      else pick(h, b, 'passenger', seat(0, 1));
    }
    expect(a.all('room')).toHaveLength(STATE_CHANGE_BURST);
  });

  it('denied requests take no state-change tokens', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, b, 'passenger', seat(0, 1));
    h.advance(1000);
    for (let i = 0; i < 10; i++) pick(h, c, 'passenger', seat(0, 1));
    expect(c.all('denied')).toHaveLength(10);
    a.clear();
    for (let i = 0; i < STATE_CHANGE_BURST; i++) pick(h, c, i % 2 === 0 ? 'spectator' : 'driver');
    expect(a.all('room')).toHaveLength(STATE_CHANGE_BURST);
  });

  it(`role changes are limited by the tight bucket: ${STATE_CHANGE_BURST} at once, then about 2 a second`, () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    for (let i = 0; i < 10; i++) pick(h, b, i % 2 === 0 ? 'spectator' : 'driver');
    expect(a.all('room')).toHaveLength(STATE_CHANGE_BURST);
    expect(b.closed).toBeNull();
  });

  it('hazard toggles are limited by the tight bucket too', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.advance(2000); // refills the token the ready press took
    for (let i = 0; i < 10; i++) h.send(b, { t: 'hazards', on: i % 2 === 0 });
    expect(a.all('room')).toHaveLength(STATE_CHANGE_BURST);
  });

  it('a socket toggling roles at 10/s is throttled, then closed; it costs only a few writes', () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    const w0 = h.writes;
    const a0 = h.setAlarms;
    const t0 = h.t;
    for (let i = 0; i < 600 && !b.closed; i++) {
      pick(h, b, i % 2 === 0 ? 'spectator' : 'driver');
      h.advance(100);
    }
    expectClosed(b, 'RATE_LIMITED');
    expect(h.t - t0).toBeLessThan(6000);
    // Coalesced role saves (at most one per SAVE_COALESCE_MS) plus the close itself.
    expect(h.writes - w0 + h.setAlarms - a0).toBeLessThanOrEqual(6);
    expect(a.closed).toBeNull();
  });

  it('8 players toggling roles at the 2/s limit for a minute: not closed, about half a write a second', () => {
    const h = new Harness();
    const socks = lobby(h, 8);
    // Keep the lobby from starting: nobody is ready.
    const w0 = h.writes;
    const a0 = h.setAlarms;
    for (let i = 0; i < 120; i++) {
      for (const s of socks) pick(h, s, i % 2 === 0 ? 'spectator' : 'driver');
      h.advance(500);
    }
    for (const s of socks) expect(s.closed).toBeNull();
    expect(h.writes - w0 + h.setAlarms - a0).toBeLessThanOrEqual(32);
  });
});

// ------------------------------------------------------------------ roles in the lobby

describe('roles in the lobby', () => {
  it('a new player is a driver with no seat and no hazards', () => {
    const h = new Harness();
    const a = h.join('a');
    expect(a.last('welcome')?.room.players[0]).toMatchObject({ role: 'driver', seat: null, hazards: false });
  });

  it('a passenger takes a free seat; everyone sees it', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, b, 'passenger', seat(0, 3));
    for (const s of [a, b, c]) {
      expect(s.last('room')?.room.players[1]).toMatchObject({ role: 'passenger', seat: { car: 0, seat: 3 } });
    }
  });

  it('a driver who switches to spectator or passenger frees their passengers, who become spectators', () => {
    const h = new Harness();
    const [a, b, c, d] = lobby(h, 4);
    pick(h, b, 'passenger', seat(0, 1));
    pick(h, c, 'passenger', seat(0, 2));
    pick(h, a, 'spectator');
    expect(h.player(1)).toMatchObject({ role: 'spectator', seat: null, status: 'lobby' });
    expect(h.player(2)).toMatchObject({ role: 'spectator', seat: null });
    pick(h, b, 'passenger', seat(3, 1));
    pick(h, d, 'passenger', seat(2, 1)); // c is no driver
    expect(d.last('denied')?.reason).toBe('no-such-car');
    pick(h, c, 'driver');
    pick(h, d, 'passenger', seat(2, 1));
    pick(h, c, 'passenger', seat(3, 2)); // c rides with d... d is a passenger now: refused
    expect(c.last('denied')?.reason).toBe('no-such-car');
    expect(h.player(3)).toMatchObject({ role: 'passenger', seat: { car: 2, seat: 1 } });
    h.advance(1000);
    pick(h, c, 'spectator'); // c's passenger d is freed
    expect(h.player(3)).toMatchObject({ role: 'spectator', seat: null });
    // b's seat in d's car went when d became a passenger.
    expect(h.player(1)).toMatchObject({ role: 'spectator', seat: null });
  });

  it('a passenger who becomes a driver gives the seat up', () => {
    const h = new Harness();
    const [, b, c] = lobby(h, 3);
    pick(h, b, 'passenger', seat(0, 1));
    pick(h, b, 'driver');
    expect(h.player(1)).toMatchObject({ role: 'driver', seat: null });
    pick(h, c, 'passenger', seat(0, 1));
    expect(h.player(2)?.seat).toEqual({ car: 0, seat: 1 });
  });

  it('a driver\'s seat hold expiring frees their passengers; a newcomer in that slot has none', () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    pick(h, b, 'passenger', seat(0, 1));
    h.drop(a);
    h.advance(SEAT_HOLD_MS);
    h.send(b, { t: 'ping', t1: 0 });
    expect(h.player(0)).toBeUndefined();
    expect(h.player(1)).toMatchObject({ role: 'spectator', seat: null });
    const n = h.join('n');
    expect(n.last('welcome')?.you).toBe(0);
    expect(h.room.snapshot()?.players.filter((p) => p.seat !== null)).toHaveLength(0);
  });
});

// ------------------------------------------------------------------ run start

describe('run start with roles', () => {
  it('needs at least one ready driver: a lobby of ready spectators stays in the lobby', () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    pick(h, a, 'spectator');
    pick(h, b, 'spectator');
    readyAll(h, [a, b]);
    expect(h.room.snapshot()?.phase).toBe('lobby');
    pick(h, b, 'driver'); // everyone ready, and now a driver
    expect(h.room.snapshot()?.phase).toBe('running');
  });

  it('a ready passenger alone does not start a run', () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    pick(h, b, 'passenger', seat(0, 1));
    h.drop(a); // the driver is gone (held seat)
    h.send(b, { t: 'ready', ready: true });
    expect(h.room.snapshot()?.phase).toBe('lobby');
  });

  it('drivers drive, their passengers ride, spectators spectate', () => {
    const h = new Harness();
    const [a, b, c, d] = lobby(h, 4);
    pick(h, b, 'passenger', seat(0, 1));
    pick(h, c, 'spectator');
    pick(h, d, 'passenger', seat(0, 2));
    readyAll(h, [a, b, c, d]);
    expect(h.room.snapshot()?.phase).toBe('running');
    expect(h.room.snapshot()?.players.map((p) => [p.role, p.status])).toEqual([
      ['driver', 'driving'], ['passenger', 'riding'], ['spectator', 'spectating'], ['passenger', 'riding'],
    ]);
  });

  it('passengers of a driver who sits the run out spectate; the driver waits', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, b, 'passenger', seat(0, 1));
    h.drop(a);
    readyAll(h, [b, c]);
    expect(h.room.snapshot()?.phase).toBe('running');
    expect(h.player(0)).toMatchObject({ role: 'driver', status: 'waiting' });
    expect(h.player(1)).toMatchObject({ role: 'spectator', seat: null, status: 'spectating' });
    expect(h.player(2)).toMatchObject({ role: 'driver', status: 'driving' });
  });

  it('restart counts every role, and the riders ride again', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, b, 'passenger', seat(0, 1));
    pick(h, c, 'spectator');
    readyAll(h, [a, b, c]);
    h.toRestartable();
    h.send(a, { t: 'restart', press: true });
    h.send(b, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(1);
    h.send(c, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    expect(h.room.snapshot()?.players.map((p) => p.status)).toEqual(['driving', 'riding', 'spectating']);
  });
});

// ------------------------------------------------------------------ mid-run roles and leaving the car

describe('roles mid-run', () => {
  it('a mid-run joiner rides with a driver or spectates, and can switch', () => {
    const h = new Harness();
    h.startRun(2);
    const w = h.join('w');
    expect(h.player(2)).toMatchObject({ role: 'driver', status: 'waiting' });
    pick(h, w, 'passenger', seat(1, 3));
    expect(h.player(2)).toMatchObject({ role: 'passenger', seat: { car: 1, seat: 3 }, status: 'riding' });
    pick(h, w, 'spectator');
    expect(h.player(2)).toMatchObject({ role: 'spectator', seat: null, status: 'spectating' });
    pick(h, w, 'passenger', seat(0, 1));
    expect(h.player(2)).toMatchObject({ status: 'riding', seat: { car: 0, seat: 1 } });
  });

  it('an out driver can ride', () => {
    const h = new Harness();
    const [, b] = h.startRun(2);
    h.toT0();
    h.send(b, { t: 'leaveCar' });
    h.advance(500);
    pick(h, b, 'passenger', seat(0, 1));
    expect(h.player(1)).toMatchObject({ role: 'passenger', status: 'riding' });
  });
});

describe('leaving the car', () => {
  it('leaveCar puts the driver out and their passengers become spectators', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, c, 'passenger', seat(1, 1));
    readyAll(h, [a, b, c]);
    expect(h.player(2)?.status).toBe('riding');
    h.toT0();
    const w0 = h.writes;
    h.send(b, { t: 'leaveCar' });
    expect(h.player(1)).toMatchObject({ role: 'driver', status: 'out' });
    expect(h.player(2)).toMatchObject({ role: 'spectator', seat: null, status: 'spectating' });
    expect(h.writes).toBe(w0); // coalesced: the others' frames flush it within SAVE_COALESCE_MS
    h.drive(SAVE_COALESCE_MS, [a]);
    expect(h.writes).toBe(w0 + 1);
    expect(h.stored?.players[1]?.status).toBe('out');
    expect(h.room.snapshot()?.phase).toBe('running');
  });

  it('a paused driver can leave the car too', () => {
    const h = new Harness();
    const [, b] = h.startRun(2);
    h.send(b, { t: 'pause', paused: true });
    h.toT0();
    h.send(b, { t: 'leaveCar' });
    expect(h.player(1)?.status).toBe('out');
  });

  it('the run ends when the last driver leaves the car', () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    pick(h, b, 'passenger', seat(0, 1));
    readyAll(h, [a, b]);
    h.toT0();
    h.send(a, { t: 'leaveCar' });
    expect(h.room.snapshot()?.phase).toBe('lobby');
    // Back in the lobby everyone shows their standing (lobby) choice again.
    expect(h.room.snapshot()?.players.map((p) => [p.role, p.seat, p.status])).toEqual([
      ['driver', null, 'lobby'], ['passenger', { car: 0, seat: 1 }, 'lobby'],
    ]);
  });

  it('a driver out by the grace rule frees their passengers', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, c, 'passenger', seat(1, 2));
    readyAll(h, [a, b, c]);
    h.drop(b);
    h.advance(DRIVER_GRACE_MS);
    h.send(a, { t: 'ping', t1: 0 });
    expect(h.player(1)?.status).toBe('out');
    expect(h.player(2)).toMatchObject({ role: 'spectator', seat: null, status: 'spectating' });
  });
});

// ------------------------------------------------------------------ standing role (the lobby choice)

describe('standing role: the lobby choice comes back at every run start', () => {
  it('mid-run driver sets only the standing role: no denial, no broadcast, drives at the restart', () => {
    const h = new Harness();
    const [a, s] = lobby(h, 2);
    pick(h, s, 'spectator');
    readyAll(h, [a, s]);
    h.toT0();
    h.drive(SAVE_COALESCE_MS, [a]); // flushes any pending save; a keeps driving
    a.clear();
    s.clear();
    const w0 = h.writes;
    for (let i = 0; i < 10; i++) pick(h, s, 'driver'); // the first changes the standing role; the rest are no-ops
    expect(s.sent).toHaveLength(0);
    expect(a.sent).toHaveLength(0);
    expect(s.closed).toBeNull();
    expect(h.player(1)).toMatchObject({ role: 'spectator', seat: null, status: 'spectating' });
    expect(h.writes).toBeLessThanOrEqual(w0 + 1); // coalesced
    h.send(a, { t: 'restart', press: true });
    h.send(s, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    expect(h.player(1)).toMatchObject({ role: 'driver', status: 'driving' });
  });

  it('riding or spectating mid-run lasts this run only: an out driver who rode drives at the restart', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    h.send(b, { t: 'leaveCar' });
    h.advance(600);
    pick(h, b, 'passenger', seat(0, 1));
    expect(h.player(1)).toMatchObject({ role: 'passenger', status: 'riding' });
    h.toRestartable();
    h.send(a, { t: 'restart', press: true });
    h.send(b, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    expect(h.player(1)).toMatchObject({ role: 'driver', seat: null, status: 'driving' });
    expect(h.player(0)?.status).toBe('driving');
  });

  it('a passenger freed when their driver goes out rides with them again in the next run', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, c, 'passenger', seat(1, 1));
    readyAll(h, [a, b, c]);
    h.toT0();
    h.send(b, { t: 'leaveCar' });
    expect(h.player(2)).toMatchObject({ role: 'spectator', seat: null, status: 'spectating' });
    h.toRestartable();
    for (const s of [a, b, c]) h.send(s, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    expect(h.player(1)?.status).toBe('driving');
    expect(h.player(2)).toMatchObject({ role: 'passenger', seat: { car: 1, seat: 1 }, status: 'riding' });
  });

  it('a standing seat in a car that sits a run out: spectating that run, the seat kept for the next', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, c, 'passenger', seat(1, 1));
    readyAll(h, [a, b, c]);
    h.toT0();
    h.drop(b);
    h.toRestartable();
    h.send(a, { t: 'restart', press: true });
    h.send(c, { t: 'restart', press: true }); // b is disconnected: not counted
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    expect(h.player(1)).toMatchObject({ role: 'driver', status: 'waiting' });
    expect(h.player(2)).toMatchObject({ role: 'spectator', seat: null, status: 'spectating' });
    const b2 = h.join('p1'); // b comes back
    h.toT0();
    h.drive(SHORT_RUN_MS, [a]); // a run that is not short: the next start need not wait
    for (const s of [a, b2, c]) h.send(s, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(3);
    expect(h.player(1)?.status).toBe('driving');
    expect(h.player(2)).toMatchObject({ role: 'passenger', seat: { car: 1, seat: 1 }, status: 'riding' });
  });

  it('a standing seat is cleared when the car\'s player leaves the room', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, c, 'passenger', seat(1, 1));
    readyAll(h, [a, b, c]);
    h.toT0();
    h.drop(b);
    h.drive(SEAT_HOLD_MS + 1000, [a]); // b is out after the grace, then its seat hold ends
    expect(h.player(1)).toBeUndefined();
    h.send(a, { t: 'leaveCar' });
    expect(h.room.snapshot()?.phase).toBe('lobby');
    expect(h.player(2)).toMatchObject({ role: 'spectator', seat: null, status: 'lobby' });
  });

  it('a restart needs a counted standing driver; standing as a driver mid-run can complete it', () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    pick(h, b, 'spectator');
    readyAll(h, [a, b]);
    h.toT0();
    h.drop(a); // the only driver is gone (paused)
    h.send(b, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(1);
    h.toRestartable();
    pick(h, b, 'driver'); // b stands as a driver: everyone counted has pressed, and there is a driver
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    expect(h.player(1)).toMatchObject({ role: 'driver', status: 'driving' });
    expect(h.player(0)?.status).toBe('waiting');
  });

  it('standing roles survive a wake that came before the coalesced save', () => {
    const h = new Harness();
    const [a, b, c, d] = lobby(h, 4);
    pick(h, c, 'passenger', seat(1, 1));
    pick(h, d, 'spectator');
    readyAll(h, [a, b, c, d]);
    h.toT0();
    h.send(b, { t: 'leaveCar' }); // c spectates this run; its standing seat stays
    pick(h, d, 'driver'); // coalesced
    expect(h.stored?.players[3]?.standRole).toBe('spectator');
    h.hibernate([a, b, c, d]);
    expect(h.player(2)).toMatchObject({ role: 'spectator', status: 'spectating' });
    h.toRestartable();
    for (const s of [a, b, c, d]) h.send(s, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    expect(h.room.snapshot()?.players.map((p) => [p.role, p.status])).toEqual([
      ['driver', 'driving'], ['driver', 'driving'], ['passenger', 'riding'], ['driver', 'driving'],
    ]);
  });
});

// ------------------------------------------------------------------ horn and hazards

describe('horn', () => {
  it('a driver\'s or passenger\'s honk goes to everyone with car, by and the server time', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, b, 'passenger', seat(0, 2));
    pick(h, c, 'spectator');
    readyAll(h, [a, b, c]);
    for (const s of [a, b, c]) s.clear();
    h.advance(1234);
    h.send(b, { t: 'horn' });
    for (const s of [a, b, c]) expect(s.messages).toEqual([{ t: 'event', kind: 'horn', car: 0, by: 1, at: h.t }]);
    h.send(a, { t: 'horn' });
    expect(c.last('event')).toEqual({ t: 'event', kind: 'horn', car: 0, by: 0, at: h.t });
  });

  it('a paused driver can honk', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.send(b, { t: 'pause', paused: true });
    h.send(b, { t: 'horn' });
    expect(a.last('event')).toMatchObject({ car: 1, by: 1 });
  });
});

describe('hazards', () => {
  it('a driver or passenger switches the driver\'s hazards; everyone sees it; never saved', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, b, 'passenger', seat(0, 1));
    pick(h, c, 'spectator');
    readyAll(h, [a, b, c]);
    const w0 = h.writes;
    h.send(b, { t: 'hazards', on: true });
    expect(c.last('room')?.room.players[0].hazards).toBe(true);
    expect(c.last('room')?.room.players[1].hazards).toBe(false);
    h.send(c, { t: 'hazards', on: false }); // a spectator: ignored
    expect(h.player(0)?.hazards).toBe(true);
    h.send(a, { t: 'hazards', on: false });
    expect(h.player(0)?.hazards).toBe(false);
    h.send(a, { t: 'hazards', on: true });
    h.drive(SAVE_COALESCE_MS, [a]); // past the coalescing window: a pending save would be written
    expect(h.writes).toBe(w0);
    expect(JSON.stringify(h.stored)).not.toContain('hazards');
  });

  it('hazards go off when the car goes out and when a new run starts', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    h.send(a, { t: 'hazards', on: true });
    h.send(b, { t: 'hazards', on: true });
    h.send(b, { t: 'leaveCar' });
    expect(h.player(1)?.hazards).toBe(false);
    expect(h.player(0)?.hazards).toBe(true);
    h.toRestartable();
    h.send(a, { t: 'restart', press: true });
    h.send(b, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    expect(h.player(0)?.hazards).toBe(false);
  });
});

// ------------------------------------------------------------------ head-direction relay

describe('head-direction relay', () => {
  it('relays drivers\' and passengers\' head frames to everyone else with the sender\'s slot', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    pick(h, b, 'passenger', seat(0, 1));
    pick(h, c, 'spectator');
    readyAll(h, [a, b, c]);
    for (const s of [a, b, c]) s.clear();
    h.room.message(b, headFrame(7));
    expect(heads(b)).toHaveLength(0);
    for (const s of [a, c]) {
      expect(heads(s)).toHaveLength(1);
      expect(Array.from(heads(s)[0])).toEqual([2, 1, 40, 0xf6]);
    }
    h.room.message(a, headFrame(1));
    expect(heads(c)[1][1]).toBe(0);
    expect(heads(b)[0][1]).toBe(0);
  });
});

// ------------------------------------------------------------------ last car state

describe('last car state', () => {
  it('a mid-run joiner gets every stored car frame right after its welcome, 38 bytes each', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.room.message(a, frame(7));
    h.room.message(b, frame(7));
    const c = h.join('c');
    const iw = indexOf(c, 'welcome');
    expect(iw).toBeGreaterThanOrEqual(0);
    const binIdx = c.sent.flatMap((d, i) => (typeof d === 'string' ? [] : [i]));
    expect(binIdx).toHaveLength(2);
    for (const i of binIdx) {
      expect(i).toBeGreaterThan(iw);
      expect((c.sent[i] as ArrayBuffer).byteLength).toBe(CAR_STATE_BYTES);
    }
    expect(cars(c).map((f) => f[5]).sort()).toEqual([0, 1]);
    for (const f of cars(c)) expect(Array.from(f)).toEqual(Array.from(new Uint8Array(frame(f[5]))));
  });

  it('sends only the newest frame of each car, and a later frame does not change what was sent', () => {
    const h = new Harness();
    const [a] = h.startRun(2);
    const one = new Uint8Array(frame());
    one[6] = 11;
    h.room.message(a, one.buffer);
    const c = h.join('c');
    const two = new Uint8Array(frame());
    two[6] = 22;
    h.room.message(a, two.buffer);
    const d = h.join('d');
    expect(cars(c).filter((f) => f[5] === 0).map((f) => f[6])).toEqual([11, 22]); // stored, then relayed
    expect(cars(d).map((f) => f[6])).toEqual([22]);
  });

  it('a driver who drops and rejoins gets its own last frame back', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    h.drive(1000, [a, b]);
    const last = new Uint8Array(frame());
    last[6] = 99;
    h.room.message(a, last.buffer);
    h.drop(a);
    h.drive(8000, [b]);
    const a2 = h.join('p0');
    expect(a2.last('welcome')?.you).toBe(0);
    const own = cars(a2).filter((f) => f[5] === 0);
    expect(own).toHaveLength(1);
    expect(own[0][6]).toBe(99);
    expect(h.player(0)?.status).toBe('paused');
  });

  it('forgets a car when its driver goes out and when a new run starts; nothing in the lobby', () => {
    const h = new Harness();
    const [a, b, c] = h.startRun(3);
    h.toT0();
    for (const s of [a, b, c]) h.room.message(s, frame());
    h.send(a, { t: 'leaveCar' });
    const d = h.join('d');
    expect(cars(d).map((f) => f[5]).sort()).toEqual([1, 2]);
    h.toRestartable();
    for (const s of [a, b, c, d]) h.send(s, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    const e = h.join('e');
    expect(e.binaries).toHaveLength(0);
    h.toT0();
    h.room.message(b, frame());
    for (const s of [a, b, c, d]) h.send(s, { t: 'leaveCar' });
    expect(h.room.snapshot()?.phase).toBe('lobby');
    const f = h.join('f');
    expect(f.binaries).toHaveLength(0);
  });

  it('stores frames without writing storage', () => {
    const h = new Harness();
    const socks = h.startRun(8);
    const w0 = h.writes;
    h.drive(10_000, socks);
    expect(h.writes).toBe(w0);
  });
});

// ------------------------------------------------------------------ hibernation

describe('roles across hibernation', () => {
  it('role and seat survive a wake that came before the coalesced save (socket attachment)', () => {
    const h = new Harness();
    const [a, b, c] = lobby(h, 3);
    flush(h, a); // the joins are saved
    pick(h, b, 'passenger', seat(0, 1));
    pick(h, c, 'spectator');
    expect(h.stored?.players[1]?.role).toBe('driver'); // storage has not caught up
    h.hibernate([a, b, c]);
    expect(h.player(1)).toMatchObject({ role: 'passenger', seat: { car: 0, seat: 1 } });
    expect(h.player(2)).toMatchObject({ role: 'spectator', seat: null });
  });

  it('role and seat survive a wake after a save', () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    pick(h, b, 'passenger', seat(0, 2));
    flush(h, a);
    expect(h.stored?.players[1]).toMatchObject({ role: 'passenger', seat: { car: 0, seat: 2 } });
    h.hibernate([a, b]);
    expect(h.player(1)).toMatchObject({ role: 'passenger', seat: { car: 0, seat: 2 } });
  });

  it('a freed passenger stays freed after a wake, saved or not', () => {
    for (const saved of [false, true]) {
      const h = new Harness();
      const [a, b] = lobby(h, 2);
      pick(h, b, 'passenger', seat(0, 1));
      flush(h, a);
      pick(h, a, 'spectator'); // frees b
      h.advance(600);
      pick(h, a, 'driver');
      if (saved) flush(h, a);
      h.hibernate([a, b]);
      expect(h.player(1)).toMatchObject({ role: 'spectator', seat: null });
      expect(h.player(0)).toMatchObject({ role: 'driver', seat: null });
    }
  });

  it('a disconnected passenger freed by their driver is saved at once and stays freed', () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    pick(h, b, 'passenger', seat(0, 1));
    h.drop(b);
    h.advance(100);
    pick(h, a, 'spectator');
    expect(h.stored?.players[1]).toMatchObject({ role: 'spectator', seat: null });
    h.hibernate([a]);
    expect(h.player(1)).toMatchObject({ role: 'spectator', seat: null });
  });

  it('a rider who picked a seat after the last save is still riding after a wake', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    h.drive(SAVE_COALESCE_MS, [a, b]); // w's join below is then saved at once
    const w = h.join('w');
    pick(h, w, 'passenger', seat(1, 1));
    expect(h.stored?.players[2]?.status).toBe('waiting');
    h.hibernate([a, b, w]);
    expect(h.player(2)).toMatchObject({ role: 'passenger', seat: { car: 1, seat: 1 }, status: 'riding' });
    h.send(w, { t: 'horn' });
    expect(a.last('event')).toMatchObject({ car: 1, by: 2 });
  });

  it('hazards and stored car frames live in memory only: a wake forgets them', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.send(a, { t: 'hazards', on: true });
    h.room.message(a, frame());
    h.hibernate([a, b]);
    expect(h.player(0)?.hazards).toBe(false);
    const c = h.join('c');
    expect(c.binaries).toHaveLength(0);
  });

  it('loads a room saved before roles existed: everyone is a driver with no seat', () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    flush(h, a);
    const old = structuredClone(h.stored) as RoomState;
    for (const p of old.players) {
      if (p === null) continue;
      delete (p as Partial<typeof p>).role;
      delete (p as Partial<typeof p>).seat;
      delete (p as Partial<typeof p>).standRole;
      delete (p as Partial<typeof p>).standSeat;
    }
    h.stored = old;
    // P2 attachments had no role either.
    for (const s of [a, b]) {
      const att = s.attachment as Record<string, unknown>;
      delete att.role;
      delete att.seat;
      delete att.standRole;
      delete att.standSeat;
    }
    h.hibernate([a, b]);
    expect(h.room.snapshot()?.players.map((p) => [p.role, p.seat])).toEqual([['driver', null], ['driver', null]]);
    readyAll(h, [a, b]);
    expect(h.room.snapshot()?.phase).toBe('running');
  });

  it('ignores a forged role in an attachment that does not fit (seat out of range, own car)', () => {
    const h = new Harness();
    const [a, b] = lobby(h, 2);
    flush(h, a);
    (b.attachment as Record<string, unknown>).role = 'passenger';
    (b.attachment as Record<string, unknown>).seat = { car: 0, seat: 9 };
    (a.attachment as Record<string, unknown>).role = 'passenger';
    (a.attachment as Record<string, unknown>).seat = { car: 0, seat: 1 };
    h.hibernate([a, b]);
    expect(h.player(1)).toMatchObject({ role: 'driver', seat: null });
    h.send(a, { t: 'ping', t1: 0 }); // the first event after the wake checks every seat
    expect(h.player(0)?.seat).toBeNull();
    expect(h.player(0)?.role).not.toBe('passenger');
  });
});

// ------------------------------------------------------------------ write budget of a whole evening

describe('storage write budget with roles', () => {
  it('an 8-player minute with seats, spectators, horns, hazards and head frames writes a handful of rows', () => {
    const h = new Harness();
    const socks = lobby(h, 8);
    const w0 = h.writes;
    const a0 = h.setAlarms;
    pick(h, socks[1], 'passenger', seat(0, 1));
    pick(h, socks[2], 'passenger', seat(0, 2));
    pick(h, socks[3], 'passenger', seat(4, 1));
    pick(h, socks[7], 'spectator');
    readyAll(h, socks);
    expect(h.room.snapshot()?.phase).toBe('running');
    const drivers = [socks[0], socks[4], socks[5], socks[6]];
    const inCars = [...drivers, socks[1], socks[2], socks[3]];
    const t0 = h.room.snapshot()?.run?.t0 ?? 0;
    let tick = 0;
    while (h.t < t0 + 60_000) {
      h.drive(1000 / HEAD_STATE_HZ, drivers);
      tick++;
      for (const s of inCars) h.room.message(s, headFrame());
      if (tick % 20 === 0) h.send(socks[1], { t: 'horn' });
      if (tick % 50 === 0) h.send(socks[3], { t: 'hazards', on: tick % 100 === 0 });
    }
    expect(socks[7].all('event').length).toBeGreaterThan(20);
    // 4 role picks (coalesced into about 1-2 saves) + start; nothing per frame, horn or hazard.
    expect(h.writes - w0).toBeLessThanOrEqual(4);
    expect(h.setAlarms - a0).toBe(0);
    expect(heads(socks[7])).toHaveLength(7 * tick);
  });

  it('head frames at 10 Hz for a minute add no attachment writes to the driving ones', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    const at0 = h.attachments;
    for (let i = 0; i < 600; i++) {
      h.drive(100, [a, b]);
      h.room.message(a, headFrame());
      h.room.message(b, headFrame());
    }
    expect(heads(a)).toHaveLength(600);
    // Only the last-heard time, about once a second per driver (P2), as without head frames.
    expect(h.attachments - at0).toBeLessThanOrEqual(2 * 61);
  });
});
