import { describe, expect, it } from 'vitest';
import { steerFor, steerLimit, steerLock } from '../src/vehicle/handling';
import { approach, smoothSteer, stickSteer } from '../src/input/steering';

const deg = (d: number) => (d * Math.PI) / 180;

describe('steerLock', () => {
  it('allows 35 degrees when stopped', () => {
    expect(steerLock(0)).toBeCloseTo(deg(35), 6);
  });
  it('at 150 km/h it is what the tyres can use: the bend of about 1.3 g plus a little of their slip, 6 degrees', () => {
    expect(steerLock(150 / 3.6)).toBeGreaterThan(deg(5.5));
    expect(steerLock(150 / 3.6)).toBeLessThan(deg(8));
  });
  it('never increases with speed', () => {
    let prev = Infinity;
    for (let v = 0; v < 70; v += 0.5) {
      const a = steerLock(v);
      expect(a).toBeLessThanOrEqual(prev + 1e-12);
      prev = a;
    }
  });
  it('treats reverse speed like forward speed', () => {
    expect(steerLock(-10)).toBeCloseTo(steerLock(10), 9);
  });
});

describe('steerFor', () => {
  it('turns the wheels for the bend a push needs, at any speed: far less than its share of the grip', () => {
    for (const v of [15, 36, 60]) expect(Math.tan(steerFor(0.8, v) * steerLock(v)) * v * v / 2.72).toBeCloseTo(0.8, 6);
    expect(steerFor(0.8, 36)).toBeLessThan(0.025); expect(steerFor(-2, 36)).toBeCloseTo(-steerFor(2, 36), 9);
  });
  it('is never more than full steering, and finite at a standstill', () => {
    expect(steerFor(500, 20)).toBe(1); expect(steerFor(-500, 2)).toBe(-1); expect(Number.isFinite(steerFor(1, 0))).toBe(true);
  });
});

describe('steerLimit', () => {
  it('is wide open at walking pace and the best slip angle at speed', () => {
    expect(steerLimit(2, 0.1)).toBeGreaterThan(deg(35));
    expect(steerLimit(10, 0.1)).toBeCloseTo(0.1, 9);
    expect(steerLimit(60, 0.1)).toBeCloseTo(0.1, 9);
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
  it('a stick is finer around the middle the faster the car, but full stick is always full steering', () => {
    for (const v of [0, 14, 30, 60]) { expect(stickSteer(1, v)).toBeCloseTo(1, 9); expect(stickSteer(-1, v)).toBeCloseTo(-1, 9); expect(stickSteer(0, v)).toBeCloseTo(0, 9); }
    expect(stickSteer(0.25, 0)).toBeCloseTo(0.25, 6); expect(stickSteer(0.25, 55)).toBeLessThan(0.08); expect(stickSteer(0.5, 28)).toBeLessThan(stickSteer(0.5, 10));
    for (let x = 0.05; x <= 1; x += 0.05) expect(stickSteer(x, 55)).toBeGreaterThan(stickSteer(x - 0.05, 55));
    expect(approach(0, 1, 0.1)).toBeCloseTo(0.1, 9); expect(approach(0.95, 1, 0.1)).toBe(1); expect(approach(0, -1, 0.1)).toBeCloseTo(-0.1, 9);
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
