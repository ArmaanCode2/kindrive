// Race mode in the room: the leader's choice, the gate, touches in a strict race, the end of the race, and its results.
import { describe, expect, it } from 'vitest';
import {
  FINISH_LATE_MS, GATE_SLACK_M, parseClientMessage, RACE_STILL_CALL_MS, RACE_STILL_MS, RACE_TOP_SPEED, RUN_GAP_MS, RUN_TIME_LEAD_MS, SAVE_COALESCE_MS,
} from '../../server/room';
import { CRUISE, gateZ, officialMs, RACE_LAST_CALL_MS, RACE_ROLL_OUT_MS, startZ, type RaceChoice } from '../../src/game/race';
import {
  CAR_STATE_BYTES, CAR_STATE_TYPE, DRIVER_GRACE_MS, SEAT_HOLD_MS, type CrashReport, type RunResult,
} from '../../src/net/protocol';
import { Harness, type Sock } from './harness';

const SHORT: RaceChoice = { km: 5, strict: false };
const STRICT: RaceChoice = { km: 5, strict: true };
const LONG: RaceChoice = { km: 20, strict: false };
const GATE = gateZ(5);
/** Speed in every frame, m/s: 5 km in 100 s. */
const V = 50;
const LAP_MS = 100_000;

function frameAt(z: number, runMs = 0): ArrayBuffer {
  const b = new Uint8Array(CAR_STATE_BYTES);
  const dv = new DataView(b.buffer);
  b[0] = CAR_STATE_TYPE;
  dv.setInt32(1, Math.round(runMs), true);
  dv.setInt32(9, 150, true);
  dv.setInt32(13, Math.round(z * 100), true);
  dv.setInt16(17, 60, true);
  dv.setInt16(27, V * 100, true);
  return b.buffer;
}

const crashAt = (z: number): CrashReport => ({
  px: 1.5, py: 0.6, pz: z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: V, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1,
});

/** n players who all drive, at run time 0 of a run of this kind. */
function race(n: number, choice: RaceChoice = SHORT): { h: Harness; socks: Sock[] } {
  const h = new Harness();
  const socks = Array.from({ length: n }, () => h.join());
  h.send(socks[0], { t: 'race', race: choice });
  start(h, socks);
  expect(h.room.snapshot()?.run?.race).toEqual(choice);
  return { h, socks };
}

function start(h: Harness, socks: Sock[]): void {
  for (const s of socks) h.send(s, { t: 'ready', ready: true });
  expect(h.room.snapshot()?.phase).toBe('running');
  h.toT0();
  for (const s of socks) s.clear();
}

/** Where each car was last. */
const last = new WeakMap<Sock, number>();

/** Time passes; every car drives evenly to its z and says once a second where it is (one that says nothing for 5 s counts as dropped). */
function pass(h: Harness, ms: number, cars: [Sock, number][]): void {
  const from = cars.map(([s]) => last.get(s) ?? 20);
  for (let left = ms; left > 0; left -= 1000) {
    h.advance(Math.min(1000, left));
    const done = Math.min(1, (ms - left + 1000) / ms);
    cars.forEach(([s, z], i) => h.frameFrom(s, frameAt(from[i] + (z - from[i]) * done, runMs(h))));
  }
  for (const [s, z] of cars) last.set(s, z);
}

/** The current run time on the room's clock, ms. */
const runMs = (h: Harness): number => h.t - (h.room.snapshot()?.run?.t0 ?? h.t);

/** The page of a car at world z `z` says that it went through the gate at run time `at`. */
function finish(h: Harness, s: Sock, at = runMs(h), z = GATE): void {
  h.frameFrom(s, frameAt(z, runMs(h)));
  last.set(s, z);
  h.send(s, { t: 'finish', runMs: at });
}

const phase = (h: Harness) => h.room.snapshot()?.phase;
const ends = (h: Harness) => h.room.snapshot()?.raceEnds;
const results = (h: Harness): RunResult[] => h.room.snapshot()?.results ?? [];
const outcomes = (h: Harness) => results(h).map((r) => [r.id, r.outcome]);

// ------------------------------------------------------------------ the choice

