// Pass the Bomb with whole pages and the room's own rules: real cars, links and room, from the draw to the last one left. What each page makes of
// the bomb by itself is in bombPages.test.ts, and the room by itself in tests/server/bomb.test.ts.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FIRST_BOMB_MS, FUSE_LESS_MS, FUSE_MS, holdNow, LEAP_BEHIND_M, NO_BACK_MS, type BombState, type Hold } from '../../src/game/bomb';
import { choiceOf } from '../../src/game/race';
import { COME_BACK_MS, spawnSlot } from '../../src/net/protocol';
import { initPhysics } from '../../src/physics/physics';
import { specOf } from '../../src/vehicle/cars';
import { Road, ROAD } from '../../src/world/road';
import { LAG, MIDDLE, Party, type Page } from './pages';

beforeAll(async () => { await initPhysics(); });
let p: Party;
afterEach(() => { p.dispose(); });

/** Straight for a while: here the cars are put. */
const Z0 = ((): number => {
  const road = new Road(42);
  for (let z = 2600; ; z += 5) {
    let most = 0;
    for (let d = 0; d <= 80; d += 10) most = Math.max(most, Math.abs(road.lateralBend(z + d)));
    if (most <= 0.0007) return z;
  }
})();
const HOW = [['linked directly', true], ['through the room only', false]] as const;

const you = (x: Page): number => x.session.you;
const put = (x: Page, z: number, speed: number, lane = MIDDLE): void => { x.sim.putOnRoad(z, lane, speed); x.speed = speed; x.lane = lane; };
const engine = (x: Page): string => (x.sim.car.spec === specOf(x.sim.car.id, 'police') ? 'police' : x.sim.car.spec === specOf(x.sim.car.id, 'runner') ? 'runner' : 'own');
const sees = (x: Page, who: Page): boolean => x.session.remotes[you(who)].visible;
const wreck = (x: Page, who: Page): boolean => x.director.wrecks.hasPlayer(you(who));
const said = (x: Page, t: string): number => p.world.sent.filter((s) => s.name === x.name && typeof s.data === 'string' && s.data.startsWith(`{"t":"${t}"`)).length;
/** How the room has it. */
const bomb = (): BombState => p.world.hub.room.snapshot()!.play!.bomb!;
const last = (): Hold => bomb().holds[bomb().holds.length - 1];
const roomMs = (): number => { const { hub } = p.world; return hub.t - hub.room.snapshot()!.run!.t0; };
/** The room's timer is cut down to so much from now, ms: nobody has to wait for half a minute. */
function short(ms: number): void {
  const { room } = p.world.hub, h = holdNow(room['state']!.play!.bomb!)!;
  h.zero = Math.min(h.zero, Math.round(roomMs()) + ms);
  room['touch'](0);
}
/** Until this is so, or for so long at most. */
async function until(is: () => boolean, most: number, each?: () => void, steps = 1): Promise<void> {
  for (let t = 0; t < most && !is(); t += 100) await p.go(100, each, steps);
  expect(is()).toBe(true);
}

/** They drive off, each in the lane they stand in, and somebody has been drawn: whoever has the bomb, then the others. */
async function start(names: string[], links = true): Promise<[Page, ...Page[]]> {
  p = new Party();
  await p.start(choiceOf('bomb'), names, () => links);
  for (const x of p.pages) { x.speed = 20; x.lane = ROAD.laneOffset(spawnSlot(you(x)).lane, -1); }
  await until(() => p.pages.every((x) => x.session.holder >= 0), 7000 + 4 * LAG, undefined, 2);
  const h = p.pages.find((x) => you(x) === last().slot)!;
  return [h, ...p.pages.filter((x) => x !== h)];
}

