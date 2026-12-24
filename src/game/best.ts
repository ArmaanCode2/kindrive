// Your best solo drive on this computer, to beat next time: furthest distance and most points (not always one drive).
import type { SettingsStorage } from './settings';

export const BEST_KEY = 'kindrive.best';

export interface Best { distance: number; points: number }
/** What a finished drive changed: the best before it, and which of the two it beat (never on the first drive ever). */
export interface DriveOutcome { before: Best; distance: boolean; points: boolean }

const amount = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e9 ? v : 0);

/** Co-pilot, a team alone on the road: the best time to each gate, ms, by its distance in km. */
export const TEAM_KEY = 'kindrive.team';
export class BestTeam {
  private best: Record<string, number> = {};
  constructor(private readonly storage: SettingsStorage | null) {}

  /** The time to beat before this one (0: there was none); it is kept if it is better. */
  finish(km: number, ms: number): number {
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
  private best: Best = { distance: 0, points: 0 };

  /** `storage` null: blocked in this browser, the best lasts until the page is closed. */
  constructor(private readonly storage: SettingsStorage | null) {
    this.read();
  }

  /** What the browser keeps may be better than what this page knows: another tab drives too. */
  private read(): void {
    try {
      const saved = JSON.parse(this.storage?.getItem(BEST_KEY) ?? 'null') as Partial<Best> | null;
      this.best = { distance: Math.max(this.best.distance, amount(saved?.distance)), points: Math.max(this.best.points, Math.round(amount(saved?.points))) };
    } catch { /* unreadable: what this page knows */ }
  }

  get value(): Readonly<Best> { return this.best; }

  finish(distance: number, points: number): DriveOutcome {
    this.read();
    const before = this.best, drive = { distance: amount(distance), points: Math.round(amount(points)) };
    this.best = { distance: Math.max(before.distance, drive.distance), points: Math.max(before.points, drive.points) };
    try {
      this.storage?.setItem(BEST_KEY, JSON.stringify(this.best));
    } catch { /* full or blocked: kept for this visit */ }
    return { before, distance: before.distance > 0 && drive.distance > before.distance, points: before.points > 0 && drive.points > before.points };
  }
}