describe('race or cruise', () => {
  it('is a cruise until the leader picks a race; everyone is told; the same choice again is free', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    expect(h.room.snapshot()?.race).toEqual(CRUISE);
    h.send(a, { t: 'race', race: STRICT });
    expect(b.last('room')?.room.race).toEqual(STRICT);
    b.clear();
    const before = h.attachments;
    h.send(a, { t: 'race', race: STRICT });
    expect(b.sent).toHaveLength(0);
    expect(h.attachments).toBe(before);
    h.send(a, { t: 'race', race: { km: 0, strict: true } }); // there is no strict cruise
    expect(h.room.snapshot()?.race).toEqual(CRUISE);
  });

  it('is nobody else\'s to pick, and only what is on offer', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    h.send(b, { t: 'race', race: SHORT });
    expect(h.room.snapshot()?.race).toEqual(CRUISE);
    for (const bad of [undefined, null, 5, [], {}, { km: 7, strict: false }, { km: '5', strict: false }, { km: 5 }, { km: 5, strict: 1 }, { km: 1e300, strict: false }]) {
      a.clear();
      h.send(a, { t: 'race', race: bad });
      expect(a.messages).toEqual([expect.objectContaining({ t: 'error', code: 'BAD_MESSAGE' })]);
      expect(a.closed).toBeNull();
    }
    expect(h.room.snapshot()?.race).toEqual(CRUISE);
  });

  it('is written into a run when it starts: a pick during the run is for the next one', () => {
    const { h, socks: [a, b] } = race(2);
    h.toRestartable();
    h.send(a, { t: 'race', race: LONG });
    expect(h.room.snapshot()?.run?.race).toEqual(SHORT);
    expect(h.room.snapshot()?.race).toEqual(LONG);
    for (const s of [a, b]) h.send(s, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run).toMatchObject({ runId: 2, race: LONG });
  });

  it('a push from behind gets nobody refused: faster than any car by itself for some seconds, and believed at the gate', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, 40_000, [[a, 3020], [b, 1000]]); // flat out, 75 m/s
    pass(h, 3000, [[a, 3320], [b, 1100]]); // 100 m/s after a bump: far more than two cars can give each other
    pass(h, 23_000, [[a, GATE], [b, 1800]]);
    finish(h, a);
    expect(h.player(0)?.finish).toBeGreaterThan(60_000);
  });

  it('survives a room that slept before it was saved', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    h.advance(SAVE_COALESCE_MS); h.send(a, { t: 'ping', t1: 0 }); // the two are saved
    const saves = h.writes;
    h.send(a, { t: 'race', race: STRICT });
    expect(h.writes).toBe(saves);
    h.hibernate([a, b]);
    expect(h.room.snapshot()?.race).toEqual(STRICT);
  });

  it('a room saved before there were races loads as a cruise, in the lobby, in a run and with results', () => {
    for (const when of ['lobby', 'running', 'results']) {
      const h = new Harness(); const a = h.join(), b = h.join();
      if (when !== 'lobby') start(h, [a, b]);
      if (when === 'results') for (const s of [a, b]) h.send(s, { t: 'leaveCar' });
      const old = h.stored as unknown as { race?: unknown; raced?: unknown; raceEndsAt?: unknown; run: { race?: unknown } | null };
      delete old.race; delete old.raced; delete old.raceEndsAt; if (old.run) delete old.run.race;
      h.hibernate([]);
      const room = h.room.snapshot();
      expect(room?.race).toEqual(CRUISE);
      expect(room?.run?.race).toEqual(when === 'running' ? CRUISE : undefined);
      expect(room?.raced).toEqual(when === 'results' ? CRUISE : undefined);
      expect(room).not.toHaveProperty('raceEnds');
    }
  });
});

// ------------------------------------------------------------------ the gate

