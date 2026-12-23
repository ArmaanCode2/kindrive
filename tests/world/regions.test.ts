import { describe, expect, it } from 'vitest';
import { CANYON, COAST, FOREST, intoPass, kindOf, KINDS, MEADOW, MOUNTAIN, newPlace, passOf, placeAt, REGION, regionAt, regionEnd, regionStart, ROUND, shareOf, TOWN } from '../../src/world/regions';

describe('the country along the road', () => {
  it('shows all six kinds on every drive, each road in its own order, and starts in open country, away from the mountains', () => {
    const orders = new Set<string>(), second = new Set<number>(), first = new Set<number>();
    for (let seed = 1; seed < 400; seed++) { const o = Array.from({ length: ROUND }, (_, n) => kindOf(seed, n)); expect(new Set(o).size).toBe(KINDS); expect([MEADOW, FOREST, CANYON]).toContain(o[0]); expect(o[1]).not.toBe(MOUNTAIN); expect(kindOf(seed, -3)).toBe(o[0]); orders.add(o.join()); second.add(o[1]); first.add(o.indexOf(MOUNTAIN)); }
    expect(orders.size).toBeGreaterThan(200); expect(second.size).toBe(KINDS - 1); expect([...first].sort()).toEqual([2, 3, 4, 5]);
    expect(Array.from({ length: ROUND }, (_, n) => kindOf(9, n))).toEqual([MEADOW, FOREST, COAST, CANYON, TOWN, MOUNTAIN, MOUNTAIN]); // (other tests count on this one)
    expect(regionAt(0)).toBe(0); expect(regionAt(-200)).toBe(0); expect(regionAt(649)).toBe(0); expect(regionAt(650)).toBe(1); expect(regionEnd(4)).toBe(5450); expect(regionStart(5)).toBe(5450);
  });
  it('never brings the same twice in a row but for the mountains, which are always two regions long, and each in every round', () => {
    for (const seed of [1, 2, 3, 4, 5, 42, 20262201]) for (let n = 1; n < 400; n++) {
      if (kindOf(seed, n) !== MOUNTAIN) { expect(kindOf(seed, n)).not.toBe(kindOf(seed, n - 1)); expect(passOf(seed, n)).toBe(-1); }
      else expect([n - 1, n, n + 1].filter((k) => kindOf(seed, k) === MOUNTAIN)).toEqual(passOf(seed, n) === n ? [n, n + 1] : [n - 1, n]);
      if (n % ROUND === 0) expect(new Set(Array.from({ length: ROUND }, (_, k) => kindOf(seed, n + k))).size).toBe(KINDS);
    }
  });
  it('knows how far into the mountains a place is, from their nearer end', () => {
    expect(intoPass(9, regionStart(5) + 30)).toBe(30); expect(intoPass(9, regionEnd(6) - 40)).toBe(40); expect(intoPass(9, regionEnd(5))).toBe(REGION.length); expect(intoPass(9, regionStart(5) - 1)).toBe(0); expect(intoPass(9, 100)).toBe(0);
  });
  it('is the same whichever way one asks', () => {
    const forth = Array.from({ length: 200 }, (_, n) => kindOf(9, n)), back = Array.from({ length: 200 }, (_, i) => kindOf(9, 199 - i)).reverse(); expect(back).toEqual(forth);
  });
  it('turns into the next one without a jump', () => {
    const p = newPlace(); let last = -1;
    for (let z = 0; z < 9000; z++) { let sum = 0; for (let k = 0; k < KINDS; k++) sum += shareOf(5, z, k); expect(sum).toBeCloseTo(1, 9); const f = shareOf(5, z, COAST); if (last >= 0) expect(Math.abs(f - last)).toBeLessThan(0.02); last = f; placeAt(5, z, p); expect(p.t).toBeGreaterThanOrEqual(0); expect(p.t).toBeLessThanOrEqual(1); }
    expect(shareOf(5, REGION.first, kindOf(5, 1))).toBeCloseTo(0.5, 6);
  });
});
