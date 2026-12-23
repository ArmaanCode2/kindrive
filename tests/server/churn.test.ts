// Run churn and the room's write budget (review round C1), and head-frame floods (M11).
// Workers Free bills every storage save and every setAlarm as a row write, 100,000 a day per account:
// one socket must not be able to turn the room's run transitions into a write pump.
import { CRUISE, NO_CARS, RANDOM_SKY } from '../protocol6';
import { describe, expect, it } from 'vitest';
import { RUN_GAP_MS, SAVE_COALESCE_MS } from '../../server/room';
import {
  CAR_STATE_HZ, DRIVER_GRACE_MS, HEAD_STATE_BYTES, HEAD_STATE_HZ, MAX_HEAD_STATES_PER_SECOND, PROTOCOL_VERSION, SEAT_HOLD_MS,
  START_DELAY_MS,
} from '../../src/net/protocol';
import { Harness, Sock, expectClosed, headFrame } from './harness';

function phase(h: Harness): string | undefined {
  return h.room.snapshot()?.phase;
}

function runId(h: Harness): number {
  return h.room.snapshot()?.run?.runId ?? 0;
}

/** When the current run started (its t0 minus the countdown). */
function startedAt(h: Harness): number {
  return (h.room.snapshot()?.run?.t0 ?? 0) - START_DELAY_MS;
}

/** Billed writes so far: saves plus setAlarm calls. */
function billed(h: Harness): number {
  return h.writes + h.setAlarms;
}

/**
 * The C1 loop: ready -> the run starts -> leaveCar once allowed (`leaveAfter` ms after run time 0)
 * -> back in the lobby -> ready again, for `ms`. `active`: the script also pings every second (lazy
 * checks run without alarms); otherwise only alarms move the room.
 */
function readyLeaveLoop(h: Harness, s: Sock, ms: number, active: boolean, leaveAfter = 0): number {
  const end = h.t + ms;
  let runs = 0;
  let nextPing = h.t;
  h.send(s, { t: 'ready', ready: true });
  while (h.t < end) {
    const run = h.room.snapshot()?.run;
    if (phase(h) === 'running' && run && h.t >= run.t0 + leaveAfter) {
      h.send(s, { t: 'leaveCar' });
      h.send(s, { t: 'ready', ready: true });
      runs++;
    }
    if (active) {
      h.advance(100);
      if (h.t >= nextPing) {
        nextPing = h.t + 1000;
        h.send(s, { t: 'ping', t1: 0 });
      }
    } else {
      h.idle(h.t + 100);
    }
  }
  return runs;
}

// ------------------------------------------------------------------ C1: leaveCar in the countdown

describe('C1: leaving the car during the countdown', () => {
  it('is a free no-op before run time 0, and works from run time 0', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    const w0 = h.writes;
    h.send(a, { t: 'leaveCar' });
    expect(h.player(0)?.status).toBe('driving');
    expect(a.sent).toHaveLength(0);
    expect(b.sent).toHaveLength(0);
    expect(h.writes).toBe(w0);
    h.toT0();
    h.send(a, { t: 'leaveCar' });
    expect(h.player(0)?.status).toBe('out');
  });
});

// ------------------------------------------------------------------ C1: run gap

