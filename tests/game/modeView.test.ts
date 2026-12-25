// What a mode shows and says while it is played (game/modeView.ts), with a room and a stage made up for it.
import { describe, expect, it } from 'vitest';
import { ModeView, type ModeStage } from '../../src/game/modeView';
import type { MultiplayerSession } from '../../src/game/multiplayer';
import { choiceOf, CRUISE } from '../../src/game/race';
import { RaceRun } from '../../src/game/raceRun';
import type { Play, PlayerInfo, PlayerStatus } from '../../src/net/protocol';
import type { RaceShown } from '../../src/ui/runHud';

const player = (id: number, nickname: string, status: PlayerStatus = 'driving'): PlayerInfo => ({
  id, nickname, connected: true, ready: false, restart: false, status, leader: id === 0, away: false, role: 'driver', seat: null, hazards: false, car: 'fortuner',
});

function stage() {
  const said: string[] = [], sounds: string[] = [], gone: number[] = [];
  let alarm = '', shown: RaceShown | null = null;
  const s: ModeStage = {
    race: (r) => { shown = { ...r, order: r.order.map((p) => ({ ...p })) }; }, alarm: (a, hurry, big, small) => { alarm = a === '' ? '' : `${a}${hurry ? '!' : ''} ${big} | ${small}`; },
    slipped: () => 'Boost', tell: (big, small) => { said.push(`${big} | ${small}`); }, sound: (n) => { sounds.push(n); }, vanish: (slot) => { gone.push(slot); }, far: (m) => `${Math.round(m)} m`,
  };
  return { s, said, sounds, gone, get alarm() { return alarm; }, get shown() { return shown!; } };
}

function room(you: number, places: number[], cut: Play['cut'], cutIn = 40_000, race = choiceOf('last')) {
  const players = ['Ann', 'Ben', 'Cem'].slice(0, places.length).map((n, i) => player(i, n));
  const session = {
    you, runMs: () => 30_000, playbackMs: 29_800, cutInMs: () => cutIn, play: cut ? { cut } : null,
    state: { room: { phase: 'running', players, run: { runId: 1, race } } },
    remotes: places.map((z) => ({ visible: true, pose: { pz: z } })),
  };
  return { players, session: session as unknown as MultiplayerSession, set: (o: object) => Object.assign(session, o) };
}
const view = (s: ReturnType<typeof stage>) => new ModeView(s.s, new RaceRun(), { order: [], count: 0, me: -1, length: 0, timeMs: 0, endsInMs: Number.NaN, left: '', right: '', note: '', place: '', of: '', tags: null });
const own = (z: number) => ({ viewing: false, crashed: false, ownZ: z, watched: -1, key: 'R' });

