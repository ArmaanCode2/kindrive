import { describe, expect, it } from 'vitest';
import {
  createInterpolatedCarTracker, EXTRAPOLATE_LIMIT_MS, HOLD_TAU_MS, MAX_FRAME_DEVIATION_M, MAX_HERMITE_GAP_MS,
} from '../../src/net/interpolatedCars';
import { SNAP_AFTER_SILENCE_MS, SNAP_DISTANCE_M, TICK_RESTART_STREAK } from '../../src/net/remoteCars';
import { newCarStateRecord } from '../../src/net/codec';
import { CAR_FLAG } from '../../src/net/protocol';
import type { CarStateRecord, RemotePose } from '../../src/net/contracts';
import { measureAllocations } from './alloc';

function newPose(): RemotePose {
  return { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false };
}

/** A car driving straight down +z at `speed`, sampled at run time `runMs`. */
function straight(runMs: number, tick: number, speed = 40, x = 0): CarStateRecord {
  const r = newCarStateRecord();
  r.runMs = runMs;
  r.tick = tick & 0xffff;
  r.px = x; r.py = 0.5; r.pz = speed * runMs / 1000;
  r.vz = speed;
  r.steer = 0.25;
  return r;
}

/** A car accelerating along +z: z = 10 t + 1.5 t^2 (t in s), so its velocity is 10 + 3 t. */
function accelerating(runMs: number, tick: number): CarStateRecord {
  const r = newCarStateRecord();
  const t = runMs / 1000;
  r.runMs = runMs;
  r.tick = tick;
  r.pz = 10 * t + 1.5 * t * t;
  r.vz = 10 + 3 * t;
  r.px = 2 * t * t * t; // a cubic sideways drift: Hermite is exact up to cubics
  r.vx = 6 * t * t;
  return r;
}

function yawSample(runMs: number, tick: number, yaw: number, flip = false): CarStateRecord {
  const r = straight(runMs, tick);
  const s = flip ? -1 : 1;
  r.qy = s * Math.sin(yaw / 2);
  r.qw = s * Math.cos(yaw / 2);
  return r;
}

function yawOf(p: RemotePose): number {
  return 2 * Math.atan2(p.qy, p.qw);
}