describe('the draw and a hit', () => {
  it.each(HOW)('%s: everybody knows who was drawn at the same moment, a hit passes it on, and all pages say the same', async (_how, links) => {
    p = new Party();
    await p.start(choiceOf('bomb'), ['Ann', 'Ben', 'Cem'], () => links);
    for (const x of p.pages) { x.speed = 20; x.lane = ROAD.laneOffset(spawnSlot(you(x)).lane, -1); }
    expect(p.pages.map(engine)).toEqual(['runner', 'runner', 'runner']);
    const seen = new Map<Page, number>();
    await p.go(6500, () => { for (const x of p.pages) if (x.session.holder >= 0 && !seen.has(x)) seen.set(x, x.session.runMs() - FIRST_BOMB_MS); }, 1);
    expect(seen.size).toBe(3);
    for (const [x, late] of seen) { expect(late, x.name).toBeGreaterThanOrEqual(0); expect(late, x.name).toBeLessThan(40 + 3 * LAG); }
    const h = p.pages.find((x) => you(x) === last().slot)!, [r, c] = p.pages.filter((x) => x !== h);
    expect(p.pages.map((x) => [x.session.holder, x.session.holding, engine(x)])).toEqual(p.pages.map((x) => [you(h), x === h, x === h ? 'police' : 'runner']));
    // One drives into the other.
    put(c, Z0 + 400, 25); put(r, Z0 + 26, 18); put(h, Z0, 24);
    let ghosts = 0, at = Number.NaN;
    await until(() => last().slot === you(r), 7000, () => { if (h.sim.snapshot.ghost || r.sim.snapshot.ghost) ghosts++; if (Number.isNaN(at) && last().slot === you(r)) at = roomMs(); });
    if (Number.isNaN(at)) at = roomMs(); // (decided in the very last step)
    h.speed = 14;
    expect(last()).toEqual({ slot: you(r), ms: expect.any(Number), zero: last().ms + FUSE_MS - FUSE_LESS_MS, by: you(h) });
    expect(at - last().ms).toBeLessThan((links ? 500 : 800) + 2 * LAG);
    await p.go(300 + 2 * LAG, undefined, 1);
    for (const x of p.pages) { expect(x.session.bomb, x.name).toEqual(bomb()); expect(x.session.holder, x.name).toBe(you(r)); }
    expect([h, r, c].map(engine)).toEqual(['runner', 'police', 'runner']);
    expect([ghosts, h.crashes, r.crashes]).toEqual([0, 0, 0]);
    // The two are on top of each other or nearly, and nothing goes back.
    await p.go(NO_BACK_MS - 800 - 5 * LAG, () => { h.speed = Math.max(4, r.v + 0.8 * (r.z - 5 - h.z)); }, 1);
    expect(bomb().passes).toBe(1);
  }, 90_000);
});

describe('no way out', () => {
  it.each([['right in front of the bomb car', 20, true], ['far ahead of it', 90, false]] as const)('a crash %s', async (_where, ahead, passes) => {
    const [h, r, c] = await start(['Ann', 'Ben', 'Cem']);
    put(c, Z0 + 500, 22); put(r, Z0 + ahead, 22); put(h, Z0, 22);
    await p.go(2000 + LAG, undefined, 1);
    const comeBack = r.sim.comeBack.bind(r.sim), how: string[] = [];
    vi.spyOn(r.sim, 'comeBack').mockImplementation((...a) => { how.push(engine(r)); comeBack(...a); });
    r.wall(); await p.go(1300 + 3 * LAG, undefined, 1); r.clear();
    expect(r.crashes).toBe(1);
    const who = passes ? r : h;
    expect(last().slot).toBe(you(who));
    if (passes) { expect(last().by).toBe(you(h)); expect(Math.abs(last().ms - r.sim.snapshot.crash!.runMs)).toBeLessThan(150); }
    for (const x of p.pages) expect([x.session.holder, x.session.holding], x.name).toEqual([you(who), x === who]);
    expect([h, r, c].map(engine)).toEqual([h, r, c].map((x) => (x === who ? 'police' : 'runner')));
    await until(() => how.length > 0, COME_BACK_MS + 1000 + 2 * LAG);
    await p.go(700 + LAG, undefined, 1);
    expect(how).toEqual([passes ? 'police' : 'runner']);
    expect([r.director.flow.crashed, r.sim.snapshot.ghost, sees(h, r), h.session.holder]).toEqual([false, true, true, you(who)]);
  }, 90_000);

  it.each([['right in front of the bomb car', 20, true], ['far ahead of it', 90, false]] as const)('hiding the page %s', async (_where, ahead, passes) => {
    const [h, r, c] = await start(['Ann', 'Ben', 'Cem']);
    put(c, Z0 + 500, 22); put(r, Z0 + ahead, 22); put(h, Z0, 22);
    await p.go(2130 + LAG, undefined, 1);
    r.session.setHidden(true); r.on = false;
    await p.go(1300 + 3 * LAG, undefined, 1);
    const who = passes ? r : h;
    for (const x of p.pages) expect(x.session.holder, x.name).toBe(you(who));
    if (passes) expect(last().by).toBe(you(h));
    r.session.setHidden(false); r.on = true;
    const step = r.sim.step.bind(r.sim), first: string[] = [];
    vi.spyOn(r.sim, 'step').mockImplementation((input) => { first.push(engine(r)); step(input); });
    await p.go(800, undefined, 1);
    expect([first[0], r.sim.snapshot.ghost, r.session.holding, r.crashes]).toEqual([passes ? 'police' : 'runner', true, passes, 0]);
  }, 90_000);
});

