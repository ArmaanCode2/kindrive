import { describe, expect, it } from 'vitest';
import { landmarkAt, SIGNS } from '../../src/world/landmarks';

describe('landmarkAt', () => {
  const all = Array.from({ length: 2000 }, (_, i) => landmarkAt(5, i));
  it('is the same for everyone, and leaves the start free', () => {
    expect(all[0]).toBeNull();
    for (let i = 0; i < 50; i++) expect(landmarkAt(5, i)).toEqual(all[i]);
  });
  it('mixes bridges, signs and empty stretches', () => {
    const n = (k: string | null) => all.filter((l) => (l?.kind ?? null) === k).length / all.length;
    for (const k of ['bridge', 'signs', null]) expect(n(k)).toBeGreaterThan(0.12);
  });
  it('never stands on a lamp post or in another landmark, and always has a sign to show', () => {
    let before = -Infinity;
    for (const l of all) { if (!l) continue; expect((l.z % 50 + 50) % 50).toBe(0); expect(l.z - before).toBeGreaterThan(300); before = l.z; expect(SIGNS[l.variety]).toBeDefined(); }
  });
});
