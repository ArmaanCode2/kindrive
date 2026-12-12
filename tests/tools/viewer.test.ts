import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/prng';
import type { CarStateRecord } from '../../src/net/contracts';
import { createInterpolatedCarTracker, createPlaybackClock, newCarStateRecord } from '../../src/net/index';
import { MIN_PLAYBACK_DELAY_MS } from '../../src/net/phase3';
import { ErrorStats, JumpMeter, VIEW_RESIDUAL_LIMIT } from '../../tools/metrics';
import { PlaybackView, type PlaybackDeps } from '../../tools/viewer';
import { STAND_IN_MAX_DELAY_MS, StandInInterpolatedTracker, StandInPlaybackClock } from './standIns';

const FRAME_MS = 1000 / 60;
const standIns: PlaybackDeps = {
  createPlaybackClock: () => new StandInPlaybackClock(),
  createInterpolatedTracker: () => new StandInInterpolatedTracker(),
};
const all = new Array<boolean>(8).fill(true);

/** A car at 40 m/s doing a lane change every 4 s (smooth, 3.5 m), as a function of run time (ms). */
function truth(tMs: number, out: { x: number; z: number; vx: number; vz: number }) {
  const t = tMs / 1000;
  const w = (2 * Math.PI) / 8;
  out.x = 1.75 * Math.sin(w * t);
  out.vx = 1.75 * w * Math.cos(w * t);
  out.z = 40 * t;
  out.vz = 40;
}

function sampleAt(slot: number, tMs: number, tick: number): CarStateRecord {
  const p = { x: 0, z: 0, vx: 0, vz: 0 };
  truth(tMs, p);
  const r = newCarStateRecord();
  Object.assign(r, { playerId: slot, runMs: Math.round(tMs), tick: tick & 0xffff, px: p.x, py: 0.6, pz: p.z, vx: p.vx, vz: p.vz, qw: 1 });
  return r;
}

/**
 * Drive a view for `seconds`: 20 Hz samples of car 1 arriving `delay` ms late with +-`jitter` (in
 * order, like TCP) and a `stall` ms stall every 5 s; 60 fps frames. Measures the residual and the error
 * against the truth at the playback time.
 */
function run(view: PlaybackView, seconds: number, delay: number, jitter: number, stall: number) {
  const rng = new Rng(7);
  const queue: { at: number; rec: CarStateRecord }[] = [];
  let lastAt = 0;
  for (let k = 0; k * 50 <= seconds * 1000; k++) {
    let at = k * 50 + delay + (rng.next() * 2 - 1) * jitter;
    if (stall > 0 && at % 5000 < stall) at += stall - (at % 5000);
    lastAt = Math.max(lastAt, at);
    queue.push({ at: lastAt, rec: sampleAt(1, k * 50, k) });
  }
  view.begin(1);
  const meter = new JumpMeter(VIEW_RESIDUAL_LIMIT);
  const err = new ErrorStats();
  const p = { x: 0, z: 0, vx: 0, vz: 0 };
  let qi = 0;
  for (let now = 0; now < seconds * 1000; now += FRAME_MS) {
    while (qi < queue.length && queue[qi].at <= now) view.push(queue[qi++].rec, now);
    const playback = view.frame(now, FRAME_MS, all);
    if (!view.drawn[1] || now < 1000) continue;
    const pose = view.poses[1];
    meter.observe(pose, playback, 1, true, now);
    truth(playback, p);
    err.add(Math.hypot(pose.px - p.x, pose.pz - p.z));
  }
  return { meter, err };
}

describe('PlaybackView (the rider and spectator timeline)', () => {
  it('draws a car smoothly on the playback timeline through jitter and stalls (with the test stand-ins)', () => {
    const view = new PlaybackView(standIns, 2000);
    const { meter, err } = run(view, 30, 150, 50, 200);
    expect(meter.frames).toBeGreaterThan(29 * 60 - 5);
    expect(meter.maxResidual).toBeLessThan(VIEW_RESIDUAL_LIMIT);
    expect(err.quantile(0.95)).toBeLessThan(0.3);
    expect(view.delayMs).toBeGreaterThanOrEqual(MIN_PLAYBACK_DELAY_MS);
    expect(view.delayMs).toBeLessThanOrEqual(STAND_IN_MAX_DELAY_MS);
    expect(view.error).toBeNull();
  });

  it('the residual and the near-miss error catch a tracker that lags or jumps', () => {
    let calls = 0;
    const lagging: PlaybackDeps = {
      createPlaybackClock: () => new StandInPlaybackClock(),
      createInterpolatedTracker: () => {
        const inner = new StandInInterpolatedTracker();
        return {
          get lastRunMs() { return inner.lastRunMs; },
          push: (r) => inner.push(r),
          reset: () => inner.reset(),
          sample: (t, out) => {
            const ok = inner.sample(t - 30, out); // 30 ms behind: 1.2 m at 40 m/s
            if (++calls % 500 === 0) out.pz += 1;
            return ok;
          },
        };
      },
    };
    const { meter, err } = run(new PlaybackView(lagging, 2000), 20, 150, 50, 0);
    expect(err.quantile(0.95)).toBeGreaterThan(1);
    expect(meter.maxResidual).toBeGreaterThan(0.9);
    expect(meter.overLimit).toBeGreaterThan(0);
  });

  it("draws the cars at run time 0 during the countdown and ignores the previous run's late frames", () => {
    const view = new PlaybackView(standIns, 2000);
    expect(view.begin(3)).toBe(true);
    view.push(sampleAt(2, 0, 1), -1500);
    expect(view.frame(-1500, FRAME_MS, all)).toBeLessThan(0);
    expect(view.drawn[2]).toBe(true);
    expect(view.poses[2].pz).toBeCloseTo(0, 6);
    view.push(sampleAt(4, 40_000, 9), 200); // from a longer earlier run
    view.frame(200, FRAME_MS, all);
    expect(view.drawn[4]).toBe(false);
    expect(view.pushed).toBe(1);
  });

  it('notes a long silence in a car\'s samples (a hidden or dropped player) for the stated exclusion', () => {
    const view = new PlaybackView(standIns, 2000);
    view.begin(1);
    for (let k = 0; k <= 20; k++) view.push(sampleAt(3, k * 50, k), k * 50 + 150);
    view.push(sampleAt(3, 9000, 200), 9150);
    expect(view.inGap(3, 1000)).toBe(false);
    expect(view.inGap(3, 1001)).toBe(true);
    expect(view.inGap(3, 9000)).toBe(true);
    expect(view.inGap(3, 9001)).toBe(false);
    expect(view.inGap(2, 5000)).toBe(false);
    view.begin(2); // a new run forgets it
    expect(view.inGap(3, 5000)).toBe(false);
  });

  it("records once, clearly, that the real timeline is not there yet (workstream B's placeholders throw)", () => {
    const view = new PlaybackView({ createPlaybackClock, createInterpolatedTracker: createInterpolatedCarTracker }, 2000);
    let threw = false;
    try {
      createPlaybackClock();
    } catch {
      threw = true;
    }
    if (!threw) return; // workstream B is merged: nothing to report
    expect(view.begin(1)).toBe(false);
    expect(view.error).toMatch(/^createPlaybackClock: .*not implemented/);
    view.push(sampleAt(1, 100, 1), 300);
    expect(Number.isNaN(view.frame(300, FRAME_MS, all))).toBe(true);
    expect(view.drawn.some((d) => d)).toBe(false);
  });
});
