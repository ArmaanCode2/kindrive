// Last one out with whole pages: real cars, real links, the real room. The car that goes is the one that was really last.
import { beforeAll, describe, expect, it } from 'vitest';
import { choiceOf } from '../../src/game/race';
import { initPhysics } from '../../src/physics/physics';
import { ROAD } from '../../src/world/road';
import { Party } from './pages';

beforeAll(async () => { await initPhysics(); });

describe('three pages', () => {
  it.each([['linked directly', true], ['through the room only', false]] as const)('%s: whoever was last goes, and all screens say the same', async (_how, links) => {
    const p = new Party(), [a, b, c] = await p.start(choiceOf('last'), ['Ann', 'Ben', 'Cem'], () => links);
    try {
      a.speed = 30; b.speed = 30; c.speed = 33;
      b.lane = ROAD.laneOffset(0, -1); c.lane = ROAD.laneOffset(2, -1);
      const { t0 } = a.room.run!, cutAt = a.room.play!.cut!.at! - t0;
      // Ann and Ben side by side to the end, a car's length apart: that is what the room has to tell apart.
      const at: number[] = [], truth: number[] = [Number.NaN, Number.NaN, Number.NaN];
      await p.go(cutAt + 1500, () => {
        const ms = a.session.runMs();
        if (ms > 5000 && ms < cutAt) b.speed = 30 + 0.8 * (a.z - 3 - b.z);
        p.pages.forEach((x, i) => { if (Number.isNaN(truth[i]) && x.sim.snapshot.runTime * 1000 >= cutAt) truth[i] = x.z; });
        at.push(...p.pages.map((x) => x.room.play?.cut?.n ?? -1));
      }, 2);
      expect(truth[0] - truth[1]).toBeGreaterThan(1);
      expect(truth[0] - truth[1]).toBeLessThan(6);
      for (const x of p.pages) {
        expect(x.room.play!.cut).toMatchObject({ n: 1, out: 1, won: -1 });
        expect(x.room.players.map((q) => q.status)).toEqual(['driving', 'out', 'driving']);
      }
      expect(b.session.viewing).toBe(true);
      await p.go(32_000, undefined, 3);
      for (const x of p.pages) expect(x.room.play!.cut).toMatchObject({ n: 2, out: 0, won: 2 });
      await p.go(8000, undefined, 3);
      for (const x of p.pages) {
        expect(x.room.phase).toBe('lobby');
        expect(x.room.results!.map((r) => [r.nickname, r.outcome])).toEqual([['Cem', 'won'], ['Ann', 'cut'], ['Ben', 'cut']]);
        expect(x.room.players[2].wins).toBe(1);
      }
    } finally { p.dispose(); }
  }, 60_000);
});
