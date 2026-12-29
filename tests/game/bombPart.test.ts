// Pass the Bomb: what a page does for the room beside driving (game/bombPart.ts).
import { describe, expect, it } from 'vitest';
import { draw, endHold, NEAR_MS, newBomb, pass } from '../../src/game/bomb';
import { AFTER_ZERO_MS, DRAW_LEAD_MS } from '../../src/game/bomb';
import { BombPart, bangOf, isDue, waitsForBang } from '../../src/game/bombPart';

describe('the room is told where we are', () => {
  it('once before each draw and once after each zero, and a pass moves zero', () => {
    const p = new BombPart(), b = newBomb(3), at: number[] = [];
    const drive = (from: number, to: number): void => { for (let t = from; t < to; t += 10) if (p.placeDue(b, t)) at.push(t); };
    drive(0, 4600);
    draw(b, 1, 5000); drive(4600, 8000);
    pass(b, 0, 8000); drive(8000, 40_000);
    endHold(b, 35_200, true); drive(40_000, 41_000);
    expect(at).toEqual([5000 - DRAW_LEAD_MS, 8000 + 27_000 + AFTER_ZERO_MS, 40_200 - DRAW_LEAD_MS + 300]); // (told late: at once)
    p.clear();
    expect(p.placeDue(newBomb(2), 4500)).toBe(true); // another run
  });
});

describe('on top of each other without a link', () => {
  it('is a hit after 0.3 s in one go, and is told again while it lasts', () => {
    const p = new BombPart(), at: number[] = [];
    const go = (from: number, to: number, gap: number): void => { for (let t = from; t < to; t += 10) if (p.near(2, gap, t)) at.push(t - from); };
    go(1000, 1000 + NEAR_MS - 50, 0.5); go(1300, 1320, 1.2); go(1320, 1320 + NEAR_MS, 0.5);
    expect(at).toEqual([]);
    p.apart();
    go(5000, 5000 + NEAR_MS + 700, -0.4);
    expect(at).toEqual([NEAR_MS, NEAR_MS + 600]);
    go(7000, 9000, Number.NaN);
    expect(at).toHaveLength(2);
  });
});

describe('how many hits go out', () => {
  it('no more than the room takes, and there is always room for one with the bomb', () => {
    const p = new BombPart();
    let others = 0, ours = 0;
    for (let t = 0; t < 10_000; t += 20) if (p.mayTell(t, false)) others++;
    expect(others).toBeLessThanOrEqual(6 * 10);
    expect(others).toBeGreaterThan(40);
    for (let i = 0; i < 5; i++) if (p.mayTell(10_000, true)) ours++;
    expect(ours).toBeGreaterThanOrEqual(2);
  });
});

describe('whose bomb went off', () => {
  it('only the one of whoever had it to the end; and between zero and the word of the room it is open', () => {
    const b = newBomb(3);
    draw(b, 1, 5000); pass(b, 0, 9000);
    expect([isDue(b, 0, 35_999), isDue(b, 0, 36_000), isDue(b, 1, 36_000)]).toEqual([false, true, false]);
    endHold(b, 36_200, true);
    expect([isDue(b, 0, 36_300), bangOf(b, 0)?.zero, bangOf(b, 1)]).toEqual([false, 36_000, null]);
    draw(b, 1, 41_200); endHold(b, 50_000, false); // (left the run)
    expect(bangOf(b, 1)).toBeNull();
  });
});

describe('a car that would be back after zero', () => {
  it('waits for the word of the room, but not for ever; one that was back before does not', () => {
    const b = newBomb(3); draw(b, 1, 5000);
    expect([35_100, 36_500, 36_999, 37_000].map((t) => waitsForBang(b, 1, 35_050, t))).toEqual([true, true, true, false]);
    expect([waitsForBang(b, 1, 34_990, 35_100), waitsForBang(b, 0, 35_050, 35_100)]).toEqual([false, false]);
    pass(b, 0, 34_900); expect(waitsForBang(b, 1, 35_050, 35_700)).toBe(false);
  });
});