describe(`C1: at most one run start per ${RUN_GAP_MS / 1000} s (a fixed gap, no backoff)`, () => {
  it(`a start due within ${RUN_GAP_MS / 1000} s of the last waits for the gap; the alarm starts it with nobody talking`, () => {
    const h = new Harness();
    const a = h.join('a');
    h.send(a, { t: 'ready', ready: true });
    const s1 = h.t;
    expect(runId(h)).toBe(1);
    h.toT0();
    h.send(a, { t: 'leaveCar' });
    expect(phase(h)).toBe('lobby');
    h.send(a, { t: 'ready', ready: true });
    expect(phase(h)).toBe('lobby'); // too soon: waits
    expect(h.player(0)?.ready).toBe(true);
    h.idle(s1 + RUN_GAP_MS - 1);
    expect(phase(h)).toBe('lobby');
    h.idle(s1 + RUN_GAP_MS);
    expect(runId(h)).toBe(2);
    expect(a.last('room')?.room.phase).toBe('running');
    // Waiting does not lengthen the next gap.
    const s2 = h.t;
    h.toT0();
    h.send(a, { t: 'leaveCar' });
    h.send(a, { t: 'ready', ready: true });
    h.idle(s2 + RUN_GAP_MS - 1);
    expect(phase(h)).toBe('lobby');
    h.idle(s2 + RUN_GAP_MS);
    expect(runId(h)).toBe(3);
  });

  it('the gap stays the same however many short runs come in a row (no backoff)', () => {
    const h = new Harness();
    const a = h.join('a');
    h.send(a, { t: 'ready', ready: true });
    const gaps: number[] = [];
    for (let i = 0; i < 8; i++) {
      const last = startedAt(h);
      h.toT0();
      h.send(a, { t: 'leaveCar' });
      h.send(a, { t: 'ready', ready: true });
      const before = runId(h);
      while (runId(h) === before) h.idle(h.t + 500);
      gaps.push(startedAt(h) - last);
    }
    expect(gaps).toEqual(new Array<number>(8).fill(RUN_GAP_MS));
  });

  it('crashing early and everyone restarting (normal Phase 4 play) waits at most the gap', () => {
    const h = new Harness();
    const socks = h.startRun(4);
    for (let run = 0; run < 5; run++) {
      const s = startedAt(h);
      h.toT0();
      h.drive(4000, socks); // a crash 4 s in
      for (const x of socks) h.send(x, { t: 'restart', press: true });
      while (runId(h) === run + 1) h.drive(1000 / CAR_STATE_HZ, socks);
      expect(runId(h)).toBe(run + 2);
      expect(startedAt(h) - s).toBe(RUN_GAP_MS); // waits only for the gap, never longer
    }
  });

  it('a waiting start re-checks everything: someone un-readying cancels it', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    h.send(a, { t: 'leaveCar' });
    h.send(b, { t: 'leaveCar' });
    expect(phase(h)).toBe('lobby');
    h.send(a, { t: 'ready', ready: true });
    h.send(b, { t: 'ready', ready: true });
    h.send(b, { t: 'ready', ready: false });
    h.idle(h.t + 6 * RUN_GAP_MS);
    expect(phase(h)).toBe('lobby');
    h.send(b, { t: 'ready', ready: true });
    expect(phase(h)).toBe('running'); // the gap has long passed: at once
  });

  it('restarts wait for the gap too', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    const s1 = startedAt(h);
    h.toT0();
    h.send(a, { t: 'restart', press: true });
    h.send(b, { t: 'restart', press: true });
    expect(runId(h)).toBe(1);
    h.drive(s1 + RUN_GAP_MS - 50 - h.t, [a, b]);
    expect(runId(h)).toBe(1);
    h.drive(100, [a, b]);
    expect(runId(h)).toBe(2);
  });

  it('a waiting start survives a wake: the alarm still starts it', () => {
    const h = new Harness();
    const a = h.join('a');
    h.send(a, { t: 'ready', ready: true });
    const s1 = h.t;
    h.toT0();
    h.send(a, { t: 'leaveCar' });
    h.send(a, { t: 'ready', ready: true });
    h.hibernate([a]);
    h.idle(s1 + RUN_GAP_MS);
    expect(runId(h)).toBe(2);
  });

  it('normal play is unchanged: after a run of a minute, a restart or readying starts the next run at once', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    h.drive(60_000, [a, b]);
    for (const s of [a, b]) h.send(s, { t: 'restart', press: true });
    expect(runId(h)).toBe(2);
    h.toT0();
    h.drive(60_000, [a, b]);
    h.send(a, { t: 'leaveCar' });
    h.send(b, { t: 'leaveCar' });
    expect(phase(h)).toBe('lobby');
    h.send(a, { t: 'ready', ready: true });
    h.send(b, { t: 'ready', ready: true });
    expect(runId(h)).toBe(3);
  });
});

// ------------------------------------------------------------------ C1: coalesced run end

