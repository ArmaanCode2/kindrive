// Run results as the results panel shows them (P4): the room's RunResult list sorted by distance (longest
// first), your row marked, distance and time formatted. Pure; the panel (resultsPanel.ts) only renders rows.
import { awardsOf, type AwardKind } from '../game/party';
import { compareResults, hasTeams, modeOf, type RaceChoice } from '../game/race';
import type { PlayerInfo, RunOutcome, RunResult } from '../net/protocol';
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
  /** (A team: who of them is you stands in the names already.) */
  team?: true;
}

export const OUTCOME_TEXT: Record<RunOutcome, string> = {
  crashed: 'Crashed',
  left: 'Left the car',
  lost: 'Dropped out',
  finished: 'Finished',
  late: 'Still on the road',
  touched: 'Touched a car',
  cut: 'Cut in last place',
  won: 'The last one left',
  caught: 'Caught',
  police: 'Police',
  alone: 'Lost their guide',
  bombed: 'Blown up',
  stopped: 'Stopped',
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

/** A race's time, "m:ss.hh". */
export function formatRaceTime(ms: number): string {
  const h = Math.round(finite(ms) / 10), minutes = Math.floor(h / 6000), rest = h - minutes * 6000, s = Math.floor(rest / 100), c = rest % 100;
  return `${minutes}:${s < 10 ? '0' : ''}${s}.${c < 10 ? '0' : ''}${c}`;
}

/** Rows of a race, the winner first: the time of whoever came in, and how far behind the winner; how far the others came. */
export function raceRows(results: readonly RunResult[], you: number, units: SpeedUnits, race: Readonly<RaceChoice>): ResultRow[] {
  const sorted = results.slice().sort((a, b) => compareResults('race', a, b));
  const best = sorted[0]?.raceMs;
  return sorted.map((r, i) => {
    const row = { id: r.id, rank: i + 1, nickname: r.nickname, outcome: OUTCOME_TEXT[r.outcome] ?? '', mine: r.id === you };
    if (r.raceMs === undefined) return { ...row, distance: formatDistance(r.distance, units), time: `after ${formatRunTime(r.timeMs)}` };
    const mean = (race.km * 1000) / Math.max(1, r.raceMs / 1000), kmh = Math.round(units === 'mph' ? (mean * 3600) / METRES_PER_MILE : mean * 3.6);
    return { ...row, distance: formatRaceTime(r.raceMs), time: i === 0 || best === undefined ? `${kmh} ${units === 'mph' ? 'mph' : 'km/h'} on average` : `+${((r.raceMs - best) / 1000).toFixed(2)} s` };
  });
}

/** Two Drivers: how a team ended, and who did what. `with`: whoever had the pedals first. */
function duoStory(r: Readonly<RunResult>, you: number, how: string, results: readonly RunResult[]): string {
  if (r.outcome === 'stopped') {
    const gone = r.by === you ? 'you were' : `${results.flatMap((x) => [x, ...(x.with ?? [])]).find((m) => m.id === r.by)?.nickname ?? ''} was`;
    return gone === ' was' ? 'Stopped: somebody left' : `Stopped: ${gone} gone`;
  }
  const end = r.outcome === 'crashed' ? 'Out of hearts' : how, second = r.with?.[0], hits = r.hits ?? 0;
  if (!second) return end;
  const hard = r.outcome === 'crashed' ? '' : hits > 0 ? `, ${hits === 1 ? 'one hard hit' : `${hits} hard hits`}` : r.outcome === 'finished' ? ' without a hard hit' : '';
  return `${end}${hard} \u00b7 ${r.id === you ? 'You' : r.nickname} steered, ${second.id === you ? 'you' : second.nickname} had the pedals`;
}

/** Rows of Co-pilot and Two Drivers: a race of teams. */
export function teamRows(results: readonly RunResult[], you: number, units: SpeedUnits, race: Readonly<RaceChoice>): ResultRow[] {
  const sorted = results.slice().sort((a, b) => compareResults('copilot', a, b)), duo = modeOf(race) === 'duo';
  const rows = raceRows(sorted, you, units, race), at = new Map(rows.map((r) => [r.id, r]));
  return sorted.map((r, i) => ({ ...at.get(r.id)!, rank: r.outcome === 'stopped' ? 0 : i + 1, team: true, mine: r.id === you || (r.with ?? []).some((m) => m.id === you), nickname: [r, ...(r.with ?? [])].map((m) => (m.id === you ? `${m.nickname} (you)` : m.nickname)).join(' + '), outcome: duo ? duoStory(r, you, at.get(r.id)!.outcome, results) : r.outcome === 'crashed' ? 'Out of hearts' : at.get(r.id)!.outcome }));
}

/** Rows of Last one out: who was left, then whoever went out latest; how long each of them lasted. */
export function lastRows(results: readonly RunResult[], you: number, units: SpeedUnits): ResultRow[] {
  return results.slice().sort((a, b) => compareResults('last', a, b)).map((r, i) => ({
    id: r.id, rank: i + 1, nickname: r.nickname, distance: formatRunTime(r.timeMs), time: formatDistance(r.distance, units), outcome: OUTCOME_TEXT[r.outcome] ?? '', mine: r.id === you,
  }));
}

/** Rows of Pass the Bomb: who was left, then whoever lasted longest; how often each passed it on, and who gave them the one that went off. */
export function bombRows(results: readonly RunResult[], you: number): ResultRow[] {
  const nameOf = (id: number): string => results.find((r) => r.id === id)?.nickname ?? '';
  const winners = results.filter((r) => r.outcome === 'won').length;
  return results.slice().sort((a, b) => compareResults('bomb', a, b)).map((r, i) => {
    const from = r.outcome === 'bombed' && r.by !== undefined ? nameOf(r.by) : '', how = r.outcome === 'won' && winners > 1 ? 'Still in when the time was up' : from === '' ? OUTCOME_TEXT[r.outcome] ?? '' : `Blown up, bomb from ${from}`;
    return {
      id: r.id, rank: r.outcome === 'won' ? 1 : i + 1, nickname: r.nickname, distance: formatRunTime(r.timeMs), time: r.passes ? `passed it on ${r.passes === 1 ? 'once' : `${r.passes} times`}` : r.held ? 'never passed it on' : 'never had it',
      outcome: r.held ? `${how}, had it for ${Math.max(1, Math.round(r.held / 1000))} s at most` : how, mine: r.id === you,
    };
  });
}

/** Rows of a police chase: who got away and in what time, how long the others lasted, and who caught how many. */
export function chaseRows(results: readonly RunResult[], you: number, units: SpeedUnits): ResultRow[] {
  return results.slice().sort((a, b) => compareResults('chase', a, b)).map((r, i) => {
    const away = r.outcome === 'finished', first = r.outcome === 'police', caught = r.catches ? `caught ${r.catches}` : '';
    const how = away ? 'Got away' : r.outcome === 'late' ? 'Still running' : OUTCOME_TEXT[r.outcome] ?? '';
    return {
      id: r.id, rank: i + 1, nickname: r.nickname, distance: away ? formatRaceTime(r.raceMs ?? r.timeMs) : first ? caught || 'no catch' : formatRunTime(r.timeMs),
      time: first ? '' : formatDistance(r.distance, units), outcome: first || !caught ? how : `${how}, ${caught}`, mine: r.id === you,
    };
  });
}

/** The rows of a run's results, whatever was played. */
export function rowsOf(results: readonly RunResult[], you: number, units: SpeedUnits, race: Readonly<RaceChoice>): ResultRow[] {
  const mode = modeOf(race);
  // (Who drove alone was in no chase: the way to the gate is what counts.)
  return mode === 'chase' ? (results.length > 1 ? chaseRows(results, you, units) : raceRows(results, you, units, race)) : mode === 'last' ? lastRows(results, you, units) : mode === 'bomb' ? bombRows(results, you) : hasTeams(mode) ? teamRows(results, you, units, race) : mode === 'race' ? raceRows(results, you, units, race) : resultRows(results, you, units);
}

const AWARDS: Record<AwardKind, string> = { pass: 'Closest pass', catches: 'Most catches', escape: 'Longest escape', guide: 'Best guide', hits: 'Most bombs passed on' };
/** What stands on the cards under the results: what for, who, and how much. */
export function awardLines(results: readonly RunResult[], race: Readonly<RaceChoice>, units: SpeedUnits): { what: string; who: string; how: string }[] {
  return awardsOf(results, modeOf(race)).map(({ kind, nickname, value }) => ({
    what: AWARDS[kind], who: nickname,
    how: kind === 'pass' ? (units === 'mph' ? `${(value / 2.54).toFixed(0)} in` : `${value} cm`) : kind === 'escape' ? formatRunTime(value) : kind === 'catches' ? `${value} caught` : kind === 'hits' ? (value === 1 ? 'once' : `${value} times`) : value === 0 ? 'no heart lost' : value === 1 ? 'one heart lost' : `${value} hearts lost`,
  }));
}

/** "Wins so far: Ann 3, Ben 1", or empty before the first one. */
export function winsLine(players: readonly PlayerInfo[]): string {
  const won = players.filter((p) => p.wins).sort((a, b) => b.wins! - a.wins! || a.id - b.id);
  return won.length > 0 ? `Wins so far: ${won.map((p) => `${p.nickname} ${p.wins}`).join(', ')}` : '';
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
  return `Your best in this traffic: ${formatDistance(best.distance, units)}${best.points > 0 ? `, ${formatPoints(best.points)} points` : ''}`;
}

/** The line under "You crashed": the record you set, or the one to beat. */
export function soloLine(o: DriveOutcome, units: SpeedUnits): string {
  const { before } = o, far = formatDistance(before.distance, units), many = `${formatPoints(before.points)} points`;
  if (before.distance <= 0) return 'Your first drive in this traffic. Now there is something to beat.';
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
