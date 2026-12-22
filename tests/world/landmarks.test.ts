import { describe, expect, it } from 'vitest';
import { bridgeGeometry, landmarkAt, SIGNS } from '../../src/world/landmarks';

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

describe('a bridge', () => {
  it('ends on earth: nothing of its deck hangs in the air, and the slopes face outwards', () => {
    const g = bridgeGeometry(), p = g.getAttribute('position'), n = g.getAttribute('normal');
    let lowest = 0, end = 0, deckEnd = 0;
    for (let i = 0; i < p.count; i++) {
      if (n.getY(i) > 0.3 && n.getY(i) < 0.95) { lowest = Math.min(lowest, p.getY(i)); end = Math.max(end, p.getX(i)); } // a slope of the bank
      if (p.getY(i) > 7) deckEnd = Math.max(deckEnd, p.getX(i));
    }
    expect(lowest).toBeLessThan(-8); expect(end).toBeGreaterThan(deckEnd + 10);
    for (let i = 0; i < p.count; i++) if (p.getY(i) < -9) expect(n.getY(i)).toBeGreaterThan(-0.01); // no slope is inside out
  });
});
