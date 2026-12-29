import { describe, expect, it } from 'vitest';
import {
  dodged, DODGE_WITHIN_M, draw, endHold, fuseMs, HIT_WAIT_MS, HitJudge, holdAt, holdNow, HOLDS_KEPT, leapBehind, newBomb, NEXT_BOMB_MS, noHitBack, pass, type Hit,
} from '../../src/game/bomb';

const near = (): number => 0.2, far = (): number => 9, unknown = (): number => Number.NaN;
const hit = (by: number, car: number, ms: number, push = 4): Hit => ({ by, car, ms, push });

describe('the timer', () => {
  it('starts at 30 s, or 20 with five or more, and gets 3 s shorter with each pass, never under 10', () => {
    expect([0, 1, 2, 6, 7, 20].map((n) => fuseMs(4, n))).toEqual([30_000, 27_000, 24_000, 12_000, 10_000, 10_000]);
    expect([0, 1, 3, 4, 9].map((n) => fuseMs(5, n))).toEqual([20_000, 17_000, 11_000, 10_000, 10_000]);
  });
});

describe('who has the bomb', () => {
  it('nobody, then whoever is drawn, then whoever was hit, each from its own moment on', () => {
    const b = newBomb(3);
    expect(holdNow(b)).toBeNull();
    expect(b.next).toBe(5000);
    draw(b, 2, 5000);
    pass(b, 0, 12_000);
    expect(holdNow(b)).toMatchObject({ slot: 0, by: 2, ms: 12_000, zero: 39_000 });
    expect([4999, 5000, 11_999, 12_000].map((t) => holdAt(b, t)?.slot)).toEqual([undefined, 2, 2, 0]);
  });

  it('after a bang nobody has it, and the next bomb is as long as the first', () => {
    const b = newBomb(3);
    draw(b, 1, 5000); pass(b, 0, 8000); endHold(b, 35_000, true);
    expect(holdNow(b)).toBeNull();
    expect(holdAt(b, 34_999)?.slot).toBe(0);
    expect(holdAt(b, 35_000)).toBeNull();
    expect(b.next).toBe(35_000 + NEXT_BOMB_MS);
    draw(b, 1, 40_000);
    expect(holdNow(b)?.zero).toBe(70_000);
    expect(b).toMatchObject({ n: 2, passes: 0, next: null });
  });

  it('keeps the last few only', () => {
    const b = newBomb(2);
    draw(b, 0, 5000);
    for (let i = 1; i < 12; i++) pass(b, i % 2, 5000 + i * 4000);
    expect(b.holds).toHaveLength(HOLDS_KEPT);
    expect(b.passes).toBe(11);
  });

  it('only the two of a pass drive through each other, for three seconds', () => {
    const b = newBomb(4);
    draw(b, 0, 5000); pass(b, 1, 9000); pass(b, 2, 10_000);
    expect(noHitBack(b, 1, 0, 8999)).toBe(false);
    expect(noHitBack(b, 0, 1, 11_999)).toBe(true);
    expect(noHitBack(b, 0, 1, 12_000)).toBe(false);
    expect(noHitBack(b, 1, 2, 12_999)).toBe(true);
    expect(noHitBack(b, 0, 2, 10_500)).toBe(false);
  });
});