describe('through the gate', () => {
  it('the back row and the front row at the same pace have the same time, and both drive on', () => {
    const { h, socks } = race(4);
    const cars = (z: number) => socks.map((s): [Sock, number] => [s, z]);
    pass(h, LAP_MS, cars(4500));
    finish(h, socks[0]);
    h.advance(((startZ(0) - startZ(3)) / V) * 1000); // the way that the back row has more
    finish(h, socks[3]);
    expect(h.player(0)).toMatchObject({ finish: LAP_MS, status: 'driving' });
    expect(h.player(3)).toMatchObject({ finish: LAP_MS, status: 'driving' });
    expect(h.player(1)).not.toHaveProperty('finish');
  });

  it('costs one save, one message to everybody and one alarm; the first one starts the last call for the others', () => {
    const { h, socks: [a, b, c] } = race(3);
    pass(h, LAP_MS, [[a, GATE], [b, 4500], [c, 3000]]);
    b.clear();
    const { writes, setAlarms } = h;
    h.send(a, { t: 'finish', runMs: LAP_MS });
    const at = h.t + RACE_LAST_CALL_MS;
    expect(h.writes).toBe(writes + 1); expect(h.setAlarms).toBe(setAlarms + 1);
    expect(b.sent).toHaveLength(1);
    expect(b.last('room')?.room).toMatchObject({ phase: 'running', raceEnds: at, players: [{ finish: LAP_MS }, {}, {}] });
    expect(h.stored).toMatchObject({ raceEndsAt: at, outcomes: [{ outcome: 'finished', distance: 5000, timeMs: LAP_MS, raceMs: LAP_MS }, null, null, null, null, null, null, null] });
    pass(h, 10_000, [[a, GATE + 500], [b, GATE], [c, 3000]]);
    finish(h, b);
    expect(h.player(1)?.finish).toBeGreaterThan(0);
    expect(ends(h)).toBe(at);
  });

  it('counts once', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a);
    pass(h, 5000, [[a, GATE + 250], [b, 3000]]);
    const before = h.room.snapshot(), writes = h.writes;
    for (let i = 0; i < 5; i++) h.send(a, { t: 'finish', runMs: 60_000 });
    expect(h.room.snapshot()).toEqual(before); expect(h.writes).toBe(writes);
    expect(a.closed).toBeNull();
  });

  it('needs the car there: the newest frame, and none is not enough', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a, LAP_MS, GATE - GATE_SLACK_M - 0.5);
    expect(h.player(0)?.finish).toBeUndefined();
    h.hibernate([a, b]); // (a wake has no frames)
    h.send(a, { t: 'finish', runMs: LAP_MS });
    expect(h.player(0)?.finish).toBeUndefined();
    finish(h, a, LAP_MS, GATE - GATE_SLACK_M + 0.5);
    expect(h.player(0)?.finish).toBe(LAP_MS);
  });

  it('a time that cannot be is held to the room\'s clock', () => {
    const { h, socks } = race(5);
    pass(h, 60_000, socks.map((s): [Sock, number] => [s, GATE]));
    pass(h, LAP_MS - 60_000, socks.map((s): [Sock, number] => [s, GATE + 100]));
    [LAP_MS - 1500.4, 0, -1e300, 1e300].forEach((at, i) => finish(h, socks[i], at));
    expect([0, 1, 2].map((i) => h.player(i)?.finish)).toEqual([LAP_MS - 1500, LAP_MS - FINISH_LATE_MS, LAP_MS - FINISH_LATE_MS]);
    expect(h.player(3)?.finish).toBe(Math.round(officialMs(LAP_MS + RUN_TIME_LEAD_MS, 3, 5)));
  });

  it(`nobody gets there faster than ${RACE_TOP_SPEED} m/s, and who claimed it is believed again in time`, () => {
    const { h, socks } = race(2);
    const all = socks.map((s): [Sock, number] => [s, GATE]);
    pass(h, 45_000, all);
    finish(h, socks[0], 1e300);
    pass(h, 5000, all);
    finish(h, socks[0]);
    expect(h.player(0)?.finish).toBeUndefined();
    pass(h, 6000, all);
    finish(h, socks[0]);
    expect(h.player(0)?.finish).toBe(56_000);
  });

  it('is said by a driver on the road, in a race, from run time 0 on; from anybody else it changes nothing', () => {
    const h = new Harness(); const [a, b, c, d] = [h.join(), h.join(), h.join(), h.join()];
    h.send(a, { t: 'race', race: SHORT });
    h.send(a, { t: 'finish', runMs: 60_000 }); // in the lobby
    h.send(c, { t: 'role', role: 'passenger', seat: { car: 0, seat: 1 } });
    h.send(d, { t: 'role', role: 'spectator' });
    for (const s of [a, b, c, d]) h.send(s, { t: 'ready', ready: true });
    h.frameFrom(a, frameAt(20));
    h.send(a, { t: 'finish', runMs: 60_000 }); // in the countdown
    expect(h.player(0)?.finish).toBeUndefined();
    const late = h.join('late');
    h.toT0();
    pass(h, 60_000, [[a, GATE], [b, GATE]]);
    h.send(b, { t: 'leaveCar' });
    const before = h.room.snapshot(), writes = h.writes;
    for (const s of [b, c, d, late]) h.send(s, { t: 'finish', runMs: 60_000 });
    expect(h.room.snapshot()).toEqual(before); expect(h.writes).toBe(writes);
    h.send(a, { t: 'pause', paused: true }); // a hidden tab at the gate: they did get there
    h.send(a, { t: 'finish', runMs: 60_000 });
    expect(h.player(0)).toMatchObject({ finish: 60_000, status: 'paused' });
  });

  it('a malformed one is answered like any other, and nothing extra is kept of a good one', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    const before = h.room.snapshot();
    for (const bad of ['{"t":"finish"}', '{"t":"finish","runMs":null}', '{"t":"finish","runMs":"100000"}', '{"t":"finish","runMs":1e999}', '{"t":"finish","runMs":[1]}']) {
      a.clear();
      h.send(a, bad);
      expect(a.messages).toEqual([expect.objectContaining({ t: 'error', code: 'BAD_MESSAGE' })]);
    }
    expect(a.closed).toBeNull();
    expect(h.room.snapshot()).toEqual(before);
    expect(parseClientMessage('{"t":"finish","runMs":5,"raceMs":1}')).toEqual({ ok: true, msg: { t: 'finish', runMs: 5 } });
    expect(parseClientMessage('{"t":"touch","id":3}')).toEqual({ ok: true, msg: { t: 'touch' } });
  });

  it('is not lost to the control limit', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    for (let i = 0; i < 25; i++) h.send(a, { t: 'ping', t1: i });
    expect(a.all('pong').length).toBeLessThan(25);
    h.send(a, { t: 'finish', runMs: LAP_MS });
    expect(h.player(0)?.finish).toBe(LAP_MS);
    expect(a.closed).toBeNull();
  });
});

