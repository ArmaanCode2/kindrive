// Run results as the results panel shows them (P4): the room's RunResult list sorted by distance (longest
// first), your row marked, distance and time formatted. Pure; the panel (resultsPanel.ts) only renders rows.
import type { RunOutcome, RunResult } from '../net/protocol';
import type { Best, DriveOutcome } from '../game/best';
import type { SpeedUnits } from '../game/settings';

/** 12,450 */
export const formatPoints = (points: number): string => Math.round(points).toLocaleString('en-US');

export interface ResultRow {
  id: number;
  rank: number;
  nickname: string;
  distance: string;
  time: string;
  outcome: string;
  mine: boolean;
}

export const OUTCOME_TEXT: Record<RunOutcome, string> = {
  crashed: 'Crashed',
  left: 'Left the car',
  lost: 'Dropped out',
};

const METRES_PER_MILE = 1609.344;

const finite = (v: number): number => (Number.isFinite(v) && v > 0 ? v : 0);

/** "850 m" / "1.24 km" / "25.4 km", or miles for players who drive in mph. */
export function formatDistance(metres: number, units: SpeedUnits): string {
  const m = finite(metres);
  if (units === 'mph') {
    const mi = m / METRES_PER_MILE;
    return `${mi < 10 ? mi.toFixed(2) : mi.toFixed(1)} mi`;
  }
  if (Math.round(m) < 1000) return `${Math.round(m)} m`;
  const km = m / 1000;
  return `${km < 10 ? km.toFixed(2) : km.toFixed(1)} km`;
}

/** "m:ss.t" (minutes keep counting past an hour). */
export function formatRunTime(ms: number): string {
  const tenths = Math.round(finite(ms) / 100);
  const minutes = Math.floor(tenths / 600);
  const rest = tenths - minutes * 600;
  const seconds = Math.floor(rest / 10);
  return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}.${rest % 10}`;
}

/** Rows for the panel: longest distance first; ties go to the longer time, then the lower slot. */
export function resultRows(results: readonly RunResult[], you: number, units: SpeedUnits): ResultRow[] {
  const sorted = results.slice().sort((a, b) => finite(b.distance) - finite(a.distance) || finite(b.timeMs) - finite(a.timeMs) || a.id - b.id);
  return sorted.map((r, i) => ({
    id: r.id,
    rank: i + 1,
    nickname: r.nickname,
    distance: formatDistance(r.distance, units),
    time: formatRunTime(r.timeMs),
    outcome: OUTCOME_TEXT[r.outcome] ?? '',
    mine: r.id === you,
  }));
}

/** Close passes of a drive: points, how many, and the most in a row. */
export interface PassScore { points: number; count: number; longest: number }

export interface SoloRow { name: string; value: string; detail: string; record: boolean }

/** Under the buttons of the menu; empty before the first drive. */
export function bestLine(best: Readonly<Best>, units: SpeedUnits): string {
  if (best.distance <= 0) return '';
  return `Your best solo drive: ${formatDistance(best.distance, units)}${best.points > 0 ? `, ${formatPoints(best.points)} points` : ''}`;
}

/** The line under "You crashed": the record you set, or the one to beat. */
export function soloLine(o: DriveOutcome, units: SpeedUnits): string {
  const { before } = o, far = formatDistance(before.distance, units), many = `${formatPoints(before.points)} points`;
  if (before.distance <= 0) return 'Your first drive. Now there is something to beat.';
  if (o.distance && o.points) return `Two new records! Before: ${far} and ${many}.`;
  if (o.distance) return `New record! Your best was ${far}.`;
  if (o.points) return `New record! Your best was ${many}.`;
  return `Your best: ${far}${before.points > 0 ? ` and ${many}` : ''}.`;
}

/** The two things a solo drive is about. Without a close pass the second one says how to get points. */
export function soloRows(r: RunResult, units: SpeedUnits, p: PassScore, o: DriveOutcome): SoloRow[] {
  const passes = `${p.count} close ${p.count === 1 ? 'pass' : 'passes'}${p.longest > 1 ? `, ${p.longest} in a row` : ''}`;
  return [
    { name: 'Distance', value: formatDistance(r.distance, units), detail: `in ${formatRunTime(r.timeMs)}`, record: o.distance },
    { name: 'Points', value: formatPoints(p.points), detail: p.count > 0 ? passes : 'Pass other cars closely at speed. More in a row count more.', record: o.points },
  ];
}

/** Solo: your own result after a crash (distance from the start, run time at the crash). */
export function soloResult(distance: number, timeMs: number): RunResult {
  return { id: 0, nickname: 'You', distance: Math.max(0, distance), timeMs, outcome: 'crashed' };
}
