// The modes a room can play, and race mode: what the leader can choose, and the one way progress is counted. The same functions give the place while
// driving, the time that counts and the results, on every page and in the room, so they never disagree.
//
// Everybody drives to the same gate. The start has rows 12 m apart, so whoever stands further back has a longer way: all
// progress is a share of the driver's own way, and the time that counts is the time for the race's length at the pace
// they drove their own way. Pure: the room server uses it too.
import { RUN_START_Z, spawnSlot } from '../net/protocol';
import type { TrafficAmount, TrafficLevel } from '../traffic/conveyor'; // (types only: the road's works load this file early, without the traffic)

/** What a room can play. In a cruise everybody drives as far as they get; the others have rules of their own (lastOut.ts). */
export const MODES = ['cruise', 'race', 'last', 'chase', 'copilot', 'bomb', 'duo'] as const;
export type Mode = (typeof MODES)[number];
/** How far away the gate can be in each, km. None: no gate. */
export const LENGTHS: Record<Mode, readonly number[]> = { cruise: [], race: [5, 10, 20], last: [], chase: [5, 10, 20], copilot: [3, 5, 10], bomb: [], duo: [3, 5, 10] };
/** The usual gate, where it is not the first one of the list. */
const USUAL: Partial<Record<Mode, number>> = { chase: 10, copilot: 5, duo: 5 };
/** Every gate there can be: tunnels keep away from them (world/works.ts). Another one here is another road for every seed. */
export const GATE_KMS = [3, 5, 10, 20] as const;

export interface RaceChoice {
  /** The gate, km from the start. 0: none. */
  km: number;
  /** Any touch of the traffic puts you out (a race only). */
  strict: boolean;
  /** Absent: a race where there is a gate, a cruise where there is none. Never ask `km` for the mode: modeOf(). */
  mode?: Exclude<Mode, 'cruise' | 'race'>;
  /** Co-pilot: how much the driver sees through the fog in the windows (at first it was a cloth over the eyes). Absent: light and dark, no road. */
  cloth?: 'thin' | 'thick';
  /** Co-pilot: the guide cannot tap the driver's shoulder. Absent: they can. */
  taps?: false;
  /** Party night: after this round the room goes on to the next mode by itself (party.ts). */
  party?: true;
}
/** What only Co-pilot has to choose. */
export type BlindChoice = Pick<RaceChoice, 'cloth' | 'taps'>;

export const CRUISE: Readonly<RaceChoice> = { km: 0, strict: false };

/** How much traffic a run of this mode has. */
export const trafficOf = (r: Readonly<RaceChoice>): TrafficAmount => (r.mode === 'last' ? 'rising' : r.mode === 'copilot' ? 'light' : 'normal');

/** How full the road is in a run of this mode, of what was picked (nothing: DEFAULT_TRAFFIC). In Co-pilot the traffic is always light, so a pick counts for nothing there. */
export const levelOf = (r: Readonly<RaceChoice>, picked: TrafficLevel = 'normal'): TrafficLevel => (r.mode === 'copilot' ? 'normal' : picked);

/** Whether there is a choice of endless respawns: not where a crash or a touch is what puts you out, nor where only the bomb does, and in a party night every round is as its mode usually is. */
export const picksEndless = (r: Readonly<RaceChoice>): boolean => r.party === undefined && !r.strict && r.mode !== 'last' && r.mode !== 'bomb';

/** Whether whoever crashes comes back in a run of this mode, of what was picked (nothing: no). A police chase is played with it unless the leader switches it off: the pick itself starts on there (server/room.ts). */
export const endlessOf = (r: Readonly<RaceChoice>, picked = false): boolean => r.mode === 'bomb' || (r.party ? r.mode === 'chase' : picksEndless(r) && picked);

/** Whether the players' cars can touch in a run of this mode, of what was picked (nothing: no). Pass the Bomb is played with nothing else. */
export const picksBumping = (r: Readonly<RaceChoice>): boolean => r.mode !== 'bomb';
export const bumpsIn = (r: Readonly<RaceChoice>, picked = false): boolean => picked || !picksBumping(r);

/** Whether everybody drives in a team of two or three: who sits where is made up for them before the start, and moves on after each round (game/copilot.ts). */
export const hasTeams = (mode: Mode): boolean => mode === 'copilot' || mode === 'duo';

export const modeOf = (r: Readonly<RaceChoice>): Mode => r.mode ?? (r.km > 0 ? 'race' : 'cruise');

