import { FULL_LOCK, steerFromWire } from '../../src/vehicle/handling';
import { describe, expect, it } from 'vitest';
import { acceptSample, carFlags, countdownLabel, fillCarState, poseRunMs, SendSchedule } from '../../src/game/carState';
import { createSnapshot } from '../../src/game/snapshot';
import { newCarStateRecord } from '../../src/net/index';
import { decodeCarState, encodeCarState } from '../../src/net/codec';
import { CAR_FLAG, CAR_STATE_BYTES, CAR_STATE_HZ, MAX_CAR_STATES_PER_SECOND } from '../../src/net/protocol';

function snap() {
  return createSnapshot(new Set());
}

describe('fillCarState', () => {
  it('sends world coordinates (physics z plus the floating origin) and the pose time from the snapshot', () => {
    const s = snap();
    s.runTime = 12.3456;
    s.originZ = 3000;
    s.tick = 777;
    s.carCurr.x = 1.5; s.carCurr.y = 0.6; s.carCurr.z = -420.25;
    s.carCurr.qx = 0; s.carCurr.qy = Math.sin(0.1); s.carCurr.qz = 0; s.carCurr.qw = Math.cos(0.1);
    s.carPrev.qx = s.carCurr.qx; s.carPrev.qy = s.carCurr.qy; s.carPrev.qz = s.carCurr.qz; s.carPrev.qw = s.carCurr.qw;
    s.velocity.x = 0.5; s.velocity.y = 0; s.velocity.z = 31;
    s.wheels[0].steer = -0.4 * FULL_LOCK; s.throttle = 1; s.brake = 0;
    const rec = newCarStateRecord();
    fillCarState(s, 3, rec);
    expect(rec.playerId).toBe(3);
    expect(rec.runMs).toBeCloseTo(12345.6, 6); // (not rounded: the frame has room for parts of a millisecond)
    expect(rec.tick).toBe(777);
    expect(rec.px).toBe(1.5);
    expect(rec.py).toBe(0.6);
    expect(rec.pz).toBeCloseTo(2579.75, 9);
    expect(rec.qy).toBeCloseTo(Math.sin(0.1), 12);
    expect(rec.qw).toBeCloseTo(Math.cos(0.1), 12);
    expect(rec.vz).toBe(31);
    expect(steerFromWire(rec.steer)).toBeCloseTo(-0.4 * FULL_LOCK, 9);
    expect(rec.throttle).toBe(1);
    expect(rec.brake).toBe(0);
    expect(rec.wx).toBe(0);
    expect(rec.wy).toBe(0);
    expect(rec.wz).toBe(0);
  });

  it('sends the time of the physics step where the run clock was a little off it (stepTime.ts), never one before the start', () => {
    const s = snap(), rec = newCarStateRecord();
    s.runTime = 12.3456; s.poseShiftMs = -4.35;
    expect(poseRunMs(s)).toBeCloseTo(12341.25, 6);
    fillCarState(s, 0, rec);
    expect(rec.runMs).toBeCloseTo(12341.25, 6);
    s.runTime = 0.002;
    fillCarState(s, 0, rec);
    expect(rec.runMs).toBe(0);
  });

  it('the angle of the front wheels arrives in fine steps where they stand at speed: under 0.1 degrees around 2', () => {
    const s = snap(), rec = newCarStateRecord(), got = newCarStateRecord(), deg = Math.PI / 180;
    const buf = new DataView(new ArrayBuffer(CAR_STATE_BYTES));
    for (const angle of [0, 0.1, 0.5, 1, 2, 4, 8, 20, 35]) for (const side of [1, -1]) {
      s.wheels[0].steer = side * angle * deg;
      fillCarState(s, 0, rec);
      encodeCarState(rec, buf);
      expect(decodeCarState(buf, got)).toBeTruthy();
      expect(Math.abs(steerFromWire(got.steer) - side * angle * deg)).toBeLessThan((0.02 + 0.05 * Math.sqrt(angle)) * deg);
    }
  });

  it('sends the angular velocity and clamps steering from the snapshot', () => {
    const s = snap();
    s.angularVelocity.x = 0.1; s.angularVelocity.y = 0.8; s.angularVelocity.z = -0.2;
    s.wheels[0].steer = 1.3 * FULL_LOCK;
    const rec = newCarStateRecord();
    fillCarState(s, 0, rec);
    expect(rec.wx).toBe(0.1);
    expect(rec.wy).toBe(0.8);
    expect(rec.wz).toBe(-0.2);
    expect(rec.steer).toBe(1);
  });
});