// ------------------------------------------------------------------ after the gate

describe('a driver who is through the gate', () => {
  it('may still crash: an event like any other, out, the passenger freed, and the result stays', () => {
    const h = new Harness(); const [a, b, c] = [h.join(), h.join(), h.join()];
    h.send(a, { t: 'race', race: SHORT });
    h.send(c, { t: 'role', role: 'passenger', seat: { car: 0, seat: 1 } });
    start(h, [a, b, c]);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a);
    const last = ends(h);
    pass(h, 2000, [[a, GATE + 100], [b, 3000]]);
    h.send(a, { t: 'crash', runMs: runMs(h), state: crashAt(GATE + 100) });
    expect(b.all('event')).toEqual([expect.objectContaining({ kind: 'crash', car: 0, occupants: [0, 2] })]);
    expect(h.player(0)).toMatchObject({ status: 'out', finish: LAP_MS });
    expect(h.player(2)?.status).toBe('spectating');
    expect(ends(h)).toBe(last); // the other one still has their last call
    h.send(a, { t: 'crash', runMs: runMs(h), state: crashAt(GATE + 100) });
    expect(b.all('event')).toHaveLength(1);
    h.send(b, { t: 'leaveCar' });
    expect(results(h)[0]).toEqual({ id: 0, nickname: 'p0', distance: 5000, timeMs: LAP_MS, outcome: 'finished', raceMs: LAP_MS });
    expect(outcomes(h)).toEqual([[0, 'finished'], [1, 'left']]);
  });

  it.each(['leaves the car', 'loses the connection'])('%s, and has still finished', (how) => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a);
    if (how === 'leaves the car') h.send(a, { t: 'leaveCar' }); else h.drop(a);
    pass(h, DRIVER_GRACE_MS + 1000, [[b, 3000]]);
    expect(h.player(0)).toMatchObject({ status: 'out', finish: LAP_MS });
    h.send(b, { t: 'leaveCar' });
    expect(outcomes(h)).toEqual([[0, 'finished'], [1, 'left']]);
  });

  it('keeps the time over a reload, and cannot get another one with it', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a);
    h.drop(a);
    h.advance(2000);
    const again = h.join('p0');
    expect(again.last('welcome')).toMatchObject({ you: 0, room: { raceEnds: ends(h), players: [{ finish: LAP_MS }, {}] } });
    finish(h, again, 60_000, GATE + 100);
    expect(h.player(0)).toMatchObject({ finish: LAP_MS, status: 'driving' });
  });

  it('whose seat is freed as the race ends is in the results', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a);
    h.drop(a);
    pass(h, SEAT_HOLD_MS, [[b, 3000]]);
    expect(h.player(0)).toBeUndefined();
    expect(results(h).map((r) => [r.nickname, r.outcome])).toEqual([['p0', 'finished'], ['p1', 'late']]);
  });
});

