// Whether anybody is still at the wheel of a car that stands at the side of the road (game/atWheel.ts).
import { describe, expect, it } from 'vitest';
import { ANSWER_MS, AtWheel, STILL_MS } from '../../src/game/atWheel';

describe('a car that stands at the side of the road', () => {
  it('is asked for after a minute and a half without a touch, and left a quarter of a minute later', () => {
    const w = new AtWheel();
    expect([w.left(1000, 500, true), w.left(1000 + STILL_MS - 1, 500, true)]).toEqual([Infinity, Infinity]);
    expect([w.left(1000 + STILL_MS, 500, true), w.left(6000 + STILL_MS, 500, true)]).toEqual([ANSWER_MS, ANSWER_MS - 5000]);
    expect(w.left(1000 + STILL_MS + ANSWER_MS, 500, true)).toBe(0);
  });

  it('a touch now and then is enough, also as the answer', () => {
    const w = new AtWheel();
    let touched = 0;
    for (let now = 0; now < 600_000; now += 1000) { if (now % 80_000 === 0) touched = now; expect(w.left(now, touched, true)).toBe(Infinity); }
    expect(w.left(touched + STILL_MS, touched, true)).toBe(ANSWER_MS);
    touched += STILL_MS + 9000;
    expect([w.left(touched, touched, true), w.left(touched + STILL_MS - 1, touched, true), w.left(touched + STILL_MS, touched, true)]).toEqual([Infinity, Infinity, ANSWER_MS]);
  });

  it('nobody is asked who drives, or whom nobody waits for; the time begins when that changes', () => {
    const w = new AtWheel();
    expect(w.left(500_000, 0, false)).toBe(Infinity);
    expect([w.left(501_000, 0, true), w.left(500_999 + STILL_MS, 0, true), w.left(501_000 + STILL_MS, 0, true)]).toEqual([Infinity, Infinity, ANSWER_MS]);
    expect(w.left(502_000 + STILL_MS, 0, false)).toBe(Infinity);
    expect(w.left(503_000 + STILL_MS, 0, true)).toBe(Infinity);
  });
});
