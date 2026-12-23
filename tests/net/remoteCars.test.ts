import { describe, expect, it } from 'vitest';
import {
  createRemoteCarTracker, GLIDE_TAU_MS, MAX_CORRECTION_SPEED, MAX_EXTRAPOLATION_MS, MAX_FRAME_DEVIATION_M, SNAP_AFTER_SILENCE_MS,
  SNAP_DISTANCE_M,
} from '../../src/net/remoteCars';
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

describe('RemoteCarTracker', () => {
  it('has no pose before the first sample', () => {
    const t = createRemoteCarTracker();
    expect(t.lastRunMs).toBe(-Infinity);
    expect(t.sample(0, newPose())).toBe(false);
  });

  it('extrapolates the newest sample to the present with its velocity', () => {
    const t = createRemoteCarTracker();
    t.push(straight(1000, 60));
    expect(t.lastRunMs).toBe(1000);
    const out = newPose();
    expect(t.sample(1100, out)).toBe(true);
    expect(out.pz).toBeCloseTo(44, 9);
    expect(out.px).toBeCloseTo(0, 9);
    expect(out.py).toBeCloseTo(0.5, 9);
    expect(out.vz).toBe(40);
    expect(out.steer).toBe(0.25);
    expect(out.stale).toBe(false);
  });

  it('extrapolates backwards for a sample stamped slightly ahead of the local run time', () => {
    const t = createRemoteCarTracker();
    t.push(straight(1000, 60));
    const out = newPose();
    t.sample(950, out);
    expect(out.pz).toBeCloseTo(38, 9);
  });

  it('extrapolates at full speed for 250 ms, then glides to a stop and reports stale', () => {
    const t = createRemoteCarTracker();
    t.push(straight(1000, 60));
    const out = newPose();
    t.sample(1000 + MAX_EXTRAPOLATION_MS, out);
    expect(out.stale).toBe(false);
    expect(out.pz).toBeCloseTo(40 + 40 * 0.25, 9);
    expect(out.vz).toBe(40);
    t.sample(1000 + MAX_EXTRAPOLATION_MS + 1, out);
    expect(out.stale).toBe(true);
    // Past the cap the velocity decays with GLIDE_TAU_MS: distance v * tau * (1 - e^(-t / tau)).
    const glide = (ms: number) => 40 * GLIDE_TAU_MS / 1000 * (1 - Math.exp(-ms / GLIDE_TAU_MS));
    for (let ms = 50; ms <= 400; ms += 50) t.sample(1000 + MAX_EXTRAPOLATION_MS + ms, out); // (in one frame of 0.4 s it would run into the cap)
    expect(out.pz).toBeCloseTo(50 + glide(400), 9);
    expect(out.vz).toBeCloseTo(40 * Math.exp(-400 / GLIDE_TAU_MS), 9);
    t.sample(9000, out);
    expect(out.stale).toBe(true);
    expect(out.pz).toBeCloseTo(50 + 40 * GLIDE_TAU_MS / 1000, 6);
    expect(out.vz).toBeCloseTo(0, 6);
  });

  it('glides from the sample itself while the PAUSED flag is set', () => {
    const t = createRemoteCarTracker();
    const r = straight(1000, 60);
    r.flags = CAR_FLAG.PAUSED | CAR_FLAG.GHOST;
    r.wy = 1;
    t.push(r);
    const out = newPose();
    t.sample(1200, out);
    const k = GLIDE_TAU_MS / 1000 * (1 - Math.exp(-200 / GLIDE_TAU_MS));
    expect(out.pz).toBeCloseTo(40 + 40 * k, 9);
    expect(out.vz).toBeCloseTo(40 * Math.exp(-200 / GLIDE_TAU_MS), 9);
    // Angular velocity decays the same way.
    expect(out.qy).toBeCloseTo(Math.sin(k / 2), 9);
    expect(out.stale).toBe(false);
    expect(out.flags).toBe(CAR_FLAG.PAUSED | CAR_FLAG.GHOST);
    t.sample(1000 + MAX_EXTRAPOLATION_MS + 1, out);
    expect(out.stale).toBe(true);
  });

  it('rotates the extrapolated orientation by the angular velocity', () => {
    const t = createRemoteCarTracker();
    const r = straight(0, 0);
    r.wy = 1; // 1 rad/s yaw, world frame
    t.push(r);
    const out = newPose();
    t.sample(100, out);
    expect(out.qy).toBeCloseTo(Math.sin(0.05), 9);
    expect(out.qw).toBeCloseTo(Math.cos(0.05), 9);
    expect(out.qx).toBeCloseTo(0, 9);
    expect(out.qz).toBeCloseTo(0, 9);
  });

  it('keeps its own copy of the pushed record', () => {
    const t = createRemoteCarTracker();
    const r = straight(1000, 60);
    t.push(r);
    r.pz = 9999; r.runMs = 5000; r.tick = 999;
    const out = newPose();
    t.sample(1000, out);
    expect(out.pz).toBeCloseTo(40, 9);
    expect(t.lastRunMs).toBe(1000);
  });

  it('accepts a PAUSED frame with the same tick and run time as the frame before it', () => {
    // The game's last frame on hiding a tab can go out in the same step as a regular one.
    const t = createRemoteCarTracker();
    const out = newPose();
    t.push(straight(1000, 60));
    t.sample(1000, out);
    expect(out.flags).toBe(0);
    const paused = straight(1000, 60);
    paused.flags = CAR_FLAG.PAUSED | CAR_FLAG.GHOST;
    t.push(paused);
    t.sample(1100, out);
    expect(out.flags).toBe(CAR_FLAG.PAUSED | CAR_FLAG.GHOST);
    // The car glides now instead of running on at full speed (the difference is being smoothed in).
    expect(out.vz).toBeLessThan(40);
    // A true duplicate (same tick, run time and flags) is still dropped, and so is an older one.
    const before = { ...out };
    t.push(paused);
    t.push(straight(950, 57));
    t.sample(1100, out);
    expect(out).toEqual(before);
  });

  it('drops an exact duplicate without disturbing the drawn car', () => {
    const t = createRemoteCarTracker();
    const out = newPose();
    t.push(straight(1000, 60));
    t.sample(1050, out);
    const a = out.pz;
    t.push(straight(1000, 60));
    t.sample(1050, out);
    expect(out.pz).toBe(a);
  });

  it('ignores duplicate and older ticks, across the u16 wrap', () => {
    const t = createRemoteCarTracker();
    t.push(straight(1000, 65530));
    t.push(straight(1050, 65533));
    t.push(straight(1100, 0)); // wrapped: newer
    expect(t.lastRunMs).toBe(1100);
    t.push(straight(1050, 65533)); // older, late
    t.push(straight(1100, 0)); // duplicate
    expect(t.lastRunMs).toBe(1100);
    t.push(straight(1150, 3));
    expect(t.lastRunMs).toBe(1150);
  });

  it('accepts a newer run time on an unchanged tick (frozen step counter)', () => {
    const t = createRemoteCarTracker();
    t.push(straight(1000, 60));
    t.push(straight(1050, 60));
    expect(t.lastRunMs).toBe(1050);
    t.push(straight(1020, 60));
    expect(t.lastRunMs).toBe(1050);
  });

  it('follows a sender whose tick counter restarted (consecutive older ticks)', () => {
    const t = createRemoteCarTracker();
    t.push(straight(60000, 40000));
    let accepted = false;
    for (let i = 1; i <= 10 && !accepted; i++) {
      t.push(straight(60000 + 50 * i, 3 * i));
      accepted = t.lastRunMs > 60000;
    }
    expect(accepted).toBe(true);
    t.push(straight(61000, 100));
    expect(t.lastRunMs).toBe(61000);
  });

  it('hides a correction behind a decaying offset instead of snapping', () => {
    const t = createRemoteCarTracker();
    const out = newPose();
    let tick = 0;
    for (let ms = 0; ms <= 1000; ms += 50) t.push(straight(ms, tick += 3));
    t.sample(1000, out);
    expect(out.px).toBeCloseTo(0, 9);
    // The next sample says the car is really 0.3 m to the side.
    t.push(straight(1050, tick += 3, 40, 0.3));
    t.sample(1050, out);
    expect(Math.abs(out.px)).toBeLessThan(0.01); // continuous at the moment of the correction
    let prev = out.px;
    for (let f = 1; f <= 18; f++) {
      t.sample(1050 + f * 1000 / 60, out);
      expect(out.px).toBeGreaterThanOrEqual(prev - 1e-9); // moves monotonically towards the truth
      expect(out.px).toBeLessThanOrEqual(0.3 + 1e-9);
      prev = out.px;
      // About 150 ms later the correction is (nearly) done; 300 ms later it is gone.
      if (f === 9) expect(out.px).toBeGreaterThan(0.3 * 0.94);
    }
    expect(out.px).toBeGreaterThan(0.3 * 0.995);
  });

  it('catches up a large correction at a limited speed instead of snapping', () => {
    const t = createRemoteCarTracker();
    const out = newPose();
    t.push(straight(0, 0));
    t.sample(0, out);
    // No samples for 1 s: the car glides; then they flow again, 20 ms after they are sent.
    t.sample(1000, out);
    expect(out.stale).toBe(true);
    const glided = out.pz;
    t.push(straight(1000, 60));
    t.sample(1000, out);
    expect(out.pz).toBeCloseTo(glided, 6); // continuous: the 16 m error is kept as an offset
    expect(40 - glided).toBeGreaterThan(15);
    let prevZ = out.pz;
    let maxStep = 0;
    for (let f = 1; f <= 180; f++) {
      const now = 1000 + f * 1000 / 60;
      const sent = Math.floor((now - 20) / 50) * 50;
      if (sent > 1000) t.push(straight(sent, sent / 50 * 3));
      t.sample(now, out);
      maxStep = Math.max(maxStep, out.pz - prevZ);
      prevZ = out.pz;
    }
    // 0.67 m of driving per frame plus at most MAX_CORRECTION_SPEED of catch-up.
    expect(maxStep).toBeLessThanOrEqual(40 / 60 + MAX_CORRECTION_SPEED / 60 + 1e-6);
    expect(maxStep).toBeGreaterThan(40 / 60 + 0.5 * MAX_CORRECTION_SPEED / 60);
    // Caught up within 3 s.
    expect(out.pz).toBeCloseTo(40 * (1000 + 180 * 1000 / 60) / 1000, 2);
  });

  it('smooths a pause that arrives while the car was extrapolated ahead (no jump back)', () => {
    const t = createRemoteCarTracker();
    const out = newPose();
    let tick = 0;
    // 35 m/s, samples arriving 200 ms late.
    for (let ms = 0; ms <= 1000; ms += 50) t.push(straight(ms, tick += 3, 35));
    t.sample(1200, out);
    let prevZ = out.pz;
    // The car pauses at 1050 and brakes at 8 m/s^2; its samples keep coming 200 ms late.
    let maxBack = 0, maxStep = 0;
    for (let f = 1; f <= 600; f++) {
      const now = 1200 + f * 1000 / 60;
      const sent = Math.floor((now - 200) / 50) * 50;
      if (sent > 1000) {
        const tb = (sent - 1050) / 1000;
        const v = Math.max(0, 35 - 8 * tb);
        const r = straight(sent, 0, 35);
        r.tick = 63 + (sent - 1000) / 50 * 3;
        r.pz = 35 * 1.05 + (v > 0 ? 35 * tb - 4 * tb * tb : 35 * 35 / 16);
        r.vz = v;
        r.flags = CAR_FLAG.PAUSED;
        t.push(r);
      }
      t.sample(now, out);
      maxStep = Math.max(maxStep, Math.abs(out.pz - prevZ));
      maxBack = Math.max(maxBack, prevZ - out.pz);
      prevZ = out.pz;
    }
    expect(maxStep).toBeLessThanOrEqual(1);
    // At most a few centimetres back at the very end, where the glide overshoots the hard braking.
    expect(maxBack).toBeLessThan(0.2);
    // It ends up where the car stopped.
    expect(out.pz).toBeCloseTo(35 * 1.05 + 35 * 35 / 16, 1);
  });

  it(`snaps a correction over ${SNAP_DISTANCE_M} m (a teleport)`, () => {
    const t = createRemoteCarTracker();
    const out = newPose();
    t.push(straight(0, 0));
    t.sample(0, out);
    t.push(straight(50, 3, 40, SNAP_DISTANCE_M + 5));
    t.sample(50, out);
    expect(out.px).toBeCloseTo(SNAP_DISTANCE_M + 5, 9);
  });

  it('smooths a 20 m sideways correction instead of snapping it', () => {
    const t = createRemoteCarTracker();
    const out = newPose();
    t.push(straight(0, 0));
    t.sample(0, out);
    t.push(straight(50, 3, 40, 20));
    t.sample(50, out);
    expect(out.px).toBeCloseTo(0, 6);
    t.sample(50 + 1000 / 60, out);
    expect(out.px).toBeGreaterThan(0);
    expect(out.px).toBeLessThanOrEqual(MAX_CORRECTION_SPEED / 60 + 1e-9);
  });

  it(`snaps to the first sample after more than ${SNAP_AFTER_SILENCE_MS} ms without samples`, () => {
    const t = createRemoteCarTracker();
    const out = newPose();
    t.push(straight(0, 0));
    for (let ms = 0; ms <= SNAP_AFTER_SILENCE_MS + 100; ms += 100) t.sample(ms, out);
    t.push(straight(SNAP_AFTER_SILENCE_MS + 50, 200));
    t.sample(SNAP_AFTER_SILENCE_MS + 100, out);
    expect(out.pz).toBeCloseTo(40 * (SNAP_AFTER_SILENCE_MS + 100) / 1000, 6);
    expect(out.stale).toBe(false);
  });

  /**
   * The viewer hides its tab for 5 s: no sample() calls while samples keep arriving at 20 Hz, then the
   * viewer's run clock jumps 5 s on its first frame back (or one frame later). Only the frame(s) where
   * the clock jumps may snap; every frame after must stay within 0.9 m of the car's reported motion.
   */
  for (const [label, firstBackAtOldTime, latency, stallMs] of [
    ['clock jumps on the first frame back, 150 ms latency', false, 150, 0],
    ['clock jumps one frame after coming back, 150 ms latency', true, 150, 0],
    ['clock jumps on the first frame back, 450 ms latency', false, 450, 0],
    ['clock jumps one frame after coming back, 450 ms latency', true, 450, 0],
    // The incoming link stalls just as the viewer comes back: the next sample arrives 300 ms later.
    ['clock jumps one frame after coming back, 300 ms stall on the way in', true, 300, 300],
    ['clock jumps on the first frame back, 300 ms stall on the way in', false, 300, 300],
  ] as const) {
    it(`stays smooth after the viewer comes back from a 5 s hide (${label})`, () => {
      const t = createRemoteCarTracker();
      const out = newPose();
      const speed = 45;
      const carAt = (ms: number) => straight(ms, Math.round(ms * 0.06), speed, 3.7 * Math.sin(ms / 1500));
      const sampleAt = (ms: number) => {
        const r = carAt(ms);
        r.vx = 3.7 / 1.5 * Math.cos(ms / 1500);
        return r;
      };
      let nextSend = 0;
      let stallUntil = -1;
      const deliver = (now: number) => {
        if (now < stallUntil) return;
        while (nextSend + latency <= now) {
          t.push(sampleAt(nextSend));
          nextSend += 50;
        }
      };
      const frame = 1000 / 60;
      let now = 0;
      for (; now < 5000; now += frame) {
        deliver(now);
        t.sample(now, out);
      }
      const hideEnd = now + 5000;
      for (let wall = now; wall < hideEnd; wall += frame) deliver(wall); // hidden: samples only
      if (stallMs > 0) stallUntil = hideEnd + stallMs;
      const frames: number[] = [];
      if (firstBackAtOldTime) frames.push(now + frame); // run clock not caught up yet
      for (let k = 0; k < 120; k++) frames.push(hideEnd + k * frame);
      let prev: RemotePose | null = null;
      let prevNow = 0;
      let maxResidual = 0;
      frames.forEach((fnow, i) => {
        deliver(i === 0 && firstBackAtOldTime ? hideEnd : fnow);
        t.sample(fnow, out);
        // Frames where the viewer's own clock jumps are excluded (the tracker may snap there).
        const jumpFrame = i === 0 || (firstBackAtOldTime && i === 1);
        if (prev && !jumpFrame) {
          const dt = (fnow - prevNow) / 1000;
          maxResidual = Math.max(maxResidual, Math.hypot(
            out.px - prev.px - 0.5 * (prev.vx + out.vx) * dt,
            out.py - prev.py - 0.5 * (prev.vy + out.vy) * dt,
            out.pz - prev.pz - 0.5 * (prev.vz + out.vz) * dt));
        }
        prev = { ...out };
        prevNow = fnow;
      });
      expect(maxResidual).toBeLessThanOrEqual(0.9);
      // And it is where the car is (extrapolated over the latency).
      const truth = carAt(prevNow);
      expect(Math.hypot(out.px - truth.px, out.pz - truth.pz)).toBeLessThan(latency > 250 ? 6 : 0.5);
    });
  }

  it('never moves the drawn car more than 0.9 m off its reported motion in one frame, even at 15 fps', () => {
    const t = createRemoteCarTracker();
    const out = newPose();
    t.push(straight(0, 0, 50));
    t.sample(0, out);
    // Samples stop for 900 ms, then flow again 20 ms late: a large correction at 15 fps.
    t.sample(900, out);
    let prev = { ...out };
    let prevNow = 900;
    let maxResidual = 0;
    for (let f = 1; f <= 60; f++) {
      const now = 900 + f * 1000 / 15;
      for (let sent = Math.max(950, Math.floor((prevNow - 20) / 50) * 50 + 50); sent <= now - 20; sent += 50) {
        t.push(straight(sent, sent / 50 * 3, 50));
      }
      t.sample(now, out);
      const dt = (now - prevNow) / 1000;
      maxResidual = Math.max(maxResidual, Math.abs(out.pz - prev.pz - 0.5 * (prev.vz + out.vz) * dt));
      prev = { ...out };
      prevNow = now;
    }
    expect(maxResidual).toBeLessThanOrEqual(MAX_FRAME_DEVIATION_M + 1e-9);
    expect(maxResidual).toBeGreaterThan(MAX_FRAME_DEVIATION_M * 0.9); // the cap was what limited it
    // The correction was delayed, not lost: the car ends up where it is.
    expect(out.pz).toBeCloseTo(50 * prevNow / 1000, 1);
  });

  it('smooths an orientation correction too', () => {
    const t = createRemoteCarTracker();
    const out = newPose();
    t.push(straight(0, 0));
    t.sample(0, out);
    const r = straight(50, 3);
    r.qy = Math.sin(0.1); r.qw = Math.cos(0.1); // 0.2 rad yaw
    t.push(r);
    t.sample(50, out);
    expect(Math.abs(out.qy)).toBeLessThan(1e-6);
    t.sample(400, out);
    expect(out.qy).toBeCloseTo(Math.sin(0.1), 3);
    expect(Math.hypot(out.qx, out.qy, out.qz, out.qw)).toBeCloseTo(1, 9);
  });

  it('reset() forgets everything', () => {
    const t = createRemoteCarTracker();
    t.push(straight(1000, 60));
    t.reset();
    expect(t.lastRunMs).toBe(-Infinity);
    expect(t.sample(1000, newPose())).toBe(false);
    // A new run's samples (lower tick, lower run time) are accepted at once.
    t.push(straight(-2000, 0));
    expect(t.lastRunMs).toBe(-2000);
  });

  it('does not allocate in sample() or push()', () => {
    const t = createRemoteCarTracker();
    const out = newPose();
    const rec = straight(0, 0);
    // Frame times, pre-boxed: an array with a non-number in it keeps generic elements, so reading a
    // time hands sample() an existing heap number. A fresh double passed into a call is boxed on the
    // caller's side, which would hide whether sample() itself allocates.
    const frames = 60000;
    const times: unknown[] = ['generic elements'];
    for (let i = 1; i <= frames; i++) times.push(i * 1000 / 60 + 0.25);
    let n = 0;
    let tick = 0;
    const result = measureAllocations(() => {
      n = n % frames + 1;
      const now = times[n] as number;
      // A sample every third frame, a correction every so often, a paused stretch and a stall.
      if (n % 3 === 0 && n % 600 > 30) {
        tick = (tick + 3) & 0xffff;
        rec.runMs = now - 80;
        rec.tick = tick;
        rec.pz = 0.04 * rec.runMs;
        rec.px = (n % 90 === 0) ? 0.4 : 0;
        rec.wy = (n % 7) * 0.01;
        rec.flags = n % 1200 < 100 ? CAR_FLAG.PAUSED : 0;
        t.push(rec);
      }
      t.sample(now, out);
    });
    expect(result.gcEvents).toBe(0);
    expect(result.heapDeltaBytes).toBeLessThan(256 * 1024);
  });
});