describe('crashing or hiding right in front of the bomb car', () => {
  const held = () => { const b = newBomb(4); draw(b, 0, 5000); return b; };

  it('counts from 0 to 30 m ahead, by the clock of the bomb, and not for the one who must not be hit back', () => {
    const b = held();
    expect([-0.1, 0, 12, DODGE_WITHIN_M, 30.1, Number.NaN].map((m) => dodged(b, 1, 7000, m))).toEqual([false, true, true, true, false, false]);
    expect([4999, 5000, 34_999, 35_000].map((t) => dodged(b, 1, t, 5))).toEqual([false, true, true, false]);
    expect(dodged(b, 0, 7000, 5)).toBe(false);
    pass(b, 1, 8000);
    expect([10_999, 11_000].map((t) => dodged(b, 0, t, 5))).toEqual([false, true]);
    expect(dodged(b, 2, 8100, 5)).toBe(true);
  });

  it('is one pass, to the earliest of them, also if it was a hit', () => {
    const b = held(), j = new HitJudge();
    j.dodges(2, 7050, 7100); j.dodges(3, 7020, 7150);
    expect(j.due()).toBe(7100 + HIT_WAIT_MS);
    expect(j.late(b, 7500, unknown)).toEqual({ to: 3, ms: 7020 });
    expect(j.due()).toBe(Infinity);
    j.dodges(2, 8050, 8100);
    expect(j.hear(b, hit(2, 0, 8000), 8120, near)).toEqual({ to: 2, ms: 8000 });
    expect(j.due()).toBe(Infinity);
    j.hear(b, hit(0, 2, 9000), 9080, near); j.dodges(2, 9050, 9100);
    expect(j.late(b, 9480, near)).toEqual({ to: 2, ms: 9000 });
    expect(j.due()).toBe(Infinity);
    j.hear(b, hit(0, 2, 9500), 9580, near); j.dodges(2, 9550, 9600); // (the places say it was no hit)
    expect(j.late(b, 9980, far)).toBeNull();
    expect(j.late(b, 10_000, far)).toEqual({ to: 2, ms: 9550 });
  });

  it('does not count when the bomb car turns out to have crashed first', () => {
    const b = held(), j = new HitJudge();
    j.dodges(2, 7050, 7100); j.dodges(3, 7000, 7100); j.undodge(7020);
    expect(j.late(b, 7500, near)).toEqual({ to: 3, ms: 7000 });
    j.dodges(2, 8050, 8100); j.undodge(8050);
    expect(j.due()).toBe(Infinity);
  });
});

describe('R', () => {
  it('works when nobody is within 200 m ahead, and goes behind whoever is nearest', () => {
    expect(leapBehind(1000, [1000, 1150, 900], 0)).toBe(-1);
    expect(leapBehind(1000, [1000, 1250, 900], 0)).toBe(2);
    expect(leapBehind(1000, [1000, 1250, 600], 0)).toBe(1);
    expect(leapBehind(1000, [1000, Number.NaN, Number.NaN], 0)).toBe(-1);
  });
});

