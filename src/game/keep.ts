// How long this browser keeps what the game saved in it: settings, name, records, the graphics check. The player picks it in a dialog the first
// time they open the game with it (ui/settings/keepDialog.ts), and can change it in the settings. localStorage never forgets by itself, so the
// page does it when it opens, before it reads anything. It counts from the last time the game was open, not from the choice: who plays every
// week never loses anything. Nothing chosen yet: nothing is deleted.

export type Keep = '1d' | '3d' | '1w' | '2w' | '1m' | 'never';
/** `days` 0: for good. */
export const KEEPS: readonly { id: Keep; days: number; label: string }[] = [
  { id: '1d', days: 1, label: '1 day' },
  { id: '3d', days: 3, label: '3 days' },
  { id: '1w', days: 7, label: '1 week' },
  { id: '2w', days: 14, label: '2 weeks' },
  { id: '1m', days: 30, label: '1 month' },
  { id: 'never', days: 0, label: 'Never' },
];
export const DEFAULT_KEEP: Keep = '1w';

/** Everything the game saves begins with this, so nothing new can be forgotten here. */
const OURS = 'kindrive.';
export const KEEP_KEY = 'kindrive.keep';
const DAY_MS = 24 * 3600 * 1000;

/** The part of localStorage this needs. */
export type KeepStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export class Keeper {
  /** `storage` null: blocked in this browser, so nothing is saved and there is nothing to ask. */
  constructor(private readonly storage: KeepStorage | null, private readonly now: () => number = Date.now) {}

  /** Null until the player has chosen. Read anew each time: another tab may have changed it. */
  get choice(): Keep | null {
    return this.read()?.keep ?? null;
  }

  /** Whether the player still has to be asked. */
  get asks(): boolean {
    return this.storage !== null && this.choice === null;
  }

  choose(keep: Keep): void {
    this.write(keep);
  }

  /** The game is open now: from here on it counts. */
  stillHere(): void {
    const saved = this.read();
    if (saved) this.write(saved.keep);
  }

  /** When the page opens: away for longer than chosen, and everything goes, the choice too (so it is asked again). True if it did. */
  forgetOld(): boolean {
    const saved = this.read(), days = KEEPS.find((k) => k.id === saved?.keep)?.days ?? 0;
    // (A clock that was set back makes `seen` lie ahead: then it is as if they had just been here.)
    if (!saved || days === 0 || this.now() - saved.seen <= days * DAY_MS) { this.stillHere(); return false; }
    try {
      const s = this.storage!, keys: string[] = [];
      for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k?.startsWith(OURS)) keys.push(k); }
      for (const k of keys) s.removeItem(k);
      return true;
    } catch {
      return false; // blocked in the middle of it: the next visit tries again
    }
  }

  private read(): { keep: Keep; seen: number } | null {
    try {
      const v = JSON.parse(this.storage?.getItem(KEEP_KEY) ?? 'null') as { keep?: unknown; seen?: unknown } | null, known = KEEPS.find((k) => k.id === v?.keep);
      return known && typeof v?.seen === 'number' && Number.isFinite(v.seen) ? { keep: known.id, seen: v.seen } : null;
    } catch {
      return null;
    }
  }

  private write(keep: Keep): void {
    try {
      this.storage?.setItem(KEEP_KEY, JSON.stringify({ keep, seen: this.now() }));
    } catch { /* full or blocked: asked again next time */ }
  }
}
