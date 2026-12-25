// At night the smaller half of the trees and bushes is drawn less far than the others.
import { describe, expect, it } from 'vitest';
import { lightOf, newLight } from '../../src/render/atmosphere';
import { smallPlantsSeen } from '../../src/render/scene';
import { conditionsAt, newConditions, WEATHERS } from '../../src/world/conditions';

describe('smallPlantsSeen', () => {
  const c = newConditions(), l = newLight();
  it('all of them by day in any weather, up to 200 m in the night, and in between the end moves in from far away', () => {
    for (const weather of WEATHERS) { conditionsAt(1, { weather, time: 'day' }, 0, c); expect(smallPlantsSeen(lightOf(c, l), 420)).toBe(Infinity); }
    conditionsAt(1, { weather: 'clear', time: 'day' }, 0, c); let before = Infinity;
    for (c.hour = 18; c.hour < 23; c.hour += 0.02) { const now = smallPlantsSeen(lightOf(c, l), 420); expect(now).toBeLessThanOrEqual(before); if (before < 700) expect(before - now).toBeLessThan(120); before = now; }
    expect(before).toBeCloseTo(200);
  });
  it('on Low, whose land ends soon after that, all of them always', () => { conditionsAt(1, { weather: 'clear', time: 'night' }, 0, c); expect(smallPlantsSeen(lightOf(c, l), 250)).toBe(Infinity); });
});
