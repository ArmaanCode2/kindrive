// The best solo drive on this computer.
import { describe, expect, it } from 'vitest';
import { BEST_KEY, BestDrive, BestTeam } from '../src/game/best';
import { TRAFFIC_LEVELS, type TrafficLevel } from '../src/traffic/conveyor';
import { bestLine, soloLine, soloResult, soloRows } from '../src/ui/results';

const storage = (start?: string) => {
  const m = new Map<string, string>(start === undefined ? [] : [[BEST_KEY, start]]);
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m };
};

describe('BestTeam', () => {
  it('keeps the times of Two Drivers beside those of Co-pilot', () => {
    const s = storage(), b = new BestTeam(s);
    expect([b.finish(5, 200_000), b.finish('duo5', 150_000), b.finish(5, 210_000), b.finish('duo5', 140_000)]).toEqual([0, 0, 200_000, 150_000]);
    expect(new BestTeam(s).finish('duo5', 145_000)).toBe(140_000);
  });
});

describe('BestDrive', () => {
  it('keeps the furthest and the most points, each from its own drive, over visits', () => {
    const s = storage(), b = new BestDrive(s);
    expect(b.finish(1200, 300)).toEqual({ before: { distance: 0, points: 0 }, distance: false, points: false });
    expect(b.finish(900, 800)).toEqual({ before: { distance: 1200, points: 300 }, distance: false, points: true });
    expect(b.finish(2000, 100)).toMatchObject({ distance: true, points: false });
    expect(new BestDrive(s).value).toEqual({ distance: 2000, points: 800 });
  });

  it('does not lose what another tab drove meanwhile', () => {
    const s = storage(), here = new BestDrive(s), there = new BestDrive(s);
    there.finish(10_000, 900);
    expect(here.finish(2000, 100)).toEqual({ before: { distance: 10_000, points: 900 }, distance: false, points: false });
    expect(new BestDrive(s).value).toEqual({ distance: 10_000, points: 900 });
    there.finish(12_000, 0); expect(here.value.distance).toBe(10_000); expect(here.read().value.distance).toBe(12_000); // (the menu looks again before it says it)
  });

  it('keeps one for each level of traffic, and what somebody had before there were levels counts as normal', () => {
    const s = storage('{"distance":12000,"points":3000}'); let level: TrafficLevel = 'calm'; const b = new BestDrive(s, () => level);
    expect(b.of('normal')).toEqual({ distance: 12_000, points: 3000 }); expect(b.value).toEqual({ distance: 0, points: 0 });
    expect(b.finish(40_000, 500)).toEqual({ before: { distance: 0, points: 0 }, distance: false, points: false }); level = 'packed'; b.finish(4000, 9000);
    level = 'normal'; expect(b.finish(13_000, 100)).toMatchObject({ before: { distance: 12_000 }, distance: true, points: false });
    const again = new BestDrive(s); expect(TRAFFIC_LEVELS.map((l) => again.of(l).distance)).toEqual([40_000, 0, 13_000, 0, 4000]); expect(again.of('packed').points).toBe(9000);
    expect(JSON.parse(s.m.get(BEST_KEY)!)).toMatchObject({ distance: 13_000, points: 3000 }); // (an older version of the game still finds its own)
  });

  it('starts afresh from nonsense and works without storage', () => {
    for (const bad of ['', '{', 'null', '[]', '{"distance":"x","points":-4}', '{"distance":1e99}']) expect(new BestDrive(storage(bad)).value).toEqual({ distance: 0, points: 0 });
    const none = new BestDrive(null);
    none.finish(500, 50);
    none.finish(Number.NaN, Number.NaN);
    expect(none.value).toEqual({ distance: 500, points: 50 });
    const full = new BestDrive({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } });
    full.finish(500, 50);
    expect(full.value.distance).toBe(500);
  });
});

describe('what the solo result says', () => {
  const none = { before: { distance: 0, points: 0 }, distance: false, points: false };
  const before = { distance: 3400, points: 1250 };
  it('names the record set, or the one to beat', () => {
    expect(soloLine(none, 'kmh')).toContain('first drive');
    expect(soloLine({ before, distance: false, points: false }, 'kmh')).toBe('Your best: 3.40 km and 1,250 points.');
    expect(soloLine({ before, distance: true, points: false }, 'kmh')).toBe('New record! Your best was 3.40 km.');
    expect(soloLine({ before, distance: false, points: true }, 'kmh')).toBe('New record! Your best was 1,250 points.');
    expect(soloLine({ before, distance: true, points: true }, 'mph')).toBe('Two new records! Before: 2.11 mi and 1,250 points.');
  });
  it('explains points to who has none, and counts them for who has', () => {
    const r = soloResult(1234, 65_300);
    expect(soloRows(r, 'kmh', { points: 0, count: 0, longest: 0 }, none)[1].detail).toContain('Pass other cars closely');
    expect(soloRows(r, 'kmh', { points: 14250, count: 9, longest: 3 }, { before, distance: false, points: true })).toEqual([
      { name: 'Distance', value: '1.23 km', detail: 'in 1:05.3', record: false },
      { name: 'Points', value: '14,250', detail: '9 close passes, 3 in a row', record: true },
    ]);
  });
  it('shows the best in the menu once there is one', () => {
    expect(bestLine({ distance: 0, points: 0 }, 'kmh')).toBe('');
    expect(bestLine(before, 'kmh')).toBe('Your best in this traffic: 3.40 km, 1,250 points');
  });
});
