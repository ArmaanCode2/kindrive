import { describe, expect, it } from 'vitest';
import { compareStandings, CRUISE, gateZ, officialMs, ordinal, pickRace, raceShare, startZ, type Standing } from '../../src/game/race';
import { MAX_PLAYERS, RUN_START_Z } from '../../src/net/protocol';

describe('a race', () => {
  it('takes only the lengths there are, and no strict cruise', () => {
    expect(pickRace({ km: 10, strict: true, more: 1 })).toEqual({ km: 10, strict: true });
    expect(pickRace({ km: 0, strict: true })).toEqual(CRUISE);
    for (const v of [null, 5, {}, { km: 7, strict: false }, { km: '5', strict: false }, { km: 5 }, { km: 5, strict: 1 }, { km: NaN, strict: false }]) expect(pickRace(v)).toBeNull();
  });

  it('is as long for the back row as for the front: the same pace gives the same time and the same share', () => {
    const v = 50;
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      const runMs = ((gateZ(5) - startZ(slot)) / v) * 1000;
      expect(officialMs(runMs, slot, 5)).toBeCloseTo(100_000, 6);
      expect(raceShare(startZ(slot), slot, 5)).toBe(0);
      expect(raceShare(gateZ(5), slot, 5)).toBe(1);
    }
    expect(gateZ(5)).toBe(RUN_START_Z + 5000);
    expect(startZ(7)).toBeLessThan(startZ(0));
    expect(raceShare(-100, 0, 5)).toBe(0); expect(raceShare(Number.NaN, 0, 5)).toBe(0);
  });

  it('is won by the best time, then by who came furthest', () => {
    const all: Standing[] = [
      { id: 0, ms: null, share: 0.4 }, { id: 1, ms: 101_000, share: 1 }, { id: 2, ms: null, share: 0.9 }, { id: 3, ms: 99_500, share: 1 }, { id: 4, ms: null, share: 0.4 },
    ];
    expect(all.sort(compareStandings).map((s) => s.id)).toEqual([3, 1, 2, 0, 4]);
  });

  it('counts in words', () => {
    expect([1, 2, 3, 4, 8, 11, 12, 13, 21, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '8th', '11th', '12th', '13th', '21st', '22nd']);
  });
});
