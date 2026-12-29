// Run results (P4): sorted by distance, your row marked, distance and time formatted for the panel.
import { describe, expect, it } from 'vitest';
import { awardLines, formatDistance, formatRaceTime, formatRunTime, OUTCOME_TEXT, raceRows, resultRows, rowsOf, soloResult } from '../../src/ui/results';
import type { RunResult } from '../../src/net/protocol';

const r = (id: number, distance: number, timeMs: number, outcome: RunResult['outcome'] = 'crashed'): RunResult =>
  ({ id, nickname: `P${id}`, distance, timeMs, outcome });

describe('resultRows', () => {
  it('sorts by distance, longest first; ties by time (longer first), then slot', () => {
    const rows = resultRows([r(0, 500, 10_000), r(1, 1500, 30_000), r(2, 500, 20_000), r(3, 500, 20_000)], 2, 'kmh');
    expect(rows.map((x) => x.id)).toEqual([1, 2, 3, 0]);
    expect(rows.map((x) => x.rank)).toEqual([1, 2, 3, 4]);
  });

  it('marks your row and formats every cell', () => {
    const rows = resultRows([r(4, 1234.5, 65_300, 'left'), r(1, 80, 9_000, 'lost')], 1, 'kmh');
    expect(rows[0]).toEqual({ id: 4, rank: 1, nickname: 'P4', distance: '1.23 km', time: '1:05.3', outcome: 'Left the car', mine: false });
    expect(rows[1]).toMatchObject({ id: 1, distance: '80 m', time: '0:09.0', outcome: OUTCOME_TEXT.lost, mine: true });
  });

  it('does not reorder the room snapshot it was given', () => {
    const list = [r(0, 1, 1), r(1, 2, 2)];
    resultRows(list, 0, 'kmh');
    expect(list.map((x) => x.id)).toEqual([0, 1]);
  });

  it('treats junk numbers as zero rather than printing NaN', () => {
    const rows = resultRows([r(0, Number.NaN, Number.POSITIVE_INFINITY)], 0, 'kmh');
    expect(rows[0].distance).toBe('0 m');
    expect(rows[0].time).toBe('0:00.0');
  });
});

describe('raceRows', () => {
  const race = { km: 5, strict: false } as const;
  it('the winner first, how far behind the others came in, and how far the rest got', () => {
    const list = [r(0, 4100, 80_000), { ...r(1, 5000, 97_000, 'finished'), raceMs: 96_540 }, { ...r(2, 5000, 95_000, 'finished'), raceMs: 95_000 }, r(3, 4900, 140_000, 'late')];
    const rows = raceRows(list, 1, 'kmh', race);
    expect(rows.map((x) => x.id)).toEqual([2, 1, 3, 0]);
    expect(rows[0]).toMatchObject({ distance: '1:35.00', time: '189 km/h on average', outcome: 'Finished' });
    expect(rows[1]).toMatchObject({ rank: 2, distance: '1:36.54', time: '+1.54 s', mine: true });
    expect(rows[2]).toMatchObject({ distance: '4.90 km', time: 'after 2:20.0', outcome: 'Still on the road' });
    expect(raceRows([], 0, 'kmh', race)).toEqual([]);
  });
  it('writes a time to the hundredth', () => {
    expect(formatRaceTime(61_005)).toBe('1:01.01'); expect(formatRaceTime(59_996)).toBe('1:00.00'); expect(formatRaceTime(Number.NaN)).toBe('0:00.00');
  });
});

describe('rows of Co-pilot', () => {
  it('a row for each team with everybody in it; the guide finds their own row, too', () => {
    const list = [{ id: 0, nickname: 'Ann', distance: 5000, timeMs: 151_000, outcome: 'finished', raceMs: 155_000, with: [{ id: 1, nickname: 'Ben' }] }, { id: 2, nickname: 'Cem', distance: 5000, timeMs: 152_000, outcome: 'finished', raceMs: 152_000, with: [{ id: 3, nickname: 'Dan' }, { id: 4, nickname: 'Eve' }] },
      { id: 5, nickname: 'Fay', distance: 900, timeMs: 60_000, outcome: 'crashed' }] as const, rows = (you: number) => rowsOf(list as never, you, 'kmh', { km: 5, strict: false, mode: 'copilot' });
    expect(rows(3).map((r) => [r.rank, r.nickname, r.mine, r.outcome])).toEqual([[1, 'Cem + Dan (you) + Eve', true, 'Finished'], [2, 'Ann + Ben', false, 'Finished'], [3, 'Fay', false, 'Out of hearts']]);
    expect(rows(0)[1]).toMatchObject({ nickname: 'Ann (you) + Ben', mine: true, time: '+3.00 s' });
  });
});

