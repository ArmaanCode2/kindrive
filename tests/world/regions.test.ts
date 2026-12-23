import { describe, expect, it } from 'vitest';
import { CANYON, COAST, FOREST, kindOf, KINDS, MEADOW, newPlace, placeAt, REGION, regionAt, regionEnd, regionStart, shareOf, TOWN } from '../../src/world/regions';

describe('the country along the road', () => {
  it('shows all five kinds on every drive, each road in its own order, and starts in open country', () => {
    const orders = new Set<string>(), second = new Set<number>();
    for (let seed = 1; seed < 400; seed++) { const o = [0, 1, 2, 3, 4].map((n) => kindOf(seed, n)); expect(new Set(o).size).toBe(KINDS); expect([MEADOW, FOREST, CANYON]).toContain(o[0]); expect(kindOf(seed, -3)).toBe(o[0]); orders.add(o.join()); second.add(o[1]); }
    expect(orders.size).toBeGreaterThan(60); expect(second.size).toBe(KINDS);
    expect([0, 1, 2, 3, 4].map((n) => kindOf(9, n))).toEqual([MEADOW, FOREST, COAST, CANYON, TOWN]); // (other tests count on this one)
    expect(regionAt(0)).toBe(0); expect(regionAt(-200)).toBe(0); expect(regionAt(649)).toBe(0); expect(regionAt(650)).toBe(1); expect(regionEnd(4)).toBe(5450); expect(regionStart(5)).toBe(5450);
  });
  it('never brings the same twice in a row, and each once in five', () => {
    for (const seed of [1, 2, 3, 4, 5, 42, 20262201]) for (let n = 1; n < 400; n++) { expect(kindOf(seed, n)).not.toBe(kindOf(seed, n - 1)); if (n % KINDS === 0) expect(new Set([0, 1, 2, 3, 4].map((k) => kindOf(seed, n + k))).size).toBe(KINDS); }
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