describe('R', () => {
  it.each([['the others are far ahead', 400], ['the others are all behind, so it goes back down the road', -400]] as const)('%s: behind the nearest one, and from there it can pass the bomb on', async (_where, ahead) => {
    const [h, r, c] = await start(['Ann', 'Ben', 'Cem']);
    put(h, Z0 + 500, 22); put(r, Z0 + 500 + ahead, 22); put(c, Z0 + 500 + 2.2 * ahead, 22);
    await p.go(1500 + LAG, undefined, 1);
    expect([h.session.nobodyAhead, h.session.voting]).toEqual([true, 'none']);
    const lands = vi.spyOn(h.sim, 'comeBack');
    h.session.toggleRestart();
    await until(() => h.me.back !== undefined, 1000 + 4 * LAG);
    expect(h.me.back).toMatchObject({ life: 1, far: true, with: you(r) });
    h.session.toggleRestart(); // (once more on the way: nothing)
    let off = Number.NaN;
    await until(() => lands.mock.calls.length > 0, 3000 + 2 * LAG, () => { if (lands.mock.calls.length > 0 && Number.isNaN(off)) off = r.z - LEAP_BEHIND_M - lands.mock.calls[0][0]; });
    // (Where the traffic of the timetable leaves no room it is a step further back.)
    expect(Math.abs(off - 96 * Math.round(off / 96))).toBeLessThan(8 + LAG / 8);
    h.lane = r.lane; h.speed = 32;
    await p.go(900 + 3 * LAG, undefined, 1);
    expect([h.sim.snapshot.ghost, h.session.holding, engine(h), said(h, 'restart')]).toEqual([false, true, 'police', 0]);
    for (const x of [r, c]) expect(Math.abs(x.session.remotes[you(h)].pose.pz - h.z), x.name).toBeLessThan(8 + LAG / 8);
    await until(() => last().slot === you(r), 16_000 + 4 * LAG);
    expect([h.crashes, lands.mock.calls.length, h.me.back!.life]).toEqual([0, 1, 1]);
  }, 90_000);

  it('whoever has their page hidden neither keeps the bomb car from it, nor is the one it goes to', async () => {
    const [h, r, c] = await start(['Ann', 'Ben', 'Cem']);
    put(h, Z0, 22); put(r, Z0 + 100, 22); put(c, Z0 + 500, 22);
    await p.go(1500 + LAG, undefined, 1);
    expect(h.session.nobodyAhead).toBe(false);
    r.session.setHidden(true); r.on = false;
    await p.go(500 + 2 * LAG, undefined, 1);
    expect(h.session.nobodyAhead).toBe(true);
    h.session.toggleRestart();
    await until(() => h.me.back !== undefined, 1000 + 4 * LAG);
    expect(h.me.back!.with).toBe(you(c));
  }, 60_000);

  it('while all others lie there it does nothing, and is no vote', async () => {
    const [h, r] = await start(['Ann', 'Ben']);
    put(h, Z0, 22); put(r, Z0 + 120, 22);
    await p.go(1500 + LAG, undefined, 1);
    r.wall(); await p.go(900 + 2 * LAG, undefined, 1); r.clear();
    expect([h.session.nobodyAhead, h.session.voting]).toEqual([false, 'none']);
    h.session.toggleRestart(); await p.go(300 + 2 * LAG, undefined, 1);
    expect([h.me.back, h.me.restart, said(h, 'restart')]).toEqual([undefined, false, 0]);
  }, 60_000);
});

