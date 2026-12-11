import { describe, expect, it } from 'vitest';
import { hash32, hashInts, unit, Rng } from '../src/core/prng';

describe('hash32', () => {
  it('returns the same value for the same input', () => {
    expect(hash32(12345)).toBe(hash32(12345));
  });

  it('returns an unsigned 32-bit integer', () => {
    for (const x of [0, 1, -1, 2 ** 31, 2 ** 32 - 1, 987654321]) {
      const h = hash32(x);
      expect(Number.isInteger(h)).toBe(true);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(2 ** 32);
    }
  });

  it('gives different outputs for neighbouring inputs', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 1000; i++) seen.add(hash32(i));
    expect(seen.size).toBe(1000);
  });
});

describe('hashInts', () => {
  it('depends on every argument and on order', () => {
    expect(hashInts(1, 2, 3)).not.toBe(hashInts(1, 2, 4));
    expect(hashInts(1, 2, 3)).not.toBe(hashInts(3, 2, 1));
  });

  it('accepts negative slot indexes deterministically', () => {
    expect(hashInts(7, -5, 2)).toBe(hashInts(7, -5, 2));
    expect(hashInts(7, -5, 2)).not.toBe(hashInts(7, 5, 2));
  });
});

describe('unit', () => {
  it('maps hashes into [0, 1) with a mean near 0.5', () => {
    let sum = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const u = unit(hash32(i));
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
      sum += u;
    }
    expect(Math.abs(sum / n - 0.5)).toBeLessThan(0.01);
  });
});

describe('Rng', () => {
  it('produces the same sequence for the same seed', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    for (let i = 0; i < 50; i++) expect(a.next()).toBe(b.next());
  });

  it('produces different sequences for different seeds', () => {
    const a = new Rng(1);
    const b = new Rng(2);
    expect(a.next()).not.toBe(b.next());
  });

  it('range(lo, hi) stays inside the bounds', () => {
    const r = new Rng(9);
    for (let i = 0; i < 1000; i++) {
      const v = r.range(-3, 5);
      expect(v).toBeGreaterThanOrEqual(-3);
      expect(v).toBeLessThan(5);
    }
  });
});
