// PlaybackClock: the delay adapts within [80, 3000] ms to how late samples arrive, playback runs at
// 98-102% of real time while it adapts (faster only when far behind), and never backwards. A standstill of the
// line that is over does not keep it long.
import { describe, expect, it } from 'vitest';
import {
  CATCH_UP_GAIN, CATCH_UP_RATE, createPlaybackClock, LATENESS_WINDOW_MS, MAX_CATCH_UP_RATE, MAX_PLAYBACK_DELAY_MS, MAX_RATE_DEVIATION, MIN_PLAYBACK_DELAY_MS,
  PLAYBACK_LEAD_MS, RESYNC_MS, VERY_LATE_MS,
} from '../../src/net/playbackClock';
import type { LinkProfile } from './playbackSim';
import { arrivals, frameTimes, SEND_MS } from './playbackSim';
import { measureAllocations } from './alloc';

interface ClockRun {
  /** Target delay over the last 20 s. */
  minTarget: number;
  maxTarget: number;
  /** present - playback over the last 20 s. */
  minActual: number;
  maxActual: number;
  /** Playback advance divided by the frame interval, over every frame after the first. */
  minRate: number;
  maxRate: number;
  backwards: number;
  /** Frames (last 20 s) where playback had passed the newest sample of some car. */
  starvedFrames: number;
  frames: number;
  /** Average number of samples per car with a run time after playback (last 20 s). */
  meanAhead: number;
}

/** Drive a clock with `cars` senders over `legs`, drawn at `fps` (frame-time arrivals), for durationMs. */
function runClock(legs: LinkProfile[], opts: { cars?: number; fps?: number; durationMs?: number; seed?: number; hitch?: number; offsetMs?: number } = {}): ClockRun {
  const cars = opts.cars ?? 3;
  const durationMs = opts.durationMs ?? 60_000;
  const seed = opts.seed ?? 1;
  // offsetMs: the receiver's run-time estimate minus the senders' (clock sync error).
  const offset = opts.offsetMs ?? 0;
  const arr = arrivals(legs, cars, durationMs, seed);
  const frames = frameTimes(opts.fps ?? 60, durationMs, seed + 100, opts.hitch ?? 0);
  const clock = createPlaybackClock();
  const received: number[][] = Array.from({ length: cars }, () => []);
  let next = 0;
  let prevT = NaN, prevFrame = 0;
  const r: ClockRun = {
    minTarget: Infinity, maxTarget: -Infinity, minActual: Infinity, maxActual: -Infinity,
    minRate: Infinity, maxRate: -Infinity, backwards: 0, starvedFrames: 0, frames: 0, meanAhead: 0,
  };
  let aheadSum = 0;
  for (const now of frames) {
    // Samples are handled as they arrive (WebSocket events between frames).
    while (next < arr.length && arr[next].at <= now) {
      const a = arr[next++];
      clock.observe(a.runMs, a.at + offset);
      received[a.car].push(a.runMs);
    }
    const present = now + offset;
    const t = clock.advance(present, now - prevFrame);
    // The start (trailing by the longest delay until the first sample, then one jump forward) is
    // tested on its own; rates count from the second second.
    if (prevT === prevT && now > 1000) {
      const rate = (t - prevT) / (now - prevFrame);
      r.minRate = Math.min(r.minRate, rate);
      r.maxRate = Math.max(r.maxRate, rate);
      if (t < prevT) r.backwards++;
    }
    if (now > durationMs - 20_000) {
      r.frames++;
      r.minTarget = Math.min(r.minTarget, clock.delayMs);
      r.maxTarget = Math.max(r.maxTarget, clock.delayMs);
      r.minActual = Math.min(r.minActual, present - t);
      r.maxActual = Math.max(r.maxActual, present - t);
      let starved = false;
      for (const list of received) {
        const newest = list.length ? list[list.length - 1] : -Infinity;
        if (newest < t) starved = true;
        let ahead = 0;
        for (let i = list.length - 1; i >= 0 && list[i] > t; i--) ahead++;
        aheadSum += ahead;
      }
      if (starved) r.starvedFrames++;
    }
    prevT = t;
    prevFrame = now;
  }
  r.meanAhead = aheadSum / (r.frames * cars);
  return r;
}