describe('what counts as a hit', () => {
  const held = () => { const b = newBomb(4); draw(b, 0, 5000); return b; };

  it('the one who was hit is believed at once', () => {
    expect(new HitJudge().hear(held(), hit(2, 0, 7000, 0.4), 7100, () => 9.5)).toEqual({ to: 2, ms: 7000 });
  });

  it('if the places are not here yet, they are asked for; still not known at the end, the one who was hit is believed', () => {
    const b = held(), j = new HitJudge();
    expect(j.hear(b, hit(2, 0, 7000), 7100, unknown)).toBeNull();
    expect(j.due()).toBe(7200);
    for (let t = 7200; t < 7500; t += 100) expect(j.late(b, t, unknown)).toBeNull();
    expect(j.late(b, 7500, unknown)).toEqual({ to: 2, ms: 7000 });
    j.hear(b, hit(2, 0, 8000), 8100, unknown);
    expect(j.late(b, 8200, () => 40)).toBeNull(); // (now they are here, and it was far away)
    expect(j.due()).toBe(Infinity);
    // The word of the bomb car does not take the place of theirs.
    j.hear(b, hit(0, 2, 8990), 9000, unknown); j.hear(b, hit(2, 0, 9000), 9050, unknown); j.hear(b, hit(0, 2, 8980), 9060, unknown);
    expect(j.late(b, Infinity, unknown)).toEqual({ to: 2, ms: 9000 });
  });

  it('the bomb car alone has to wait, and the places have to agree', () => {
    const b = held(), j = new HitJudge();
    expect(j.hear(b, hit(0, 2, 7000), 7100, near)).toBeNull();
    expect(j.due()).toBe(7100 + HIT_WAIT_MS);
    expect(j.late(b, 7499, near)).toBeNull();
    expect(j.late(b, 7500, near)).toEqual({ to: 2, ms: 7000 });
    expect(j.due()).toBe(Infinity);
    j.hear(b, hit(0, 2, 8000), 8100, far);
    expect(j.late(b, 8500, far)).toBeNull();
    expect(j.due()).toBe(Infinity);
  });

  it('places that are not here yet are waited for, but not for ever', () => {
    const b = held(), j = new HitJudge();
    j.hear(b, hit(0, 2, 8000), 8100, unknown);
    expect(j.late(b, 8500, unknown)).toBeNull();
    expect(j.due()).toBe(8600);
    expect(j.late(b, 8600, near)).toEqual({ to: 2, ms: 8000 });
    j.hear(b, hit(0, 2, 9000), 9100, unknown);
    for (let t = 9500; t <= 9900; t += 100) expect(j.late(b, t, unknown)).toBeNull();
    expect(j.due()).toBe(Infinity);
  });

  it('nobody takes the bomb from far away', () => {
    expect(new HitJudge().hear(held(), hit(2, 0, 7000), 7100, () => 40)).toBeNull();
  });

  it('somebody who was hit before the one who speaks up gets it, if the places say so', () => {
    const b = held(), j = new HitJudge();
    j.hear(b, hit(0, 3, 7000), 7050, near);
    expect(j.hear(b, hit(1, 0, 7040), 7100, near)).toEqual({ to: 3, ms: 7000 });
    j.hear(b, hit(0, 3, 7000), 7050, near);
    expect(j.hear(b, hit(1, 0, 7040), 7100, (_a, c) => (c === 3 ? 5 : 0.2))).toEqual({ to: 1, ms: 7040 });
  });

  it('a graze only the bomb car felt is none, nor a hit of two others', () => {
    const b = held(), j = new HitJudge();
    j.hear(b, hit(0, 2, 7000, 0.9), 7100, near);
    expect(j.due()).toBe(Infinity);
    expect(j.hear(b, hit(1, 2, 7000), 7100, near)).toBeNull();
    expect(j.hear(b, hit(0, 0, 7000), 7100, near)).toBeNull();
  });

  it('of two that the bomb car hit, the first one gets it', () => {
    const b = held(), j = new HitJudge();
    j.hear(b, hit(0, 3, 7050), 7100, near); j.hear(b, hit(0, 1, 7010), 7100, near);
    expect(j.late(b, 7600, near)).toEqual({ to: 1, ms: 7010 });
  });

  it('counts from before zero, however late it is told, and not from after it or before the pass', () => {
    const b = held(), j = new HitJudge();
    expect(j.hear(b, hit(1, 0, 35_000), 35_100, near)).toBeNull();
    expect(j.hear(b, hit(1, 0, 4990), 5100, near)).toBeNull();
    expect(j.hear(b, hit(1, 0, 34_999), 35_600, near)).toEqual({ to: 1, ms: 34_999 });
  });

  it('does not go straight back for three seconds, but on to a third one', () => {
    const b = held(), j = new HitJudge();
    pass(b, 1, 7000);
    expect(j.hear(b, hit(0, 1, 9999), 10_100, near)).toBeNull();
    expect(j.hear(b, hit(2, 1, 7100), 7200, near)).toEqual({ to: 2, ms: 7100 });
    expect(j.hear(b, hit(0, 1, 10_000), 10_100, near)).toEqual({ to: 0, ms: 10_000 });
  });

  it('without a direct link two that were on top of each other have touched, if the places say so', () => {
    const b = held(), j = new HitJudge(), says: Hit = { by: 1, car: 0, ms: 9000, push: 0, near: true };
    expect(j.hear(b, says, 9100, near)).toEqual({ to: 1, ms: 9000 });
    expect(j.hear(b, says, 9100, (_a, _b, ms) => (ms < 8800 ? 4 : 0))).toBeNull();
    expect(j.hear(b, says, 9100, unknown)).toBeNull();
  });
});
