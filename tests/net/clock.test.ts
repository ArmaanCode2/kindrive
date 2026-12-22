import { describe, expect, it } from 'vitest';
import { createSessionClock } from '../../src/net/clock';

/** A hand-driven local clock. */
function fakeLocal(start = 1000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => { t += ms; }, set: (ms: number) => { t = ms; } };
}

const SERVER = 1_700_000_000_000;

/**
 * Feed a sample whose true offset is `offset` (server = local + offset), with the given one-way
 * delays. The clock is advanced over the round trip.
 */
function ping(clock: ReturnType<typeof createSessionClock>, local: ReturnType<typeof fakeLocal>,
  offset: number, upMs: number, downMs: number): void {
  const t1 = local.now();
  local.advance(upMs);
  const t2 = local.now() + offset;
  local.advance(downMs);
  clock.addSample(t1, t2, local.now());
}

describe('SessionClock', () => {
  it('is unsynced until the first sample', () => {
    const local = fakeLocal();
    const clock = createSessionClock(local.now);
    expect(clock.synced).toBe(false);
    expect(clock.rttMs).toBe(0);
    // Before sync it falls back to the wall clock, so it is still a plausible epoch time.
    expect(Math.abs(clock.now() - Date.now())).toBeLessThan(5000);
  });

  it('steps to the first sample (NTP offset and round trip)', () => {
    const local = fakeLocal(1000);
    const clock = createSessionClock(local.now);
    clock.addSample(900, SERVER, 1000);
    expect(clock.synced).toBe(true);
    expect(clock.rttMs).toBe(100);
    // offset = t2 - (t1 + t4) / 2 = SERVER - 950
    expect(clock.now()).toBe(SERVER + 50);
    local.advance(250);
    expect(clock.now()).toBe(SERVER + 300);
  });

  it('uses the lowest-round-trip sample, so asymmetric queuing on slow samples does not move it', () => {
    const local = fakeLocal();
    const clock = createSessionClock(local.now);
    const offset = SERVER - 1000;
    ping(clock, local, offset, 20, 20); // rtt 40, exact
    expect(clock.now() - local.now()).toBe(offset);
    // Slow samples with all the queuing on one leg are off by (up - down) / 2.
    ping(clock, local, offset, 300, 20);
    ping(clock, local, offset, 20, 260);
    expect(clock.rttMs).toBe(40);
    expect(clock.now() - local.now()).toBe(offset);
  });

  it('forgets the best sample once 16 newer samples have pushed it out of the window', () => {
    const local = fakeLocal();
    const clock = createSessionClock(local.now);
    const offset = SERVER;
    ping(clock, local, offset, 5, 5); // rtt 10
    for (let i = 0; i < 15; i++) ping(clock, local, offset, 40, 40); // rtt 80
    expect(clock.rttMs).toBe(10);
    ping(clock, local, offset, 40, 40);
    expect(clock.rttMs).toBe(80);
  });

  it('slews corrections under 50 ms at no more than 1% of elapsed time', () => {
    const local = fakeLocal();
    const clock = createSessionClock(local.now);
    ping(clock, local, SERVER, 50, 50); // rtt 100, offset SERVER
    const before = clock.now();
    // A better sample says the server is 30 ms further ahead.
    ping(clock, local, SERVER + 30, 10, 10);
    expect(clock.rttMs).toBe(20);
    // No jump at the moment of the sample: the time since `before` is only the 20 ms round trip
    // plus at most 1% of it.
    const after = clock.now();
    expect(after - before).toBeGreaterThanOrEqual(20);
    expect(after - before).toBeLessThanOrEqual(20 * 1.01 + 1e-9);
    // Advance in 100 ms steps: each step the session clock moves 100..101 ms.
    let prev = after;
    for (let i = 0; i < 40; i++) {
      local.advance(100);
      const t = clock.now();
      expect(t - prev).toBeGreaterThanOrEqual(100 - 1e-9);
      expect(t - prev).toBeLessThanOrEqual(101 + 1e-9);
      prev = t;
    }
    // 30 ms at 1% takes 3 s; after 4 s it has converged.
    expect(clock.now() - local.now()).toBeCloseTo(SERVER + 30, 9);
  });

  it('slews backwards too, and the session clock never runs backwards while slewing', () => {
    const local = fakeLocal();
    const clock = createSessionClock(local.now);
    ping(clock, local, SERVER, 50, 50);
    ping(clock, local, SERVER - 49, 10, 10);
    let prev = clock.now();
    for (let i = 0; i < 600; i++) {
      local.advance(16);
      const t = clock.now();
      expect(t - prev).toBeGreaterThanOrEqual(16 * 0.99 - 1e-9);
      prev = t;
    }
    expect(clock.now() - local.now()).toBeCloseTo(SERVER - 49, 9);
  });

  it('steps corrections of 50 ms or more', () => {
    const local = fakeLocal();
    const clock = createSessionClock(local.now);
    ping(clock, local, SERVER, 50, 50);
    ping(clock, local, SERVER + 50, 10, 10);
    expect(clock.now() - local.now()).toBe(SERVER + 50);
    ping(clock, local, SERVER - 200, 5, 5);
    expect(clock.now() - local.now()).toBe(SERVER - 200);
  });

  it('compares a new sample against the offset in use, not the previous target', () => {
    const local = fakeLocal();
    const clock = createSessionClock(local.now);
    ping(clock, local, SERVER, 50, 50);
    ping(clock, local, SERVER + 40, 20, 20); // slewing towards +40
    local.advance(100); // +1 ms applied so far
    // +85 is 45 ms from the previous target but 84 ms from the offset in use: step.
    ping(clock, local, SERVER + 85, 5, 5);
    expect(clock.now() - local.now()).toBe(SERVER + 85);
  });

  it('gives the same answers whether now() is called every frame or rarely', () => {
    const a = fakeLocal();
    const b = fakeLocal();
    const ca = createSessionClock(a.now);
    const cb = createSessionClock(b.now);
    for (const [c, l] of [[ca, a], [cb, b]] as const) {
      ping(c, l, SERVER, 50, 50);
      ping(c, l, SERVER + 25, 10, 10);
    }
    for (let i = 0; i < 300; i++) {
      a.advance(10);
      ca.now();
    }
    b.advance(3000);
    expect(cb.now()).toBeCloseTo(ca.now(), 9);
  });

  it('ignores impossible samples', () => {
    const local = fakeLocal(1000);
    const clock = createSessionClock(local.now);
    clock.addSample(1100, SERVER, 1000); // negative round trip
    clock.addSample(NaN, SERVER, 1000);
    clock.addSample(900, Infinity, 1000);
    clock.addSample(900, NaN, 1000);
    clock.addSample(-1e9, SERVER, 1000); // a round trip of 11 days
    expect(clock.synced).toBe(false);
    clock.addSample(900, SERVER, 1000);
    clock.addSample(1100, SERVER + 1e6, 1000);
    expect(clock.rttMs).toBe(100);
    expect(clock.now()).toBe(SERVER + 50);
  });
});

