// Run results as the results panel shows them (P4): the room's RunResult list sorted by distance (longest
// first), your row marked, distance and time formatted. Pure; the panel (resultsPanel.ts) only renders rows.
import type { RunOutcome, RunResult } from '../net/protocol';
import type { SpeedUnits } from '../game/settings';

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

/** Solo: your own result after a crash (distance from the start, run time at the crash). */
export function soloResult(distance: number, timeMs: number): RunResult {
  return { id: 0, nickname: 'You', distance: Math.max(0, distance), timeMs, outcome: 'crashed' };
}
