import { describe, expect, it } from 'vitest';
import { draw, endHold, newBomb, pass } from '../../src/game/bomb';
import { BombShow, DROP_MS, FLIGHT_LEAST_MS, FLIGHT_MS, tickRate, ticksLeft } from '../../src/game/bombShow';

const game = () => { const b = newBomb(3); draw(b, 1, 5000); return b; };

describe('what is seen of the bomb', () => {
  it('nothing without such a run, then the wait for the first one', () => {
    const s = new BombShow();
    s.at(null, 1000);
    expect([s.holder, s.nextIn]).toEqual([-1, Number.NaN]);
    s.at(newBomb(3), 2000);
    expect([s.holder, s.nextIn]).toEqual([-1, 3000]);
  });

  it('it drops on the roof of whoever was drawn, and flies from roof to roof after a hit', () => {
    const b = game(), s = new BombShow();
    s.at(b, 5000); expect([s.holder, s.from, s.flight]).toEqual([1, -1, 0]);
    s.at(b, 5000 + DROP_MS / 2); expect(s.flight).toBeCloseTo(0.5);
    s.at(b, 5000 + DROP_MS); expect(s.flight).toBe(1);
    pass(b, 0, 9000);
    s.at(b, 9000); expect([s.holder, s.from, s.flight]).toEqual([0, 1, 0]);
    s.at(b, 9000 + FLIGHT_MS); expect(s.flight).toBe(1);
  });

  it('news that come late: it starts from the roof then, never in the middle, and takes a moment', () => {
    const b = game(), s = new BombShow();
    s.at(b, 8990); pass(b, 0, 9000);
    for (const late of [150, 600]) {
      s.clear(); s.at(b, 9000 + late);
      expect(s.flight).toBe(0);
      const lands = Math.max(FLIGHT_MS, late + FLIGHT_LEAST_MS);
      s.at(b, 9000 + lands - 1); expect(s.flight).toBeLessThan(1);
      s.at(b, 9000 + lands); expect(s.flight).toBe(1);
    }
  });

  it('whoever comes in much later sees it lie there', () => {
    const s = new BombShow();
    s.at(game(), 12_000);
    expect([s.holder, s.flight, s.left]).toEqual([1, 1, 23_000]);
  });

  it('a rider sees the pass when their picture gets there', () => {
    const b = game(), s = new BombShow();
    pass(b, 0, 9000);
    s.at(b, 8900); expect(s.holder).toBe(1);
    s.at(b, 9010); expect([s.holder, s.flight]).toEqual([0, 0]);
  });

  it('ticks once a second, then faster and faster, the same count for everybody', () => {
    expect([tickRate(30), tickRate(15), tickRate(0)]).toEqual([1, 1, 9]);
    const b = game(), all = new BombShow(), late = new BombShow();
    let was = -1, n = 0, longest = 0, since = 0, shortest = Infinity;
    for (let t = 5000; t < 35_000; t += 5) {
      all.at(b, t);
      if (all.tick !== was) { if (was >= 0) { expect(all.tick).toBe(was + 1); const gap = t - since; longest = Math.max(longest, gap); shortest = Math.min(shortest, gap); n++; } was = all.tick; since = t; }
      expect(all.beat).toBeGreaterThanOrEqual(0); expect(all.beat).toBeLessThanOrEqual(1);
    }
    expect(n).toBeGreaterThan(60);
    expect(longest).toBeLessThanOrEqual(1010);
    expect(shortest).toBeLessThan(130);
    all.at(b, 20_000); late.at(b, 20_000);
    expect(late.tick).toBe(all.tick);
    expect(ticksLeft(0)).toBe(0);
  });

  it('at zero it waits for the room, then it bangs, then the next one is awaited', () => {
    const b = game(), s = new BombShow();
    s.at(b, 35_100); expect([s.late, s.left, s.holder]).toEqual([true, 0, 1]);
    endHold(b, 35_200, true);
    s.at(b, 35_150); expect(s.banged).toBe(-1);
    s.at(b, 35_300); expect([s.holder, s.banged, s.bangMs, s.bangAgo, s.nextIn]).toEqual([-1, 1, 35_200, 100, 4900]);
    s.at(b, 45_000); expect([s.banged, s.bangAgo]).toEqual([-1, Number.NaN]);
  });

  it('nothing is to come once somebody has won', () => {
    const b = game(), s = new BombShow();
    endHold(b, 35_000, true); b.next = null; b.won = 0;
    s.at(b, 36_000); expect(s.nextIn).toBe(Number.NaN);
  });
});
