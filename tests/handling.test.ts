import { describe, expect, it } from 'vitest';
import {
  HANDLING, downforce, engineForce, handbrakeGrip, maxSteerAngle, rearGripScale, yawRateLimit,
} from '../src/vehicle/handling';
import { smoothSteer } from '../src/input/steering';

const deg = (d: number) => (d * Math.PI) / 180;

describe('maxSteerAngle', () => {
  it('allows 35 degrees when stopped', () => {
    expect(maxSteerAngle(0)).toBeCloseTo(deg(35), 6);
  });
  it('narrows to 6 degrees at 150 km/h and stays there above', () => {
    expect(maxSteerAngle(150 / 3.6)).toBeCloseTo(deg(6), 6);
    expect(maxSteerAngle(220 / 3.6)).toBeCloseTo(deg(6), 6);
  });
  it('never increases with speed', () => {
    let prev = Infinity;
    for (let v = 0; v < 60; v += 0.5) {
      const a = maxSteerAngle(v);
      expect(a).toBeLessThanOrEqual(prev + 1e-12);
      prev = a;
    }
  });
  it('treats reverse speed like forward speed', () => {
    expect(maxSteerAngle(-10)).toBeCloseTo(maxSteerAngle(10), 9);
  });
});

describe('engineForce', () => {
  it('gives full force at standstill and full throttle', () => {
    expect(engineForce(0, 1)).toBeCloseTo(HANDLING.maxEngineForce, 6);
  });
  it('falls to zero at top speed', () => {
    expect(engineForce(HANDLING.topSpeed, 1)).toBeCloseTo(0, 6);
    expect(engineForce(HANDLING.topSpeed + 5, 1)).toBe(0);
  });
  it('scales with throttle', () => {
    expect(engineForce(10, 0.5)).toBeCloseTo(engineForce(10, 1) / 2, 6);
    expect(engineForce(10, 0)).toBe(0);
  });
});

describe('rearGripScale', () => {
  it('peaks at about 7 degrees of slip', () => {
    expect(rearGripScale(deg(7))).toBeCloseTo(1, 6);
    expect(rearGripScale(deg(3))).toBeLessThan(1);
    expect(rearGripScale(deg(12))).toBeLessThan(1);
  });
  it('falls to about 70% well past the peak', () => {
    expect(rearGripScale(deg(30))).toBeCloseTo(0.7, 6);
  });
  it('is symmetric in slip direction', () => {
    expect(rearGripScale(-deg(10))).toBeCloseTo(rearGripScale(deg(10)), 9);
  });
});

describe('handbrakeGrip', () => {
  it('drops to 40% while the handbrake is held', () => {
    expect(handbrakeGrip(true, 0)).toBeCloseTo(0.4, 9);
  });
  it('ramps back to full over 0.3 s after release', () => {
    expect(handbrakeGrip(false, 0)).toBeCloseTo(0.4, 9);
    expect(handbrakeGrip(false, 0.15)).toBeCloseTo(0.7, 9);
    expect(handbrakeGrip(false, 0.3)).toBeCloseTo(1, 9);
    expect(handbrakeGrip(false, 5)).toBeCloseTo(1, 9);
  });
});

describe('downforce', () => {
  it('grows with the square of speed', () => {
    expect(downforce(20) / downforce(10)).toBeCloseTo(4, 6);
    expect(downforce(0)).toBe(0);
  });
});

describe('yawRateLimit', () => {
  it('allows faster rotation at low speed than at high speed', () => {
    expect(yawRateLimit(5)).toBeGreaterThan(yawRateLimit(45));
  });
  it('stays positive', () => {
    for (let v = 0; v < 70; v += 5) expect(yawRateLimit(v)).toBeGreaterThan(0);
  });
  it('at highway speed stays near what about 1.2 g of grip can sustain (no snap spins)', () => {
    const v = 36;
    expect(yawRateLimit(v)).toBeLessThan((1.2 * 9.81) / v * 2.2);
    expect(yawRateLimit(v)).toBeGreaterThan((1.0 * 9.81) / v);
  });
});

describe('smoothSteer', () => {
  it('reaches full lock from centre in about 0.15 s', () => {
    let s = 0;
    for (let t = 0; t < 0.15 - 1e-9; t += 1 / 60) s = smoothSteer(s, 1, 1 / 60);
    expect(s).toBeGreaterThan(0.95);
  });
  it('returns to centre faster than it leaves it', () => {
    let out = 0;
    let back = 1;
    for (let i = 0; i < 4; i++) {
      out = smoothSteer(out, 1, 1 / 60);
      back = smoothSteer(back, 0, 1 / 60);
    }
    expect(1 - back).toBeGreaterThan(out);
  });
  it('never overshoots the target', () => {
    expect(smoothSteer(0.98, 1, 1)).toBe(1);
    expect(smoothSteer(-0.02, 0, 1)).toBe(0);
  });
  it('passes analog input through smoothly in both directions', () => {
    expect(smoothSteer(0, -0.5, 1)).toBe(-0.5);
  });
  it('turns in more slowly at highway speed than when parking', () => {
    const slow = smoothSteer(0, 1, 1 / 60, 0);
    const fast = smoothSteer(0, 1, 1 / 60, 40);
    expect(fast).toBeLessThan(slow);
  });
});