describe('rows of Two Drivers', () => {
  const race = { km: 5, strict: false, mode: 'duo' } as const;
  const list = [{ id: 0, nickname: 'Ann', distance: 5000, timeMs: 151_000, outcome: 'finished', raceMs: 155_000, hits: 1, with: [{ id: 1, nickname: 'Ben' }] }, { id: 2, nickname: 'Cem', distance: 5000, timeMs: 152_000, outcome: 'finished', raceMs: 152_000, with: [{ id: 3, nickname: 'Dan' }, { id: 4, nickname: 'Eve' }] },
    { id: 5, nickname: 'Fay', distance: 4000, timeMs: 100_000, outcome: 'stopped', by: 3, with: [{ id: 1, nickname: 'Gus' }] }, { id: 6, nickname: 'Hal', distance: 900, timeMs: 60_000, outcome: 'crashed', hits: 3, with: [{ id: 7, nickname: 'Ida' }] }] as const;
  it('say how each team ended, how often it was hit, and who did what', () => {
    expect(rowsOf(list as never, 3, 'kmh', race).map((x) => [x.rank, x.nickname, x.mine, x.outcome])).toEqual([
      [1, 'Cem + Dan (you) + Eve', true, 'Finished without a hard hit \u00b7 Cem steered, you had the pedals'], [2, 'Ann + Ben', false, 'Finished, one hard hit \u00b7 Ann steered, Ben had the pedals'],
      [3, 'Hal + Ida', false, 'Out of hearts \u00b7 Hal steered, Ida had the pedals'], [0, 'Fay + Gus', false, 'Stopped: you were gone'],
    ]);
    expect(rowsOf(list as never, 0, 'kmh', race)[1].outcome).toBe('Finished, one hard hit \u00b7 You steered, Ben had the pedals');
  });
  it('the times are measured with the winner', () => {
    expect(rowsOf(list as never, 0, 'kmh', race)[3].outcome).toBe('Stopped: Dan was gone');
    expect(rowsOf(list as never, 3, 'kmh', race).map((x) => x.time)).toEqual(['118 km/h on average', '+3.00 s', 'after 1:00.0', 'after 1:40.0']);
  });
});

describe('the cards of the awards', () => {
  it('say what for, who, and how much', () => {
    const list = [{ id: 1, nickname: 'Ben', distance: 5000, timeMs: 161_000, outcome: 'caught', pass: 23 }, { id: 0, nickname: 'Ann', distance: 3000, timeMs: 1, outcome: 'police', catches: 2 }], race = { km: 5, strict: false, mode: 'chase' } as const;
    expect(awardLines(list as never, race, 'kmh')).toEqual([{ what: 'Longest escape', who: 'Ben', how: '2:41.0' }, { what: 'Most catches', who: 'Ann', how: '2 caught' }, { what: 'Closest pass', who: 'Ben', how: '23 cm' }]); expect(awardLines(list as never, race, 'mph')[2].how).toBe('9 in');
    const team = [{ id: 0, nickname: 'Ann', distance: 3000, timeMs: 1, outcome: 'finished', raceMs: 1, hits: 1, with: [{ id: 1, nickname: 'Ben' }] }]; expect(awardLines(team as never, { km: 3, strict: false, mode: 'copilot' }, 'kmh')).toEqual([{ what: 'Best guide', who: 'Ben', how: 'one heart lost' }]);
  });
});

describe('formatting', () => {
  it('distance in metres, then kilometres; miles for mph players', () => {
    expect(formatDistance(0, 'kmh')).toBe('0 m');
    expect(formatDistance(999.4, 'kmh')).toBe('999 m');
    expect(formatDistance(999.6, 'kmh')).toBe('1.00 km');
    expect(formatDistance(25_400, 'kmh')).toBe('25.4 km');
    expect(formatDistance(1609.344, 'mph')).toBe('1.00 mi');
    expect(formatDistance(100, 'mph')).toBe('0.06 mi');
    expect(formatDistance(-5, 'kmh')).toBe('0 m');
  });

  it('time as m:ss.t (hours roll into minutes)', () => {
    expect(formatRunTime(0)).toBe('0:00.0');
    expect(formatRunTime(9_960)).toBe('0:10.0');
    expect(formatRunTime(61_049)).toBe('1:01.0');
    expect(formatRunTime(3_725_000)).toBe('62:05.0');
  });
});

describe('soloResult', () => {
  it('is a crashed result for slot 0 with the distance from the start, never negative', () => {
    expect(soloResult(1520.2, 47_000)).toEqual({ id: 0, nickname: 'You', distance: 1520.2, timeMs: 47_000, outcome: 'crashed' });
    expect(soloResult(-3, 10).distance).toBe(0);
  });
});
