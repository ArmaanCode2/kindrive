// The time that goes with a car's place (stepTime.ts): evenly spaced like the physics steps, and never far from the run clock.
import { describe, expect, it } from 'vitest';
import { MOST_MS, StepTime } from '../../src/game/stepTime';

const STEP = 1000 / 60;

describe('StepTime', () => {
  it('takes the saw out of the run clock: a clock that runs half a step ahead and back once a second moves it by a fraction of a millisecond', () => {
    const t = new StepTime();
    let before = Number.NaN;
    for (let tick = 1; tick <= 1800; tick++) {
      const clock = tick * STEP + 500 + ((tick % 60) / 60) * STEP, at = clock + t.shift(clock, tick);
      if (tick > 300) expect(Math.abs(at - before - STEP)).toBeLessThan(0.03);
      before = at;
      if (tick > 900) expect(Math.abs(at - tick * STEP - 500 - STEP / 2)).toBeLessThan(0.6);
    }
  });

  it('is on average where the run clock is, and never further from it than MOST_MS, whatever the clock does', () => {
    const t = new StepTime();
    let clock = 0, off = 0, sum = 0, n = 0;
    for (let tick = 1; tick <= 6000; tick++) {
      // Steps left out on a slow computer: the clock catches up by up to a tenth, for seconds.
      if (tick % 900 === 0) off = 240;
      const gain = Math.min(off, 0.1 * STEP);
      off -= gain;
      clock += STEP + gain;
      const s = t.shift(clock, tick);
      expect(Math.abs(s)).toBeLessThanOrEqual(MOST_MS + 1e-9);
      sum += s; n++;
    }
    expect(Math.abs(sum / n)).toBeLessThan(MOST_MS / 2);
  });

  it('a jump of the clock, a pause without steps and a new run move it at once', () => {
    const t = new StepTime();
    for (let tick = 1; tick <= 100; tick++) t.shift(tick * STEP, tick);
    expect(t.shift(100 * STEP + 400, 101)).toBeCloseTo(0, 6); // (forward)
    expect(t.shift(100 * STEP + 5000, 101)).toBeCloseTo(0, 6); // (no step in between: a tab that was hidden)
    expect(t.shift(100 * STEP, 102)).toBeCloseTo(0, 6); // (back)
    t.reset();
    expect(t.shift(7, 103)).toBeCloseTo(0, 6);
  });

  it('without a step in between it is the same place at the same time, though the run clock moved: a pause is told with the time that was sent', () => {
    const t = new StepTime();
    for (let tick = 1; tick <= 50; tick++) t.shift(tick * STEP + (tick % 2), tick);
    const at = 50 * STEP + t.shift(50 * STEP, 50);
    expect(50 * STEP + 3 + t.shift(50 * STEP + 3, 50)).toBeCloseTo(at, 9);
    expect(50 * STEP - 2 + t.shift(50 * STEP - 2, 50)).toBeCloseTo(at, 9);
  });

  it("goes on when the simulation's counter wraps", () => {
    const t = new StepTime();
    for (let i = 0; i < 400; i++) {
      const clock = i * STEP + (i % 5), s = t.shift(clock, (65400 + i) & 0xffff);
      if (i > 0) expect(Math.abs(s)).toBeLessThan(5);
    }
  });
});