describe('C1: the return to the lobby survives a wake', () => {
  it('a run end with results is saved at once (P4); a run end not yet saved is rebuilt from the socket attachments', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    const w0 = h.writes;
    h.send(a, { t: 'leaveCar' });
    h.send(b, { t: 'leaveCar' });
    expect(phase(h)).toBe('lobby');
    expect(h.writes).toBe(w0 + 2); // a driver going out, then the run end with its results
    expect(h.stored?.phase).toBe('lobby');
    // Storage one save behind (a run end without results is coalesced): the attachments' ended-run
    // id still returns the woken room to the lobby.
    if (h.stored) {
      h.stored.phase = 'running';
      h.stored.run = { runId: 1, seed: 1, t0: h.t, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE };
      h.stored.results = null;
    }
    h.hibernate([a, b]);
    h.send(a, { t: 'ping', t1: 0 });
    expect(phase(h)).toBe('lobby');
    expect(h.room.snapshot()?.players.map((p) => p.status)).toEqual(['lobby', 'lobby']);
    expect(a.last('room')?.room.phase).toBe('lobby');
  });

  it('an older ended run in an attachment does not end a newer run', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    h.send(a, { t: 'leaveCar' });
    h.send(b, { t: 'leaveCar' });
    h.advance(RUN_GAP_MS);
    h.send(a, { t: 'ready', ready: true });
    h.send(b, { t: 'ready', ready: true });
    expect(runId(h)).toBe(2);
    h.hibernate([a, b]);
    h.send(a, { t: 'ping', t1: 0 });
    expect(phase(h)).toBe('running');
    expect(runId(h)).toBe(2);
  });

  it('an away flag cleared after the last save survives a wake', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.send(b, { t: 'pause', paused: true });
    h.drive(DRIVER_GRACE_MS + 60_000, [a]);
    expect(h.player(1)?.away).toBe(true);
    h.advance(SAVE_COALESCE_MS);
    h.send(a, { t: 'ping', t1: 0 }); // flush
    h.send(b, { t: 'pause', paused: false }); // activity: no longer away (coalesced)
    expect(h.player(1)?.away).toBe(false);
    h.hibernate([a, b]);
    expect(h.player(1)?.away).toBe(false);
  });
});

// ------------------------------------------------------------------ C1: measured loops

/**
 * With a fixed RUN_GAP_MS a run loop costs about a start save and an alarm per gap, plus (P4) the run
 * end's save, made at once so the results survive a wake: 18 a minute (accepted: account-level
 * protection is P8's per-address limit on room creation). A restart loop ends no run: still 12.
 */
const LOOP_MAX = 19;
const LOOP_STEADY = 18;
const RESTART_LOOP_MAX = 13;

