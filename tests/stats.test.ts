import { describe, expect, it } from 'vitest';
import { combineRounds, engineVerdict, summarize } from '../src/bench/stats';

describe('summarize', () => {
  it('computes median, percentiles and max without changing the input order', () => {
    const samples = [5, 1, 4, 2, 3];
    const s = summarize(samples);
    expect(s.median).toBe(3);
    expect(s.max).toBe(5);
    expect(s.mean).toBe(3);
    expect(samples).toEqual([5, 1, 4, 2, 3]);
  });

  it('puts p99 in the slow tail', () => {
    const samples = Array.from({ length: 100 }, (_, i) => (i === 99 ? 50 : 1));
    expect(summarize(samples).p99).toBe(50);
    expect(summarize(samples).median).toBe(1);
  });

  it('returns zeros for no samples', () => {
    expect(summarize([]).median).toBe(0);
  });
});

describe('combineRounds', () => {
  it('takes the median of each statistic across rounds, so one noisy round does not decide', () => {
    const s = (median: number, p99: number) => ({ median, p95: median, p99, max: p99, mean: median });
    const c = combineRounds([s(1.0, 2), s(5.0, 9), s(1.2, 2.4)]);
    expect(c.median).toBe(1.2);
    expect(c.p99).toBe(2.4);
    expect(c.max).toBe(9);
  });
});

describe('engineVerdict', () => {
  it('keeps Rapier when Jolt is less than 30% faster', () => {
    expect(engineVerdict(2.0, 1.5).verdict).toBe('keep-rapier');
  });

  it('switches to Jolt when it is at least 30% faster', () => {
    const v = engineVerdict(2.0, 1.4);
    expect(v.verdict).toBe('switch-to-jolt');
    expect(v.joltFasterBy).toBeCloseTo(0.3, 5);
  });

  it('keeps Rapier when Jolt is slower', () => {
    const v = engineVerdict(1.0, 1.6);
    expect(v.verdict).toBe('keep-rapier');
    expect(v.joltFasterBy).toBeLessThan(0);
  });
});
