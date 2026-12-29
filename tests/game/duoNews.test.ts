// Two Drivers in words: who has which part, the news of a whole run from every seat, the keys that do nothing, and the lines after a crash.
import { describe, expect, it } from 'vitest';
import type { TeamCar } from '../../src/game/copilot';
import { crashWords, DUO_KEYS, DuoNews, fillDuo, newDuoShown, partIn, roleWords, type DuoFacts } from '../../src/game/duoNews';
import type { PlayerInfo, PlayerStatus } from '../../src/net/protocol';

const player = (id: number, nickname: string, status: PlayerStatus = 'driving'): PlayerInfo => ({ id, nickname, connected: true, ready: false, restart: false, status, leader: id === 0, away: false, role: 'driver', seat: null, hazards: false, car: 'brz' });
const rider = (id: number, nickname: string, car: number, seat: number): PlayerInfo => ({ ...player(id, nickname, 'riding'), role: 'passenger', seat: { car, seat } });
const ALL = DUO_KEYS.pedals | DUO_KEYS.wheel | DUO_KEYS.gears;

/** Ann (0) steers, Ben (1) has the pedals, Cem (2) sits in the back; Dan (3) and Eve (4) are another team. */
function run(you: number, t = -2500, more: Partial<DuoFacts> = {}) {
  const said: string[] = [], news = new DuoNews({ tell: (big, small) => { said.push(`${big} | ${small}`); }, sound: () => {} });
  const players = [player(0, 'Ann'), rider(1, 'Ben', 0, 1), rider(2, 'Cem', 0, 2), player(3, 'Dan'), rider(4, 'Eve', 3, 1)];
  const teams: TeamCar[] = [{ slot: 0, hits: 0, crew: [0, 1, 2] }, { slot: 3, hits: 0, crew: [3, 4] }];
  const f: DuoFacts = { runId: 1, endless: false, now: 1000, t, startMs: t, you, car: you < 3 ? 0 : 3, players, teams, keys: 0, ...more };
  /** So many ms go by, with these keys down; what was said in them. */
  const go = (ms = 3000, keys = 0): string[] => {
    f.keys = keys;
    for (let k = 0; k < ms; k += 50) { f.now += 50; f.t += 50; f.startMs += 50; news.frame(f); }
    f.keys = 0;
    return said.splice(0);
  };
  return { news, f, players, teams, go };
}

describe('who has which part', () => {
  it('one steers, one has the pedals, one sits in the back; and alone one has both', () => {
    const { players, teams } = run(0), part = (you: number, team = teams[0]) => partIn(team, players, you);
    expect([0, 1, 2, 3, 4].map((i) => part(i))).toEqual(['steer', 'pedals', 'back', null, null]);
    expect([part(3, teams[1]), part(4, teams[1])]).toEqual(['steer', 'pedals']);
    teams[0].alone = true;
    expect([0, 1].map((i) => part(i))).toEqual(['both', 'back']);
    players[0].status = 'out';
    expect(part(0)).toBeNull();
  });

  it('reads it in big words before the start', () => {
    expect(roleWords('steer', 'Ann', 'Ben')).toEqual(['You steer', 'Ben has gas and brake. Say early what you need']);
    expect(roleWords('pedals', 'Ann', 'Ben')).toEqual(['You have gas and brake', 'Ann steers. The handbrake is yours, too']);
    expect(roleWords('back', 'Ann', 'Ben')).toEqual(['You sit in the back', 'If Ben drops out, you move up to the pedals']);
    expect(roleWords('back', 'Ann', 'Ann', true)).toEqual(['You ride along', 'Ann has the pedals now, too. This run does not count']);
  });

  it('the sign knows the names, the hearts and whether somebody is at the pedals', () => {
    const { f, players, teams } = run(2), s = newDuoShown();
    fillDuo(f, s);
    expect(s).toMatchObject({ part: 'back', hits: 0, alone: false, here: true, steers: 'Ann', pedals: 'Ben', startMs: -2500 });
    players[1].connected = false; teams[0].hits = 2; fillDuo(f, s);
    expect(s).toMatchObject({ hits: 2, here: false, pedals: 'Ben' });
    teams[0].alone = true; fillDuo(f, s);
    expect(s).toMatchObject({ alone: true, here: true, pedals: 'Ann' });
    f.car = -1; fillDuo(f, s); expect(s.part).toBeNull();
    f.car = 3; fillDuo(f, s); expect(s.part).toBeNull(); // (only watched)
    fillDuo(null, s); expect(s.part).toBeNull();
  });
});

