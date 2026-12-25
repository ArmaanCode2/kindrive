// Which street lamps are off: the same for everyone, about one in seven, at most two in a row; and the shaders get the same ones.
import { describe, expect, it } from 'vitest';
import { conditionsAt, newConditions } from '../src/world/conditions';
import { lampOff } from '../src/world/lamps';
import { Road } from '../src/world/road';
import { lightOf, newLight } from '../src/render/atmosphere';
import { LAMP, updateWorld, WORLD } from '../src/render/worldShading';

describe('street lamps that are off', () => {
  it('are the same on every page, today and later', () => {
    // (Written down: players of two versions, or after a reload, see the same ones.)
    const off = (seed: number) => Array.from({ length: 60 }, (_, n) => n).filter((n) => lampOff(seed, n));
    expect([off(1), off(2), off(0xfedcba98)]).toEqual([[13, 23, 24, 39, 41, 46, 55], [11, 25, 30, 34, 36, 49], [14, 15, 17, 30, 31, 36, 38, 59]]);
  });
  it('are one in seven, on every road and also behind the start, now and then two in a row, never three', () => {
    for (const seed of [1, 7, 4242, 0xffffffff]) {
      let off = 0, pairs = 0, run = 0;
      for (let n = -7000; n < 7000; n++) {
        run = lampOff(seed, n) ? run + 1 : 0;
        if (run > 0) off++;
        if (run === 2) pairs++;
        expect(run).toBeLessThan(3);
      }
      expect(off / 14000).toBeGreaterThan(0.13); expect(off / 14000).toBeLessThan(0.156);
      expect(pairs / 14000).toBeGreaterThan(0.012); expect(pairs / 14000).toBeLessThan(0.026);
    }
  });
  it('are the ones the shaders keep dark, wherever the origin of the scene is', () => {
    const road = new Road(5), light = lightOf(conditionsAt(1, { weather: 'clear', time: 'night' }, 0, newConditions()), newLight());
    for (const [z, origin] of [[30, 0], [999, 0], [1001, 0], [1001, 1000], [-420, 0], [52_340, 52_000], [52_990, 52_000], [53_010, 53_000]]) {
      updateWorld(light, 0, 0, 0, 0, road, z, origin);
      const { x, y } = WORLD.kdDark.value;
      // (As kdBurns does it: the post's number from the origin, its last six bits. 700 m is as far as anything is drawn.)
      for (let post = Math.floor((z - 760) / LAMP.spacing); post <= (z + 960) / LAMP.spacing; post++) {
        const i = (post - origin / LAMP.spacing) & 63;
        expect([z, post, (((i < 32 ? x : y) >>> (i & 31)) & 1) === 1]).toEqual([z, post, lampOff(road.seed, post)]);
      }
    }
  });
});