describe('SessionClock after the computer slept (the local clock stood still, the server went on)', () => {
  it('follows the first sample that contradicts the old ones, however good they were', () => {
    const local = fakeLocal();
    const clock = createSessionClock(local.now);
    for (let i = 0; i < 16; i++) { ping(clock, local, SERVER, 5, 5); local.advance(10_000); }
    ping(clock, local, SERVER + 600_000, 60, 40); // ten minutes asleep; now on a slower link
    expect(Math.abs(clock.now() - local.now() - (SERVER + 600_000))).toBeLessThanOrEqual(10);
    expect(clock.rttMs).toBe(100);
    ping(clock, local, SERVER + 600_000, 200, 20); // the old samples are gone: they do not come back as the best
    expect(Math.abs(clock.now() - local.now() - (SERVER + 600_000))).toBeLessThanOrEqual(10);
  });

  it('keeps its best sample when a slow one is off by no more than its own round trip allows', () => {
    const local = fakeLocal();
    const clock = createSessionClock(local.now);
    ping(clock, local, SERVER, 5, 5);
    ping(clock, local, SERVER, 900, 10); // off by 445 ms, all of it queuing
    ping(clock, local, SERVER + 12, 6, 5); // drift and rounding
    expect(clock.rttMs).toBe(10);
    expect(clock.now() - local.now()).toBeCloseTo(SERVER, 6);
  });
});
