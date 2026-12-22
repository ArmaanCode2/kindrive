import { describe, expect, it } from 'vitest';
import { ArrivalFilter, STUCK_FRAMES, STUCK_MS } from '../../src/net/arrivals';
import { DelayStats } from '../../src/net/delayStats';
import { CAR_FLAG } from '../../src/net/protocol';

const P = CAR_FLAG.PAUSED;

describe('ArrivalFilter: one stream from direct frames and the room\'s copies', () => {
  it('takes the first arrival of each frame, whichever way it came, and drops late and overtaken ones', () => {
    const f = new ArrivalFilter();
    const got = [3, 6, 3, 9, 6, 15, 12, 9, 12, 15, 18].filter((t) => f.accept(2, t, t * 16, 0, t));
    expect(got).toEqual([3, 6, 9, 15, 18]);
  });

  it('copies a second late never look like a restarted sender, however many there are', () => {
    const f = new ArrivalFilter();
    let wrong = 0;
    for (let i = 0; i < 400; i++) {
      const now = i * 50;
      expect(f.accept(0, 1000 + i * 3, now, 0, now)).toBe(true);
      if (i >= 24 && f.accept(0, 1000 + (i - 24) * 3, now - 1200, 0, now)) wrong++;
    }
    expect(wrong).toBe(0);
  });

  it('counts on over the 16-bit wrap', () => {
    const f = new ArrivalFilter();
    expect([65_530, 65_533, 1, 65_533, 4].map((t) => f.accept(1, t, 0, 0, 0))).toEqual([true, true, true, false, true]);
  });

  it('the PAUSED frame of the same step is news; a copy without it afterwards is not', () => {
    const f = new ArrivalFilter();
    expect(f.accept(0, 50, 800, 0, 0)).toBe(true);
    expect(f.accept(0, 50, 800, P, 1)).toBe(true);
    expect(f.accept(0, 50, 800, P, 2)).toBe(false);
    expect(f.accept(0, 50, 800, 0, 1200)).toBe(false);
    for (let i = 0; i < 20; i++) expect(f.accept(0, 50, 800, 0, 5000 + i)).toBe(false);
  });

  it('the countdown: run time stands at 0 while the ticks go on', () => {
    const f = new ArrivalFilter();
    expect([10, 13, 13, 16].map((t) => f.accept(0, t, 0, 0, 0))).toEqual([true, true, false, true]);
  });

  it('a new page or a new run starts over, one slot at a time', () => {
    const f = new ArrivalFilter();
    f.accept(0, 5000, 80_000, 0, 0);
    f.accept(1, 5000, 80_000, 0, 0);
    f.reset(0);
    expect(f.accept(0, 3, 50, 0, 1)).toBe(true);
    expect(f.accept(1, 3, 50, 0, 1)).toBe(false);
    f.resetAll();
    expect(f.accept(1, 3, 50, 0, 1)).toBe(true);
  });

  it('late copies are no new start, also when the way through the room takes 4 s', () => {
    const f = new ArrivalFilter();
    f.accept(0, 5000, 80_000, 0, 0);
    for (let i = 0; i < 80; i++) expect(f.accept(0, 4760 + 3 * i, 76_000 + 50 * i, 0, i * 50)).toBe(false);
  });

  it('a stream that did start over without a word is picked up again after a while', () => {
    const f = new ArrivalFilter();
    f.accept(0, 5000, 80_000, 0, 0);
    let first = -1;
    for (let i = 0; i < 1000 && first < 0; i++) if (f.accept(0, 10 + i, i * 50, 0, i * 50)) first = i;
    expect(first * 50).toBeGreaterThanOrEqual(STUCK_MS);
    expect(first).toBeGreaterThanOrEqual(STUCK_FRAMES - 1);
    expect(first * 50).toBeLessThan(STUCK_MS + 200);
  });
});

describe('DelayStats', () => {
  it('median, p95, the direct share and the loss, per player', () => {
    const s = new DelayStats();
    for (let i = 1; i <= 100; i++) s.add(3, i, i % 4 !== 0);
    expect(s.quantile(3, 0.5)).toBe(55);
    expect(s.quantile(3, 0.95)).toBe(100);
    expect(s.directShare(3)).toBe(0.75);
    expect(s.positions(3)).toBe(100);
    expect(s.quantile(4, 0.5)).toBeNaN();
    for (const q of [65_534, 65_535, 1, 0, 4, 5]) s.seq(3, q); // 2 and 3 never came
    expect(s.lost(3)).toBeCloseTo(1 - 6 / 8);
    expect(s.lost(4)).toBeNaN();
    s.reset();
    expect(s.positions(3)).toBe(0);
    expect(s.lost(3)).toBeNaN();
  });

  it('early and very late positions stay in range', () => {
    const s = new DelayStats();
    s.add(0, -300, true);
    expect(s.quantile(0, 1)).toBe(5);
    s.add(0, 60_000, false);
    expect(s.quantile(0, 1)).toBe(4000);
  });
});
