// Co-pilot's rules, without a room: who sits where, when a driver is blind, how teams are ordered.
import { describe, expect, it } from 'vitest';
import { allGuided, blindCar, counts, guideOf, isBlind, moveOn, PEEK_COST_MS, pickBlind, teamMs, teamsFor, type BlindCar, type Sitter } from '../../src/game/copilot';
import { choiceOf, compareResults, LENGTHS, modeOf, pickRace, sameRace, trafficOf, winnersOf } from '../../src/game/race';
import { MAX_PLAYERS, PASSENGER_SEATS, type PlayerInfo, type RoomSnapshot } from '../../src/net/protocol';
import { carsInRange, LANES, setTrafficAmount } from '../../src/traffic/conveyor';
import { specOf } from '../../src/vehicle/cars';

const drives = (id: number): Sitter => ({ id, role: 'driver', seat: null });
const rides = (id: number, car: number, seat: number): Sitter => ({ id, role: 'passenger', seat: { car, seat } });
const watches = (id: number): Sitter => ({ id, role: 'spectator', seat: null });

/** Everybody has one place, no seat is given twice, every car has a driver and a guide, and nobody drives alone (unless there is only one). */
function sound(people: readonly Sitter[], out: ReturnType<typeof teamsFor>, everybody: boolean): void {
  const cars = new Map<number, number[]>();
  for (const [id, p] of out) { const car = p?.car ?? id; cars.set(car, [...(cars.get(car) ?? []), p?.seat ?? 0]); }
  for (const [car, seats] of cars) {
    expect(out.get(car)).toBeNull(); expect(new Set(seats).size).toBe(seats.length); expect(Math.max(...seats)).toBeLessThanOrEqual(PASSENGER_SEATS);
    if (out.size > 1) expect(seats.sort().slice(0, 2)).toEqual([0, 1]);
  }
  expect([...out.keys()].sort()).toEqual(people.filter((p) => everybody || p.role !== 'spectator').map((p) => p.id).sort());
}

describe('teams', () => {
  it('are sound whoever is there and however they stood', () => {
    let seed = 7; const dice = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    for (let round = 0; round < 3000; round++) {
      const people: Sitter[] = [], taken = new Set<string>();
      for (let id = 0; id < MAX_PLAYERS; id++) {
        const what = dice(5); if (what === 0) continue; // (nobody in that slot)
        const car = dice(MAX_PLAYERS), seat = 1 + dice(PASSENGER_SEATS), key = `${car} ${seat}`;
        if (what < 3) people.push(drives(id)); else if (what === 3 && car !== id && !taken.has(key)) { taken.add(key); people.push(rides(id, car, seat)); } else people.push(watches(id));
      }
      for (const everybody of [false, true]) if (people.some((p) => everybody || p.role !== 'spectator')) sound(people, teamsFor(people, everybody), everybody);
    }
  });
  it('that exist stay together, those alone go in pairs, and one left over sits in the back of the smallest', () => {
    const out = teamsFor([drives(0), rides(3, 0, 1), drives(1), drives(4), drives(6)], false);
    expect(out.get(0)).toBeNull(); expect(out.get(3)).toEqual({ car: 0, seat: 1 }); expect(out.get(1)).toBeNull(); expect(out.get(4)).toEqual({ car: 1, seat: 1 }); expect(out.get(6)).toEqual({ car: 0, seat: 2 });
    expect(teamsFor([drives(2)], true)).toEqual(new Map([[2, null]]));
    expect(teamsFor([drives(2), watches(5)], false)).toEqual(new Map([[2, null]])); expect(teamsFor([drives(2), watches(5)], true).get(5)).toEqual({ car: 2, seat: 1 });
  });
  it('give the wheel to whoever has driven blind least often', () => {
    const four = [0, 1, 2, 3].map((id) => ({ ...drives(id), turns: id === 0 || id === 2 ? 1 : 0 })), out = teamsFor(four, false); expect([1, 3].map((id) => out.get(id))).toEqual([null, null]); expect(out.get(0)).toEqual({ car: 1, seat: 1 }); expect(out.get(2)).toEqual({ car: 3, seat: 1 });
    const three = [0, 1, 2].map((id) => ({ ...drives(id), turns: id === 0 ? 1 : 0 })), then = teamsFor(three, false); expect(then.get(1)).toBeNull(); expect(then.get(2)).toEqual({ car: 1, seat: 1 }); expect(then.get(0)).toEqual({ car: 1, seat: 2 });
  });
  it('without a guide in front get one: somebody from the back moves up', () => {
    expect(teamsFor([drives(0), rides(1, 0, 3)], false).get(1)).toEqual({ car: 0, seat: 1 });
    expect(allGuided([drives(0), rides(1, 0, 3)])).toBe(false); expect(allGuided([drives(0), rides(1, 0, 1)])).toBe(true); expect(allGuided([drives(0), rides(1, 0, 1), drives(2)])).toBe(false); expect(allGuided([watches(1)])).toBe(false);
  });
  it('move on by one seat after a round, so that everybody drives once', () => {
    let crew = [4, 1, 6]; const drove = new Set<number>();
    for (let i = 0; i < 3; i++) { drove.add(crew[0]); const to = moveOn(crew); crew = [...to.entries()].sort((a, b) => (a[1]?.seat ?? 0) - (b[1]?.seat ?? 0)).map(([id]) => id); expect(to.get(crew[0])).toBeNull(); expect(to.get(crew[1])).toEqual({ car: crew[0], seat: 1 }); }
    expect(drove.size).toBe(3); expect(moveOn([])).toEqual(new Map()); expect(moveOn([3])).toEqual(new Map([[3, null]]));
  });
});