it('a newcomer has nothing of whoever had the slot before', () => {
  const { h, socks: [a, b] } = race(2);
  pass(h, 20_000, [[a, 1000], [b, 1000]]);
  h.send(b, { t: 'crash', runMs: runMs(h), state: crashAt(1000) });
  h.drop(b);
  pass(h, LAP_MS - 20_000, [[a, 4500]]);
  const n = h.join('new');
  expect(n.last('welcome')?.you).toBe(1);
  finish(h, a);
  h.send(n, { t: 'finish', runMs: LAP_MS });
  expect(h.player(1)).not.toHaveProperty('finish');
  pass(h, RACE_ROLL_OUT_MS, [[a, GATE + 100]]);
  expect(outcomes(h)).toEqual([[0, 'finished']]);
});

// ------------------------------------------------------------------ the end of the race

describe('the end of the race', () => {
  it('comes a little after the last car on the road is in, and later news does not move it', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 4500]]);
    finish(h, a);
    pass(h, 10_000, [[a, GATE + 500], [b, GATE]]);
    finish(h, b);
    const end = h.t + RACE_ROLL_OUT_MS;
    expect(ends(h)).toBe(end);
    pass(h, RACE_ROLL_OUT_MS - 1000, [[a, GATE + 600], [b, GATE + 100]]);
    h.send(a, { t: 'leaveCar' });
    expect(ends(h)).toBe(end);
    expect(phase(h)).toBe('running');
    h.idle(end);
    expect(phase(h)).toBe('lobby');
    expect(outcomes(h)).toEqual([[0, 'finished'], [1, 'finished']]);
    expect(h.room.snapshot()).not.toHaveProperty('raceEnds');
  });

  it('comes as soon for somebody who drives alone, and when whoever was not in yet goes out', () => {
    const one = race(1);
    pass(one.h, LAP_MS, [[one.socks[0], GATE]]);
    finish(one.h, one.socks[0]);
    expect(ends(one.h)).toBe(one.h.t + RACE_ROLL_OUT_MS);
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a);
    pass(h, 5000, [[a, GATE + 250], [b, 3200]]);
    h.send(b, { t: 'crash', runMs: runMs(h), state: crashAt(3200) });
    expect(ends(h)).toBe(h.t + RACE_ROLL_OUT_MS);
  });

  it('is never later than the last call', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a);
    const end = ends(h);
    pass(h, RACE_LAST_CALL_MS - 2000, [[a, GATE + 500], [b, GATE]]);
    finish(h, b);
    expect(ends(h)).toBe(end);
  });

  it('comes at once when nobody is on the road any more', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, GATE]]);
    finish(h, a);
    h.send(a, { t: 'leaveCar' });
    finish(h, b);
    h.send(b, { t: 'leaveCar' });
    expect(phase(h)).toBe('lobby');
    expect(outcomes(h)).toEqual([[0, 'finished'], [1, 'finished']]);
  });

  it('comes with nobody talking: the alarm ends it, in one save and one message', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a);
    const end = h.t + RACE_LAST_CALL_MS;
    pass(h, RACE_LAST_CALL_MS - 10_000, [[a, GATE + 500], [b, 4000]]);
    b.clear();
    const writes = h.writes;
    h.idle(end - 1);
    expect(phase(h)).toBe('running');
    h.idle(end);
    expect(phase(h)).toBe('lobby');
    expect(h.writes).toBe(writes + 1);
    expect(b.sent).toHaveLength(1);
    const list = b.last('room')?.room.results ?? [];
    expect(list.map((r) => [r.id, r.outcome, r.timeMs])).toEqual([[0, 'finished', LAP_MS], [1, 'late', LAP_MS + RACE_LAST_CALL_MS]]);
    expect(list[1].distance).toBeCloseTo(3980, 6);
  });

  it('noticed late, whoever was gone before it is lost, not late', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a);
    h.idle(h.t + RACE_LAST_CALL_MS); // not a word from anybody since the finish
    expect(results(h).map((r) => [r.id, r.outcome, r.timeMs])).toEqual([[0, 'finished', LAP_MS], [1, 'lost', LAP_MS + DRIVER_GRACE_MS]]);
  });

  it('survives a wake before it', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a);
    const end = h.t + RACE_LAST_CALL_MS;
    pass(h, RACE_LAST_CALL_MS - 10_000, [[a, GATE + 500], [b, 3000]]);
    h.hibernate([a, b]);
    expect(ends(h)).toBe(end);
    expect(h.player(0)?.finish).toBe(LAP_MS);
    h.idle(end);
    expect(phase(h)).toBe('lobby');
    expect(outcomes(h)).toEqual([[0, 'finished'], [1, 'late']]);
    expect(results(h)[1].distance).toBeCloseTo(2980, 6); // kept with the finish: the frames are gone
  });

  it.each([true, false])('survives a wake long after it (connections still open: %s)', (open) => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a);
    pass(h, RACE_LAST_CALL_MS - 10_000, [[a, GATE + 500], [b, 3000]]);
    h.hibernate(open ? [a, b] : []);
    h.advance(5 * 60_000);
    if (open) h.send(a, { t: 'ping', t1: 0 }); else h.join('p0');
    expect(phase(h)).toBe('lobby');
    expect(results(h).map((r) => [r.id, r.outcome, r.timeMs])).toEqual([[0, 'finished', LAP_MS], [1, 'late', LAP_MS + RACE_LAST_CALL_MS]]);
    expect(results(h)[1].distance).toBeCloseTo(2980, 6);
    expect(h.stored).toMatchObject({ phase: 'lobby', raceEndsAt: null, raced: SHORT });
  });

  it('is forgotten with the run: a restart has no times and no end of the old race', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a);
    for (const s of [a, b]) h.send(s, { t: 'restart', press: true });
    const room = h.room.snapshot();
    expect(room?.run?.runId).toBe(2);
    expect(room).not.toHaveProperty('raceEnds'); expect(room).not.toHaveProperty('raced');
    expect(room?.players.some((p) => p.finish !== undefined)).toBe(false);
    pass(h, RACE_LAST_CALL_MS + 5000, [[a, 1000], [b, 1000]]);
    expect(phase(h)).toBe('running');
  });
});