describe('Last one out on the screen', () => {
  it('the place on the road, the clock, and how much room there is', () => {
    const s = stage(), r = room(0, [0, 900, 800], { at: 1, n: 0, out: -1, won: -1 }), v = view(s);
    expect(v.frame(r.session, own(1000), 1000)).toBe(true);
    expect([s.shown.count, s.shown.me, s.shown.left, s.shown.right]).toEqual([3, 0, 'Cut in 40 s', '200 m safe']);
    expect(s.alarm).toBe('');
  });

  it('warns whoever is last: whom to pass and how long there is, louder at the end', () => {
    const s = stage(), r = room(0, [0, 900, 800], { at: 1, n: 0, out: -1, won: -1 }), v = view(s);
    v.frame(r.session, own(776), 1000);
    expect(s.alarm).toBe('last You are last | Pass Cem: 24 m. You go out in 40 s');
    expect(s.sounds).toEqual([]);
    r.set({ cutInMs: () => 8_400 });
    v.frame(r.session, own(776), 1200);
    expect(s.alarm).toBe('last! You are last | Pass Cem: 24 m. You go out in 9 s');
    expect(s.sounds).toEqual(['count']);
    v.frame(r.session, own(776), 1400);
    expect(s.sounds).toEqual(['count']); // once a second
    v.frame(r.session, own(1776), 1600);
    expect(s.alarm).toBe('');
  });

  it('nobody is warned at the start, while the places mean nothing', () => {
    const s = stage(), r = room(0, [0, 900], { at: 1, n: 0, out: -1, won: -1 });
    r.set({ runMs: () => 5000 });
    view(s).frame(r.session, own(10), 1000);
    expect(s.alarm).toBe('');
  });

  it('says who went out, that two are left, and who won, once each', () => {
    const s = stage(), r = room(0, [0, 900, 800], { at: 1, n: 0, out: -1, won: -1 }), v = view(s);
    v.frame(r.session, own(1000), 1000);
    r.players[2].status = 'out';
    r.set({ play: { cut: { at: 2, n: 1, out: 2, won: -1 } } });
    for (const t of [1100, 1200, 1300]) v.frame(r.session, own(1000), t);
    expect(s.said).toEqual(['Cem is out | Final two: the next cut decides']);
    expect(s.gone).toEqual([2]);
    r.players[1].status = 'out';
    r.set({ play: { cut: { at: null, n: 2, out: 1, won: 0 } }, cutInMs: () => Number.NaN });
    for (const t of [1400, 1500]) v.frame(r.session, own(1000), t);
    expect(s.said.slice(1)).toEqual(['Ben is out | One car is left', 'You win! | You are the last one left']);
  });

  it('nor of the run of another room that has the same number', () => {
    const s = stage(), v = view(s);
    v.frame(room(0, [0, 900], { at: null, n: 3, out: 1, won: 0 }).session, own(1000), 1000);
    v.frame(null, own(0), 1100);
    v.frame(room(0, [0, 900, 800], { at: 1, n: 0, out: -1, won: -1 }).session, own(1000), 1200);
    expect(s.said).toEqual([]);
  });

  it('tells nothing old to whoever comes in the middle, and has nothing to say in other modes', () => {
    const s = stage(), r = room(0, [0, 900], { at: 1, n: 3, out: 5, won: -1 }), v = view(s);
    v.frame(r.session, own(1000), 1000);
    expect(s.said).toEqual([]);
    expect(v.frame(room(0, [0, 900], undefined, Number.NaN, { ...CRUISE }).session, own(1000), 2000)).toBe(false);
    expect(v.frame(null, own(0), 2100)).toBe(false);
    expect(s.alarm).toBe('');
  });
});

/** A chase: Ann (0) and Ben (1) run, Cem (2) is the police; `clock`: how long somebody has been behind each, ms. */
function chaseRoom(you: number, places: number[], t: number, more: { joined?: { slot: number; ms: number; by: number }[]; clock?: number[]; waits?: number; stands?: boolean; lost?: number; catching?: number; held?: number; helped?: number } = {}) {
  const chase = { first: 0b100, runners: 2, joined: more.joined ?? [] };
  const r = room(you, places, undefined, Number.NaN, choiceOf('chase', 5));
  const at = { t };
  r.set({
    chase, timelineMs: () => at.t, runMs: () => at.t, heldMs: () => more.held ?? 0, raceEndsInMs: () => 100_000, farBehind: false,
    sight: { waits: () => more.waits ?? 0, stands: () => more.stands ?? false, clock: (i: number) => more.clock?.[i] ?? 0, secondsLeft: (i: number) => Math.max(1, Math.ceil((8000 - (more.clock?.[i] ?? 0)) / 1000)), catching: () => more.catching ?? -1, share: (i: number) => (more.clock?.[i] ?? 0) / 8000, helped: () => more.helped ?? -1, behind: () => 0 },
  });
  Object.defineProperty(r.session, 'lostRunner', { get: () => more.lost ?? -1 });
  return { ...r, chase, at, more };
}

