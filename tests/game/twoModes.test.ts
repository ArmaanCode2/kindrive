// Pass the Bomb and Two Drivers: what is the same for both and has no rules of its own yet. The choice, what comes with it, the order of the
// results, and everything new on the wire.
import { describe, expect, it } from 'vitest';
import { draw, newBomb, pass, pickBomb } from '../../src/game/bomb';
import { counts, isBlind, pickDuo, teamCars } from '../../src/game/copilot';
import { awardsOf } from '../../src/game/party';
import { bumpsIn, choiceOf, compareResults, CRUISE, endlessOf, hasTeams, levelOf, modeOf, MODES, pickRace, picksBumping, picksEndless, trafficOf, winnersOf } from '../../src/game/race';
import { decodePedals, encodePedals, newPedalFrame, PEDALS_BYTES } from '../../src/net/pedalFrames';
import type { PlayerInfo, RoomSnapshot, RunResult } from '../../src/net/protocol';
import { parseServerMessage } from '../../src/net/validate';
import { rowsOf } from '../../src/ui/results';
import { cardOf } from '../../src/ui/modePicker';
import { parseClientMessage } from '../../server/room';
import { NO_CARS, RANDOM_SKY } from '../protocol6';

const result = (id: number, over: Partial<RunResult>): RunResult => ({ id, nickname: `P${id}`, distance: 1000, timeMs: 60_000, outcome: 'bombed', ...over });
const player = (id: number, over: Partial<PlayerInfo> = {}): PlayerInfo => ({ id, nickname: `P${id}`, connected: true, ready: false, restart: false, status: 'driving', leader: id === 0, away: false, role: 'driver', seat: null, hazards: false, car: 'brz', ...over });
const room = (over: Partial<RoomSnapshot>): RoomSnapshot => ({ code: 'ABC234', phase: 'running', players: [player(0), player(1)], build: 'dev', sky: RANDOM_SKY, race: CRUISE, run: { runId: 1, seed: 1, t0: 0, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE }, ...over });
const through = (r: RoomSnapshot) => (parseServerMessage(JSON.stringify({ t: 'room', room: r })) as { room: RoomSnapshot } | null)?.room;

describe('the choice', () => {
  it('has both at the end of the list, one without a gate and one with three', () => {
    expect(MODES.slice(-2)).toEqual(['bomb', 'duo']);
    for (const c of [choiceOf('bomb'), choiceOf('duo'), choiceOf('duo', 3), choiceOf('duo', 10)]) expect(pickRace(JSON.parse(JSON.stringify(c)))).toEqual(c);
    expect(choiceOf('duo').km).toBe(5);
    expect(modeOf(choiceOf('bomb'))).toBe('bomb');
    expect([{ km: 5, strict: false, mode: 'bomb' }, { km: 20, strict: false, mode: 'duo' }, { km: 5, strict: false, mode: 'duo', taps: false }].map(pickRace)).toEqual([null, null, null]);
  });

  it('teams are for Co-pilot and Two Drivers', () => { expect(MODES.filter(hasTeams)).toEqual(['copilot', 'duo']); });

  it('with the bomb cars always touch and everybody comes back, whatever was picked, also in a party night', () => {
    for (const c of [choiceOf('bomb'), { ...choiceOf('bomb'), party: true as const }]) {
      expect([bumpsIn(c), bumpsIn(c, false), endlessOf(c), endlessOf(c, false)]).toEqual([true, true, true, true]);
      expect([picksBumping(c), picksEndless(c)]).toEqual([false, false]);
    }
    for (const m of ['cruise', 'race', 'last', 'chase', 'copilot', 'duo'] as const) { expect([bumpsIn(choiceOf(m)), bumpsIn(choiceOf(m), true), picksBumping(choiceOf(m))], m).toEqual([false, true, true]); expect(endlessOf(choiceOf(m))).toBe(false); }
    expect([picksEndless(choiceOf('duo')), endlessOf(choiceOf('duo'), true)]).toEqual([true, true]);
  });

  it('both have the traffic the leader picks', () => {
    for (const m of ['bomb', 'duo'] as const) { expect(trafficOf(choiceOf(m))).toBe('normal'); expect(levelOf(choiceOf(m), 'busy')).toBe('busy'); }
  });

  it('the card of Two Drivers knows the switch for endless respawns', () => {
    expect(cardOf('duo', false).join(' ')).toContain('Three hearts');
    expect(cardOf('duo', true).join(' ')).not.toContain('hearts');
    expect(cardOf('bomb', true)).toEqual(cardOf('bomb', false));
  });
});

