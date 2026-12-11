import { describe, expect, it } from 'vitest';
import { FixedStepper } from '../src/core/fixedStep';

describe('FixedStepper', () => {
  it('runs one step per 60 Hz frame', () => {
    const s = new FixedStepper(1 / 60, 3);
    let total = 0;
    for (let i = 0; i < 60; i++) total += s.advance(1 / 60).steps;
    expect(total).toBe(60);
  });

  it('runs about one step every other frame at 120 Hz', () => {
    const s = new FixedStepper(1 / 60, 3);
    let total = 0;
    for (let i = 0; i < 120; i++) total += s.advance(1 / 120).steps;
    expect(total).toBeGreaterThanOrEqual(59);
    expect(total).toBeLessThanOrEqual(60);
  });

  it('runs two steps per 30 Hz frame', () => {
    const s = new FixedStepper(1 / 60, 3);
    s.advance(1 / 30);
    expect(s.advance(1 / 30).steps).toBe(2);
  });

  it('never runs more than maxSteps and drops the excess time', () => {
    const s = new FixedStepper(1 / 60, 3);
    const plan = s.advance(1.0);
    expect(plan.steps).toBe(3);
    expect(plan.droppedSeconds).toBeGreaterThan(0);
    // After dropping, the next normal frame behaves normally again.
    expect(s.advance(1 / 60).steps).toBeLessThanOrEqual(1);
  });

  it('reports an interpolation alpha in [0, 1)', () => {
    const s = new FixedStepper(1 / 60, 3);
    for (let i = 0; i < 200; i++) {
      const plan = s.advance((i % 7 + 1) / 300);
      expect(plan.alpha).toBeGreaterThanOrEqual(0);
      expect(plan.alpha).toBeLessThan(1);
    }
  });

  it('ignores negative or NaN frame times', () => {
    const s = new FixedStepper(1 / 60, 3);
    expect(s.advance(-1).steps).toBe(0);
    expect(s.advance(Number.NaN).steps).toBe(0);
  });
});
