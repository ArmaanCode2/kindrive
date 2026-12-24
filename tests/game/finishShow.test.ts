import { describe, expect, it } from 'vitest';
import { FINISH, finishWords, FinishShow, moodAt, newMood, paceAt, SHOWN_SECONDS } from '../../src/game/finishShow';

const at = (ms: number, calm = false, won = false) => moodAt(ms, calm, won, newMood());

describe('the finish in slow motion', () => {
  it('slows down at once, nearly stops with the text, never stands still, and is back at full pace in the end', () => {
    expect(paceAt(-1)).toBe(1); expect(paceAt(0)).toBe(1);
    expect(paceAt(FINISH.slowBy)).toBeCloseTo(FINISH.pace); expect(paceAt(FINISH.text)).toBeCloseTo(FINISH.pace); expect(paceAt(FINISH.text + FINISH.stopBy)).toBeCloseTo(FINISH.last);
    for (let ms = 0; ms < FINISH.back; ms += 10) { expect(paceAt(ms)).toBeGreaterThanOrEqual(FINISH.last - 1e-9); expect(paceAt(ms + 10)).toBeLessThanOrEqual(Math.max(paceAt(ms), ms + 10 >= FINISH.back ? 1 : 0) + 1e-9); }
    expect(paceAt(FINISH.back)).toBe(1);
    expect(SHOWN_SECONDS).toBeGreaterThan(0.4); expect(SHOWN_SECONDS).toBeLessThan(0.9); // (slowView.ts keeps a little more than a second)
  });

  it('blurs by degrees, most of it behind the text, and is sharp and in colour before and after', () => {
    for (const ms of [-1, FINISH.end, 1e6]) expect(at(ms)).toEqual({ blur: 0, colour: 1, warm: 0, dark: 0, slow: 0 });
    let last = 0; for (let ms = 0; ms <= FINISH.back; ms += 20) { const b = at(ms).blur; expect(b).toBeGreaterThanOrEqual(last - 1e-9); expect(b - last).toBeLessThan(0.02); last = b; }
    expect(last).toBeGreaterThan(0.6); expect(at(FINISH.text).blur).toBeLessThan(0.45 * last);
    for (let ms = FINISH.back; ms < FINISH.end; ms += 20) expect(at(ms + 20).blur).toBeLessThanOrEqual(at(ms).blur + 1e-9);
    // Nothing jumps from one picture to the next.
    for (let ms = 0; ms < FINISH.end + 100; ms += 16) for (const k of ['colour', 'dark', 'warm'] as const) expect(Math.abs(at(ms + 16, false, true)[k] - at(ms, false, true)[k]), `${k} ${ms}`).toBeLessThan(0.08);
  });

  it('is pale for all, golden and in full colour only for who has won', () => {
    const lost = at(3000), won = at(3000, false, true);
    expect(lost.colour).toBeLessThan(0.6); expect(lost.warm).toBe(0); expect(won.colour).toBeGreaterThan(1); expect(won.warm).toBeCloseTo(1);
  });

  it('is only the text for whoever wants less motion: they see the road as it is, and go on driving', () => {
    for (let ms = 0; ms < FINISH.end; ms += 50) expect(at(ms, true, true)).toEqual({ blur: 0, colour: 1, warm: 0, dark: 0, slow: 0 });
    const f = new FinishShow(); f.start('race', true); expect(f.past).toBe(false); f.step(3); expect([f.on, f.past, f.text]).toEqual([true, false, true]);
    f.skip(); expect(f.ms).toBe(3000); // (their keys drive the car)
    f.step(30); expect(f.on).toBe(false);
  });

  it('goes through its parts and ends by itself, also when no picture comes for a while', () => {
    const f = new FinishShow(); expect([f.on, f.past, f.text]).toEqual([false, false, false]);
    f.start('race', false); expect([f.on, f.past, f.text]).toEqual([true, true, false]);
    f.step(FINISH.text / 1000); expect(f.text).toBe(true);
    f.step((FINISH.back - FINISH.text) / 1000); expect([f.on, f.past]).toEqual([true, false]);
    f.step(1); expect([f.on, f.text]).toEqual([false, false]);
    f.start('escape', false); f.stop(); expect(f.on).toBe(false); f.step(1); expect(f.on).toBe(false);
  });

  it('a key ends it, but not before one could read the text', () => {
    const f = new FinishShow(); f.skip(); expect(f.on).toBe(false);
    f.start('race', false); f.step(2); f.skip(); expect(f.ms).toBe(2000);
    f.step(1); f.skip(); f.step(0.016); expect([f.on, f.past]).toEqual([true, false]);
    const ms = f.ms; f.skip(); expect(f.ms).toBe(ms);
  });

  it('says who won, which place, that one is through, or that one got away', () => {
    expect(finishWords('race', 1, 3, '1st', '2:31.40', '5 km')).toEqual({ big: 'Winner', small: '5 km in 2:31.40', won: true });
    expect(finishWords('race', 2, 3, '2nd', '2:31.40', '5 km')).toEqual({ big: 'Finished', small: '2nd place  ·  5 km in 2:31.40', won: false });
    expect(finishWords('race', 1, 1, '1st', '2:31.40', '5 km')).toEqual({ big: 'Finished', small: '5 km in 2:31.40', won: false }); // alone: nobody was beaten
    expect(finishWords('race', 0, 4, '', '', '5 km')).toEqual({ big: 'Finished', small: '', won: false }); // the room has not answered yet
    expect(finishWords('race', 0, 2, '', '2:31.40', '5 km', ', 5 s of it for the peek').small).toBe('5 km in 2:31.40, 5 s of it for the peek');
    expect(finishWords('escape', 0, 0, '', '4:02.00', '10 km')).toEqual({ big: 'Escaped', small: '10 km in 4:02.00', won: true });
  });
});
