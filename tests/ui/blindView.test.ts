// Co-pilot's display: when a guide reads that their picture is late.
import { describe, expect, it } from 'vitest';
import { tellsLate } from '../../src/ui/blindView';

describe("the guide's picture", () => {
  it('is called late above half a second, and until it is well below that again: the line does not flicker', () => {
    expect(tellsLate(false, 130)).toBe(false); expect(tellsLate(false, 500)).toBe(false); expect(tellsLate(false, 501)).toBe(true);
    let told = false, changes = 0;
    for (const ms of [130, 480, 510, 490, 505, 450, 500, 360, 340, 480, 400, 130]) { const now = tellsLate(told, ms); if (now !== told) changes++; told = now; }
    expect(told).toBe(false); expect(changes).toBe(2);
  });
});