describe('the news of a run', () => {
  const ride = 'You ride along. Tell them what you see', back = 'Back on the road in a moment', gears = 'The gears change by themselves | One thing less to argue about';
  const STORY: Record<string, { you: number; keys: string[]; heart: string; swap: string; again: string[]; seat: string[]; end: string }> = {
    'at the wheel': { you: 0, keys: ['Ben has gas and brake | You steer. Tell them when to brake', gears], heart: `A heart is gone | 2 are left. ${back}`, swap: 'Cem has the pedals now | Ben is gone', again: ['Ben is back | Without pedals: Cem keeps them'], seat: [], end: 'Out of hearts | That was the last one' },
    'at the pedals': { you: 1, keys: ['Ann has the wheel | You have gas and brake. Tell them where to go', gears], heart: `A heart is gone | 2 are left. ${back}`, swap: 'Back, but without pedals | Cem has them now', again: [], seat: [`Cem has gas and brake | ${ride}`, `Ann has the wheel | ${ride}`], end: 'Out of hearts | That was the last one' },
    'in the back': { you: 2, keys: [`Ben has gas and brake | ${ride}`, `Ann has the wheel | ${ride}`], heart: `A heart is gone | 2 are left. ${back}`, swap: 'You have the pedals now | Gas and brake are yours. Ann steers', again: ['Ben is back | Without pedals: you keep them'], seat: ['Ann has the wheel | You have gas and brake. Tell them where to go'], end: 'Out of hearts | That was the last one' },
    'in another car': { you: 4, keys: ['Dan has the wheel | You have gas and brake. Tell them where to go', gears], heart: 'Ann lost a heart | 2 left', swap: "Cem has the pedals now | In Ann's car", again: [], seat: [], end: 'Ann is out | No hearts left' },
  };
  it.each(Object.entries(STORY))('%s: each thing once', (_, want) => {
    const r = run(want.you), all: string[] = [], hear = (...expected: string[]) => (got: string[]): void => { expect(got).toEqual(expected); all.push(...got); };
    hear()(r.go(4000));
    hear(...want.keys)(r.go(6000, ALL));
    hear()(r.go(6000, ALL));
    r.teams[0].hits = 1; hear(want.heart)(r.go());
    r.players[1].connected = false; hear()(r.go());
    r.players[1].seat = { car: 0, seat: 2 }; r.players[2].seat = { car: 0, seat: 1 }; hear(want.swap)(r.go());
    r.players[1].connected = true; hear(...want.again)(r.go());
    r.players[1].connected = false; hear()(r.go()); r.players[1].connected = true; hear()(r.go());
    hear(...want.seat)(r.go(6000, DUO_KEYS.pedals | DUO_KEYS.wheel));
    // The last heart: the car is out, and whoever rode in it watches.
    r.teams[0].hits = 3; r.players[0].status = 'out';
    for (const p of [r.players[1], r.players[2]]) { p.status = 'spectating'; p.seat = null; }
    if (want.you < 3) r.f.car = -1;
    hear(want.end)(r.go()); hear()(r.go(5000));
    expect(new Set(all).size).toBe(all.length);
  });

  it('nobody is left for the pedals: whoever steers has them, too, and one who comes back only rides', () => {
    const cases: [you: number, gone: string, again: string[], keys: string[]][] = [
      [0, 'You have the pedals now, too | Ben is gone. Drive on, but this run does not count', ['Ben is back | Without pedals: you keep them'], []],
      [1, 'Back, but without pedals | Ann has them now, too. This run does not count', [], [`Ann has gas and brake | ${ride}`]],
      [4, 'Ann drives alone now | Their run does not count', [], []],
    ];
    for (const [you, gone, again, keys] of cases) {
      const r = run(you); r.players.splice(2, 1); r.go(4000);
      r.players[1].connected = false; r.go(); r.teams[0].alone = true;
      expect(r.go()).toEqual([gone]);
      r.players[1].connected = true; expect(r.go()).toEqual(again);
      expect(r.go(3000, DUO_KEYS.pedals)).toEqual(keys);
      expect(r.go(5000)).toEqual([]);
    }
  });

  it('one who has left the room is still called by name', () => {
    const r = run(0); r.go(4000); r.players.splice(1, 1); r.players[1].seat = { car: 0, seat: 1 };
    expect(r.go()).toEqual(['Cem has the pedals now | Ben is gone']);
  });

  it('a page opened in the middle hears nothing old, only that its pedals are gone', () => {
    const late = (you: number, change: (r: ReturnType<typeof run>) => void = () => {}): string[] => { const r = run(you, 60_000); r.teams[0].hits = 2; change(r); return r.go(6000); };
    const moved = (r: ReturnType<typeof run>): void => { r.players[1].seat = { car: 0, seat: 2 }; r.players[2].seat = { car: 0, seat: 1 }; };
    expect([0, 1, 2, 4].map((i) => late(i))).toEqual([[], [], [], []]);
    expect([0, 1, 2, 4].map((i) => late(i, moved))).toEqual([[], ['Back, but without pedals | Cem has them now'], [], []]);
    expect(late(1, (r) => { r.teams[0].alone = true; })).toEqual(['Back, but without pedals | Ann has them now, too. This run does not count']);
  });

  it('while nobody knows how late the page is, and without a run, nothing is said; the next run begins anew', () => {
    const r = run(0, Number.NaN); r.teams[0].hits = 1; expect(r.go()).toEqual([]);
    r.f.t = 5000; r.go(); r.teams[0].hits = 2; expect(r.go()).toHaveLength(1);
    r.f.runId = 2; r.f.t = -3000; r.teams[0].hits = 0; expect(r.go(4000)).toEqual([]);
    expect(r.go(3000, DUO_KEYS.pedals)).toHaveLength(1);
    r.news.frame(null); r.news.frame(null); r.f.t = -3000; expect(r.go(4000)).toEqual([]);
  });

  it('our own news first, one after the other, and a key never over them', () => {
    const r = run(0); r.go(4000); r.teams.reverse(); for (const t of r.teams) t.hits = 1;
    expect(r.go(1000, DUO_KEYS.pedals)).toEqual([`A heart is gone | 2 are left. ${back}`]);
    expect(r.go(1500)).toEqual(['Dan lost a heart | 2 left']);
    r.go(); expect(r.go(500, DUO_KEYS.pedals)).toEqual(['Ben has gas and brake | You steer. Tell them when to brake']);
  });

  it('no word about keys before the start, after the gate, or for whoever has everything', () => {
    const r = run(0); expect(r.go(2000, ALL)).toEqual([]);
    r.players[0].finish = 100_000; r.go(3000); expect(r.go(3000, ALL)).toEqual([]);
    const b = run(0, 60_000); b.teams[0].alone = true; expect(b.go(6000, ALL)).toEqual([]);
  });

  it('with endless respawns the hits are counted', () => {
    const r = run(1, -2500, { endless: true }); r.go(4000); r.teams[0].hits = 4; r.teams[1].hits = 1;
    expect(r.go(5000)).toEqual([`Hit number 4 | 5 seconds lost. ${back}`, 'Dan had a hit | Number 1']);
  });
});