describe('InterpolatedCarTracker', () => {
  it('has no pose before the first sample', () => {
    const t = createInterpolatedCarTracker();
    expect(t.lastRunMs).toBe(-Infinity);
    expect(t.sample(0, newPose())).toBe(false);
  });

  it.each([30, 500, -300])('somewhere else from a moment on (%i m): seen where it was until then, and at once where it is after it', (away) => {
    const t = createInterpolatedCarTracker(), out = newPose(), there = (ms: number, tick: number) => { const s = straight(ms, tick); s.pz += away; return s; };
    for (let k = 0; k <= 10; k++) t.push(straight(1000 + 50 * k, 500 + k));
    t.sample(1200, out);
    t.newLife(1520);
    for (let k = 0; k <= 6; k++) t.push(there(1560 + 50 * k, 3 + k)); // (the page was opened again: its ticks begin anew)
    for (let ms = 1216; ms < 1850; ms += 16) {
      expect(t.sample(ms, out)).toBe(true);
      expect(Math.abs(out.pz - straight(ms, 0).pz - (ms < 1520 ? 0 : away)), `${ms} ms`).toBeLessThan(0.05);
      expect(out.stale).toBe(false);
    }
  });

  it('returns the sample itself at its run time', () => {
    const t = createInterpolatedCarTracker();
    t.push(straight(1000, 60));
    t.push(straight(1050, 63));
    const out = newPose();
    expect(t.sample(1000, out)).toBe(true);
    expect(out.pz).toBeCloseTo(40, 9);
    expect(out.py).toBeCloseTo(0.5, 9);
    expect(out.vz).toBeCloseTo(40, 9);
    expect(out.steer).toBe(0.25);
    expect(out.stale).toBe(false);
    expect(t.lastRunMs).toBe(1050);
  });

  it('interpolates between the two samples around the playback time (Hermite, exact for cubics)', () => {
    const t = createInterpolatedCarTracker();
    for (let k = 0; k <= 10; k++) t.push(accelerating(1000 + 50 * k, k));
    const out = newPose();
    for (let ms = 1000; ms <= 1500; ms += 7) {
      const truth = accelerating(ms, 0);
      t.reset();
      for (let k = 0; k <= 10; k++) t.push(accelerating(1000 + 50 * k, k));
      expect(t.sample(ms, out)).toBe(true);
      expect(out.pz).toBeCloseTo(truth.pz, 9);
      expect(out.px).toBeCloseTo(truth.px, 9);
      // The reported velocity is the curve's derivative.
      expect(out.vz).toBeCloseTo(truth.vz, 9);
      expect(out.vx).toBeCloseTo(truth.vx, 9);
    }
  });

  it('slerps the orientation, along the shorter way even when a sample comes as -q', () => {
    const t = createInterpolatedCarTracker();
    t.push(yawSample(1000, 1, 0));
    t.push(yawSample(1050, 2, 0.2, true));
    const out = newPose();
    t.sample(1025, out);
    expect(yawOf(out) * Math.sign(out.qw)).toBeCloseTo(0.1, 9);
    expect(Math.hypot(out.qx, out.qy, out.qz, out.qw)).toBeCloseTo(1, 12);
    t.sample(1040, out);
    expect(Math.abs(2 * Math.atan2(Math.abs(out.qy), Math.abs(out.qw)))).toBeCloseTo(0.16, 9);
  });

  it('takes flags and steering from the playback time, not from the newest sample', () => {
    const t = createInterpolatedCarTracker();
    const a = straight(1000, 1);
    a.steer = 0;
    const b = straight(1050, 2);
    b.steer = 1;
    b.flags = CAR_FLAG.BRAKING;
    t.push(a);
    t.push(b);
    const out = newPose();
    t.sample(1010, out);
    expect(out.flags).toBe(0);
    expect(out.steer).toBeCloseTo(0.2, 9);
    t.sample(1050, out);
    expect(out.flags).toBe(CAR_FLAG.BRAKING);
    expect(out.steer).toBe(1);
  });

  it(`extrapolates past the newest sample for ${EXTRAPOLATE_LIMIT_MS} ms, then holds it (stale) without stopping dead`, () => {
    const t = createInterpolatedCarTracker();
    t.push(straight(950, 1));
    t.push(straight(1000, 2));
    const out = newPose();
    t.sample(1000 + EXTRAPOLATE_LIMIT_MS, out);
    expect(out.pz).toBeCloseTo(40 + 40 * EXTRAPOLATE_LIMIT_MS / 1000, 9);
    expect(out.vz).toBeCloseTo(40, 9);
    expect(out.stale).toBe(false);
    const fresh = createInterpolatedCarTracker();
    fresh.push(straight(950, 1));
    fresh.push(straight(1000, 2));
    // Past the limit the velocity decays with HOLD_TAU_MS: the car comes to rest v * tau further.
    let prevZ = -Infinity;
    for (let ms = 1000 + EXTRAPOLATE_LIMIT_MS + 1; ms < 4000; ms += 16) {
      fresh.sample(ms, out);
      expect(out.stale).toBe(true);
      const g = ms - 1000 - EXTRAPOLATE_LIMIT_MS;
      expect(out.vz).toBeCloseTo(40 * Math.exp(-g / HOLD_TAU_MS), 9);
      expect(out.pz).toBeCloseTo(44 + 40 * HOLD_TAU_MS / 1000 * (1 - Math.exp(-g / HOLD_TAU_MS)), 9);
      expect(out.pz).toBeGreaterThanOrEqual(prevZ);
      prevZ = out.pz;
    }
    expect(out.pz).toBeCloseTo(44 + 40 * HOLD_TAU_MS / 1000, 4);
    expect(out.vz).toBeCloseTo(0, 4);
  });

  it('holds a PAUSED newest sample in place (a hidden tab runs no physics), whatever velocity it carries', () => {
    const t = createInterpolatedCarTracker();
    const p = straight(1000, 2);
    p.flags = CAR_FLAG.PAUSED | CAR_FLAG.GHOST;
    t.push(straight(950, 1));
    t.push(p);
    const out = newPose();
    t.sample(1050, out);
    expect(out.flags).toBe(CAR_FLAG.PAUSED | CAR_FLAG.GHOST);
    expect(out.vz).toBe(0);
    expect(out.pz).toBeCloseTo(40, 9);
    expect(out.stale).toBe(false);
    t.sample(1000 + EXTRAPOLATE_LIMIT_MS + 1, out);
    expect(out.stale).toBe(true);
    expect(out.pz).toBeCloseTo(40, 9);
    t.sample(6000, out);
    expect(out.pz).toBeCloseTo(40, 9);
    expect(out.vz).toBe(0);
  });

  it('places the car back along its velocity before the oldest sample, picking up speed smoothly', () => {
    const t = createInterpolatedCarTracker();
    t.push(straight(1000, 1));
    const out = newPose();
    t.sample(950, out);
    expect(out.pz).toBeCloseTo(38, 9);
    expect(out.vz).toBe(40);
    expect(out.stale).toBe(false);
    // Further back: the mirror image of the hold, at rest far back and accelerating towards the
    // sample, never further back than v * (limit + HOLD_TAU_MS).
    const u = createInterpolatedCarTracker();
    u.push(straight(1000, 1));
    let prevZ = -Infinity, prevV = 0, prevMs = 0;
    for (let ms = 0; ms <= 1000; ms += 16) {
      u.sample(ms, out);
      const g = 1000 - EXTRAPOLATE_LIMIT_MS - ms;
      const vk = g > 0 ? Math.exp(-g / HOLD_TAU_MS) : 1;
      expect(out.vz).toBeCloseTo(40 * vk, 9);
      expect(out.pz).toBeGreaterThanOrEqual(40 - 40 * (EXTRAPOLATE_LIMIT_MS + HOLD_TAU_MS) / 1000 - 1e-9);
      expect(out.pz).toBeGreaterThanOrEqual(prevZ);
      if (prevMs) expect(Math.abs(out.pz - prevZ - 0.5 * (prevV + out.vz) * (ms - prevMs) / 1000)).toBeLessThan(0.01);
      prevZ = out.pz; prevV = out.vz; prevMs = ms;
    }
  });

  it('keeps its own copy of the pushed record', () => {
    const t = createInterpolatedCarTracker();
    const r = straight(1000, 60);
    t.push(r);
    r.pz = 9999; r.runMs = 5000; r.tick = 999;
    const out = newPose();
    t.sample(1000, out);
    expect(out.pz).toBeCloseTo(40, 9);
    expect(t.lastRunMs).toBe(1000);
  });

  it('ignores duplicate and older ticks, across the u16 wrap', () => {
    const t = createInterpolatedCarTracker();
    t.push(straight(1000, 65530));
    t.push(straight(1050, 65533));
    t.push(straight(1100, 0)); // wrapped: newer
    expect(t.lastRunMs).toBe(1100);
    const out = newPose();
    t.sample(1075, out);
    const before = { ...out };
    t.push(straight(1050, 65533)); // older, late
    t.push(straight(1100, 0)); // duplicate
    const odd = straight(1075, 65535); // out of order: an older tick, even if its run time fits in between
    odd.px = 5;
    t.push(odd);
    expect(t.lastRunMs).toBe(1100);
    t.sample(1075, out);
    expect(out).toEqual(before);
    t.push(straight(1150, 3));
    expect(t.lastRunMs).toBe(1150);
  });

  it('accepts a newer run time on an unchanged tick (frozen step counter), but not an older one', () => {
    const t = createInterpolatedCarTracker();
    t.push(straight(1000, 60));
    t.push(straight(1050, 60));
    expect(t.lastRunMs).toBe(1050);
    t.push(straight(1020, 60));
    expect(t.lastRunMs).toBe(1050);
  });

  it('takes a PAUSED frame with the same tick and run time in place of the frame before it', () => {
    // The game's last frame on hiding a tab can go out in the same step as a regular one.
    const t = createInterpolatedCarTracker();
    const out = newPose();
    t.push(straight(950, 57));
    t.push(straight(1000, 60));
    t.sample(1000, out);
    expect(out.flags).toBe(0);
    const paused = straight(1000, 60);
    paused.flags = CAR_FLAG.PAUSED | CAR_FLAG.GHOST;
    t.push(paused);
    expect(t.lastRunMs).toBe(1000);
    t.sample(1001, out);
    expect(out.flags).toBe(CAR_FLAG.PAUSED | CAR_FLAG.GHOST);
    expect(Number.isFinite(out.pz)).toBe(true);
    // Between the two remaining samples the interpolation is unaffected (no zero-length segment).
    const u = createInterpolatedCarTracker();
    u.push(straight(950, 57));
    u.push(straight(1000, 60));
    u.push(paused);
    u.sample(975, out);
    expect(out.pz).toBeCloseTo(39, 9);
    // A true duplicate (same tick, run time and flags) is still dropped.
    u.push(paused);
    u.sample(990, out);
    expect(out.pz).toBeCloseTo(39.6, 9);
  });

  it('follows a sender whose tick counter restarted (consecutive older ticks), starting over from there', () => {
    const t = createInterpolatedCarTracker();
    // From tick 20003, ticks 3, 6, 9... are older (u16 half-range rule).
    t.push(straight(60000, 20000));
    t.push(straight(60050, 20003));
    let accepted = 0;
    for (let i = 1; i <= TICK_RESTART_STREAK + 2 && !accepted; i++) {
      t.push(straight(70000 + 50 * i, 3 * i, 40, 1));
      if (t.lastRunMs >= 70000) accepted = i;
    }
    expect(accepted).toBe(TICK_RESTART_STREAK);
    t.push(straight(70000 + 50 * (accepted + 1), 3 * (accepted + 1), 40, 1));
    const out = newPose();
    t.sample(70000 + 50 * accepted + 25, out);
    expect(out.px).toBeCloseTo(1, 9);
    expect(out.pz).toBeCloseTo(40 * (70000 + 50 * accepted + 25) / 1000, 9);
  });

  it('keeps run times increasing when a newer tick carries an earlier run time (sender clock stepped back)', () => {
    const t = createInterpolatedCarTracker();
    t.push(straight(1000, 1));
    t.push(straight(1050, 2));
    t.push(straight(1100, 3));
    t.push(straight(1040, 4)); // replaces 1050 and 1100
    expect(t.lastRunMs).toBe(1040);
    const out = newPose();
    t.sample(1020, out);
    expect(out.pz).toBeCloseTo(40.8, 9);
    t.push(straight(1090, 5));
    t.sample(1065, out);
    expect(Number.isFinite(out.pz)).toBe(true);
  });

  it(`does not interpolate across a gap longer than ${MAX_HERMITE_GAP_MS} ms: holds, then moves on`, () => {
    // A sender that went quiet (hidden tab) and came back stopped 30 m further on.
    const t = createInterpolatedCarTracker();
    t.push(straight(1000, 1));
    const back = straight(4000, 61, 0);
    back.pz = 70;
    t.push(back);
    t.push({ ...back, runMs: 4050, tick: 62 });
    const out = newPose();
    let maxZ = 0;
    for (let ms = 1000; ms < 3990; ms += 16) {
      t.sample(ms, out);
      maxZ = Math.max(maxZ, out.pz);
      if (ms > 1000 + EXTRAPOLATE_LIMIT_MS) expect(out.stale).toBe(true);
    }
    // Held near the old sample (no Hermite overshoot towards or past the new one).
    expect(maxZ).toBeLessThanOrEqual(40 + 40 * (EXTRAPOLATE_LIMIT_MS + HOLD_TAU_MS) / 1000 + 1e-9);
    // Held for more than SNAP_AFTER_SILENCE_MS: the car snaps to the new sample.
    expect(3000).toBeGreaterThan(SNAP_AFTER_SILENCE_MS);
    t.sample(4000, out);
    expect(out.pz).toBeCloseTo(70, 9);
    expect(out.stale).toBe(false);
  });

  it(`snaps across a jump of over ${SNAP_DISTANCE_M} m between samples (a teleport)`, () => {
    const t = createInterpolatedCarTracker();
    t.push(straight(1000, 1));
    t.push(straight(1050, 2));
    t.push(straight(1100, 3, 40, 80)); // 80 m sideways
    t.push(straight(1150, 4, 40, 80));
    const out = newPose();
    t.sample(1040, out);
    t.sample(1056, out);
    t.sample(1072, out);
    t.sample(1100, out);
    expect(out.px).toBeCloseTo(80, 9);
    // No streak across the road while crossing that segment.
    expect(t.sample(1110, out)).toBe(true);
    expect(out.px).toBeCloseTo(80, 9);
  });

  it('spreads the correction when samples arrive after playback ran past the newest one', () => {
    const t = createInterpolatedCarTracker();
    const out = newPose();
    for (let k = 0; k <= 4; k++) t.push(straight(1000 + 50 * k, k, 40, 0));
    // Playback runs 150 ms past the newest sample (a stall): the car is held.
    let ms = 1100;
    let prevZ = 0, prevX = 0, prevVz = 0, prevVx = 0, prevMs = 0;
    const step = () => {
      t.sample(ms, out);
      if (prevMs) {
        const dt = (ms - prevMs) / 1000;
        const res = Math.hypot(out.px - prevX - 0.5 * (prevVx + out.vx) * dt, out.pz - prevZ - 0.5 * (prevVz + out.vz) * dt);
        expect(res).toBeLessThanOrEqual(MAX_FRAME_DEVIATION_M + 1e-9);
      }
      prevX = out.px; prevZ = out.pz; prevVz = out.vz; prevVx = out.vx; prevMs = ms;
      ms += 16;
    };
    while (ms < 1350) step();
    expect(out.stale).toBe(true);
    // The stall releases: the samples the car really sent, 1.5 m to the side as well; then they keep
    // coming 150 ms ahead of playback.
    let k = 5;
    for (; 1000 + 50 * k <= ms + 150; k++) t.push(straight(1000 + 50 * k, k, 40, 1.5));
    for (let i = 0; i < 60; i++) {
      step();
      for (; 1000 + 50 * k <= ms + 150; k++) t.push(straight(1000 + 50 * k, k, 40, 1.5));
    }
    expect(out.stale).toBe(false);
    expect(out.px).toBeCloseTo(1.5, 3);
    expect(out.pz).toBeCloseTo(40 * (ms - 16) / 1000, 3);
  });

  it(`never moves the drawn car more than ${MAX_FRAME_DEVIATION_M} m off its reported motion in one frame, even at 15 fps`, () => {
    const t = createInterpolatedCarTracker();
    const out = newPose();
    for (let k = 0; k <= 4; k++) t.push(straight(50 * k, k));
    const frame = 1000 / 15;
    let ms = 100;
    t.sample(ms, out);
    let prevZ = out.pz, prevV = out.vz;
    // Playback runs 400 ms past the newest sample, then the newer samples arrive.
    for (; ms < 600;) {
      ms += frame;
      t.sample(ms, out);
      expect(Math.abs(out.pz - prevZ - 0.5 * (prevV + out.vz) * frame / 1000)).toBeLessThanOrEqual(MAX_FRAME_DEVIATION_M + 1e-9);
      prevZ = out.pz; prevV = out.vz;
    }
    let k = 5;
    for (; 50 * k <= ms + 150; k++) t.push(straight(50 * k, k));
    let maxDev = 0;
    for (let i = 0; i < 30; i++) {
      ms += frame;
      for (; 50 * k <= ms + 150; k++) t.push(straight(50 * k, k));
      t.sample(ms, out);
      const dev = Math.abs(out.pz - prevZ - 0.5 * (prevV + out.vz) * frame / 1000);
      maxDev = Math.max(maxDev, dev);
      prevZ = out.pz; prevV = out.vz;
    }
    expect(maxDev).toBeGreaterThan(0.2); // there was a correction to spread
    expect(maxDev).toBeLessThanOrEqual(MAX_FRAME_DEVIATION_M + 1e-9);
    expect(out.pz).toBeCloseTo(40 * ms / 1000, 3);
  });

  it('snaps after reset() and after a playback jump of over a second', () => {
    const t = createInterpolatedCarTracker();
    const out = newPose();
    for (let k = 0; k <= 30; k++) t.push(straight(50 * k, k, 40, k === 26 ? 0.3 : 0));
    t.sample(100, out);
    t.sample(1300, out); // over a second later: no smoothing towards it
    expect(out.pz).toBeCloseTo(52, 9);
    expect(out.px).toBeCloseTo(0.3, 9);
    t.reset();
    expect(t.lastRunMs).toBe(-Infinity);
    expect(t.sample(3000, out)).toBe(false);
    t.push(straight(3000, 0, 40, 7));
    t.sample(3000, out);
    expect(out.px).toBeCloseTo(7, 9);
  });

  it('never returns NaN, whatever the samples', () => {
    const t = createInterpolatedCarTracker();
    const out = newPose();
    const z = straight(1000, 1, 0);
    z.qw = 0; // a zero quaternion from a broken sender
    t.push(z);
    t.push(straight(1000.0001, 2, 0));
    t.push(straight(1000.0002, 3, 0));
    for (const ms of [0, 999, 1000, 1000.00005, 1000.00015, 1001, 5000]) {
      t.sample(ms, out);
      for (const v of [out.px, out.py, out.pz, out.qx, out.qy, out.qz, out.qw, out.vx, out.vy, out.vz, out.steer]) {
        expect(Number.isFinite(v)).toBe(true);
      }
    }
  });

  it('does not allocate in push() or sample()', () => {
    const t = createInterpolatedCarTracker();
    const out = newPose();
    const rec = straight(0, 0);
    // Pre-boxed playback times (see remoteCars.test.ts): a fresh double boxed on the caller's side
    // would hide whether sample() itself allocates.
    const frames = 60000;
    const times: unknown[] = ['generic elements'];
    for (let i = 1; i <= frames; i++) times.push(i * 1000 / 60 + 0.25);
    let n = 0;
    let tick = 0;
    const result = measureAllocations(() => {
      n = n % frames + 1;
      if (n === 1) t.reset();
      const now = times[n] as number;
      // A sample every third frame, 150 ms ahead of playback; a stall (playback runs past the newest
      // sample, held, stale) and its release; a paused stretch; a same-tick flag change; a long gap.
      const phase = n % 1200;
      if (n % 3 === 0 && (phase < 300 || phase > 340) && (phase < 900 || phase > 1080)) {
        tick = (tick + 3) & 0xffff;
        rec.runMs = now + 150;
        rec.tick = tick;
        rec.pz = 0.04 * rec.runMs;
        rec.px = (n % 90 === 0) ? 0.4 : 0;
        rec.wy = (n % 7) * 0.01;
        rec.flags = phase > 600 && phase < 700 ? CAR_FLAG.PAUSED : 0;
        t.push(rec);
        if (phase === 651) { rec.flags = CAR_FLAG.PAUSED | CAR_FLAG.GHOST; t.push(rec); }
      }
      t.sample(now, out);
    });
    expect(result.gcEvents).toBe(0);
    expect(result.heapDeltaBytes).toBeLessThan(256 * 1024);
  });
});
