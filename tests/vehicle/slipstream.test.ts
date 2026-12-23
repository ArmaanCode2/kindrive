import { describe, expect, it } from 'vitest';
import { calmAir, DRAFT, Slipstream } from '../../src/vehicle/slipstream';

const car = { width: 1.8, height: 1.4 }, truck = { width: 2.45, height: 3.5 };
const behind = (gap: number, side: number, of: { width: number; height: number }, speed = 50) => calmAir(gap, side, of.width, of.height, 1.8, speed);

describe('the air behind a car', () => {
  it('is calmest close behind, and gone beside it, in front of it and far away', () => {
    expect(behind(3, 0, car)).toBeGreaterThan(0.95);
    expect(behind(15, 0, car)).toBeGreaterThan(0.3); expect(behind(15, 0, car)).toBeLessThan(behind(8, 0, car));
    expect(behind(5, 3.35, car)).toBe(0); // the next lane
    expect(behind(-6, 0, car)).toBe(0); expect(behind(60, 0, truck)).toBe(0);
    expect(behind(5, 1, car)).toBeLessThan(behind(5, 0.3, car));
  });
  it('reaches further behind a truck, and needs speed', () => {
    expect(behind(35, 0, car)).toBe(0); expect(behind(35, 0, truck)).toBeGreaterThan(0.3);
    expect(behind(5, 0, truck, 10)).toBe(0); expect(behind(5, 0, truck, 27)).toBeCloseTo(0.5, 6);
  });
});

describe('the slipstream', () => {
  const frames = (s: Slipstream, seconds: number, ahead: number | null, side = 0) => { for (let i = 0; i < seconds * 60; i++) { s.begin(100, -4, 4.4, 1.8, 55); if (ahead !== null) s.car(100 + ahead, -4 + side, 50, 4.6, 1.8, 1.4); s.end(1 / 60); } return s.share; };
  it('builds up behind a car, stays a moment when you pull out, and is the same at any frame rate', () => {
    const s = new Slipstream();
    expect(frames(s, 1, 9)).toBeGreaterThan(0.75);
    expect(frames(s, 0.4, 9, 3.35)).toBeGreaterThan(0.4);
    expect(frames(s, 6, null)).toBe(0);
    const slow = new Slipstream(), fast = new Slipstream();
    for (let i = 0; i < 30; i++) { slow.begin(0, 0, 4.4, 1.8, 55); slow.car(9, 0, 50, 4.6, 1.8, 1.4); slow.end(1 / 30); }
    for (let i = 0; i < 144; i++) { fast.begin(0, 0, 4.4, 1.8, 55); fast.car(9, 0, 50, 4.6, 1.8, 1.4); fast.end(1 / 144); }
    expect(slow.share).toBeCloseTo(fast.share, 6);
  });
  it('a car that stands, or comes the other way, gives none', () => {
    const s = new Slipstream();
    for (const v of [0, -30]) { s.begin(0, 0, 4.4, 1.8, 55); s.car(9, 0, v, 4.6, 1.8, 1.4); s.end(1); expect(s.share).toBe(0); }
    expect(DRAFT.drag).toBeLessThan(1);
  });
});
