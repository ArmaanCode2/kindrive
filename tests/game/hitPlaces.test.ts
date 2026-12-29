// Where the room thinks two cars were when one of them says they touched (game/hitPlaces.ts).
import { describe, expect, it } from 'vitest';
import { carGap } from '../../src/game/bumpCars';
import { CARRY_MS, HitPlaces } from '../../src/game/hitPlaces';

/** Cars 4.4 m long and 1.8 m wide in slots 0 and 1. */
function places(): HitPlaces {
  const p = new HitPlaces();
  p.size(0, 2.2, 0.9);
  p.size(1, 2.2, 0.9);
  return p;
}

describe('the room between two cars by their places', () => {
  it('lies on the line between the places before and after the moment', () => {
    const p = places();
    p.note(0, 1000, 0, 100, 0, 40); p.note(0, 1200, 0, 108, 0, 40);
    p.note(1, 1050, 0, 112, 0, 40); p.note(1, 1250, 0, 118, 0, 20);
    // At 1100 the one is at 104, the other at 112 + 6 / 4.
    expect(p.gap(0, 1, 1100)).toBeCloseTo(113.5 - 104 - 4.4, 9);
    expect(p.gap(1, 0, 1100)).toBeCloseTo(p.gap(0, 1, 1100), 9);
    // On a place itself, and with one car carried on already.
    expect(p.gap(0, 1, 1200)).toBeCloseTo(112 + 4.5 - 108 - 4.4, 9);
    expect(p.gap(0, 1, 1250)).toBeCloseTo(118 - 110 - 4.4, 9);
  });

  it('is carried on by the speed for 0.4 s, and then not known', () => {
    const p = places();
    p.note(0, 1200, 0, 100, 0, 40);
    p.note(1, 1200, 0, 110, 0, 30);
    expect(p.gap(0, 1, 1400)).toBeCloseTo(116 - 108 - 4.4, 9);
    expect(p.gap(0, 1, 1200 + CARRY_MS)).toBeCloseTo(122 - 116 - 4.4, 9);
    expect(p.gap(0, 1, 1201 + CARRY_MS)).toBeNaN();
  });

  it('how far one was ahead of the other, and when a car was last heard of', () => {
    const p = places();
    expect(p.last(0)).toBe(-Infinity);
    p.note(0, 1000, 0, 100, 0, 40); p.note(0, 1200, 0, 108, 0, 40); p.note(1, 1100, 3, 130, 0, 20);
    expect(p.ahead(0, 1, 1100)).toBeCloseTo(26, 9);
    expect(p.ahead(1, 0, 1200)).toBeCloseTo(108 - 132, 9);
    expect(p.ahead(0, 1, 1050)).toBeNaN();
    expect([p.last(0), p.last(1)]).toEqual([1200, 1100]);
    p.clear(0);
    expect(p.last(0)).toBe(-Infinity);
  });

  it('is not known before the first place, of a car nobody has heard of, without its size, or of a car and itself', () => {
    const p = places();
    p.size(2, 2, 0.8);
    p.note(0, 1000, 0, 100, 0, 40); p.note(1, 1000, 0, 110, 0, 40); p.note(3, 1000, 0, 120, 0, 40);
    expect(p.gap(0, 1, 999)).toBeNaN();
    expect(p.gap(0, 2, 1000)).toBeNaN();
    expect(p.gap(0, 3, 1000)).toBeNaN();
    expect(p.gap(0, 0, 1000)).toBeNaN();
    expect(p.gap(0, 1, Number.NaN)).toBeNaN();
  });

  it('leaves out what is not newer, and what is no number', () => {
    const p = places();
    p.note(1, 1000, 0, 110, 0, 40);
    p.note(0, 1000, 0, 100, 0, 40);
    p.note(0, 1000, 0, 50, 0, 40); p.note(0, 900, 0, 50, 0, 40); p.note(0, 1100, Number.NaN, 104, 0, 40); p.note(0, Infinity, 0, 104, 0, 40);
    expect(p.gap(0, 1, 1000)).toBeCloseTo(5.6, 9);
    p.note(0, 1100, 0, 105, 0, 40);
    expect(p.gap(0, 1, 1100)).toBeCloseTo(114 - 105 - 4.4, 9);
  });

  it('keeps the last forty of each car', () => {
    const p = places();
    for (let i = 0; i < 100; i++) { p.note(0, 1000 + 50 * i, 0, 2 * i, 0, 40); p.note(1, 1000 + 50 * i, 0, 2 * i + 10, 0, 40); }
    expect(p.gap(0, 1, 1000 + 50 * 99)).toBeCloseTo(5.6, 9);
    expect(p.gap(0, 1, 1000 + 50 * 60)).toBeCloseTo(5.6, 9);
    expect(p.gap(0, 1, 1000 + 50 * 59 + 25)).toBeNaN();
  });

  it('forgets a car that was put somewhere else, but not its size', () => {
    const p = places();
    p.note(0, 5000, 0, 100, 0, 40); p.note(1, 5000, 0, 110, 0, 40);
    p.clear(0);
    expect(p.gap(0, 1, 5000)).toBeNaN();
    p.note(0, 1000, 0, 100, 0, 40); // (a new run begins at zero again)
    p.note(0, 5000, 0, 103, 0, 40);
    expect(p.gap(0, 1, 5000)).toBeCloseTo(7 - 4.4, 9);
  });

  it('a car points where it drives; one that stands, where the other one does; two that stand, down the road', () => {
    const p = places(), s = Math.SQRT1_2;
    p.note(0, 1000, 0, 0, 0, 0); p.note(1, 1000, 10, 0, 30, 0);
    expect(p.gap(0, 1, 1000)).toBeCloseTo(10 - 4.4, 9);
    expect(p.gap(1, 0, 1000)).toBeCloseTo(10 - 4.4, 9);
    p.note(0, 2000, 0, 0, 0, 1); p.note(1, 2000, 0, 10, 2, 0);
    expect(p.gap(0, 1, 2000)).toBeCloseTo(10 - 4.4, 9);
    p.note(0, 3000, 0, 0, 0, 40); p.note(1, 3000, 4, 0, 28, 28);
    expect(p.gap(0, 1, 3000)).toBeCloseTo(4 - 0.9 - (2.2 + 0.9) * s, 9);
  });

  it('is worked out as the pages do it', () => {
    const p = new HitPlaces();
    p.size(0, 2.4, 0.93); p.size(1, 2.13, 0.89);
    for (let i = 0; i < 200; i++) {
      const a = 0.31 * i, b = 0.17 * i * i, dx = 6 * Math.sin(1.7 * i), dz = 6 * Math.cos(2.3 * i), v = 20 + (i % 30);
      p.note(0, 1000 + i, 5, 7, v * Math.sin(a), v * Math.cos(a)); p.note(1, 1000 + i, 5 + dx, 7 + dz, v * Math.sin(b), v * Math.cos(b));
      expect(p.gap(0, 1, 1000 + i)).toBeCloseTo(carGap(dx, dz, Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), 2.4, 0.93, 2.13, 0.89), 6);
    }
  });
});