// ------------------------------------------------------------------ strict

describe('a strict race', () => {
  it('a touch puts the driver out, with the way they came', () => {
    const { h, socks: [a, b, c] } = race(3, STRICT);
    pass(h, 40_000, [[a, 1000], [b, 1020], [c, 1000]]);
    c.clear();
    h.send(b, { t: 'touch' });
    expect(h.player(1)?.status).toBe('out');
    expect(c.sent).toHaveLength(1);
    expect(h.stored?.outcomes[1]).toMatchObject({ outcome: 'touched', timeMs: 40_000 });
    for (const s of [a, c]) h.send(s, { t: 'leaveCar' });
    expect(outcomes(h)).toEqual([[1, 'touched'], [0, 'left'], [2, 'left']]);
    expect(results(h)[0].distance).toBeCloseTo(1000, 6);
  });

  it('a touch changes nothing before run time 0, behind the gate, from a passenger, or where touching is allowed', () => {
    const h = new Harness(); const [a, b, c] = [h.join(), h.join(), h.join()];
    h.send(a, { t: 'race', race: STRICT });
    h.send(a, { t: 'touch' }); // in the lobby
    h.send(c, { t: 'role', role: 'passenger', seat: { car: 1, seat: 1 } });
    for (const s of [a, b, c]) h.send(s, { t: 'ready', ready: true });
    h.send(a, { t: 'touch' }); // in the countdown
    h.toT0();
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a);
    const before = h.room.snapshot();
    for (const s of [a, c]) h.send(s, { t: 'touch' });
    expect(h.room.snapshot()).toEqual(before);
    for (const kind of [SHORT, CRUISE]) {
      const other = race(1, { ...kind });
      pass(other.h, 5000, [[other.socks[0], 100]]);
      other.h.send(other.socks[0], { t: 'touch' });
      expect(other.h.player(0)?.status).toBe('driving');
      expect(other.socks[0].all('error')).toHaveLength(0);
    }
  });

  it('a touch has the limits of leaving the car', () => {
    const { h, socks: [a, b] } = race(2, STRICT);
    pass(h, 5000, [[a, 100], [b, 100]]);
    for (let i = 0; i < 4; i++) h.send(b, { t: 'hazards', on: i % 2 === 0 });
    h.send(b, { t: 'touch' });
    expect(h.player(1)?.status).toBe('driving');
    h.advance(1000);
    h.send(b, { t: 'touch' });
    expect(h.player(1)?.status).toBe('out');
  });
});

