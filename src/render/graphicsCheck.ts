// What the graphics check found, kept in the browser: the check takes seconds, and the answer stays the same until the
// graphics card, the screen or the game's own load changes. After a week it is asked again (a laptop measured on its
// battery must not stay on low pictures for ever).
import type { SettingsStorage } from '../game/settings';
import type { TierName } from './quality';

export const CHECK_KEY = 'kindrive.graphicsCheck';
/** Raise this when a picture costs clearly more or less than before: everybody is measured again. */
const VERSION = 2;
const KEEP_MS = 7 * 24 * 3600 * 1000;
const TIERS: readonly string[] = ['low', 'mid', 'high'];

/** `where`: card and screen, as one line. */
export function savedTier(storage: SettingsStorage | null, where: string, now: number): TierName | null {
  try {
    const c = JSON.parse(storage?.getItem(CHECK_KEY) ?? 'null') as { v?: unknown; where?: unknown; tier?: unknown; at?: unknown } | null;
    if (!c || c.v !== VERSION || c.where !== where || typeof c.at !== 'number' || !TIERS.includes(c.tier as string)) return null;
    const age = now - c.at;
    return age >= 0 && age < KEEP_MS ? (c.tier as TierName) : null;
  } catch {
    return null;
  }
}

export function saveTier(storage: SettingsStorage | null, where: string, tier: TierName, now: number): void {
  try {
    storage?.setItem(CHECK_KEY, JSON.stringify({ v: VERSION, where, tier, at: now }));
  } catch { /* full or blocked: measured again next time */ }
}