describe('after a crash', () => {
  const STEPS = [0, 4, 5, 40, 94, 95, 100], WHEELS = [-100, -95, -50, -34, -5, -4, 0, 4, 5, 34, 50, 95, 100];
  it('two lines are right for every combination, short, and blame nobody', () => {
    const titles = new Set<string>();
    for (const gas of STEPS) for (const brake of STEPS) for (const wheel of WHEELS) for (const runMs of [0, 1]) {
      const { title, lines: [feet, hands] } = crashWords({ gas, brake, wheel }, 'Ann', 'Ben', true, runMs), at = JSON.stringify({ gas, brake, wheel });
      titles.add(title);
      expect(feet.startsWith('Ben: ') && hands.startsWith('Ann: wheel '), at).toBe(true);
      expect(feet.includes(`gas ${gas} %`), at).toBe(gas >= 5);
      expect(feet.includes(`brake ${brake} %`), at).toBe(brake >= 5);
      expect(feet === 'Ben: no pedal at all', at).toBe(gas < 5 && brake < 5);
      expect([hands.includes('left'), hands.includes('right'), hands.includes('straight')], at).toEqual([wheel >= 5, wheel <= -5, Math.abs(wheel) < 5]);
      expect(hands.includes('hard'), at).toBe(Math.abs(wheel) >= 95);
      expect(Math.max(feet.length, hands.length, title.length), at).toBeLessThan(40);
      expect(`${title} ${feet} ${hands}`, at).not.toMatch(/fault|wrong|should|blame|NaN|undefined/);
      expect(title, at).not.toMatch(/Ann|Ben/);
    }
    expect(titles.size).toBe(24); // (two for each)
  });

  it('reads like this', () => {
    const say = (gas: number, brake: number, wheel: number): string => { const w = crashWords({ gas, brake, wheel }, 'Ann', 'Ben'); return [w.title, ...w.lines].join(' / '); };
    expect(say(100, 0, 0)).toBe('One team, one idea / Ben: gas 100 % / Ann: wheel straight');
    expect(say(0, 100, 60)).toBe('You both saw it coming / Ben: brake 100 % / Ann: wheel left');
    expect(say(80, 60, -100)).toBe('Everything the car has, at once / Ben: gas 80 % and brake 60 % / Ann: wheel hard right');
    expect(say(0, 0, 0)).toBe('Nobody touched a thing / Ben: no pedal at all / Ann: wheel straight');
  });

  it('only for our own car, once, also when the run has ended with it', () => {
    const r = run(2), did = { gas: 100, brake: 0, wheel: 20 }; r.go(4000);
    expect([r.news.crash(3, 5000, did), r.news.crash(-1, 5000, did), r.news.crash(0, 5000, undefined)]).toEqual([null, null, null]);
    expect(r.news.crash(0, 5000, did)!.lines).toEqual(['Ben: gas 100 %', 'Ann: wheel a little left']);
    expect(r.news.crash(0, 5000, did)).toBeNull();
    r.news.frame(null);
    expect(r.news.car).toBe(0);
    expect(r.news.crash(0, 9000, did)).not.toBeNull();
  });

  it('a page that comes later does not hear of a crash of long ago', () => {
    const r = run(1, 60_000), did = { gas: 100, brake: 0, wheel: 0 }; expect(r.news.car).toBe(-1); r.go(1000);
    expect([r.news.crash(0, 40_000, did, 61_000), r.news.crash(0, 40_000, did, 61_016)]).toEqual([null, null]);
    expect(r.news.crash(0, 62_000, did, 62_010)!.title).toBe('One team, one idea');
  });

  it('whoever had both did both, and nobody is told that they braked while they were not on the line', () => {
    const r = run(0), did = { gas: 0, brake: 25, wheel: 0 }; r.go(4000); r.players[1].connected = false; r.go();
    expect(r.news.crash(0, 5000, did)).toEqual({ title: 'Just before it', lines: ['Ben: not on the line just then', 'Ann: wheel straight'] });
    r.teams[0].alone = true; r.go();
    expect(r.news.crash(0, 9000, did)).toEqual({ title: 'Just before it', lines: ['Ann: brake 25 %', 'Ann: wheel straight'] });
  });
});