function describeRun(name: string, r: ClockRun): string {
  return `[${name}] target ${r.minTarget.toFixed(1)}-${r.maxTarget.toFixed(1)} ms, actual ${r.minActual.toFixed(1)}-${r.maxActual.toFixed(1)} ms, ` +
    `rate ${r.minRate.toFixed(4)}-${r.maxRate.toFixed(4)}, starved ${r.starvedFrames}/${r.frames} frames, ` +
    `${r.meanAhead.toFixed(2)} samples ahead per car`;
}

const calm: LinkProfile = { delayMs: 30, jitterMs: 2, stallEveryMs: 0, stallMs: 0 };
const jittery: LinkProfile = { delayMs: 60, jitterMs: 40, stallEveryMs: 0, stallMs: 0 };
/** The bot faults (tools/scenario.ts BOT_FAULTS) on one leg. */
const stalling: LinkProfile = { delayMs: 150, jitterMs: 50, stallEveryMs: 5000, stallMs: 200 };
const lan: LinkProfile = { delayMs: 2, jitterMs: 1, stallEveryMs: 0, stallMs: 0 };

describe('PlaybackClock', () => {
  it('trails the present by the longest delay until the first sample, then jumps forward to the delay it asks for', () => {
    const c = createPlaybackClock();
    expect(c.delayMs).toBe(MAX_PLAYBACK_DELAY_MS);
    expect(c.advance(10_000, 16)).toBe(10_000 - MAX_PLAYBACK_DELAY_MS);
    expect(c.advance(10_016, 16)).toBe(10_016 - MAX_PLAYBACK_DELAY_MS);
    c.observe(10_000, 10_030); // 30 ms late
    expect(c.advance(10_032, 16)).toBe(10_032 - 30 - PLAYBACK_LEAD_MS);
    // From then on at 98-102%.
    const t = c.advance(10_048, 16);
    expect(t - (10_032 - 30 - PLAYBACK_LEAD_MS)).toBeCloseTo(16, 6);
    // A late first sample: the jump is still forward, never back.
    const d = createPlaybackClock();
    const before = d.advance(9_000, 16);
    d.observe(3_990, 9_010); // 5020 ms: ignored
    d.observe(6_100, 9_010); // 2910 ms late
    const after = d.advance(9_016, 16);
    expect(after).toBeGreaterThanOrEqual(before);
    expect(after).toBe(9_016 - MAX_PLAYBACK_DELAY_MS);
  });

  it('starts at the delay the samples seen so far ask for', () => {
    const c = createPlaybackClock();
    c.observe(9_960, 10_000); // 40 ms late
    expect(c.delayMs).toBe(40 + PLAYBACK_LEAD_MS);
    expect(c.advance(10_000, 16)).toBe(10_000 - 40 - PLAYBACK_LEAD_MS);
  });

  it('clamps the delay to [80, 3000] ms', () => {
    expect(MIN_PLAYBACK_DELAY_MS).toBe(80);
    expect(MAX_PLAYBACK_DELAY_MS).toBe(3000);
    const early = createPlaybackClock();
    early.observe(10_100, 10_000); // a sender whose clock runs 100 ms ahead
    expect(early.delayMs).toBe(MIN_PLAYBACK_DELAY_MS);
    const late = createPlaybackClock();
    late.observe(9_400, 10_000);
    expect(late.delayMs).toBe(600 + PLAYBACK_LEAD_MS);
    late.observe(8_800, 10_000); // a far-away room server (1.2 s): covered, not cut off at 1 s
    expect(late.delayMs).toBe(1200 + PLAYBACK_LEAD_MS);
    late.observe(6_900, 10_000);
    expect(late.delayMs).toBe(MAX_PLAYBACK_DELAY_MS);
  });

  it('ignores samples that cannot say anything about the link (NaN, or more than 5 s off)', () => {
    const c = createPlaybackClock();
    c.observe(9_970, 10_000);
    c.observe(NaN, 10_000);
    c.observe(10_000, NaN);
    c.observe(4_900, 10_000); // a stored state replayed after a welcome
    c.observe(15_100, 10_000);
    expect(c.delayMs).toBe(30 + PLAYBACK_LEAD_MS);
  });

  const profiles: [string, LinkProfile[], number, number][] = [
    // name, legs, expected target low, high
    ['LAN (2 +-1 ms)', [lan], 100, 106],
    ['calm (30 +-2 ms)', [calm], 128, 136],
    ['jittery (60 +-40 ms)', [jittery], 190, 205],
    // With stalls, the window's latest arrival depends on where frames fell in the stalls it holds.
    ['stalling (150 +-50 ms, 200 ms stall every 5 s)', [stalling], 400, 510],
    ['two stalling legs (2 x (150 +-50 ms))', [stalling, stalling], 600, 720],
  ];

  for (const [name, legs, lo, hi] of profiles) {
    for (const fps of [60, 15]) {
      it(`adapts the delay within its bounds at 2% of real time at most: ${name}, ${fps} fps`, () => {
        const r = runClock(legs, { fps });
        console.log(describeRun(`${name}, ${fps} fps`, r));
        expect(r.minTarget).toBeGreaterThanOrEqual(lo);
        expect(r.maxTarget).toBeLessThanOrEqual(hi);
        expect(r.minActual).toBeGreaterThanOrEqual(MIN_PLAYBACK_DELAY_MS);
        expect(r.maxActual).toBeLessThanOrEqual(MAX_PLAYBACK_DELAY_MS + 1);
        // Settled: within a few ms of the target.
        expect(r.maxActual - r.maxTarget).toBeLessThan(3);
        expect(r.minTarget - r.minActual).toBeLessThan(3);
        expect(r.backwards).toBe(0);
        expect(r.minRate).toBeGreaterThanOrEqual(1 - MAX_RATE_DEVIATION - 1e-9);
        expect(r.maxRate).toBeLessThanOrEqual(1 + MAX_RATE_DEVIATION + 1e-9);
        if (legs[0].stallEveryMs === 0) {
          // Without stalls, playback never runs past a car's newest sample. Two samples per car stay
          // after the playback time (with the one before it, the 3-sample buffer); one only at the
          // moment the latest-arriving sample of the window is due.
          expect(r.starvedFrames).toBe(0);
          expect(r.meanAhead).toBeGreaterThan(1.95);
        } else {
          // The delay now covers the stalls as well.
          expect(r.starvedFrames / r.frames).toBeLessThan(0.01);
        }
      });
    }
  }

  it('keeps 98-102% of real time with frame hitches, and never runs backwards', () => {
    const r = runClock([jittery], { fps: 60, hitch: 0.05, seed: 3 });
    console.log(describeRun('jittery, 60 fps with hitches', r));
    expect(r.backwards).toBe(0);
    expect(r.minRate).toBeGreaterThanOrEqual(1 - MAX_RATE_DEVIATION - 1e-9);
    expect(r.maxRate).toBeLessThanOrEqual(1 + MAX_RATE_DEVIATION + 1e-9);
    expect(r.starvedFrames).toBe(0);
  });

  it('follows a receiver whose clock estimate is off: senders 100 ms ahead of it lower the delay to the minimum', () => {
    const r = runClock([calm], { offsetMs: -100 });
    expect(r.minTarget).toBe(MIN_PLAYBACK_DELAY_MS);
    expect(r.maxActual).toBeLessThanOrEqual(MIN_PLAYBACK_DELAY_MS + 1);
  });

  it('lengthens the delay at 2% when the link turns bad, and shortens it once the link has been calm for the window', () => {
    const c = createPlaybackClock();
    let now = 0;
    c.observe(-20, 0);
    let t = c.advance(now, 0);
    const step = (ms: number, late: number) => {
      for (let i = 0; i < ms / 16; i++) {
        now += 16;
        if (i % 3 === 0) c.observe(now - late, now);
        const nt = c.advance(now, 16);
        expect(nt).toBeGreaterThanOrEqual(t);
        expect((nt - t) / 16).toBeGreaterThanOrEqual(1 - MAX_RATE_DEVIATION - 1e-9);
        expect((nt - t) / 16).toBeLessThanOrEqual(1 + MAX_RATE_DEVIATION + 1e-9);
        t = nt;
      }
    };
    step(20_000, 20);
    expect(c.delayMs).toBe(20 + PLAYBACK_LEAD_MS);
    expect(now - t).toBeCloseTo(20 + PLAYBACK_LEAD_MS, 0);
    // One bad second: the target jumps, the actual delay follows at no more than 2%.
    step(1000, 150);
    expect(c.delayMs).toBe(150 + PLAYBACK_LEAD_MS);
    expect(now - t).toBeLessThan(20 + PLAYBACK_LEAD_MS + 0.02 * 1000 + 1);
    step(8000, 20);
    expect(c.delayMs).toBe(150 + PLAYBACK_LEAD_MS); // still inside the window
    expect(now - t).toBeCloseTo(150 + PLAYBACK_LEAD_MS, 0);
    step(LATENESS_WINDOW_MS, 20);
    expect(c.delayMs).toBe(20 + PLAYBACK_LEAD_MS);
    step(10_000, 20);
    expect(now - t).toBeCloseTo(20 + PLAYBACK_LEAD_MS, 0);
  });

  it('jumps forward once when playback falls far behind (frames not reported while a tab was hidden)', () => {
    const c = createPlaybackClock();
    let now = 0;
    let t = 0;
    for (; now < 5000; now += 16) {
      c.observe(now - 30, now);
      t = c.advance(now, 16);
    }
    // The game loop caps its frame time at 100 ms; the present moved 5 s.
    now += 5000;
    c.observe(now - 30, now);
    const after = c.advance(now, 100);
    expect(after).toBeGreaterThan(t);
    expect(now - after).toBeCloseTo(c.delayMs, 6);
    // A lag of up to RESYNC_MS is caught up instead.
    const before = c.advance(now + 16, 16);
    const lagged = c.advance(now + 32 + RESYNC_MS / 2, 16);
    expect(lagged - before).toBeLessThanOrEqual(16 * (1 + MAX_CATCH_UP_RATE) + 1e-9);
  });

  it('never runs backwards when the present steps back, and never gets closer than the minimum delay to it', () => {
    const c = createPlaybackClock();
    let now = 10_000;
    let t = 0;
    for (let i = 0; i < 600; i++, now += 16) {
      c.observe(now - 30, now);
      t = c.advance(now, 16);
    }
    // The session clock steps 300 ms back.
    now -= 300;
    let prev = t;
    let held = 0;
    let delay = 0;
    for (let i = 0; i < 2000; i++, now += 16) {
      c.observe(now - 30, now);
      const nt = c.advance(now, 16);
      delay = now - nt;
      expect(nt).toBeGreaterThanOrEqual(prev);
      expect(now - nt).toBeGreaterThanOrEqual(Math.min(MIN_PLAYBACK_DELAY_MS, now - prev) - 1e-9);
      if (nt === prev) held++;
      prev = nt;
    }
    expect(held).toBeGreaterThan(0);
    expect(delay).toBeCloseTo(30 + PLAYBACK_LEAD_MS, 0);
  });

  it('holds still on a zero, negative or NaN frame time, and on a NaN present', () => {
    const c = createPlaybackClock();
    c.observe(9_970, 10_000);
    const t0 = c.advance(10_000, 16);
    expect(c.advance(10_000, 0)).toBe(t0);
    expect(c.advance(10_000, -5)).toBe(t0);
    expect(c.advance(10_000, NaN)).toBe(t0);
    expect(c.advance(NaN, 16)).toBe(t0);
  });

  it('gives a very slow link the delay it needs: 1.2 s of lateness, no guessing', () => {
    const far: LinkProfile = { delayMs: 1200, jitterMs: 100, stallEveryMs: 0, stallMs: 0 };
    const r = runClock([far]);
    console.log(describeRun('far (1200 +-100 ms)', r));
    expect(r.starvedFrames).toBe(0);
    expect(r.maxTarget).toBeLessThan(1450);
  });

  it('catches up faster when it is far behind, so one long stall does not leave the view late for minutes', () => {
    const c = createPlaybackClock();
    const frame = 1000 / 60;
    let now = 10_000;
    let t = 0;
    const run = (ms: number, late: number): number => {
      let top = 0;
      for (let end = now + ms; now < end;) {
        now += frame;
        c.observe(now - late, now);
        const prev = t;
        t = c.advance(now, frame);
        if (prev > 0) top = Math.max(top, (t - prev) / frame);
      }
      return top;
    };
    run(2000, 2500);
    expect(now - t).toBeCloseTo(2600, 0);
    const top = run(LATENESS_WINDOW_MS + 10_000, 30); // the link is good again
    expect(now - t).toBeCloseTo(30 + PLAYBACK_LEAD_MS, 0);
    expect(top).toBeLessThanOrEqual(1 + MAX_CATCH_UP_RATE + 1e-9);
    expect(top).toBeGreaterThan(1.45);
  });

  describe('after a standstill of the line', () => {
    interface Seen { at: number; late: number; rate: number }
    /** Three cars over one line, watching the first: playback waits for its places, as in the game. */
    function watchLine(link: LinkProfile, standstills: [number, number][], seconds: number, fps = 60): { seen: Seen[]; backwards: number; starved: (from: number, to: number) => number } {
      const arr = arrivals([{ ...link, standstills }], 3, seconds * 1000, 7), clock = createPlaybackClock(), newest = [-Infinity, -Infinity, -Infinity], seen: Seen[] = [], short: number[] = [];
      let next = 0, last = 0, t = NaN, backwards = 0;
      for (const now of frameTimes(fps, seconds * 1000, 1)) {
        while (next < arr.length && arr[next].at <= now) { const a = arr[next++]; clock.observe(a.runMs, a.at); newest[a.car] = a.runMs; }
        const n = clock.advance(now, now - last, newest[0] > 0 ? newest[0] + 100 : Infinity);
        if (n < t) backwards++;
        seen.push({ at: now, late: now - n, rate: (n - t) / (now - last) });
        if (newest.some((x) => x < n)) short.push(now);
        t = n; last = now;
      }
      return { seen, backwards, starved: (from, to) => short.filter((x) => x >= from && x < to).length / Math.max(1, seen.filter((x) => x.at >= from && x.at < to).length) };
    }
    /** How long after `from` it is less than `ms` late and stays so (until `to`), s. */
    const until = (seen: Seen[], from: number, ms: number, to = Infinity): number => { let last = from; for (const x of seen) if (x.at >= from && x.at < to && x.late >= ms) last = x.at; return (last - from) / 1000; };
    const most = (seen: Seen[], f: (x: Seen) => number, from: number, to = Infinity): number => seen.reduce((m, x) => (x.at >= from && x.at < to ? Math.max(m, f(x)) : m), -Infinity);

    // (The calm line: 130 ms late when all is well. Before, it was still 1.6 s late 12 s after, and normal again after some 40 s.)
    for (const fps of [60, 15]) it.each([[1000, 2.8, 4.2], [1600, 4.2, 5.5], [2500, 6, 7.4], [10_000, 7.2, 8.6]])(`of %i ms the picture is on time again within seconds, without a jump: ${fps} fps`, (ms, soon, normal) => {
      const from = 20_000, back = from + ms, w = watchLine(calm, [[from, ms]], 50, fps), before = most(w.seen, (x) => x.late, from - 2000, from), peak = most(w.seen, (x) => x.late, back - 20, back + 200);
      const near = until(w.seen, back, 500), fine = until(w.seen, back, before + 50);
      let step = 0; for (let i = 1; i < w.seen.length; i++) if (w.seen[i - 1].at > back + 200) step = Math.max(step, Math.abs(w.seen[i].rate - w.seen[i - 1].rate));
      console.log(`[standstill of ${ms} ms, ${fps} fps] ${before.toFixed(0)} ms late before, ${peak.toFixed(0)} when the line is back; under 0.5 s after ${near.toFixed(1)} s, normal after ${fine.toFixed(1)} s; at most ${most(w.seen, (x) => x.rate, back + 200).toFixed(3)} of real time, ${step.toFixed(4)} from one picture to the next`);
      expect(near).toBeLessThan(soon); expect(fine).toBeLessThan(normal);
      expect(w.backwards).toBe(0); expect(w.starved(back + 200, 50_000)).toBe(0);
      expect(most(w.seen, (x) => x.rate, back + 200)).toBeLessThanOrEqual(1 + MAX_CATCH_UP_RATE + 1e-9);
      // No step in the speed: what it may gain in one picture, and the usual 2 % up or down.
      expect(step).toBeLessThan(CATCH_UP_GAIN * (1000 / fps) + 2.1 * MAX_RATE_DEVIATION);
      // Half as fast again only while the picture is really old.
      const slower = most(w.seen, (x) => (x.late < VERY_LATE_MS - 400 ? x.rate : 0), back + 200);
      expect(slower).toBeLessThanOrEqual(1 + CATCH_UP_RATE + 1e-9);
    });

    it('it goes back to what the line needs, not below it: uneven, and far away', () => {
      for (const link of [jittery, { delayMs: 1200, jitterMs: 100, stallEveryMs: 0, stallMs: 0 }]) {
        const w = watchLine(link, [[20_000, 2000]], 45), usual = most(w.seen, (x) => x.late, 15_000, 20_000);
        console.log(`[standstill on a line of ${link.delayMs} +-${link.jitterMs} ms] ${usual.toFixed(0)} ms before, ${most(w.seen, (x) => x.late, 22_000).toFixed(0)} at most, back after ${until(w.seen, 22_000, usual + 60).toFixed(1)} s`);
        expect(until(w.seen, 22_000, usual + 60)).toBeLessThan(6); expect(w.starved(22_200, 45_000)).toBe(0);
      }
    });

    it('one that ends in two bursts is one', () => {
      const w = watchLine(calm, [[20_000, 3000], [23_900, 900]], 40);
      expect(until(w.seen, 24_800, 500)).toBeLessThan(6);
    });

    // (The first place after a silence of ten seconds was taken for what is usual on the line: 3 s late for ten seconds more.)
    it.each([
      ['a long one that begins before the first is over', [[20_000, 1000], [21_400, 10_000]], 31_400], ['the same with a third one', [[20_000, 1000], [21_400, 10_000], [31_800, 11_000]], 42_800],
      ['one at the very start', [[0, 4000]], 4000], ['one after the first places', [[100, 10_000]], 10_100], ['one of 0.9 s at the very start', [[0, 900]], 900],
    ] as [string, [number, number][], number][])('of any length and at any time it is forgotten as soon: %s', (_name, stands, back) => {
      const w = watchLine(calm, stands, 60), near = until(w.seen, back, 500), fine = until(w.seen, back, 200);
      console.log(`[${_name}] ${most(w.seen, (x) => x.late, back, back + 200).toFixed(0)} ms late, under 0.5 s after ${near.toFixed(1)} s, normal after ${fine.toFixed(1)} s`);
      expect(near).toBeLessThan(7.2); expect(fine).toBeLessThan(8.6); expect(w.backwards).toBe(0); expect(w.starved(back + 200, 60_000)).toBe(0);
    });

    it.each([[1200, 8000], [1200, 10_000], [700, 5000], [900, 2500]])('but one of %i ms every %i ms keeps the delay long: it does not go up and down with every one', (ms, every) => {
      const stands: [number, number][] = []; for (let at = 10_000; at < 60_000; at += every) stands.push([at, ms]);
      const w = watchLine(calm, stands, 60), from = 10_000 + 2 * every + ms + 2000, least = -most(w.seen, (x) => -x.late, from), top = most(w.seen, (x) => x.late, from);
      console.log(`[${ms} ms every ${every} ms] ${least.toFixed(0)}-${top.toFixed(0)} ms late, starved ${(100 * w.starved(from, 60_000)).toFixed(1)}%`);
      expect(top - least).toBeLessThan(0.2 * ms); expect(least).toBeGreaterThan(ms - SEND_MS); expect(w.starved(from, 60_000)).toBeLessThan(0.01);
    });

    it('nor where long and short ones take turns', () => {
      for (const [sizes, every] of [[[1500, 600], 6000], [[2000, 500, 500], 4000]] as [number[], number][]) {
        const stands: [number, number][] = []; for (let at = 10_000, i = 0; at < 80_000; at += every, i++) stands.push([at, sizes[i % sizes.length]]);
        const w = watchLine(calm, stands, 80), from = 32_000, least = -most(w.seen, (x) => -x.late, from), top = most(w.seen, (x) => x.late, from);
        console.log(`[${sizes.join(' and ')} ms every ${every} ms] ${least.toFixed(0)}-${top.toFixed(0)} ms late, starved ${(100 * w.starved(from, 80_000)).toFixed(1)}%`);
        expect(top - least).toBeLessThan(300); expect(w.starved(from, 80_000)).toBeLessThan(0.01);
      }
    });

    it('a line that has become slow for good gets its long delay, and loses it soon after it is quick again', () => {
      const c = createPlaybackClock(), frame = 1000 / 60; let now = 10_000, t = 0, late = 0;
      const run = (ms: number, lag: number): void => { for (const end = now + ms; now < end;) { now += frame; c.observe(now - lag, now); t = c.advance(now, frame, now - lag + 100); late = now - t; } };
      run(12_000, 30); expect(late).toBeCloseTo(30 + PLAYBACK_LEAD_MS, 0);
      run(30_000, 1200); expect(c.delayMs).toBeCloseTo(1200 + PLAYBACK_LEAD_MS, 3); expect(late).toBeCloseTo(1200 + PLAYBACK_LEAD_MS, 0);
      run(LATENESS_WINDOW_MS + 5000, 30); expect(late).toBeLessThan(200);
      // Slow for some seconds only: like a standstill.
      run(12_000, 30); run(5000, 1200); run(4000, 30); expect(late).toBeLessThan(500);
    });
  });

  it('waits at the limit the caller gives (the watched car has no newer data), then goes on from there', () => {
    const c = createPlaybackClock();
    const frame = 1000 / 60;
    let now = 10_000;
    c.observe(now - 50, now);
    let t = c.advance(now, frame);
    const limit = t + 100;
    let backwards = 0;
    const step = (lim: number) => { now += frame; const n = c.advance(now, frame, lim); if (n < t) backwards++; t = n; };
    for (let i = 0; i < 45; i++) step(limit); // 750 ms without data
    expect(t).toBe(limit);
    c.observe(limit - 100, now); // the late sample arrives, the ones after it are on time again
    step(now - 50);
    expect(t - limit).toBeGreaterThan(0.97 * frame); // no jump, no slow start
    expect(t - limit).toBeLessThan(1.03 * frame);
    // Never held further back than the longest delay: a car that never answers does not stop the world.
    for (let i = 0; i < 60 * 6; i++) step(limit);
    expect(now - t).toBeCloseTo(MAX_PLAYBACK_DELAY_MS, 6);
    expect(backwards).toBe(0);
  });

  it('resync() jumps forward to the target once (a gap with nothing to show), and never back', () => {
    const c = createPlaybackClock();
    const frame = 1000 / 60;
    let now = 10_000;
    c.observe(now - 50, now);
    let t = c.advance(now, frame);
    const limit = t + 100;
    for (let i = 0; i < 120; i++) { now += frame; t = c.advance(now, frame, limit); } // waits 2 s
    c.observe(now - 50, now);
    c.resync();
    now += frame;
    t = c.advance(now, frame);
    expect(now - t).toBeCloseTo(50 + PLAYBACK_LEAD_MS, 6);
    c.resync(); // already there
    now += frame;
    const next = c.advance(now, frame);
    expect(next - t).toBeCloseTo(frame, 6);
  });

  it('reset() forgets the samples and the timeline', () => {
    const c = createPlaybackClock();
    c.observe(9_970, 10_000);
    c.advance(10_000, 16);
    c.reset();
    expect(c.delayMs).toBe(MAX_PLAYBACK_DELAY_MS);
    expect(c.advance(500, 16)).toBe(500 - MAX_PLAYBACK_DELAY_MS);
  });

  it('does not allocate in observe() or advance()', () => {
    const c = createPlaybackClock();
    // Arguments pre-boxed (an array with a non-number in it keeps generic elements), so a fresh double
    // boxed on the caller's side does not hide whether the clock itself allocates.
    const n = 120_000;
    const present: unknown[] = ['generic elements'];
    const runs: unknown[] = ['generic elements'];
    const frameMs: unknown[] = ['generic elements'];
    let now = 0;
    for (let i = 1; i <= n; i++) {
      // Lateness swinging between calm and stalled, zero-length frames, and a hidden-tab jump now
      // and then (the resync path).
      const dt = i % 50 === 0 ? 0 : 16.6;
      now += dt + (i % 40_000 === 0 ? 5000 : 0);
      present.push(now);
      frameMs.push(dt);
      // (And a standstill now and then, once in a while two close together.)
      runs.push(now - (30 + 200 * ((i >> 9) & 1) + (i % 7) + 0.25 + (i % 1500 < 40 ? 1500.5 : 0)));
    }
    let i = 0;
    let rounds = 0;
    const result = measureAllocations(() => {
      if (++i > n) { i = 1; rounds++; c.reset(); }
      if (i % 3 === 0) c.observe(runs[i] as number, present[i] as number);
      c.advance(present[i] as number, frameMs[i] as number);
    });
    expect(rounds).toBeGreaterThan(0);
    expect(result.gcEvents).toBe(0);
  });

  it('keeps the send interval in its lead (3 samples per car ahead at the newest arrival)', () => {
    expect(PLAYBACK_LEAD_MS).toBe(2 * SEND_MS);
  });
});
