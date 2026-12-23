// What a mode shows and says while it is played (game/modeView.ts), with a room and a stage made up for it.
import { describe, expect, it } from 'vitest';
import { ModeView, type ModeStage } from '../../src/game/modeView';
import type { MultiplayerSession } from '../../src/game/multiplayer';
import { choiceOf, CRUISE } from '../../src/game/race';
import { RaceRun } from '../../src/game/raceRun';
import type { Play, PlayerInfo, PlayerStatus } from '../../src/net/protocol';
import type { RaceShown } from '../../src/ui/runHud';

const player = (id: number, nickname: string, status: PlayerStatus = 'driving'): PlayerInfo => ({
  id, nickname, connected: true, ready: false, restart: false, status, leader: id === 0, away: false, role: 'driver', seat: null, hazards: false, car: 'sedan',
});

function stage() {
  const said: string[] = [], sounds: string[] = [], gone: number[] = [];
  let alarm = '', shown: RaceShown | null = null;
  const s: ModeStage = {
    race: (r) => { shown = { ...r, order: r.order.map((p) => ({ ...p })) }; }, alarm: (a, hurry, big, small) => { alarm = a === '' ? '' : `${a}${hurry ? '!' : ''} ${big} | ${small}`; },
    tell: (big, small) => { said.push(`${big} | ${small}`); }, sound: (n) => { sounds.push(n); }, vanish: (slot) => { gone.push(slot); }, far: (m) => `${Math.round(m)} m`,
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
const own = (z: number) => ({ viewing: false, crashed: false, ownZ: z, watched: -1 });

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