// ------------------------------------------------------------------ results

describe('the results of a race', () => {
  it('the times first, then who came furthest on their own way, however that ended', () => {
    const { h, socks: [a, b, c, d, e, f] } = race(6);
    pass(h, 90_000, [[a, 4000], [b, 1000], [c, 4000], [d, 4500], [e, 4000], [f, 995]]);
    h.send(c, { t: 'crash', runMs: runMs(h), state: crashAt(4000) });
    h.send(d, { t: 'leaveCar' });
    pass(h, 10_000, [[a, GATE], [b, 1000], [e, GATE], [f, 995]]);
    finish(h, a);
    h.advance(100);
    finish(h, e); // through the gate later, but from the back row
    pass(h, RACE_LAST_CALL_MS, [[a, GATE + 100], [b, 1000], [e, GATE + 100], [f, 995]]);
    expect(phase(h)).toBe('lobby');
    // (f was 5 m behind b, but had started 12 m further back)
    expect(outcomes(h)).toEqual([[4, 'finished'], [0, 'finished'], [3, 'left'], [2, 'crashed'], [5, 'late'], [1, 'late']]);
    expect(results(h).map((r) => r.raceMs)).toEqual([Math.round(officialMs(LAP_MS + 100, 4, 5)), LAP_MS, undefined, undefined, undefined, undefined]);
    expect(results(h).slice(0, 2).map((r) => r.distance)).toEqual([5000, 5000]);
    expect(results(h)[3].distance).toBeCloseTo(3980, 6);
    expect(results(h)[4].distance).toBeCloseTo(((995 - startZ(5)) / (GATE - startZ(5))) * 5000, 6);
    expect(results(h)[5].distance).toBeCloseTo(980, 6);
  });

  it('say what was driven, over a wake too, until the next run starts', () => {
    const { h, socks: [a, b] } = race(2);
    expect(h.room.snapshot()).not.toHaveProperty('raced');
    pass(h, LAP_MS, [[a, GATE], [b, 3000]]);
    finish(h, a);
    for (const s of [a, b]) h.send(s, { t: 'leaveCar' });
    h.send(a, { t: 'race', race: LONG }); // the next one is another
    const list = results(h);
    expect(list).toHaveLength(2);
    expect(h.room.snapshot()).toMatchObject({ raced: SHORT, race: LONG });
    h.hibernate([a, b]);
    expect(h.room.snapshot()).toMatchObject({ raced: SHORT, race: LONG, results: list });
    h.advance(RUN_GAP_MS);
    start(h, [a, b]);
    expect(h.room.snapshot()).not.toHaveProperty('raced');
    expect(h.stored?.raced).toBeNull();
  });

  it('nobody who did not finish has all of the way, wherever their car was', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS, [[a, GATE + 900], [b, GATE - 1]]);
    for (const s of [a, b]) h.send(s, { t: 'leaveCar' });
    for (const r of results(h)) expect(r.distance).toBeLessThan(5000);
    expect(outcomes(h)).toEqual([[0, 'left'], [1, 'left']]);
  });
});

