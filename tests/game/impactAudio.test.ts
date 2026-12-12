// Impact sound shape (P4): a hard hit is a quieter, shorter, duller thud that grows with Δv; a crash is
// the full bang.
import { describe, expect, it } from 'vitest';
import { impactShape, type ImpactShape } from '../../src/game/impactAudio';

const shape = (): ImpactShape => ({ level: 0, seconds: 0, cutoff: 0 });

describe('impactShape', () => {
  it('grows with Δv across the hard-hit range and stays inside it', () => {
    const low = { ...impactShape(4, false, shape()) };
    const high = { ...impactShape(9, false, shape()) };
    expect(low.level).toBeCloseTo(0.35, 9);
    expect(high.level).toBeCloseTo(0.75, 9);
    expect(high.seconds).toBeGreaterThan(low.seconds);
    expect(high.cutoff).toBeGreaterThan(low.cutoff);
    expect(impactShape(2, false, shape()).level).toBeCloseTo(0.35, 9);
    expect(impactShape(40, false, shape()).level).toBeCloseTo(0.75, 9);
    expect(impactShape(Number.NaN, false, shape()).level).toBeCloseTo(0.35, 9);
  });

  it('a crash is louder, longer and brighter than any hard hit', () => {
    const crash = impactShape(0, true, shape());
    const hit = impactShape(9, false, shape());
    expect(crash.level).toBe(1);
    expect(crash.seconds).toBeGreaterThan(hit.seconds);
    expect(crash.cutoff).toBeGreaterThan(hit.cutoff);
  });
});