describe('the police chase on the screen', () => {
  it('a runner sees how far the gate and the police are, and the clock when they are right behind', () => {
    const s = stage(), r = chaseRoom(0, [0, 2100, 1900], 30_000), v = view(s);
    v.frame(r.session, own(2000), 1000);
    expect([s.shown.place, s.shown.left, s.shown.right, s.alarm]).toEqual(['Runner', '3020 m to the gate', 'police 100 m behind', '']);
    r.more.clock = [2600];
    v.frame(r.session, own(2000), 1200);
    expect(s.alarm).toBe('police POLICE BEHIND YOU | You join them in 6');
    r.more.clock = [5300];
    v.frame(r.session, own(2000), 1400);
    expect(s.alarm).toBe('police! SHAKE THEM OFF! | You join them in 3');
    r.more.clock = [0];
    v.frame(r.session, own(2000), 1600);
    expect([s.alarm, s.said.splice(0)]).toEqual(['', ['You lost them! | Boost']]); // (more than half of the time was over)
    r.more.clock = [2600]; v.frame(r.session, own(2000), 1800); r.more.clock = [0]; v.frame(r.session, own(2000), 2000);
    expect(s.said).toEqual(['You lost them! | Keep going']);
  });

  it('a runner who crashed with the police behind them reads that the clock waits, and gets no boost for it; the police read it too', () => {
    const s = stage(), r = chaseRoom(0, [0, 2100, 1900], 30_000, { clock: [5300] }), v = view(s);
    v.frame(r.session, own(2000), 1000);
    r.more.waits = 11_200;
    v.frame(r.session, own(2000), 1200);
    expect(s.alarm).toBe('police The clock waits at 3 | Keep the police off for 12 s');
    r.more.stands = true;
    v.frame(r.session, own(2000), 1300);
    expect(s.alarm).toBe('police The clock waits at 3 | Until you have passed the police');
    r.more.waits = 0; r.more.clock = [0];
    v.frame(r.session, own(2000), 1400);
    expect([s.alarm, s.said]).toEqual(['', []]);
    const cop = stage(), q = chaseRoom(2, [2100, 2300, 0], 30_000, { clock: [5300], waits: 11_200, catching: 0 });
    view(cop).frame(q.session, own(1500), 1000);
    expect(cop.alarm).toBe("chase Ann's clock waits at 3 | It goes on if you are behind them within 12 s");
    q.more.stands = true;
    view(cop).frame(q.session, own(2200), 1200);
    expect(cop.alarm).toBe("chase Ann's clock waits at 3 | It goes on when they have passed you");
  });

  it('police who were right behind a runner as they crashed read which key brings them back behind them, and then when', () => {
    const s = stage(), r = chaseRoom(2, [2100, 2300, 0], 30_000, { clock: [5300], catching: 0, lost: 0 }), v = view(s);
    v.frame(r.session, own(2200), 1000);
    expect(s.alarm).toBe("chase Ann's clock waits at 3 | R: back behind them");
    v.frame(r.session, { ...own(2200), key: 'Back' }, 1200);
    expect(s.alarm).toBe("chase Ann's clock waits at 3 | Back: back behind them");
    r.more.lost = -1; r.players[2].back = { life: 1, ms: 32_500, z: 2200, far: true, with: 0 };
    v.frame(r.session, own(2200), 1400);
    expect(s.alarm).toBe('chase Back behind Ann in 3 | The clock goes on where it was');
    r.at.t = 33_000;
    v.frame(r.session, own(2050), 1600);
    expect(s.alarm).toBe('chase! Stay behind Ann: 3 | Then they are police too');
  });

  it('police who have overtaken everybody read who is next behind them', () => {
    const s = stage(), r = chaseRoom(2, [2100, 2300, 0], 30_000), v = view(s);
    v.frame(r.session, own(2200), 1000);
    expect([s.shown.right, s.shown.note]).toEqual(['next 100 m ahead', '']);
    v.frame(r.session, own(2420), 1200);
    expect([s.shown.right, s.shown.note]).toEqual([' ', 'Ben 120 m behind you: let them pass']);
  });

  it('police hear where a colleague is right behind somebody, but not all the time, and not while they are behind somebody themselves', () => {
    const s = stage(), r = chaseRoom(2, [2100, 2300, 0], 30_000), v = view(s);
    let now = 1000; const look = (ms: number) => { r.at.t += ms; now += 200; v.frame(r.session, own(1500), now); return s.said.splice(0); };
    look(0); r.more.helped = 1; expect(look(100)).toEqual(['Ann is on Ben | 800 m ahead of you']); expect(look(3000)).toEqual([]); expect(look(10_000)).toEqual(['Ann is on Ben | 800 m ahead of you']);
    r.more.catching = 0; r.more.clock = [1000]; expect(look(20_000)).toEqual([]);
  });

  it('the police wait first, then see whom to stay behind', () => {
    const s = stage(), r = chaseRoom(2, [2100, 2300, 0], 3000, { held: 7000 }), v = view(s);
    v.frame(r.session, own(20), 1000);
    expect(s.alarm).toBe('police You are the police | They get a head start. You go in 7');
    r.at.t = 30_000; r.more.held = 0; r.more.catching = 0; r.more.clock = [4100];
    v.frame(r.session, own(2080), 1200);
    expect(s.alarm).toBe('chase Stay behind Ann: 4 | Then they are police too');
    expect([s.shown.place, s.shown.left, s.shown.right]).toEqual(['Police', '2 runners left', 'next 20 m ahead']);
  });

  it('says who joined, and who got away, each once; two at the same moment one after the other', () => {
    const s = stage(), r = chaseRoom(2, [2100, 2300, 0], 30_000), v = view(s);
    v.frame(r.session, own(2000), 1000);
    r.players[0].finish = r.players[1].finish = 60_000;
    for (const t of [1200, 1400, 1600]) v.frame(r.session, own(2000), t);
    expect(s.said).toEqual(['Ann got away | Through the gate', 'Ben got away | Through the gate']);
  });

  it('a page opened again in the middle hears nothing of what was', () => {
    const s = stage(), r = chaseRoom(0, [0, 2300, 1900], Number.NaN, { joined: [{ slot: 1, ms: 20_000, by: -1 }] }), v = view(s);
    v.frame(r.session, own(20), 1000); // its clock is not known yet
    r.at.t = 40_000;
    for (const t of [1200, 1400]) v.frame(r.session, own(2000), t);
    expect(s.said).toEqual([]);
    r.chase.joined.push({ slot: 0, ms: 41_000, by: 2 });
    r.at.t = 41_050;
    v.frame(r.session, own(2000), 1600);
    expect(s.said).toEqual(['You are police now | Nobody is left to catch']);
  });
});

