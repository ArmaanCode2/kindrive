// Race mode: what the leader can choose, and the one way progress is counted. The same functions give the place while
// driving, the time that counts and the results, on every page and in the room, so they never disagree.
//
// Everybody drives to the same gate. The start has rows 12 m apart, so whoever stands further back has a longer way: all
// progress is a share of the driver's own way, and the time that counts is the time for the race's length at the pace
// they drove their own way. Pure: the room server uses it too.
import { RUN_START_Z, spawnSlot } from '../net/protocol';

/** Lengths on offer, km. 0 is a cruise: no gate, no places. */
export const RACE_LENGTHS = [0, 5, 10, 20] as const;
export type RaceLength = (typeof RACE_LENGTHS)[number];

export interface RaceChoice {
  km: RaceLength;
  /** Any touch of the traffic puts you out (a race only). */
  strict: boolean;
}

export const CRUISE: Readonly<RaceChoice> = { km: 0, strict: false };

/** A fresh, well-formed choice, or null. */
export function pickRace(v: unknown): RaceChoice | null {
  if (typeof v !== 'object' || v === null) return null;
  const { km, strict } = v as Record<string, unknown>;
  if (typeof strict !== 'boolean' || !RACE_LENGTHS.some((l) => l === km)) return null;
  return { km: km as RaceLength, strict: strict && km !== 0 };
}

export const sameRace = (a: Readonly<RaceChoice>, b: Readonly<RaceChoice>): boolean => a.km === b.km && a.strict === b.strict;

/** The race ends this long after the winner at the latest, and this long after the last car on the road came in. */
export const RACE_LAST_CALL_MS = 60_000;
export const RACE_ROLL_OUT_MS = 6_000;

/** World z of the finish gate. */
export const gateZ = (km: number): number => RUN_START_Z + km * 1000;

/** World z where the car of a slot starts. */
export const startZ = (slot: number): number => RUN_START_Z + spawnSlot(slot).zOffset;

/** How much of their own way to the gate the driver of `slot` has behind them: 0 at the start, 1 at the gate. */
export function raceShare(z: number, slot: number, km: number): number {
  const from = startZ(slot), share = (z - from) / (gateZ(km) - from);
  return share > 0 ? share : 0; // (NaN too)
}

/** The time that counts, ms, for a driver of `slot` who crossed the gate at run time `runMs`. */
export function officialMs(runMs: number, slot: number, km: number): number {
  return (runMs * km * 1000) / (gateZ(km) - startZ(slot));
}

/** What a driver has reached: `ms`, the time that counts (null: not at the gate), and `share` of the way. */
export interface Standing { id: number; ms: number | null; share: number }

/** Who is ahead: whoever came in first, then whoever is further; a tie goes to the lower slot. */
export function compareStandings(a: Readonly<Standing>, b: Readonly<Standing>): number {
  if (a.ms !== null || b.ms !== null) return a.ms === null ? 1 : b.ms === null ? -1 : a.ms - b.ms || a.id - b.id;
  return b.share - a.share || a.id - b.id;
}

/** 1st, 2nd, 3rd, 4th ... */
export function ordinal(n: number): string {
  const tens = n % 100, last = n % 10;
  return `${n}${tens >= 11 && tens <= 13 ? 'th' : last === 1 ? 'st' : last === 2 ? 'nd' : last === 3 ? 'rd' : 'th'}`;
}
