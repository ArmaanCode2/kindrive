// The case of the trial (tools/bumptrial.ts) that the first stand-ins failed on every link: two cars brake to a stop bumper to
// bumper. They could not brake as hard as the real cars do, and so ran away from the friend or shoved our car along.
import { beforeAll, describe, expect, it } from 'vitest';
import { ROAD_SEED } from '../../src/net/protocol';
import { initPhysics } from '../../src/physics/physics';
import { Road } from '../../src/world/road';
import { CASES, findPlace, judge, MARKS, OneWorld, TwoPages } from '../../tools/bumptrial';

beforeAll(async () => {
  await initPhysics();
});

describe('braking bumper to bumper, each car on its own page', () => {
  it.each(['brake@100', 'brake@200'])('%s: nobody is shoved along, and the friend stays where it is', (name) => {
    const c = CASES.find((x) => x.name === name)!, place = findPlace(new Road(ROAD_SEED), (Number(name.split('@')[1]) / 3.6 + 8) * c.seconds, false), one = new OneWorld(), two = new TwoPages();
    for (const seed of [1, 2]) {
      const truth = one.run(c, place, seed);
      for (const delayMs of [20, 50]) {
        const r = judge(c, seed, truth, two.run(c, place, seed, { delayMs, loss: 0 }));
        console.log(`${name}, ${delayMs} ms, seed ${seed}: speed off by ${Math.max(...r.off).toFixed(2)} m/s, the friend by ${r.apart.toFixed(2)} m`);
        expect(r.touched).toEqual([true, true]);
        // (Ten seconds on the brakes with a car half as heavy again behind it, which needs 7 m more to stop: a little more than the mark.)
        expect(Math.max(...r.off)).toBeLessThan(name === 'brake@200' ? 1.9 : MARKS.holding);
        expect(r.apart).toBeLessThan(MARKS.apart);
        expect(r.jump).toBeLessThan(MARKS.jump);
        expect([r.flung, r.wrongCrash]).toEqual([false, false]);
      }
    }
    one.dispose();
    two.dispose();
  });
});
