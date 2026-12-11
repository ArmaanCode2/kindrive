import { describe, expect, it } from 'vitest';
import { createRemoteCarTracker, MAX_EXTRAPOLATION_MS, SNAP_DISTANCE_M } from '../../src/net/remoteCars';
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

  it('caps extrapolation at 250 ms, then holds the pose and reports stale', () => {
    const t = createRemoteCarTracker();
    t.push(straight(1000, 60));
    const out = newPose();
    t.sample(1000 + MAX_EXTRAPOLATION_MS, out);
    expect(out.stale).toBe(false);
    expect(out.pz).toBeCloseTo(40 + 40 * 0.25, 9);
    t.sample(1000 + MAX_EXTRAPOLATION_MS + 1, out);
    expect(out.stale).toBe(true);
    t.sample(3000, out);
    expect(out.stale).toBe(true);
    expect(out.pz).toBeCloseTo(50, 9);
  });

  it('does not extrapolate while the PAUSED flag is set', () => {
    const t = createRemoteCarTracker();
    const r = straight(1000, 60);
    r.flags = CAR_FLAG.PAUSED | CAR_FLAG.GHOST;
    t.push(r);
    const out = newPose();
    t.sample(1200, out);
    expect(out.pz).toBeCloseTo(40, 9);
    expect(out.flags).toBe(CAR_FLAG.PAUSED | CAR_FLAG.GHOST);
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

  it('limits how fast a large correction is caught up', () => {
    const t = createRemoteCarTracker();
    const out = newPose();
    t.push(straight(0, 0));
    t.sample(0, out);
    // The sample was frozen at 250 ms; the next one arrives 400 ms later, 6 m further on.
    t.sample(400, out);
    expect(out.stale).toBe(true);
    expect(out.pz).toBeCloseTo(10, 9);
    t.push(straight(400, 24));
    t.sample(400, out);
    expect(out.pz).toBeCloseTo(10, 6);
    let prevZ = out.pz;
    let maxStep = 0;
    for (let f = 1; f <= 120; f++) {
      const now = 400 + f * 1000 / 60;
      // Samples flow normally again, each arriving 20 ms after it was sent.
      const sent = Math.floor((now - 20) / 50) * 50;
      if (sent > 400) t.push(straight(sent, 24 + sent / 50 * 3));
      t.sample(now, out);
      maxStep = Math.max(maxStep, out.pz - prevZ);
      prevZ = out.pz;
    }
    // 0.67 m of driving per frame plus at most 10 m/s of catch-up.
    expect(maxStep).toBeLessThanOrEqual(40 / 60 + 10 / 60 + 1e-6);
    expect(maxStep).toBeGreaterThan(40 / 60 + 5 / 60);
    // Caught up within 2 s.
    expect(out.pz).toBeCloseTo(40 * (400 + 120 * 1000 / 60) / 1000, 2);
  });

  it(`snaps instead of smoothing a correction over ${SNAP_DISTANCE_M} m`, () => {
    const t = createRemoteCarTracker();
    const out = newPose();
    t.push(straight(0, 0));
    t.sample(0, out);
    t.push(straight(50, 3, 40, SNAP_DISTANCE_M + 5));
    t.sample(50, out);
    expect(out.px).toBeCloseTo(SNAP_DISTANCE_M + 5, 9);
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
