// Last one out: when cars go, where each was at that moment, and what the choice of a mode may look like.
import { describe, expect, it } from 'vitest';
import { cutEvery, CutPlaces } from '../../src/game/lastOut';
import { choiceOf, compareResults, CRUISE, LENGTHS, modeOf, MODES, pickRace, sameRace, trafficOf, winnersOf } from '../../src/game/race';
import { presence, setTrafficAmount } from '../../src/traffic/conveyor';
import { conditionsAt, newConditions, pickRunSky, pickSky } from '../../src/world/conditions';

describe('the choice of a mode', () => {
  it('comes through a message as it was, and nothing that is none does', () => {
    for (const m of MODES) for (const km of LENGTHS[m].length > 0 ? LENGTHS[m] : [0]) {
      const c = choiceOf(m, km);
      expect(modeOf(c)).toBe(m);
      expect(pickRace(JSON.parse(JSON.stringify(c)))).toEqual(c);
    }
    for (const bad of [{ km: 0, strict: false, mode: 'race' }, { km: 5, strict: false, mode: 'last' }, { km: 0, strict: false, mode: 'x' }, { km: 7, strict: false }, { km: 0, strict: false, mode: 1 }, { strict: false }]) expect(pickRace(bad)).toBeNull();
  });

  it('is another one in another mode, also over the same way', () => {
    expect(sameRace(CRUISE, choiceOf('last'))).toBe(false);
    expect(sameRace(choiceOf('last'), choiceOf('last'))).toBe(true);
  });

  it('takes a way this mode has', () => {
    expect(choiceOf('race', 3).km).toBe(5);
    expect(choiceOf('last', 10)).toEqual({ km: 0, strict: false, mode: 'last' });
  });
});

describe('the cuts', () => {
  it('come faster with many cars, and quickly for the last two', () => {
    expect([8, 7, 5, 4, 3, 2].map(cutEvery)).toEqual([30_000, 30_000, 30_000, 45_000, 45_000, 30_000]);
  });

  it('take where a car was at the moment, not what was heard last', () => {
    const p = new CutPlaces();
    p.await(60_000);
    // One is heard of just before it, the other nearly a second earlier: that one is ahead all the same.
    p.note(0, 59_990, 1030, 50); p.note(1, 59_100, 1000, 50);
    expect([p.knows(0), p.knows(1)]).toEqual([false, false]);
    expect(p.at(0, false)).toBeCloseTo(1030.5, 6);
    expect(p.at(1, false)).toBeCloseTo(1045, 6);
    p.note(0, 60_010, 1031, 50); p.note(1, 60_010, 1045.5, 50);
    expect([p.knows(0), p.knows(1)]).toEqual([true, true]);
    expect(p.at(0, false)).toBeCloseTo(1030.5, 6);
    expect(p.at(1, false)).toBeCloseTo(1045, 6);
    p.note(1, 60_200, 1100, 50); // later news change nothing
    expect(p.at(1, false)).toBeCloseTo(1045, 6);
  });

  it('do not carry a car on that is not driven any more, nor any car for long', () => {
    const p = new CutPlaces();
    p.await(60_000);
    p.note(0, 40_000, 700, 50);
    expect(p.at(0, true)).toBe(700);
    expect(p.at(0, false)).toBe(775);
    expect(p.at(3, false)).toBeNaN();
  });

  it('a car heard of only after the moment is carried back', () => {
    const p = new CutPlaces();
    p.await(60_000);
    p.note(2, 60_500, 1025, 50);
    expect(p.at(2, false)).toBe(1000);
  });
});

describe('results', () => {
  const r = (id: number, outcome: string, timeMs: number, distance: number) => ({ id, outcome, timeMs, distance });
  it('Last one out: who was left first, then whoever went out latest, however far they came', () => {
    const list = [r(0, 'cut', 60_000, 3000), r(1, 'crashed', 80_000, 4100), r(2, 'won', 90_000, 4000), r(3, 'cut', 90_000, 3900)];
    list.sort((a, b) => compareResults('last', a, b));
    expect(list.map((x) => x.id)).toEqual([2, 3, 1, 0]);
    expect(winnersOf('last', list)).toEqual([2]);
  });

  it('a cruise is won by whoever came furthest, but not alone', () => {
    expect(winnersOf('cruise', [r(1, 'crashed', 1, 900), r(0, 'crashed', 9, 100)])).toEqual([1]);
    expect(winnersOf('cruise', [r(1, 'crashed', 1, 900)])).toEqual([]);
    expect(winnersOf('cruise', [r(1, 'left', 1, 0), r(0, 'left', 9, 0)])).toEqual([]);
  });
});

describe('harder and harder', () => {
  it('the sky goes from clear to a storm, the same for every seed', () => {
    const at = (t: number, seed = 1) => ({ ...conditionsAt(seed, { weather: 'rising', time: 'day' }, t, newConditions()) });
    expect(at(0).rain).toBe(0);
    expect(at(34).cloud).toBeLessThan(0.3);
    expect(at(60).cloud).toBeGreaterThan(0.7);
    expect(at(69).rain).toBe(0);
    expect(at(91).rain).toBeCloseTo(0.5, 2); // two or three drivers: it is over about here
    expect(at(100).wet).toBeGreaterThan(0.4);
    expect(at(130).storm).toBe(1);
    for (const t of [30, 90, 200, 400]) expect(at(t, 99).rain).toBe(at(t).rain);
    let was = at(0);
    for (let t = 0.5; t < 330; t += 0.5) { const c = at(t); expect(Math.abs(c.cloud - was.cloud) + Math.abs(c.wet - was.wet) + Math.abs(c.rain - was.rain)).toBeLessThan(0.12); was = c; }
  });

  it('only a run has that sky, nobody can choose it', () => {
    expect(pickSky({ weather: 'rising', time: 'day' })).toBeNull();
    expect(pickRunSky({ weather: 'rising', time: 'random' })).toEqual({ weather: 'rising', time: 'random' });
    expect(pickRunSky({ weather: 'fog', time: 'day' })).toEqual({ weather: 'fog', time: 'day' });
    expect(pickRunSky({ weather: 'rising', time: 'x' })).toBeNull();
    expect(pickRunSky(null)).toBeNull();
  });

  it('the traffic is dense sooner, and no car is there that a normal run would not have further on', () => {
    const count = () => { let n = 0; for (let j = 80; j < 160; j++) for (let lane = 0; lane < 3; lane++) if (presence(5, lane, j)) n++; return n; };
    const normal = count();
    setTrafficAmount(trafficOf(choiceOf('last')));
    const rising = count();
    setTrafficAmount('normal');
    expect(rising).toBeGreaterThan(1.4 * normal);
    expect(count()).toBe(normal);
  });
});
