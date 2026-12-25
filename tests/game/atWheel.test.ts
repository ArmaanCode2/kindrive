// Whether anybody is still at the wheel of a car that stands at the side of the road (game/atWheel.ts).
import { describe, expect, it } from 'vitest';
import { ALONE_MS, ANSWER_MS, AtWheel, STILL_MS } from '../../src/game/atWheel';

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

  it('nobody is asked who drives; the time begins when the car stands', () => {
    const w = new AtWheel();
    expect(w.left(500_000, 0, false)).toBe(Infinity);
    expect([w.left(501_000, 0, true), w.left(500_999 + STILL_MS, 0, true), w.left(501_000 + STILL_MS, 0, true)]).toEqual([Infinity, Infinity, ANSWER_MS]);
    expect(w.left(502_000 + STILL_MS, 0, false)).toBe(Infinity);
    expect(w.left(503_000 + STILL_MS, 0, true)).toBe(Infinity);
  });

  it('with nobody else in the room it takes ten minutes, and no longer: the page would keep the room awake all night', () => {
    const w = new AtWheel();
    expect([w.left(0, 0, true, false), w.left(STILL_MS + ANSWER_MS, 0, true, false), w.left(ALONE_MS - 1, 0, true, false)]).toEqual([Infinity, Infinity, Infinity]);
    expect([w.left(ALONE_MS, 0, true, false), w.left(ALONE_MS + ANSWER_MS, 0, true, false)]).toEqual([ANSWER_MS, 0]);
    // The time has run on: somebody who comes does not wait another minute and a half, but there is still time to answer.
    const x = new AtWheel();
    x.left(0, 0, true, false);
    expect([x.left(200_000, 0, true, false), x.left(201_000, 0, true, true)]).toEqual([Infinity, ANSWER_MS]);
  });

  it('while the line is down nobody is thrown out; back at the keys before it is up again, they stay', () => {
    const asked = (): AtWheel => { const w = new AtWheel(); w.left(0, 0, true); w.left(STILL_MS, 0, true); return w; }, end = STILL_MS + ANSWER_MS + 5000;
    const w = asked();
    expect(Math.ceil(w.left(end, 0, true, true, false) / 1000)).toBe(1);
    expect([w.left(end + 100, end + 50, true, true, false), w.left(end + 200, end + 50, true, true, true)]).toEqual([Infinity, Infinity]);
    const nobody = asked();
    nobody.left(end, 0, true, true, false);
    expect(nobody.left(end + 200, 0, true, true, true)).toBe(0);
  });
});