describe('the bang', () => {
  /** Out for good: a wreck for the others, and the car is not back when it would have been after a crash. */
  async function gone(h: Page, others: readonly Page[], crashes: number): Promise<void> {
    const back = vi.spyOn(h.sim, 'comeBack');
    expect(h.me.status).toBe('out');
    for (const x of others) expect([sees(x, h), wreck(x, h), x.session.bomb!.holds.some((q) => q.slot === you(h) && q.bang === true)], x.name).toEqual([false, true, true]);
    await p.go(COME_BACK_MS + 800, undefined, 2);
    expect([h.crashes, h.session.driving, back.mock.calls.length]).toEqual([crashes, false, 0]);
    for (const x of others) expect([sees(x, h), wreck(x, h)], x.name).toEqual([false, true]);
  }

  it.each(HOW)('%s: their car blows up on their own page, and five seconds later somebody else is drawn', async (_how, links) => {
    const [h, r, c] = await start(['Ann', 'Ben', 'Cem'], links);
    put(h, Z0, 22); put(r, Z0 + 60, 22); put(c, Z0 + 120, 22);
    await p.go(1000 + LAG, undefined, 1);
    short(500); const { zero } = last();
    await until(() => last().bang === true, 2000 + 4 * LAG);
    expect(last().end! - zero).toBeLessThan(400 + 2 * LAG);
    await p.go(500 + 3 * LAG, undefined, 1);
    expect([h.crashes, h.director.flow.source, h.session.localCrashView, h.session.comesBack, said(h, 'crash') > 0]).toEqual([1, 'drive', true, false, true]);
    await gone(h, [r, c], 1);
    await until(() => last().slot !== you(h), 4000 + 2 * LAG);
    expect(p.world.hub.room.snapshot()!.players.find((q) => q.id === last().slot)!.status).toBe('driving');
  }, 90_000);

  it('their page is hidden: the room says how, and the page has no car when it is seen again', async () => {
    const [h, r, c] = await start(['Ann', 'Ben', 'Cem']);
    put(h, Z0, 22); put(r, Z0 + 60, 22); put(c, Z0 + 120, 22);
    await p.go(1000 + LAG, undefined, 1);
    h.session.setHidden(true); h.on = false;
    await p.go(1500 + 2 * LAG, undefined, 1);
    expect(last().slot).toBe(you(h)); // (it takes the bomb along)
    short(100);
    await until(() => last().bang === true, 2000 + 4 * LAG);
    await p.go(500 + 2 * LAG, undefined, 1);
    h.session.setHidden(false); h.on = true;
    await p.go(600, undefined, 1);
    expect([h.session.viewing, h.session.blowing, said(h, 'crash')]).toEqual([true, false, 0]);
    await gone(h, [r, c], 0);
  }, 90_000);

  it('in the middle of a leap: it blows up where it is seen, on their own page too, and never lands', async () => {
    const [h, r, c] = await start(['Ann', 'Ben', 'Cem']);
    put(h, Z0, 22); put(r, Z0 + 400, 22); put(c, Z0 + 500, 22);
    await p.go(1500 + LAG, undefined, 1);
    const lands = vi.spyOn(h.sim, 'comeBack');
    h.session.toggleRestart();
    await until(() => h.me.back !== undefined, 1000 + 4 * LAG);
    short(150);
    await until(() => last().bang === true, 1500 + 2 * LAG);
    expect(last().end!).toBeLessThan(h.me.back!.ms);
    await p.go(500 + 2 * LAG, undefined, 1);
    expect([h.crashes, h.director.flow.source, h.session.localCrashView, lands.mock.calls.length]).toEqual([1, 'drive', true, 0]);
    await gone(h, [r, c], 1);
  }, 90_000);

  it('it lies there after a crash: its wreck stays, and there is no second one', async () => {
    const [h, r, c] = await start(['Ann', 'Ben', 'Cem']);
    put(h, Z0, 22); put(r, Z0 + 60, 22); put(c, Z0 + 120, 22);
    await p.go(1000 + LAG, undefined, 1);
    h.wall(); await p.go(900 + 2 * LAG, undefined, 1); h.clear();
    expect([h.crashes, h.me.status, h.me.back?.life]).toEqual([1, 'driving', 1]);
    short(100);
    await until(() => last().bang === true, 1500 + 2 * LAG);
    await p.go(300 + 2 * LAG, undefined, 1);
    await gone(h, [r, c], 1);
  }, 90_000);

  it('it lies there and would be back just as its time is up: whatever comes first, in the end they are out and a wreck lies there', async () => {
    const [h, r, c] = await start(['Ann', 'Ben', 'Cem']);
    put(h, Z0, 22); put(r, Z0 + 60, 22); put(c, Z0 + 120, 22);
    await p.go(1000 + LAG, undefined, 1);
    h.wall(); await p.go(900 + 2 * LAG, undefined, 1); h.clear();
    short(Math.round(h.me.back!.ms - roomMs()) - 60);
    await until(() => last().bang === true, 5000 + 4 * LAG);
    await p.go(2000 + 4 * LAG, undefined, 1);
    expect([h.me.status, h.session.driving]).toEqual(['out', false]);
    for (const x of [r, c]) expect([sees(x, h), wreck(x, h)], x.name).toEqual([false, true]);
  }, 90_000);
});

