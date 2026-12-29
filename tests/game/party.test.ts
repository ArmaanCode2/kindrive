// Party night: the turn of the modes, and the awards after a round.
import { describe, expect, it } from 'vitest';
import { awardsOf, nextRound, PARTY } from '../../src/game/party';
import { choiceOf, modeOf, pickRace, sameRace, type RaceChoice } from '../../src/game/race';
import type { RunResult } from '../../src/net/protocol';

const r = (id: number, over: Partial<RunResult>): RunResult => ({ id, nickname: 'Ann Ben Cem Dan Eve'.split(' ')[id], distance: 1000, timeMs: 60_000, outcome: 'crashed', ...over });

describe('the turn', () => {
  it('goes through all modes and begins again; alone it stays with the race', () => {
    let c: RaceChoice = { ...PARTY[0] }; const seen = []; for (let i = 0; i < 8; i++) { seen.push(modeOf(c)); expect(c.party).toBe(true); c = nextRound(c, 3); } expect(seen).toEqual(['race', 'last', 'chase', 'copilot', 'bomb', 'duo', 'race', 'last']); for (const p of PARTY) expect(nextRound(p, 1)).toEqual(PARTY[0]);
  });
  it('is a choice like any other on the network, and not the same as the mode alone', () => {
    for (const p of PARTY) { expect(pickRace(JSON.parse(JSON.stringify(p)))).toEqual(p); expect(sameRace(p, { ...p })).toBe(true); expect(sameRace(p, choiceOf(modeOf(p), p.km))).toBe(false); }
    expect(pickRace({ km: 5, strict: false, party: false })).toBeNull(); expect(pickRace({ km: 5, strict: false, party: 1 })).toBeNull(); expect(pickRace({ km: 0, strict: false, party: true })).toBeNull(); // (a cruise is no round)
  });
});

describe('the awards', () => {
  it('closest pass in every mode, the first of two alike, and none for nobody', () => {
    expect(awardsOf([r(0, { pass: 40 }), r(1, { pass: 12 }), r(2, { pass: 12 }), r(3, {})], 'race')).toEqual([{ kind: 'pass', id: 1, nickname: 'Ben', value: 12 }]); expect(awardsOf([r(0, {}), r(1, {})], 'race')).toEqual([]); expect(awardsOf([r(0, { pass: 5 })], 'race')).toEqual([]);
  });
  it('police chase: the longest on the run, and most catches', () => {
    const list = [r(1, { outcome: 'late', timeMs: 171_000 }), r(2, { outcome: 'caught', timeMs: 90_000, catches: 1 }), r(0, { outcome: 'police', timeMs: 180_000, catches: 1 })];
    expect(awardsOf(list, 'chase')).toEqual([{ kind: 'escape', id: 1, nickname: 'Ben', value: 171_000 }, { kind: 'catches', id: 2, nickname: 'Cem', value: 1 }]);
    expect(awardsOf([r(1, { outcome: 'caught', timeMs: 12_000 }), r(0, { outcome: 'police' })], 'chase')).toEqual([]);
    // Two got away: the slower of them is no better than the other.
    expect(awardsOf([r(1, { outcome: 'finished', timeMs: 105_000 }), r(2, { outcome: 'finished', timeMs: 113_000 }), r(0, { outcome: 'police' })], 'chase')).toEqual([]);
  });
  it('co-pilot: the guide with the fewest hearts lost, then the faster one; also with one team alone', () => {
    const team = (id: number, guide: number, over: Partial<RunResult>) => r(id, { outcome: 'finished', with: [{ id: guide, nickname: `g${guide}` }], ...over });
    expect(awardsOf([team(0, 1, { hits: 2 }), team(2, 3, {}), team(4, 5, {})], 'copilot')).toEqual([{ kind: 'guide', id: 3, nickname: 'g3', value: 0 }]); expect(awardsOf([team(0, 1, { hits: 1 })], 'copilot')).toEqual([{ kind: 'guide', id: 1, nickname: 'g1', value: 1 }]);
    expect(awardsOf([team(0, 1, { outcome: 'crashed', hits: 3 })], 'copilot')).toEqual([]);
  });
});