describe('C1: write budget of run churn (saves + alarms)', () => {
  it(`the ready/leaveCar loop from one silent socket: a start save, a run-end save and an alarm per gap: at most ${LOOP_MAX} writes a minute`, () => {
    const h = new Harness();
    const a = h.join('a');
    const b0 = billed(h);
    const runs = readyLeaveLoop(h, a, 60_000, false);
    expect(runs).toBeGreaterThanOrEqual(2);
    expect(billed(h) - b0).toBeLessThanOrEqual(LOOP_MAX);
    const b1 = billed(h);
    readyLeaveLoop(h, a, 5 * 60_000, false);
    expect((billed(h) - b1) / 5).toBeLessThanOrEqual(LOOP_STEADY);
    expect(a.closed).toBeNull();
  });

  it(`the same loop pinging every second (lazy checks): at most ${LOOP_MAX} writes a minute`, () => {
    const h = new Harness();
    const a = h.join('a');
    const b0 = billed(h);
    readyLeaveLoop(h, a, 60_000, true);
    expect(billed(h) - b0).toBeLessThanOrEqual(LOOP_MAX);
    const b1 = billed(h);
    readyLeaveLoop(h, a, 5 * 60_000, true);
    expect((billed(h) - b1) / 5).toBeLessThanOrEqual(LOOP_STEADY);
  });

  it(`leaving just late enough that the next start need not wait: at most ${LOOP_MAX} writes a minute`, () => {
    const h = new Harness();
    const a = h.join('a');
    const b0 = billed(h);
    const runs = readyLeaveLoop(h, a, 60_000, true, RUN_GAP_MS - START_DELAY_MS);
    expect(runs).toBeGreaterThanOrEqual(5);
    expect(runs).toBeLessThanOrEqual(6);
    expect(billed(h) - b0).toBeLessThanOrEqual(LOOP_MAX);
    const b1 = billed(h);
    readyLeaveLoop(h, a, 5 * 60_000, true, RUN_GAP_MS - START_DELAY_MS);
    expect((billed(h) - b1) / 5).toBeLessThanOrEqual(LOOP_STEADY);
  });

  it(`the same loop with a second socket (a spectator readying every time): at most ${LOOP_MAX} writes a minute`, () => {
    const h = new Harness();
    const a = h.join('a');
    const second = h.join('second');
    h.send(second, { t: 'role', role: 'spectator' });
    const b0 = billed(h);
    const end = h.t + 60_000;
    let runs = 0;
    while (h.t < end) {
      const snap = h.room.snapshot();
      if (snap?.phase === 'lobby') {
        h.send(a, { t: 'ready', ready: true });
        h.send(second, { t: 'ready', ready: true });
      } else if (snap?.run && h.t >= snap.run.t0 && h.player(0)?.status === 'driving') {
        h.send(a, { t: 'leaveCar' });
        runs++;
      }
      h.idle(h.t + 100);
    }
    expect(runs).toBeGreaterThanOrEqual(5);
    expect(billed(h) - b0).toBeLessThanOrEqual(LOOP_MAX);
    expect(second.closed).toBeNull();
  });

  it(`a restart loop (restart pressed at run time 0 every run): at most ${RESTART_LOOP_MAX} writes a minute`, () => {
    const h = new Harness();
    const a = h.join('a');
    h.send(a, { t: 'ready', ready: true });
    const b0 = billed(h);
    const end = h.t + 60_000;
    while (h.t < end) {
      const run = h.room.snapshot()?.run;
      if (run && h.t >= run.t0 && !h.player(0)?.restart) h.send(a, { t: 'restart', press: true });
      h.idle(h.t + 100);
    }
    expect(runId(h)).toBeGreaterThanOrEqual(3);
    expect(billed(h) - b0).toBeLessThanOrEqual(RESTART_LOOP_MAX); // unchanged by P4: no run ends
  });

  it('8 players toggling roles at the 2/s limit for a minute: at most 8 writes', () => {
    const h = new Harness();
    const socks: Sock[] = [];
    for (let i = 0; i < 8; i++) socks.push(h.join());
    const b0 = billed(h);
    for (let i = 0; i < 120; i++) {
      for (const s of socks) h.send(s, { t: 'role', role: i % 2 === 0 ? 'spectator' : 'driver' });
      h.advance(500);
    }
    for (const s of socks) expect(s.closed).toBeNull();
    expect(billed(h) - b0).toBeLessThanOrEqual(8);
  });

  it('a normal 4-player evening (runs of a few minutes, everyone out, ready, next run) never waits', () => {
    const h = new Harness();
    const socks = h.startRun(4);
    const b0 = billed(h);
    for (let run = 0; run < 3; run++) {
      h.toT0();
      h.drive(3 * 60_000, socks);
      for (const s of socks) h.send(s, { t: 'leaveCar' });
      expect(phase(h)).toBe('lobby');
      h.advance(5000);
      for (const s of socks) h.send(s, { t: 'ready', ready: true });
      expect(phase(h)).toBe('running'); // never waits
    }
    // Per run: every leaveCar (a save each, the last one with the run end and its results), the next start
    // (1 save), and the out players' away clock (1 alarm, P2); nothing per frame. P2 cost about 6, P3 9, P4 12;
    // since a driver going out is saved at once (a restarted room must not give the car back) 18.
    expect(billed(h) - b0).toBeLessThanOrEqual(3 * 6);
  });
});

// ------------------------------------------------------------------ C1: connection churn