/** This mode with this gate, or the usual one where it has none like that. */
export function choiceOf(mode: Mode, km = 0, strict = false, blind: Readonly<BlindChoice> = {}): RaceChoice {
  const lengths = LENGTHS[mode], at = lengths.includes(km) ? km : USUAL[mode] ?? lengths[0] ?? 0;
  if (mode === 'copilot') return { km: at, strict: false, mode, ...(blind.cloth ? { cloth: blind.cloth } : {}), ...(blind.taps === false ? { taps: false } : {}) };
  return mode === 'cruise' || mode === 'race' ? { km: at, strict: strict && mode === 'race' } : { km: at, strict: false, mode };
}

/** A fresh, well-formed choice, or null. */
export function pickRace(v: unknown): RaceChoice | null {
  if (typeof v !== 'object' || v === null) return null;
  const { km, strict, mode, cloth, taps, party } = v as Record<string, unknown>;
  if (typeof strict !== 'boolean' || typeof km !== 'number') return null;
  const m = mode === undefined ? (km !== 0 ? 'race' : 'cruise') : MODES.find((x) => x === mode);
  if (m === undefined || (mode !== undefined && (m === 'cruise' || m === 'race'))) return null;
  if (LENGTHS[m].length > 0 ? !LENGTHS[m].includes(km) : km !== 0) return null;
  if ((cloth !== undefined && cloth !== 'thin' && cloth !== 'thick') || (taps !== undefined && taps !== false) || (m !== 'copilot' && (cloth !== undefined || taps !== undefined))) return null;
  if (party !== undefined && (party !== true || m === 'cruise')) return null;
  return party ? { ...choiceOf(m, km, strict, { cloth, taps }), party } : choiceOf(m, km, strict, { cloth, taps });
}

export const sameRace = (a: Readonly<RaceChoice>, b: Readonly<RaceChoice>): boolean => a.km === b.km && a.strict === b.strict && a.mode === b.mode && a.cloth === b.cloth && a.taps === b.taps && a.party === b.party;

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

/** What the results of a run are ordered by. */
interface Ended { id: number; distance: number; timeMs: number; outcome: string; raceMs?: number; catches?: number }

/** The order of the results: whoever did best first. The room and every page use this one. */
export function compareResults(mode: Mode, a: Readonly<Ended>, b: Readonly<Ended>): number {
  // Last one out, Pass the Bomb: the one who was left, then whoever went out latest.
  if (mode === 'last' || mode === 'bomb') return Number(b.outcome === 'won') - Number(a.outcome === 'won') || b.timeMs - a.timeMs || b.distance - a.distance || a.id - b.id;
  // Police chase: whoever got away, by their time; the other runners by how long they lasted; the police from the start by whom they caught.
  if (mode === 'chase' && a.raceMs === undefined && b.raceMs === undefined) {
    const pa = a.outcome === 'police', pb = b.outcome === 'police';
    return Number(pa) - Number(pb) || (pa ? (b.catches ?? 0) - (a.catches ?? 0) : b.timeMs - a.timeMs) || a.id - b.id;
  }
  // A team that has lost its second one has no place, and none has one in a game that was stopped, but whoever was through already.
  const none = (r: Readonly<Ended>): boolean => r.outcome === 'alone' || r.outcome === 'stopped';
  if (hasTeams(mode) && none(a) !== none(b)) return none(a) ? 1 : -1;
  if (a.raceMs !== undefined || b.raceMs !== undefined) return a.raceMs === undefined ? 1 : b.raceMs === undefined ? -1 : a.raceMs - b.raceMs || a.id - b.id;
  return b.distance - a.distance || a.id - b.id;
}

/** Who has won a run, for the score of the evening, from its results in their order (where there are teams: whose). Nobody where one drove alone. */
export function winnersOf(mode: Mode, results: readonly Readonly<Ended>[]): number[] {
  if (results.length < 2) return [];
  if (mode === 'last' || mode === 'bomb') return results.filter((r) => r.outcome === 'won').map((r) => r.id);
  // Everybody who got away, or if nobody did, the police: who were it from the start, and whoever joined them and caught somebody, too.
  if (mode === 'chase') {
    const away = results.filter((r) => r.outcome === 'finished');
    return (away.length > 0 ? away : results.filter((r) => r.outcome === 'police' || (r.outcome === 'caught' && (r.catches ?? 0) > 0))).map((r) => r.id);
  }
  if (results[0].outcome === 'alone' || (results[0].raceMs === undefined && results.some((r) => r.outcome === 'stopped'))) return [];
  return results[0].distance > 0 || results[0].raceMs !== undefined ? [results[0].id] : [];
}

/** 1st, 2nd, 3rd, 4th ... */
export function ordinal(n: number): string {
  const tens = n % 100, last = n % 10;
  return `${n}${tens >= 11 && tens <= 13 ? 'th' : last === 1 ? 'st' : last === 2 ? 'nd' : last === 3 ? 'rd' : 'th'}`;
}
