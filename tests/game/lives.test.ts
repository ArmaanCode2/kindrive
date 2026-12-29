// Cars that come back after a crash (game/lives.ts): when they are on the road, for a page in the present and one that sees the past.
import { describe, expect, it } from 'vitest';
import { COME_BACK_SLOWEST, Lives, speedBack } from '../../src/game/lives';
import { MAX_PLAYBACK_DELAY_MS } from '../../src/net/playbackClock';
import { COME_BACK_LEAD_MS, COME_BACK_MS } from '../../src/net/protocol';

describe('the lives of a car', () => {
  it('it is gone from its crash until it is back, whatever time one asks for', () => {
    const l = new Lives();
    expect([l.gone(2, 5000), l.down(2), l.newestSince(2)]).toEqual([false, false, Number.NEGATIVE_INFINITY]);
    expect(l.crashed(2, 0, 10_000)).toBe(true);
    expect(l.crashed(2, 0, 10_100)).toBe(false); // told again
    expect([l.gone(2, 9999), l.gone(2, 10_000), l.gone(2, 60_000), l.down(2)]).toEqual([false, true, true, true]);
    l.returns(2, 1, 14_500);
    expect([l.gone(2, 9999), l.gone(2, 14_499), l.gone(2, 14_500), l.down(2)]).toEqual([false, true, false, false]);
    expect(l.crashesAfter(2, 9000)).toBe(true);
    expect(l.crashesAfter(2, 10_000)).toBe(false);
    expect(l.gone(1, 12_000)).toBe(false);
  });

  it('again and again: each crash counts once', () => {
    const l = new Lives();
    for (let life = 0; life < 9; life++) {
      const at = 10_000 * (life + 1);
      expect(l.knows(0, life)).toBe(false);
      expect(l.crashed(0, life, at)).toBe(true);
      l.returns(0, life + 1, at + 4500);
      expect([l.gone(0, at - 1), l.gone(0, at), l.gone(0, at + 4499), l.gone(0, at + 4500)]).toEqual([false, true, true, false]);
      expect(l.newestSince(0)).toBe(at + 4500);
      expect([l.ended(0, at + 4499), l.ended(0, at + 4500), l.ended(0, at + 9000)]).toEqual([-Infinity, at + 4500, -Infinity]);
      l.returns(0, life + 1, at + 4500); // the next snapshot says it again
      expect(l.ended(0, at + 9000)).toBe(-Infinity);
    }
  });

  it('whoever comes in later knows of no crash, only that the car is there from a moment on', () => {
    const l = new Lives();
    l.returns(3, 7, 80_000);
    expect([l.gone(3, 79_000), l.gone(3, 80_000), l.ended(3, 90_000)]).toEqual([true, false, -Infinity]);
  });

  it('police who leap back to the others are on the road until then, whatever time one asks for; a crash after that is one like any other', () => {
    const l = new Lives();
    l.returns(0, 1, 23_800, true);
    expect([l.gone(0, 19_000), l.gone(0, 23_799), l.gone(0, 23_800), l.leapt(0), l.newestSince(0), l.ended(0, 24_000)]).toEqual([false, false, false, true, 23_800, -Infinity]);
    l.crashed(0, 1, 24_000); l.returns(0, 2, 27_500);
    expect([l.gone(0, 21_000), l.gone(0, 23_900), l.gone(0, 25_000), l.gone(0, 27_500), l.leapt(0)]).toEqual([false, false, true, false, false]); // (whoever watches may be seconds behind)
    l.clear(); l.returns(0, 1, 5000);
    expect([l.gone(0, 4000), l.leapt(0)]).toEqual([true, false]);
  });

  it('Pass the Bomb: the car that was to be back never is, and lies there for good; told again and again it is the same', () => {
    const l = new Lives();
    l.crashed(1, 0, 5000); l.returns(1, 1, 9000);
    l.crashed(1, 1, 20_000); l.returns(1, 2, 23_500);
    for (let i = 0; i < 2; i++) l.stays(1, 2);
    expect([l.gone(1, 12_000), l.gone(1, 21_000), l.gone(1, 60_000), l.down(1), l.newestSince(1)]).toEqual([false, true, true, true, 9000]);
    expect([l.ended(1, 60_000), l.ended(1, 60_000)]).toEqual([9000, -Infinity]); // (of the crash before)
    // A leap that ends before it lands: the car is on the road until its bang.
    l.returns(0, 1, 30_000, true); l.stays(0, 1);
    expect([l.leapt(0), l.newestSince(0), l.gone(0, 29_000)]).toEqual([false, -Infinity, false]);
    l.crashed(0, 0, 29_500);
    expect([l.gone(0, 29_400), l.gone(0, 31_000)]).toEqual([false, true]);
    l.stays(3, 1); // nobody said anything of that one
    expect([l.gone(3, 1000), l.down(3)]).toEqual([false, false]);
  });

  it('a crash that is taken back never was', () => {
    const l = new Lives();
    l.crashed(1, 0, 5000);
    l.undo(1, 0);
    expect([l.gone(1, 6000), l.knows(1, 0), l.down(1)]).toEqual([false, false, false]);
  });
});

describe('coming back', () => {
  it('at half the speed before the blow, and never slower than the slow lane', () => {
    expect([80, 60, 40, 0, Number.NaN].map((v) => Math.round(speedBack(v) * 3.6))).toEqual([144, 108, 82, 82, 82]);
    expect(speedBack(2 * COME_BACK_SLOWEST)).toBeCloseTo(COME_BACK_SLOWEST, 6);
  });
  it('not before whoever watches furthest behind has seen the crash', () => { expect(COME_BACK_MS).toBeGreaterThan(MAX_PLAYBACK_DELAY_MS + 300); expect(COME_BACK_LEAD_MS).toBeLessThan(COME_BACK_MS); });
});

describe('a car whose bomb went off as it lay there', () => {
  it('never comes back, however often the room still names its next life', () => {
    const l = new Lives(); l.crashed(2, 0, 30_000); l.returns(2, 1, 35_100); l.stays(2, 1);
    l.returns(2, 1, 35_100); expect([l.gone(2, 60_000), l.down(2), l.ended(2, 60_000)]).toEqual([true, true, Number.NEGATIVE_INFINITY]);
    l.clear(); l.crashed(2, 0, 30_000); l.returns(2, 1, 35_100); expect(l.gone(2, 60_000)).toBe(false); // (another run)
  });
});