it('a cruise is as it was: no gate, no end, the distance alone', () => {
  const { h, socks: [a, b, c] } = race(3, { ...CRUISE });
  pass(h, LAP_MS, [[a, GATE], [b, GATE + 1000], [c, 3000]]);
  const before = h.room.snapshot(), writes = h.writes;
  h.send(a, { t: 'finish', runMs: LAP_MS });
  expect(h.room.snapshot()).toEqual(before); expect(h.writes).toBe(writes);
  expect(before).not.toHaveProperty('raceEnds');
  pass(h, 2 * RACE_LAST_CALL_MS, [[a, GATE], [b, GATE + 1000], [c, 3000]]);
  expect(phase(h)).toBe('running');
  for (const s of [a, b, c]) h.send(s, { t: 'leaveCar' });
  const timeMs = LAP_MS + 2 * RACE_LAST_CALL_MS;
  expect(h.room.snapshot()).toMatchObject({ raced: CRUISE });
  expect(results(h)).toEqual([
    { id: 1, nickname: 'p1', distance: 6000, timeMs, outcome: 'left' },
    { id: 0, nickname: 'p0', distance: 5000, timeMs, outcome: 'left' },
    { id: 2, nickname: 'p2', distance: 2980, timeMs, outcome: 'left' },
  ]);
});

// ------------------------------------------------------------------ what the review found

describe('a race that could go wrong', () => {
  it('a moment without a connection does not let the others start a new run over it', () => {
    const { h, socks: [a, b, c] } = race(3);
    pass(h, LAP_MS, [[a, GATE], [b, GATE], [c, 4000]]);
    finish(h, a); finish(h, b);
    h.drop(c);
    for (const s of [a, b]) h.send(s, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(1);
    pass(h, DRIVER_GRACE_MS + 6000, [[a, GATE], [b, GATE]]); // c does not come back: now it may
    expect(h.room.snapshot()?.run?.runId === 2 || phase(h) === 'lobby').toBe(true);
  });

  it('ends when nobody moves any more, with notice, and not when somebody drives on', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, 30_000, [[a, 1000], [b, 900]]);
    h.send(b, { t: 'leaveCar' });
    pass(h, RACE_STILL_MS + 2000, [[a, 1000]]);
    expect(ends(h)).toBeGreaterThan(h.t);
    pass(h, 5000, [[a, 1100]]);
    expect(ends(h)).toBeUndefined();
    pass(h, RACE_STILL_MS + 2000, [[a, 1100]]);
    pass(h, RACE_STILL_CALL_MS + 1000, [[a, 1100]]);
    expect(phase(h)).toBe('lobby'); expect(outcomes(h)).toEqual([[0, 'late'], [1, 'left']]);
  });

  it('does not believe a car that stood still and is suddenly at the gate', () => {
    const { h, socks: [a, b] } = race(2, LONG);
    pass(h, 201_000, [[a, 20], [b, 12_000]]);
    finish(h, a, runMs(h), gateZ(20));
    expect(h.player(0)?.finish).toBeUndefined();
    pass(h, 5000, [[a, gateZ(20)], [b, 12_300]]); // nor a little later
    h.send(a, { t: 'finish', runMs: runMs(h) });
    expect(h.player(0)?.finish).toBeUndefined();
  });

  it('believes one that was away for as long as a driver may be', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, 90_000, [[a, GATE - 1100], [b, 3000]]);
    pass(h, DRIVER_GRACE_MS - 1000, [[b, 3100]]);
    finish(h, a);
    expect(h.player(0)?.finish).toBeGreaterThan(90_000);
  });

  it('takes no time from before the car was last seen ahead of the gate', () => {
    const { h, socks: [a, b] } = race(2);
    pass(h, LAP_MS - 1000, [[a, GATE - 50], [b, 3000]]);
    h.advance(1000); finish(h, a, 0);
    expect(h.player(0)?.finish).toBeGreaterThan(LAP_MS - 1200);
  });

  it('strict: who hit a traffic car on the way does not finish, whatever the page says', () => {
    const { h, socks: [a, b] } = race(2, STRICT);
    pass(h, 50_000, [[a, 2500], [b, 2400]]);
    const { dx, dy, dz, ...state } = crashAt(2505); void dx; void dy; void dz;
    h.send(a, { t: 'claim', id: 77, runMs: runMs(h), state });
    pass(h, 50_000, [[a, GATE], [b, GATE]]);
    finish(h, a); finish(h, b);
    expect(h.player(0)?.status).toBe('out'); expect(h.player(0)?.finish).toBeUndefined(); expect(h.player(1)?.finish).toBeGreaterThan(0);
  });
});
