import { describe, expect, it } from 'vitest';
import { Nerves } from '../src/traffic/nerves';

describe('who is cut up', () => {
  it('honks once and brakes as long as we are right before them, and a moment longer', () => {
    const n = new Nerves(), got: number[] = [];
    for (let i = 0; i < 90; i++) got.push(n.meets(50 + i / 60, 7, i < 30 ? 4 : 12, -1, -5));
    expect(got[0]).toBe(2); expect(got.slice(1, 60).every((g) => g === 1)).toBe(true); expect(got[89]).toBe(0);
  });
  it('does not care about a car beside it, in the next lane or well ahead', () => {
    const n = new Nerves();
    expect(n.meets(5, 1, -2, -1, 0)).toBe(0); expect(n.meets(5, 1, 3, 1.4, 0)).toBe(0); expect(n.meets(5, 1, 16, -1, -10)).toBe(0);
    expect(n.meets(5, 1, 12, -1, 15)).toBe(2); // much faster than we are: that is near
  });
  it('leaves some quiet between two horns, and starts afresh in a new run', () => {
    const n = new Nerves();
    expect(n.meets(10, 1, 3, -1, 0)).toBe(2); expect(n.meets(12, 2, 3, -1, 0)).toBe(1); expect(n.meets(17, 3, 3, -1, 0)).toBe(2); expect(n.meets(1, 3, 3, -1, 0)).toBe(2);
  });
});
