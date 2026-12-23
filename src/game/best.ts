// Your best solo drive on this computer, to beat next time: furthest distance and most points (not always one drive).
import type { SettingsStorage } from './settings';

export const BEST_KEY = 'kindrive.best';

export interface Best { distance: number; points: number }
/** What a finished drive changed: the best before it, and which of the two it beat (never on the first drive ever). */
export interface DriveOutcome { before: Best; distance: boolean; points: boolean }

const amount = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e9 ? v : 0);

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