describe('to the end', () => {
  it.each([2, 3, 8])('%i players: one after the other blows up, once each, and the last one left has won on every page', async (n) => {
    const names = ['Ann', 'Ben', 'Cem', 'Dan', 'Eva', 'Fay', 'Gil', 'Hal'].slice(0, n);
    await start(names);
    const { room } = p.world.hub;
    let most = 0;
    for (let i = 0; i < 700 && p.pages.some((x) => x.room.phase === 'running'); i++) {
      const b = room['state']!.play?.bomb;
      if (b) {
        most = Math.max(most, b.holds.filter((q) => q.end === undefined).length);
        if (holdNow(b) !== null && last().zero - roomMs() > 1500 + 2 * LAG && last().ms < roomMs()) short(500 + 2 * LAG);
        else if (b.next !== null && b.next - roomMs() > 1500 + 2 * LAG) { b.next = Math.round(roomMs()) + 1300 + 2 * LAG; room['touch'](0); }
      }
      await p.go(100, undefined, 3);
    }
    await p.news(2); await p.go(200, undefined, 3);
    expect(most).toBe(1);
    for (const x of p.pages) {
      const list = x.room.results!;
      expect(x.room.phase, x.name).toBe('lobby');
      expect(list.map((q) => q.outcome), x.name).toEqual(['won', ...new Array<string>(n - 1).fill('bombed')]);
      expect(new Set(list.map((q) => q.id)).size).toBe(n);
      expect(x.crashes, x.name).toBe(list[0].id === you(x) ? 0 : 1);
      expect(x.me.wins ?? 0, x.name).toBe(list[0].id === you(x) ? 1 : 0);
      expect(x.session.holder).toBe(-1);
    }
  }, 120_000);
});