describe('carFlags', () => {
  it('brakes, not reverses, while the car slides sideways: slow along itself, but not in reverse gear', () => {
    const s = snap();
    s.brake = 1; s.speed = 0.5; s.velocity.x = 20; s.gear = 2;
    expect(carFlags(s) & CAR_FLAG.BRAKING).toBeTruthy();
    expect(carFlags(s) & CAR_FLAG.REVERSING).toBe(0);
  });

  it('maps paused and ghost from the snapshot', () => {
    const s = snap();
    s.paused = true;
    s.ghost = true;
    const f = carFlags(s);
    expect(f & CAR_FLAG.PAUSED).toBeTruthy();
    expect(f & CAR_FLAG.GHOST).toBeTruthy();
    s.paused = false;
    expect(carFlags(s) & CAR_FLAG.PAUSED).toBe(0);
  });

  it('brakes when the brake is pressed while moving, reverses when pressed nearly stopped', () => {
    const s = snap();
    s.brake = 1; s.throttle = 0; s.speed = 20; s.gear = 3;
    expect(carFlags(s) & CAR_FLAG.BRAKING).toBeTruthy();
    expect(carFlags(s) & CAR_FLAG.REVERSING).toBe(0);
    s.speed = 0.2; s.gear = -1;
    expect(carFlags(s) & CAR_FLAG.BRAKING).toBe(0);
    expect(carFlags(s) & CAR_FLAG.REVERSING).toBeTruthy();
    s.brake = 0;
    expect(carFlags(s) & (CAR_FLAG.BRAKING | CAR_FLAG.REVERSING)).toBe(0);
  });

  it('sets the handbrake and airborne flags from the snapshot', () => {
    const s = snap();
    expect(carFlags(s) & (CAR_FLAG.HANDBRAKE | CAR_FLAG.AIRBORNE)).toBe(0);
    s.handbrake = true;
    s.airborne = true;
    expect(carFlags(s) & CAR_FLAG.HANDBRAKE).toBeTruthy();
    expect(carFlags(s) & CAR_FLAG.AIRBORNE).toBeTruthy();
  });
});

describe('SendSchedule', () => {
  const sendsOver = (fps: number, seconds: number) => {
    const sched = new SendSchedule(CAR_STATE_HZ);
    let sent = 0;
    let maxInSecond = 0;
    const times: number[] = [];
    for (let t = 0; t < seconds * 1000; t += 1000 / fps) {
      if (sched.due(t)) {
        sent++;
        times.push(t);
        maxInSecond = Math.max(maxInSecond, times.filter((x) => x > t - 1000).length);
      }
    }
    return { sent, maxInSecond };
  };

  it('holds 20 Hz at 60 fps and at 30 fps', () => {
    expect(sendsOver(60, 10).sent).toBeGreaterThanOrEqual(199);
    expect(sendsOver(60, 10).sent).toBeLessThanOrEqual(201);
    expect(sendsOver(30, 10).sent).toBeGreaterThanOrEqual(199);
    expect(sendsOver(30, 10).sent).toBeLessThanOrEqual(201);
  });

  it('sends every frame when frames are slower than 20 Hz, never more than the server allows', () => {
    const slow = sendsOver(12, 5);
    expect(slow.sent).toBeGreaterThanOrEqual(59);
    expect(sendsOver(144, 5).maxInSecond).toBeLessThanOrEqual(MAX_CAR_STATES_PER_SECOND);
  });

  it('does not burst after a long pause (hidden tab)', () => {
    const sched = new SendSchedule(CAR_STATE_HZ);
    expect(sched.due(0)).toBe(true);
    expect(sched.due(10_000)).toBe(true);
    expect(sched.due(10_016)).toBe(false);
    expect(sched.due(10_033)).toBe(false);
    expect(sched.due(10_050)).toBe(true);
  });

  it('sends on the first call after a reset', () => {
    const sched = new SendSchedule(CAR_STATE_HZ);
    sched.due(0);
    expect(sched.due(10)).toBe(false);
    sched.reset();
    expect(sched.due(10)).toBe(true);
  });
});

describe('countdownLabel', () => {
  it('counts 3, 2, 1, then Go! for a second, then nothing', () => {
    expect(countdownLabel(-3000)).toBe('3');
    expect(countdownLabel(-2001)).toBe('3');
    expect(countdownLabel(-2000)).toBe('2');
    expect(countdownLabel(-1)).toBe('1');
    expect(countdownLabel(0)).toBe('Go!');
    expect(countdownLabel(999)).toBe('Go!');
    expect(countdownLabel(1000)).toBe('');
    expect(countdownLabel(Number.NaN)).toBe('');
  });

  it('returns the same string objects (no per-frame allocation)', () => {
    expect(countdownLabel(-1500)).toBe(countdownLabel(-1200));
  });
});

describe('acceptSample', () => {
  it('accepts samples near the current run time and rejects leftovers from a longer earlier run', () => {
    expect(acceptSample(0, 0)).toBe(true); // countdown: everyone sends run time 0
    expect(acceptSample(10_050, 10_000)).toBe(true);
    expect(acceptSample(9_800, 10_000)).toBe(true);
    expect(acceptSample(45_000, 0)).toBe(false); // previous run's frame arriving after the restart
  });
});