describe('results', () => {
  it('the bomb: who was left, then who lasted longest', () => {
    const list = [result(0, { timeMs: 90_000 }), result(1, { timeMs: 200_000, outcome: 'won' }), result(2, { timeMs: 200_000, by: 0 }), result(3, { timeMs: 95_000, outcome: 'left' })];
    expect(list.slice().sort((a, b) => compareResults('bomb', a, b)).map((r) => r.id)).toEqual([1, 2, 3, 0]);
    expect(winnersOf('bomb', list)).toEqual([1]);
  });

  it('say who passed it on how often, and who gave them the last one', () => {
    const rows = rowsOf([result(0, { outcome: 'won', passes: 4, held: 12_400 }), result(1, { by: 0, passes: 1, held: 30_000 }), result(2, { by: -1, held: 20_000, timeMs: 30_000 }), result(3, { outcome: 'left', timeMs: 10 })], 1, 'kmh', choiceOf('bomb'));
    expect(rows.map((r) => [r.time, r.outcome])).toEqual([
      ['passed it on 4 times', 'The last one left, had it for 12 s at most'], ['passed it on once', 'Blown up, bomb from P0, had it for 30 s at most'],
      ['never passed it on', 'Blown up, had it for 20 s at most'], ['never had it', 'Left the car'],
    ]);
    expect(awardsOf([result(0, { passes: 2 }), result(1, { passes: 5 }), result(2, {})], 'bomb')).toEqual([{ kind: 'hits', id: 1, nickname: 'P1', value: 5 }]);
    expect(awardsOf([result(0, {}), result(1, {})], 'bomb')).toEqual([]);
  });

  it('Two Drivers: a team that was stopped stands behind the others, however far it was, and nobody wins but at the gate', () => {
    expect(winnersOf('duo', [result(0, { outcome: 'crashed', distance: 900 }), result(2, { outcome: 'stopped', by: 3, distance: 2000 })])).toEqual([]);
    const list = [result(0, { outcome: 'stopped', by: 4, distance: 4900 }), result(2, { outcome: 'finished', raceMs: 150_000 }), result(4, { outcome: 'crashed' })];
    expect(list.sort((a, b) => compareResults('duo', a, b)).map((r) => r.id)).toEqual([2, 4, 0]);
    expect(winnersOf('duo', list)).toEqual([2]);
    expect(rowsOf(list, 0, 'kmh', choiceOf('duo')).map((r) => r.outcome)).toEqual(['Finished', 'Out of hearts', 'Stopped: P4 was gone']);
  });
});

