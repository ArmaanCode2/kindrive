import { describe, expect, it } from 'vitest';
import { MAX_BUMP_IMPULSE, pickBump, type BumpMessage } from '../../src/net/bumpMessage';

const good: BumpMessage = { t: 'bump', car: 3, runMs: 12_345, jx: 100, jy: 0, jz: -2400, px: 0.9, py: -0.1, pz: -2 };

describe('the message about a bump only one page saw', () => {
  it('takes a good one, and nothing but its own fields', () => {
    const picked = pickBump(JSON.parse(JSON.stringify({ ...good, more: 'x' })));
    expect(picked).toEqual(good);
    expect(Object.keys(picked!).sort()).toEqual(Object.keys(good).sort());
  });

  it('refuses what is no message at all', () => {
    for (const v of [null, undefined, 7, 'bump', [], {}, { t: 'bump' }, { ...good, t: 'crash' }]) expect(pickBump(v)).toBeNull();
  });

  it('refuses nonsense in any field', () => {
    const bad: Record<string, unknown[]> = {
      car: [-1, 8, 1.5, '3', null], runMs: [-1, 0.5, 1e12, Number.NaN, '5'],
      jx: [Number.NaN, Infinity, 1e6, '1', null], jy: [Number.NaN, -1e6], jz: [Infinity, 'a', undefined],
      px: [5, Number.NaN], py: [-5, '0'], pz: [10, null],
    };
    for (const [field, values] of Object.entries(bad)) for (const v of values) expect(pickBump({ ...good, [field]: v }), `${field} ${String(v)}`).toBeNull();
  });

  it('refuses a push of nothing, and one no bump gives', () => {
    expect(pickBump({ ...good, jx: 0, jy: 0, jz: 0 })).toBeNull();
    const each = MAX_BUMP_IMPULSE * 0.9;
    expect(pickBump({ ...good, jx: each, jz: 0 })).not.toBeNull();
    expect(pickBump({ ...good, jx: each, jz: each })).toBeNull(); // each alone would do
  });
});