const player = (id: number, over: Partial<PlayerInfo>): PlayerInfo => ({ id, nickname: `p${id}`, connected: true, ready: false, restart: false, status: 'driving', leader: id === 0, away: false, role: 'driver', seat: null, hazards: false, car: 'brz', ...over });
const guide = (over: Partial<PlayerInfo> = {}) => player(1, { role: 'passenger', status: 'riding', seat: { car: 0, seat: 1 }, ...over });
const room = (players: PlayerInfo[], blind: BlindCar[] | undefined, phase: 'running' | 'lobby' = 'running'): RoomSnapshot => ({ code: 'ABC234', phase, players, run: null, build: 'b', sky: { weather: 'clear', time: 'day' }, race: choiceOf('copilot'), ...(blind ? { play: { blind } } : {}) } as RoomSnapshot);
const team: BlindCar = { slot: 0, hits: 0, crew: [0, 1] };

describe('the cloth', () => {
  it('is over the eyes only while a guide sits in front, on the way to the gate', () => {
    expect(isBlind(room([player(0, {}), guide()], [team]), 0)).toBe(true); expect(guideOf([player(0, {}), guide()], 0)?.id).toBe(1);
    expect(isBlind(room([player(0, {}), guide({ connected: false })], [team]), 0)).toBe(false); // for a moment nobody says where to go
    expect(isBlind(room([player(0, {}), guide({ seat: { car: 0, seat: 2 } })], [team]), 0)).toBe(false);
    expect(isBlind(room([player(0, { finish: 1 }), guide()], [team]), 0)).toBe(false); expect(isBlind(room([player(0, {}), guide()], [{ ...team, alone: true }]), 0)).toBe(false);
    expect(isBlind(room([player(0, { status: 'out' }), guide()], [team]), 0)).toBe(false); expect(isBlind(room([player(0, {}), guide()], undefined), 0)).toBe(false); expect(isBlind(room([player(0, {}), guide()], [team], 'lobby'), 0)).toBe(false); expect(isBlind(null, 0)).toBe(false);
    expect(counts(room([player(0, {}), guide({ connected: false })], [team]), 0)).toBe(true); // (but the team is still on its way)
  });
});