describe('on the wire', () => {
  it('the bomb and the teams come through as they are, and nothing else with them', () => {
    const bomb = newBomb(3);
    draw(bomb, 1, 5000); pass(bomb, 0, 9000.5);
    expect(through(room({ play: { bomb } }))!.play).toEqual({ bomb });
    const said = { ...bomb, extra: 1, holds: [{ ...bomb.holds[0], end: 7000, bang: true, extra: 1 }] };
    expect(pickBomb(said)).toEqual({ ...bomb, holds: [{ slot: 1, ms: 5000, zero: 35_000, by: -1, end: 7000, bang: true }] });
    const duo = [{ slot: 0, hits: 1, crew: [0, 1] }, { slot: 2, hits: 0, alone: true as const, crew: [2, 3] }];
    expect(through(room({ play: { duo } }))!.play).toEqual({ duo });
    expect(through(room({ play: { duo, stop: { id: 1, at: 12_000 } } }))!.play).toEqual({ duo, stop: { id: 1, at: 12_000 } });
    for (const stop of [{ id: 8, at: 1 }, { id: 1, at: Number.NaN }, 5]) expect(through(room({ play: { duo, stop: stop as never } }))).toBeUndefined();
    expect(pickBomb({ ...bomb, won: 0, tied: 0b101 })!.tied).toBe(0b101); expect([0, 256, 1.5].map((tied) => pickBomb({ ...bomb, tied }))).toEqual([null, null, null]);
    expect(teamCars({ duo })).toBe(duo);
  });

  it('nonsense is refused', () => {
    const b = newBomb(3); draw(b, 1, 5000);
    for (const bad of [null, {}, { ...b, drivers: 9 }, { ...b, next: Number.NaN }, { ...b, won: 8 }, { ...b, holds: Array(6).fill(b.holds[0]) }, { ...b, holds: [{ ...b.holds[0], slot: 8 }] }, { ...b, holds: [{ ...b.holds[0], zero: Infinity }] }, { ...b, holds: [{ ...b.holds[0], bang: false }] }]) expect(pickBomb(bad), JSON.stringify(bad)).toBeNull();
    expect(pickDuo([{ slot: 0, hits: 0, peek: 5, crew: [0] }])).toBeNull();
  });

  it('a page tells of a hit', () => {
    const say = (v: object) => parseClientMessage(JSON.stringify(v));
    expect(say({ t: 'hit', car: 3, runMs: 7000, push: 2.5, extra: 1 })).toEqual({ ok: true, msg: { t: 'hit', car: 3, runMs: 7000, push: 2.5 } });
    expect(say({ t: 'hit', car: 3, runMs: 7000, push: 0, near: true })).toEqual({ ok: true, msg: { t: 'hit', car: 3, runMs: 7000, push: 0, near: true } });
    for (const bad of [{ car: 8, runMs: 1, push: 1 }, { car: 1, push: 1 }, { car: 1, runMs: 1 }, { car: 1, runMs: 1, push: -1 }, { car: 1, runMs: 1, push: 1, near: false }]) expect(say({ t: 'hit', ...bad }), JSON.stringify(bad)).toMatchObject({ ok: false });
  });

  it('the results of both', () => {
    const results = [result(0, { outcome: 'won', passes: 3, held: 9000 }), result(1, { by: -1 })];
    expect(through(room({ phase: 'lobby', run: null, results }))!.results).toEqual(results);
    const alone = [result(0, { outcome: 'stopped', by: 1 }), result(1, { outcome: 'alone' })];
    expect(through(room({ phase: 'lobby', run: null, results: alone }))!.results).toEqual(alone);
    for (const bad of [{ passes: -1 }, { held: Number.NaN }, { by: 8 }, { outcome: 'finished' as const, raceMs: -1 }]) expect(through(room({ phase: 'lobby', run: null, results: [result(0, bad)] }))).toBeUndefined();
  });

  it('the pedals fit into eight bytes', () => {
    const view = new DataView(new ArrayBuffer(PEDALS_BYTES)), f = newPedalFrame();
    encodePedals(65_537, 70_000, { throttle: 1, brake: 0.5, handbrake: true }, view);
    expect(decodePedals(view, f)).toBe(true);
    expect(f).toEqual({ seq: 1, run: 70_000 & 0xffff, throttle: 1, brake: 128 / 255, handbrake: true });
    encodePedals(1, 1, { throttle: Number.NaN, brake: 7, handbrake: false }, view); decodePedals(view, f);
    expect([f.throttle, f.brake, f.handbrake]).toEqual([0, 1, false]);
    view.setUint8(0, 2);
    expect(decodePedals(view, f)).toBe(false);
    expect(decodePedals(new DataView(new ArrayBuffer(4)), f)).toBe(false);
  });
});

describe('teams', () => {
  it('a team of Two Drivers counts like one of Co-pilot, but nobody in it is blind', () => {
    const r = room({ players: [player(0), player(1, { role: 'passenger', status: 'riding', seat: { car: 0, seat: 1 } })], play: { duo: [{ slot: 0, hits: 0, crew: [0, 1] }] } });
    expect(counts(r, 0)).toBe(true);
    expect(isBlind(r, 0)).toBe(false);
  });
});