describe('C1: write budget of connection churn (saves + alarms)', () => {
  function hello(h: Harness, s: Sock, clientId: string): void {
    h.send(s, { t: 'hello', v: PROTOCOL_VERSION, nickname: 'x', clientId, build: 'b1', sky: RANDOM_SKY });
  }

  it('one clientId connecting, saying hello and closing at 10/s for a minute: at most 8 writes', () => {
    const h = new Harness();
    const keeper = h.join('keeper');
    const b0 = billed(h);
    for (let i = 0; i < 600; i++) {
      const s = h.connect(`x${i}`);
      hello(h, s, 'cid-loop');
      expect(s.last('welcome')?.you).toBe(1);
      h.drop(s);
      h.advance(100);
    }
    expect(billed(h) - b0).toBeLessThanOrEqual(8);
    expect(keeper.closed).toBeNull();
  });

  it('one clientId replacing its own socket (no close) at 10/s for a minute: at most 8 writes', () => {
    const h = new Harness();
    h.join('keeper');
    const b0 = billed(h);
    for (let i = 0; i < 600; i++) {
      const s = h.connect(`x${i}`);
      hello(h, s, 'cid-loop');
      h.advance(100);
    }
    expect(billed(h) - b0).toBeLessThanOrEqual(8);
  });

  it('new clientIds joining and leaving as fast as the room has slots, for 3 minutes: at most 8 writes a minute', () => {
    const h = new Harness();
    h.join('keeper');
    const b0 = billed(h);
    let n = 0;
    const end = h.t + 3 * 60_000;
    while (h.t < end) {
      const s = h.connect(`n${n}`);
      hello(h, s, `cid-new-${n++}`);
      if (!s.closed) h.drop(s);
      h.advance(100);
    }
    expect((billed(h) - b0) / 3).toBeLessThanOrEqual(8);
  });

  it('a normal join and a normal drop still save at once', () => {
    const h = new Harness();
    const a = h.join('a');
    h.advance(60_000);
    const w0 = h.writes;
    const b = h.join('b');
    expect(h.writes).toBe(w0 + 1);
    expect(h.stored?.players[1]?.connected).toBe(true);
    h.advance(60_000);
    h.drop(b);
    expect(h.writes).toBe(w0 + 2);
    expect(h.stored?.players[1]?.connected).toBe(false);
    expect(a.closed).toBeNull();
  });

  it('a reconnect whose save was coalesced survives a wake without a forced reconnect', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    h.advance(60_000);
    h.drop(b); // saved at once
    const b2 = h.join('b'); // coalesced
    expect(h.stored?.players[1]?.connected).toBe(false);
    h.hibernate([a, b2]);
    h.send(b2, { t: 'ping', t1: 0 });
    expect(b2.closed).toBeNull();
    expect(h.player(1)?.connected).toBe(true);
    h.send(b2, { t: 'ready', ready: true });
    expect(h.player(1)?.ready).toBe(true);
  });

  it('a disconnect whose save was coalesced: after a wake the seat hold ends at most SEAT_HOLD_MS late', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    h.join('c');
    h.advance(60_000);
    h.drop(b); // saved at once
    const c2 = h.connect('c2');
    hello(h, c2, 'cid-c');
    h.drop(c2); // coalesced
    const gone = h.t;
    expect(h.stored?.players[2]?.connected).toBe(true);
    h.hibernate([a]);
    h.idle(gone + 2 * SEAT_HOLD_MS);
    h.send(a, { t: 'ping', t1: 0 });
    expect(h.player(2)).toBeUndefined();
    expect(h.player(1)).toBeUndefined();
  });
});

// ------------------------------------------------------------------ M11: head-frame floods

describe('M11: head-frame floods', () => {
  function flood(h: Harness, s: Sock, perSecond: number, seconds: number, make = (): ArrayBuffer => headFrame()): void {
    const step = 1000 / perSecond;
    for (let i = 0; i < perSecond * seconds && !s.closed; i++) {
      h.advance(step);
      h.room.message(s, make());
    }
  }

  it(`closes with RATE_LIMITED when a socket sends over 3x ${MAX_HEAD_STATES_PER_SECOND}/s for 3 s`, () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    flood(h, a, 4 * MAX_HEAD_STATES_PER_SECOND, 5);
    expectClosed(a, 'RATE_LIMITED');
    expect(h.player(0)?.connected).toBe(false);
    expect(b.closed).toBeNull();
  });

  it('never closes for about 2.5x the rate, sustained for a minute', () => {
    const h = new Harness();
    const [a] = h.startRun(2);
    h.toT0();
    flood(h, a, Math.floor(2.5 * MAX_HEAD_STATES_PER_SECOND), 60);
    expect(a.closed).toBeNull();
  });

  it.each([600, 5000])('never closes for %i head frames at once (a stall backlog), then 10 Hz', (n) => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.toT0();
    for (let i = 0; i < n; i++) h.room.message(a, headFrame());
    expect(a.closed).toBeNull();
    for (let i = 0; i < 60 * HEAD_STATE_HZ; i++) {
      h.drive(1000 / HEAD_STATE_HZ, [a, b]);
      h.room.message(a, headFrame());
    }
    expect(a.closed).toBeNull();
    expect(b.binaries.filter((f) => f.length === HEAD_STATE_BYTES).length).toBeGreaterThanOrEqual(60 * HEAD_STATE_HZ);
  });

  it('junk 4-byte frames count against the limit and close a flood too', () => {
    const h = new Harness();
    const [a] = h.startRun(2);
    h.toT0();
    flood(h, a, 4 * MAX_HEAD_STATES_PER_SECOND, 5, () => headFrame(0, HEAD_STATE_BYTES, 0));
    expectClosed(a, 'RATE_LIMITED');
  });

  it('a flood from a spectator (frames that are dropped anyway) is closed too', () => {
    const h = new Harness();
    h.startRun(1);
    const s = h.join('s');
    h.send(s, { t: 'role', role: 'spectator' });
    flood(h, s, 4 * MAX_HEAD_STATES_PER_SECOND, 5);
    expectClosed(s, 'RATE_LIMITED');
  });
});
