// Your best solo drive on this computer, to beat next time: furthest distance and most points (not always one drive), one for each
// level of traffic: on an empty road one comes further. Kept in this browser alone. The one for normal traffic stands where the only
// one stood before there were levels, so what somebody had counts for that.
import { DEFAULT_TRAFFIC, TRAFFIC_LEVELS, trafficLevel, type TrafficLevel } from '../traffic/conveyor';
import type { SettingsStorage } from './settings';

export const BEST_KEY = 'kindrive.best';

export interface Best { distance: number; points: number }
const NONE: Readonly<Best> = { distance: 0, points: 0 };
/** What a finished drive changed: the best before it, and which of the two it beat (never on the first drive ever). */
export interface DriveOutcome { before: Best; distance: boolean; points: boolean }

const amount = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e9 ? v : 0);

/** Co-pilot, a team alone on the road: the best time to each gate, ms, by its distance in km. (Two Drivers: "duo5".) */
export const TEAM_KEY = 'kindrive.team';
export class BestTeam {
  private best: Record<string, number> = {};
  constructor(private readonly storage: SettingsStorage | null) {}

  /** The time to beat before this one (0: there was none); it is kept if it is better. */
  finish(km: number | string, ms: number): number {
    try {
      const saved: unknown = JSON.parse(this.storage?.getItem(TEAM_KEY) ?? 'null');
      if (typeof saved === 'object' && saved !== null) for (const [k, v] of Object.entries(saved)) if (amount(v) > 0) this.best[k] = Math.min(this.best[k] ?? Infinity, amount(v));
    } catch { /* unreadable: what this page knows */ }
    const before = this.best[km] ?? 0;
    if (amount(ms) > 0 && (before === 0 || ms < before)) this.best[km] = ms;
    try {
      this.storage?.setItem(TEAM_KEY, JSON.stringify(this.best));
    } catch { /* full or blocked: kept for this visit */ }
    return before;
  }
}

export class BestDrive {
  private readonly best: Partial<Record<TrafficLevel, Best>> = {};

  /** `storage` null: blocked in this browser, the best lasts until the page is closed. `level`: how full the road of the run is. */
  constructor(private readonly storage: SettingsStorage | null, private readonly level: () => TrafficLevel = trafficLevel) {
    this.read();
  }

  /** What the browser keeps may be better than what this page knows: another tab drives too. */
  read(): this {
    try {
      const saved = JSON.parse(this.storage?.getItem(BEST_KEY) ?? 'null') as (Partial<Best> & Partial<Record<TrafficLevel, Partial<Best>>>) | null;
      for (const level of TRAFFIC_LEVELS) {
        const known = this.of(level), kept = level === DEFAULT_TRAFFIC ? saved : saved?.[level];
        this.best[level] = { distance: Math.max(known.distance, amount(kept?.distance)), points: Math.max(known.points, Math.round(amount(kept?.points))) };
      }
    } catch { /* unreadable: what this page knows */ }
    return this;
  }

  /** The best on a road as full as this. */
  of(level: TrafficLevel): Readonly<Best> { return this.best[level] ?? NONE; }
  /** The best on a road as full as the one of the run. */
  get value(): Readonly<Best> { return this.of(this.level()); }

  finish(distance: number, points: number): DriveOutcome {
    this.read();
    const level = this.level(), before = this.of(level), drive = { distance: amount(distance), points: Math.round(amount(points)) };
    this.best[level] = { distance: Math.max(before.distance, drive.distance), points: Math.max(before.points, drive.points) };
    try {
      const others = Object.fromEntries(TRAFFIC_LEVELS.filter((l) => l !== DEFAULT_TRAFFIC && this.of(l).distance + this.of(l).points > 0).map((l) => [l, this.of(l)]));
      this.storage?.setItem(BEST_KEY, JSON.stringify({ ...this.of(DEFAULT_TRAFFIC), ...others }));
    } catch { /* full or blocked: kept for this visit */ }
    return { before, distance: before.distance > 0 && drive.distance > before.distance, points: before.points > 0 && drive.points > before.points };
  }
}
