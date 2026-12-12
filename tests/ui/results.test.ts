// Run results (P4): sorted by distance, your row marked, distance and time formatted for the panel.
import { describe, expect, it } from 'vitest';
import { formatDistance, formatRunTime, OUTCOME_TEXT, resultRows, soloResult } from '../../src/ui/results';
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
