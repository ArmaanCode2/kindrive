// Party night: the room plays every mode in turn, and the wins of the evening go on. It is a mark on the race choice: after a round
// the room itself moves on to the next one. And what is given out after a round, taken from its results, so that every page and
// every friend sees the same. Pure.
import type { RunResult } from '../net/protocol';
import { choiceOf, modeOf, type Mode, type RaceChoice } from './race';

/** The rounds, in this order, short ones. */
export const PARTY: readonly Readonly<RaceChoice>[] = ([['race', 5], ['last', 0], ['chase', 5], ['copilot', 3], ['bomb', 0], ['duo', 3]] as const).map(([mode, km]) => ({ ...choiceOf(mode, km), party: true as const }));

/** What comes after `race`, with so many who would drive. Alone only the race makes sense. */
export function nextRound(race: Readonly<RaceChoice>, drivers: number): RaceChoice {
  const at = PARTY.findIndex((r) => modeOf(r) === modeOf(race));
  return { ...(drivers < 2 ? PARTY[0] : PARTY[(at + 1) % PARTY.length]) };
}

export type AwardKind = 'pass' | 'catches' | 'escape' | 'guide' | 'hits';
export interface Award {
  kind: AwardKind;
  id: number;
  nickname: string;
  /** cm between the two cars, runners caught, ms on the run, hearts lost, or how often they passed the bomb on. */
  value: number;
}

/** Slower than this nobody has escaped from anything, ms. */
const ESCAPE_FROM_MS = 20_000;

/** The awards of a round. Whoever comes first in the results has it when two are alike. */
export function awardsOf(results: readonly RunResult[], mode: Mode): Award[] {
  const out: Award[] = [], best = (kind: AwardKind, of: (r: RunResult) => number | undefined, most: boolean, who: (r: RunResult) => { id: number; nickname: string } = (r) => r): void => {
    let at: RunResult | null = null, top = 0;
    for (const r of results) { const v = of(r); if (v !== undefined && (at === null || (most ? v > top : v < top))) { at = r; top = v; } }
    if (at !== null) { const { id, nickname } = who(at); out.push({ kind, id, nickname, value: top }); }
  };
  if (results.length + results.reduce((n, r) => n + (r.with?.length ?? 0), 0) < 2) return out; // (alone there is nobody to be better than)
  if (mode === 'chase') {
    // (Only if nobody got away: those have won, and the one who took longest to the gate is not the best of them.)
    if (!results.some((r) => r.outcome === 'finished')) best('escape', (r) => (r.outcome !== 'police' && r.timeMs >= ESCAPE_FROM_MS ? r.timeMs : undefined), true);
    best('catches', (r) => r.catches || undefined, true);
  }
  if (mode === 'bomb') best('hits', (r) => r.passes || undefined, true);
  // The guide whose driver lost the fewest hearts on the way to the gate; the results are in the order of the times.
  if (mode === 'copilot') best('guide', (r) => (r.outcome === 'finished' && r.with?.length ? r.hits ?? 0 : undefined), false, (r) => r.with![0]);
  best('pass', (r) => r.pass, false);
  return out;
}
