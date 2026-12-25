// How far off plants are drawn at night: never nearer than where the fog has closed, and never so that one sees it happen.
import { describe, expect, it } from 'vitest';
import { lightOf, newLight } from '../../src/render/atmosphere';
import { plantsSeen } from '../../src/render/scene';
import { conditionsAt, DAY_TIMES, newConditions, RANDOM_SKY, WEATHERS } from '../../src/world/conditions';

const c = newConditions(), l = newLight();
const seen = (metres: number): number => plantsSeen(lightOf(c, l), c, metres);

describe('plantsSeen', () => {
  it('by day every plant is drawn, in any weather', () => { for (const weather of WEATHERS) { conditionsAt(1, { weather, time: 'day' }, 0, c); expect(seen(420)).toBe(Infinity); } });

  it('at night: to a little beyond the end of thick fog, and as far as there is land under a clear sky', () => {
    conditionsAt(1, { weather: 'fog', time: 'night' }, 0, c); expect(seen(420)).toBeGreaterThan(150); expect(seen(420)).toBeLessThan(175);
    conditionsAt(1, { weather: 'storm', time: 'night' }, 0, c); c.flash = 0; expect(seen(420)).toBeGreaterThan(340); expect(seen(420)).toBeLessThan(460);
    for (const weather of ['clear', 'cloudy'] as const) { conditionsAt(1, { weather, time: 'night' }, 0, c); expect(seen(420)).toBeGreaterThan(700); }
  });

  it('all of them stand there while lightning shows the land', () => { conditionsAt(1, { weather: 'storm', time: 'night' }, 0, c); c.flash = 0.02; expect(seen(420)).toBe(Infinity); });

  it('never ends before the fog has closed, whatever the weather and the hour, and moves less than a plant or two at a time', () => {
    for (const time of [...DAY_TIMES, 'random'] as const) for (let seed = 1; seed < 12; seed++) {
      let before = Number.NaN;
      for (let t = 0; t < 900; t += 0.25) {
        conditionsAt(seed, { ...RANDOM_SKY, time }, t, c); const now = seen(420); if (c.flash > 0) continue;
        expect(now).toBeGreaterThan(420 * l.fogFar * 1.1);
        if (Math.min(now, before) < 480) expect(Math.abs(now - before)).toBeLessThan(10); // (further off there is no land)
        before = now;
      }
    }
  });
});
