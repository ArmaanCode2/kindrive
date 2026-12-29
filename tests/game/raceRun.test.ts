import { describe, expect, it } from 'vitest';
import { gateZ, startZ } from '../../src/game/race';
import { RaceRun, TOUCH_MS } from '../../src/game/raceRun';

describe('through the gate', () => {
  it('is told once, to the millisecond between two steps', () => {
    const r = new RaceRun(), told: number[] = [];
    // 60 m/s; at the gate at exactly 90,005 ms.
    for (let ms = 89_900; ms < 90_200; ms += 1000 / 60) { const at = r.step(5, gateZ(5) + 0.06 * (ms - 90_005), ms); if (at === at) told.push(at); }
    expect(told).toHaveLength(1); expect(told[0]).toBeCloseTo(90_005, 6);
  });
  it('knows whether it was driven through, for the picture of it: only in the step that does it', () => {
    const r = new RaceRun(); let seen = 0;
    for (let ms = 89_900; ms < 90_200; ms += 1000 / 60) { r.step(5, gateZ(5) + 0.06 * (ms - 90_005), ms); if (r.crossed) seen++; }
    expect(seen).toBe(1);
    const late = new RaceRun(); late.step(5, gateZ(5) + 3, 70_000); expect(late.crossed).toBe(false); // the page was reloaded beyond it
    const put = new RaceRun(); put.step(5, 100, 1000); put.step(5, gateZ(5) + 1, 1016); expect(put.crossed).toBe(false);
  });
  it('counts on the first step when the page was reloaded beyond it, and never in a cruise or before the start', () => {
    expect(new RaceRun().step(5, gateZ(5) + 3, 70_000)).toBe(70_000);
    expect(new RaceRun().step(0, 9e5, 70_000)).toBeNaN();
    expect(new RaceRun().step(5, gateZ(5) + 3, -100)).toBeNaN();
    const r = new RaceRun(); r.step(5, 100, 1000); expect(r.step(5, gateZ(5) + 1, 1016)).toBe(1016); // put there, not driven
    r.reset(); expect(r.step(5, gateZ(5) + 1, 99_000)).toBe(99_000);
  });
});

describe('a team without a place (Two Drivers)', () => {
  it('stands behind everybody, wherever it is, and whoever is behind it on the road moves up', () => {
    const r = new RaceRun();
    r.begin(); r.add(0, startZ(0) + 2000, undefined, 3, true); r.add(2, startZ(2) + 900, undefined, 3); r.add(4, startZ(4) + 100, undefined, 3); r.end();
    expect([2, 4, 0].map((id) => r.placeOf(id))).toEqual([1, 2, 3]);
    r.begin(); r.add(0, gateZ(3), 70_000, 3, true); r.add(2, gateZ(3), 90_000, 3); r.end();
    expect([2, 0].map((id) => r.placeOf(id))).toEqual([1, 2]);
    r.begin(); r.add(0, startZ(0) + 2000, undefined, 3); r.add(2, startZ(2) + 900, undefined, 3); r.end(); // (the next run)
    expect(r.placeOf(0)).toBe(1);
  });
});

describe('a touch in a strict race', () => {
  it('counts a moment later, once', () => {
    const r = new RaceRun();
    expect(r.touchDue(1e6)).toBe(false);
    r.touch(1000); r.touch(1500);
    expect(r.touchDue(1000 + TOUCH_MS - 1)).toBe(false); expect(r.touchDue(1000 + TOUCH_MS)).toBe(true); expect(r.touchDue(9000)).toBe(false);
    r.touch(9500); expect(r.touchDue(99_000)).toBe(false);
    r.reset(); r.touch(100); expect(r.touchDue(100 + TOUCH_MS)).toBe(true);
  });
  it('counts at the gate even when it was only just now, and no more behind it', () => {
    const r = new RaceRun(); r.touch(5000); expect(r.touchDue(Number.POSITIVE_INFINITY)).toBe(true); expect(r.touchDue(Number.POSITIVE_INFINITY)).toBe(false);
    r.reset(); expect(r.touchDue(Number.POSITIVE_INFINITY)).toBe(false);
    r.step(5, gateZ(5) - 1, 90_000); r.step(5, gateZ(5) + 1, 90_016); r.touch(6000); expect(r.touchDue(99_000)).toBe(false);
  });
});

describe('places', () => {
  it('finishers by time, then the rest by how much of their own way they have, wherever they started', () => {
    const r = new RaceRun(); r.begin();
    r.add(0, startZ(0) + 2000, undefined, 5); r.add(7, startZ(7) + 2005, undefined, 5); r.add(3, gateZ(5) + 80, 95_000, 5); r.add(4, gateZ(5) + 10, 94_000, 5); r.add(1, Number.NaN, undefined, 5);
    r.end();
    expect(r.order.slice(0, r.count).map((p) => p.id)).toEqual([4, 3, 0, 7, 1]); // 7 is 5 m further from its start, but had 24 m more to go
    expect(r.placeOf(7)).toBe(4); expect(r.placeOf(5)).toBe(0); expect(r.order[0].left).toBe(0); expect(r.order[2].left).toBeCloseTo(3000, 6);
  });
  it('keeps the last place seen of a car that is not drawn for a moment', () => {
    const r = new RaceRun(); r.begin(); r.add(0, startZ(0) + 1000, undefined, 5); r.end(); r.begin(); r.add(0, Number.NaN, undefined, 5); r.end();
    expect(r.order[0].share).toBeCloseTo(0.2, 9);
  });

  it('a car that was put back on the road before the gate finishes when it drives through it, not before', () => {
    const r = new RaceRun(), gate = gateZ(5); r.step(5, gate - 2, 100_000); r.moved(); expect(r.step(5, gate - 25, 105_000)).toBeNaN();
    for (let z = gate - 24.5, t = 105_017; z < gate; z += 0.5, t += 17) expect(r.step(5, z, t)).toBeNaN(); expect(r.step(5, gate + 0.2, 106_000)).toBeGreaterThan(105_000); expect(r.crossed).toBe(true);
  });
});
