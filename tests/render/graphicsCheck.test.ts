// The result of the graphics check is used again for a week on the same card and screen, and never trusted blindly.
import { describe, expect, it } from 'vitest';
import { CHECK_KEY, savedTier, saveTier } from '../../src/render/graphicsCheck';

const storage = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
};
const DAY = 24 * 3600 * 1000, NOW = 1_800_000_000_000;

describe('the kept graphics check', () => {
  it('answers for the same card and screen, for a week', () => {
    const s = storage();
    expect(savedTier(s, 'card 1920x1080', NOW)).toBeNull();
    saveTier(s, 'card 1920x1080', 'high', NOW);
    expect(savedTier(s, 'card 1920x1080', NOW + 6 * DAY)).toBe('high');
    expect(savedTier(s, 'card 1920x1080', NOW + 8 * DAY)).toBeNull();
    expect(savedTier(s, 'card 1920x1080', NOW - DAY)).toBeNull(); // the clock was put back
    expect(savedTier(s, 'card 3840x2160', NOW)).toBeNull();
    expect(savedTier(s, 'other 1920x1080', NOW)).toBeNull();
  });

  it('ignores nonsense, and does without storage', () => {
    const s = storage();
    for (const bad of ['', '{', '[]', '3', '{"v":1,"where":"a","tier":"ultra","at":1}', '{"v":0,"where":"a","tier":"low","at":1}', '{"v":1,"where":"a","tier":"low"}']) {
      s.setItem(CHECK_KEY, bad);
      expect(savedTier(s, 'a', 2)).toBeNull();
    }
    expect(savedTier(null, 'a', 2)).toBeNull();
    expect(() => saveTier(null, 'a', 'low', 2)).not.toThrow();
    expect(() => saveTier({ getItem: () => null, setItem: () => { throw new Error('full'); } }, 'a', 'low', 2)).not.toThrow();
  });
});