describe('the choice', () => {
  it('has its own lengths, cloth and taps, and nothing of them in other modes', () => {
    expect(LENGTHS.copilot).toEqual([3, 5, 10]); expect(choiceOf('copilot')).toEqual({ km: 5, strict: false, mode: 'copilot' }); expect(choiceOf('copilot', 3, true, { cloth: 'thin', taps: false })).toEqual({ km: 3, strict: false, mode: 'copilot', cloth: 'thin', taps: false });
    for (const c of [choiceOf('copilot'), choiceOf('copilot', 10, false, { cloth: 'thick' }), choiceOf('copilot', 3, false, { taps: false })]) { expect(pickRace(JSON.parse(JSON.stringify(c)))).toEqual(c); expect(modeOf(c)).toBe('copilot'); }
    for (const bad of [{ km: 5, strict: false, mode: 'copilot', cloth: 'none' }, { km: 5, strict: false, mode: 'copilot', taps: true }, { km: 20, strict: false, mode: 'copilot' }, { km: 5, strict: false, cloth: 'thin' }, { km: 10, strict: false, mode: 'chase', taps: false }]) expect(pickRace(bad), JSON.stringify(bad)).toBeNull();
    expect(sameRace(choiceOf('copilot'), choiceOf('copilot', 5, false, { cloth: 'thin' }))).toBe(false); expect(sameRace(choiceOf('copilot'), choiceOf('copilot', 5, false, { taps: false }))).toBe(false);
  });
  it('drives through light traffic, the same all the way, at no more than 200 km/h', () => {
    expect(trafficOf(choiceOf('copilot'))).toBe('light'); expect(specOf('swift', 'blind').topSpeed * 3.6).toBeCloseTo(200); expect(specOf('porsche', 'blind')).toBe(specOf('fortuner', 'blind'));
    const count = (amount: 'normal' | 'light', from: number): number => { setTrafficAmount(amount); let n = 0; for (const seed of [3, 9, 27, 81]) n += carsInRange(seed, 120, from, from + 1500, [], LANES.map((_, i) => i).filter((i) => LANES[i].side === -1)); return n; };
    try { const near = count('light', 4000), far = count('light', 14000); expect(near).toBeGreaterThan(20); expect(near).toBeLessThan(count('normal', 4000)); expect(far).toBeLessThan(count('normal', 14000) * 0.55); expect(Math.abs(far - near)).toBeLessThan(0.35 * near); } finally { setTrafficAmount('normal'); }
  });
});

describe('the results', () => {
  it('go by the time with the peek in it; a team without its guide has no place and wins nothing', () => {
    expect(teamMs(150_000, null)).toBe(150_000); expect(teamMs(150_000, { ...team, peek: 9 })).toBe(150_000 + PEEK_COST_MS);
    const r = (id: number, over: object) => ({ id, distance: 5000, timeMs: 1, outcome: 'finished', ...over });
    const list = [r(0, { outcome: 'alone', distance: 4900 }), r(2, { raceMs: 160_000 }), r(4, { raceMs: 152_000 }), r(6, { outcome: 'crashed', distance: 900 })].sort((a, b) => compareResults('copilot', a, b));
    expect(list.map((x) => x.id)).toEqual([4, 2, 6, 0]); expect(winnersOf('copilot', list)).toEqual([4]);
    expect(winnersOf('copilot', [r(0, { outcome: 'alone' }), r(1, { outcome: 'alone' })])).toEqual([]); expect(winnersOf('copilot', [r(4, { raceMs: 1 })])).toEqual([]);
  });
  it('and the list of teams is taken from the room only if it is one', () => {
    const good: BlindCar[] = [{ slot: 0, hits: 2, peek: 1200, crew: [0, 1, 5] }, { slot: 3, hits: 0, alone: true, crew: [3] }]; expect(pickBlind(JSON.parse(JSON.stringify(good)))).toEqual(good); expect(blindCar(good, 3)).toBe(good[1]); expect(blindCar(good, 1)).toBeNull();
    for (const bad of [null, {}, [{ slot: 8, hits: 0, crew: [] }], [{ slot: 0, hits: 100, crew: [] }], [{ slot: 0, hits: 0 }], [{ slot: 0, hits: 0, crew: [0, 1, 2, 3, 4] }], [{ slot: 0, hits: 0, crew: ['a'] }], [{ slot: 0, hits: 0, crew: [], alone: false }], [{ slot: 0, hits: 0, crew: [], peek: '1' }]]) expect(pickBlind(bad), JSON.stringify(bad)).toBeNull();
  });
});