describe('co-pilot on the screen', () => {
  /** Ann (0) drives, Ben (1) guides, Cem (2) sits in the back; Dan (3) and Eve (4) are another team. */
  function teams(you: number) {
    const seat = (i: number, name: string, car: number, n: number): PlayerInfo => ({ ...player(i, name, 'riding'), role: 'passenger', seat: { car, seat: n } });
    const players = [player(0, 'Ann'), seat(1, 'Ben', 0, 1), seat(2, 'Cem', 0, 2), player(3, 'Dan'), seat(4, 'Eve', 3, 1)], at = { t: -2000 };
    const blind = [{ slot: 0, hits: 0, crew: [0, 1, 2] }, { slot: 3, hits: 0, crew: [3, 4] }] as { slot: number; hits: number; crew: number[]; alone?: true }[];
    const session = { you, blind, chase: null, timelineMs: () => at.t, myCar: () => (you < 3 ? 0 : 3), driving: you === 0 || you === 3, guiding: you === 1 || you === 4, state: { room: { phase: 'running', players, run: { runId: 1, race: choiceOf('copilot') } } } };
    return { session: session as unknown as MultiplayerSession, players, blind, at };
  }
  it('tells everybody their part, and leaves places and time to the race', () => {
    for (const [you, words] of [[0, 'You drive blind | Ben tells you where to go'], [1, 'You are the guide | Ann sees nothing. Say it early!'], [2, 'Ann drives blind | Ben says where to go']] as const) {
      const s = stage(), r = teams(you), v = view(s); expect(v.frame(r.session, own(0), 1000)).toBe(false); expect(s.said).toEqual([words]); v.frame(r.session, own(0), 2000); expect(s.said.length).toBe(1);
    }
    const s = stage(), r = teams(0), v = view(s); r.at.t = 60_000; v.frame(r.session, own(0), 1000); expect(s.said).toEqual([]); // (a page opened in the middle of it)
  });
  it('says once who lost a heart, who is out, who guides now and who has nobody any more', () => {
    const s = stage(), r = teams(0), v = view(s); r.at.t = 60_000; let now = 1000; const look = () => { now += 200; v.frame(r.session, own(0), now); v.frame(r.session, own(0), now + 100); now += 100; return s.said.splice(0); };
    look(); r.blind[0].hits = 1; expect(look()).toEqual(['A heart is gone | 2 are left. Back on the road in a moment']); r.blind[1].hits = 1; expect(look()).toEqual(['Dan lost a heart | 2 left']);
    r.blind[0].hits = 2; expect(look()).toEqual(['A heart is gone | One is left. Back on the road in a moment']);
    r.players[1].status = 'spectating'; r.players[1].seat = null; r.players[2].seat = { car: 0, seat: 1 }; expect(look()).toEqual(['Cem guides now | Sees the road and says where to go']);
    r.blind[1].alone = true; r.players[4].status = 'spectating'; expect(look()).toEqual(['Dan has no guide any more | Their run does not count']);
    r.blind[0].hits = 3; r.players[0].status = 'out'; expect(look()).toEqual(['Out of hearts | That was the last one']); expect(look()).toEqual([]);
  });
});
