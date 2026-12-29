// Pass the Bomb with whole pages: real cars, links and the real room, which only carries what the pages say here. Who has the bomb is written by the
// test into what the pages are shown (Page.shows), so that each of these is about what a page makes of it, whatever the room's own rules are. The
// room itself plays Cruise with bumping and endless respawns: a crash and a comeback are its own.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { draw, endHold, holdAt, LEAP_BEHIND_M, NEAR_MS, newBomb, NO_BACK_MS, pass, type BombState } from '../../src/game/bomb';
import { AFTER_ZERO_MS, DRAW_LEAD_MS } from '../../src/game/bombPart';
import { poseRunMs } from '../../src/game/carState';
import { decodeCarState, newCarStateRecord } from '../../src/net/index';
import { CAR_STATE_BYTES, COME_BACK_MS, type PlayerInfo } from '../../src/net/protocol';
import { initPhysics } from '../../src/physics/physics';
import { specOf } from '../../src/vehicle/cars';
import { Road, ROAD } from '../../src/world/road';
import { LAG, MIDDLE, Page, Party } from './pages';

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
const SLOW = ROAD.laneOffset(0, -1);

/** What the pages are shown of the bomb (null: nothing, as in the other modes), and of the players. */
let bomb: BombState | null = null;
let over: Record<number, Partial<PlayerInfo>> = {};
const tell = (): void => { for (const x of p.pages) x.retell(); };

/** Everybody on the way, 5.5 s into the run. */
async function start(names: string[], links = true, withBomb = true): Promise<Page[]> {
  p = new Party();
  bomb = withBomb ? newBomb(names.length) : null; over = {};
  for (const n of names) {
    const page = new Page(p.world, n, links);
    page.shows = (room) => (room.phase !== 'running' || bomb === null ? room : { ...room, play: { bomb: structuredClone(bomb) }, players: room.players.map((q) => ({ ...q, ...over[q.id] })) });
    page.speed = 20;
    p.pages.push(page);
    await p.go(400 + 4 * LAG, undefined, 3);
  }
  await p.go(3000 + 4 * LAG, undefined, 3);
  p.pages[0].session.chooseBumping(true); p.pages[0].session.chooseEndless(true);
  await p.go(1000 + 4 * LAG, undefined, 3);
  await p.again();
  expect(p.pages[0].room.run).toMatchObject({ bumping: true, endless: true });
  await p.go(5500, undefined, 3);
  return p.pages;
}
const you = (x: Page): number => x.session.you;
const now = (x: Page): number => Math.round(x.session.runMs());
const put = (x: Page, z: number, speed: number, lane = MIDDLE): void => { x.sim.putOnRoad(z, lane, speed); x.speed = speed; x.lane = lane; };
const give = (x: Page, ms = now(x)): void => { if (bomb!.n === 0) draw(bomb!, you(x), ms); else pass(bomb!, you(x), ms); tell(); };
/** Keeps `a` so far behind `b`. */
const follow = (a: Page, b: Page, gap: number) => (): void => { a.speed = Math.max(4, b.v + 1.2 * (b.z - gap - a.z)); };
const engine = (x: Page): string => (x.sim.car.spec === specOf(x.sim.car.id, 'police') ? 'police' : x.sim.car.spec === specOf(x.sim.car.id, 'runner') ? 'runner' : 'own');
const standIn = (x: Page, of: Page) => x.sim.bumps!.friends[you(of)];

interface Sent { i: number; msg: Record<string, unknown> }
/** The texts of this kind that a page has sent to the room, from entry `from` of the list on. */
const said = (x: Page, t: string, from = 0): Sent[] => p.world.sent.flatMap((s, i) => (i >= from && s.name === x.name && typeof s.data === 'string' && s.data.startsWith(`{"t":"${t}"`) ? [{ i, msg: JSON.parse(s.data) as Record<string, unknown> }] : []));
/** How many messages with places. */
const places = (x: Page, from = 0): number => p.world.sent.filter((s, i) => i >= from && s.name === x.name && typeof s.data !== 'string').length;
/** The run time of the newest place in the last message before entry `i` that this page has sent; NaN: that was a text. */
function placeBefore(x: Page, i: number): number {
  let k = i - 1;
  while (k >= 0 && p.world.sent[k].name !== x.name) k--;
  const data = p.world.sent[k]?.data, rec = newCarStateRecord();
  let ms = Number.NaN;
  if (data instanceof ArrayBuffer) for (let at = 0; at + CAR_STATE_BYTES <= data.byteLength; at += CAR_STATE_BYTES) if (decodeCarState(new DataView(data, at, CAR_STATE_BYTES), rec)) ms = rec.runMs;
  return ms;
}

describe('the engine and the pair of a pass', () => {
  it('at the moment of the pass both cars get the other engine, no car is a ghost, and only that pair drives through each other, for three seconds', async () => {
    const [a, b, c] = await start(['Ann', 'Ben', 'Cem']);
    expect([a, b, c].map(engine)).toEqual(['runner', 'runner', 'runner']);
    put(a, Z0, 20); put(b, Z0 + 8, 20); put(c, Z0 + 5, 20, SLOW);
    give(a); await p.go(700, undefined, 1);
    expect([a, b, c].map(engine)).toEqual(['police', 'runner', 'runner']);
    expect([standIn(a, b).solid, standIn(b, a).solid, standIn(c, a).solid]).toEqual([true, true, true]);
    give(b);
    const t = now(b);
    let ghosts = 0, solid = 0, third = 0, n = 0;
    await p.go(NO_BACK_MS - 100, () => {
      follow(a, b, 0)();
      for (const x of [a, b, c]) if (x.sim.snapshot.ghost) ghosts++;
      n++;
      if (n > 2 && (standIn(a, b).solid || standIn(b, a).solid)) solid++;
      if (standIn(b, c).solid && standIn(c, b).solid) third++;
    }, 1);
    expect([a, b, c].map(engine)).toEqual(['runner', 'police', 'runner']);
    expect([ghosts, solid]).toEqual([0, 0]);
    expect(third).toBeGreaterThan(n - 20);
    // One is inside the other as the three seconds end: nobody is thrown, and there is no hit until they have been apart.
    expect(Math.abs(a.z - b.z)).toBeLessThan(3.5);
    const from = p.world.sent.length, v = b.v;
    await p.go(700, follow(a, b, 0), 1);
    expect(now(b) - t).toBeGreaterThan(NO_BACK_MS);
    expect([standIn(a, b).solid, standIn(b, a).solid, a.crashes, b.crashes]).toEqual([false, false, 0, 0]);
    expect(Math.abs(b.v - v)).toBeLessThan(2);
    expect([...said(a, 'hit', from), ...said(b, 'hit', from)]).toEqual([]);
    await p.go(5000, follow(a, b, 14), 1);
    expect([standIn(a, b).solid, standIn(b, a).solid]).toEqual([true, true]);
  }, 60_000);

  it('the holder is right on every screen, in its own time, and so are the distance and whether they are ahead', async () => {
    const [a, b, c] = await start(['Ann', 'Ben', 'Cem']);
    c.session.leaveCar(); await p.go(1000 + 2 * LAG, undefined, 3);
    c.session.chooseRole('passenger', { car: you(a), seat: 1 }); await p.go(1000 + 2 * LAG, undefined, 3);
    expect([c.session.viewMode, c.session.watchedCar]).toEqual(['ride', you(a)]);
    put(a, Z0, 25); put(b, Z0 + 80, 25, SLOW);
    expect([a.session.holder, a.session.holding]).toEqual([-1, false]); expect(a.session.holderAway).toBeNaN();
    give(a); await p.go(4500, undefined, 1);
    for (const x of p.pages) expect(x.session.holder, x.name).toBe(you(a));
    expect([a.session.holding, b.session.holding, c.session.holding]).toEqual([true, false, false]);
    expect([a.session.holderAway, c.session.holderAway]).toEqual([Number.NaN, Number.NaN]); // (we sit in it)
    expect(b.session.holderAway).toBeLessThan(-70); expect(b.session.holderAway).toBeGreaterThan(-90);
    give(b);
    const t = now(b);
    let late = 0;
    await p.go(4500, () => {
      const s = c.session, at = s.timelineMs();
      expect(s.holder).toBe(holdAt(bomb!, at)!.slot);
      if (at < t) { late++; expect(s.tuneNow(you(a))).toBe('police'); }
    }, 1);
    expect(late).toBeGreaterThan(2); // (whoever rides sees the past)
    for (const x of [a, c]) { expect(x.session.holderAway, x.name).toBeGreaterThan(70); expect(x.session.holderAway, x.name).toBeLessThan(90); expect(x.session.holding).toBe(false); }
    expect([c.session.tuneNow(you(a)), c.session.tuneNow(you(b))]).toEqual(['runner', 'police']);
  }, 60_000);
});

describe('hits', () => {
  it('one touch: both pages tell the room at once, with the same time or nearly, and where they were goes ahead of it', async () => {
    const [a, b] = await start(['Ann', 'Ben']);
    put(b, Z0 + 20, 18); put(a, Z0, 24);
    give(a);
    const from = p.world.sent.length;
    await p.go(4000, () => { if (said(a, 'hit', from).length > 0) a.speed = 14; }, 1);
    const first = [a, b].map((x) => said(x, 'hit', from)[0]);
    expect(first[0]?.msg).toEqual({ t: 'hit', car: you(b), runMs: expect.any(Number), push: expect.any(Number) });
    expect(first[1]?.msg).toEqual({ t: 'hit', car: you(a), runMs: expect.any(Number), push: expect.any(Number) });
    expect(first[0].msg.push).toBeGreaterThanOrEqual(1); expect(first[1].msg.push).toBeGreaterThan(0.3);
    expect(Math.abs((first[0].msg.runMs as number) - (first[1].msg.runMs as number))).toBeLessThan(150 + LAG);
    [a, b].forEach((x, i) => { const ms = placeBefore(x, first[i].i); expect(ms - (first[i].msg.runMs as number)).toBeGreaterThan(-20); });
    expect([a.crashes, b.crashes]).toEqual([0, 0]);
    expect(said(a, 'hit', from).length).toBeLessThan(6); // (a scrape is one hit)
  }, 60_000);

  it('so hard that it wrecks the cars: the hit is told before the crash', async () => {
    const [a, b] = await start(['Ann', 'Ben']);
    put(b, Z0 + 60, 10); put(a, Z0, 42);
    give(a);
    const from = p.world.sent.length;
    await p.go(3500, undefined, 1);
    expect(a.crashes).toBeGreaterThan(0);
    for (const x of [a, b]) {
      if (x.crashes === 0) continue;
      const hit = said(x, 'hit', from)[0], crash = said(x, 'crash', from)[0];
      expect(hit.i, x.name).toBeLessThan(crash.i);
      expect(hit.msg.runMs as number, x.name).toBeLessThan((crash.msg.runMs as number) + 30); // (two clocks: the one of the run, and the one of the steps)
    }
  }, 60_000);

  it('without a direct link: on top of each other for 0.3 s is a hit, not in the three seconds after a pass, and the time counts from their end', async () => {
    const [a, b] = await start(['Ann', 'Ben'], false);
    put(b, Z0 + 14, 20); put(a, Z0, 22);
    give(a);
    let from = p.world.sent.length;
    await p.go(1000, undefined, 1);
    expect([...said(a, 'hit', from), ...said(b, 'hit', from)]).toEqual([]);
    await p.go(6000, follow(a, b, 1), 1);
    for (const [x, o] of [[a, b], [b, a]] as const) expect(said(x, 'hit', from)[0]?.msg, x.name).toEqual({ t: 'hit', car: you(o), runMs: expect.any(Number), push: 0, near: true });
    expect(said(a, 'hit', from).length).toBeLessThan(12);
    from = p.world.sent.length;
    give(b);
    const t = now(b);
    await p.go(NO_BACK_MS + 1500, follow(a, b, 1), 1);
    for (const x of [a, b]) expect(said(x, 'hit', from)[0]?.msg.runMs as number, x.name).toBeGreaterThanOrEqual(t + NO_BACK_MS + NEAR_MS - 20);
  }, 60_000);

  it('in the other modes nobody hears of a touch', async () => {
    const [a, b] = await start(['Ann', 'Ben'], true, false);
    expect([engine(a), a.session.bomb, a.session.holder, a.session.nobodyAhead, a.session.blowing]).toEqual(['own', null, -1, false, false]);
    put(b, Z0 + 20, 18); put(a, Z0, 24);
    const from = p.world.sent.length;
    await p.go(3500, undefined, 1);
    expect(standIn(a, b).touches).toBeGreaterThan(0);
    expect([a, b].map((x) => said(x, 'hit', from).length + x.sim.bumps!.hitCount)).toEqual([0, 0]);
    expect([a, b].map((x) => x.sim.bumps!.tellsHits)).toEqual([false, false]);
    expect(places(b, from)).toBeLessThan(LAG > 0 ? 40 : 9);
  }, 60_000);
});

describe('places for the room', () => {
  it('five a second near the bomb car, from both sides; one a second from whoever is far away', async () => {
    const [a, b, c] = await start(['Ann', 'Ben', 'Cem']);
    put(a, Z0, 25); put(b, Z0 + 40, 25); put(c, Z0 + 300, 25);
    give(a); await p.go(1000, undefined, 1);
    const from = p.world.sent.length;
    await p.go(5000, undefined, 1);
    for (const x of [a, b]) { expect(places(x, from), x.name).toBeGreaterThan(20); expect(places(x, from), x.name).toBeLessThan(45); }
    expect(places(c, from)).toBeLessThan(LAG > 0 ? 40 : 9);
  }, 60_000);

  it('at once after zero, and half a second before a draw', async () => {
    const [a, b] = await start(['Ann', 'Ben']);
    put(a, Z0, 25); put(b, Z0 + 300, 25);
    give(a);
    const zero = now(a) + 1430;
    bomb!.holds[0].zero = zero; tell();
    /** Until every page has sent a place from `mark` or later: how late that was, ms. */
    const late = async (mark: number): Promise<number> => {
      const at = new Map<Page, number>();
      let i = p.world.sent.length;
      await p.go(mark - now(a) + 300, () => {
        for (; i < p.world.sent.length; i++) {
          const x = p.pages.find((q) => q.name === p.world.sent[i].name)!, ms = placeBefore(x, i + 1);
          if (ms >= mark && !at.has(x)) at.set(x, ms - mark);
        }
      }, 1);
      expect(at.size).toBe(2);
      return Math.max(...at.values());
    };
    expect(await late(zero + AFTER_ZERO_MS)).toBeLessThan(40);
    const next = now(a) + 1730;
    endHold(bomb!, now(a), true); bomb!.holds[0].slot = 7; bomb!.next = next; tell(); // (somebody else's)
    expect(await late(next - DRAW_LEAD_MS)).toBeLessThan(40);
  }, 60_000);
});

describe('R', () => {
  it('with nobody ahead it asks for the leap and is no vote; the car lands behind the one it was meant for, as fast as they are, and is solid soon', async () => {
    const [a, b] = await start(['Ann', 'Ben']);
    put(a, Z0, 25); put(b, Z0 + 150, 40, SLOW);
    give(a); await p.go(600, undefined, 1);
    expect([a.session.nobodyAhead, a.session.voting]).toEqual([false, 'now']); // (150 m ahead is within reach)
    await p.go(9000, undefined, 2);
    expect(b.z - a.z).toBeGreaterThan(200);
    expect([a.session.nobodyAhead, a.session.voting, b.session.nobodyAhead, b.session.voting]).toEqual([true, 'none', false, 'now']);
    const from = p.world.sent.length;
    a.session.toggleRestart(); await p.go(200, undefined, 1); a.session.toggleRestart();
    expect(said(a, 'catchUp', from).length).toBeGreaterThan(0);
    const back = now(a) + 1500;
    over[you(a)] = { back: { life: 1, ms: back, z: Math.round(a.z), far: true, with: you(b) } }; tell();
    await p.go(700, undefined, 1);
    a.session.toggleRestart();
    expect([a.session.voting, said(a, 'restart', from)]).toEqual(['none', []]);
    const lands = vi.spyOn(a.sim, 'comeBack');
    let off = Number.NaN, speed = 0;
    await p.go(back - now(a) + 200, () => { if (lands.mock.calls.length > 0 && Number.isNaN(off)) { off = b.z - LEAP_BEHIND_M - lands.mock.calls[0][0]; speed = b.v; } }, 1);
    expect(lands).toHaveBeenCalledTimes(1);
    expect(Math.abs(off - 96 * Math.round(off / 96))).toBeLessThan(8 + LAG / 8); // (where the traffic leaves no room, a step further back: placeBack)
    expect(off).toBeGreaterThan(-8 - LAG / 8);
    expect(Math.abs(lands.mock.calls[0][2] - speed)).toBeLessThan(3);
    expect(lands.mock.calls[0][3]).toBeLessThan(1000);
    await p.go(1000, undefined, 1);
    expect([a.sim.snapshot.ghost, engine(a), a.session.holding, a.crashes]).toEqual([false, 'police', true, 0]);
    // The others see it there, not where it was.
    expect(b.session.remotes[you(a)].visible).toBe(true);
    expect(Math.abs(b.session.remotes[you(a)].pose.pz - a.z)).toBeLessThan(6 + LAG / 10);
    expect(said(a, 'restart', from)).toEqual([]);
  }, 60_000);

  it('the one it was meant for has crashed meanwhile: behind the nearest other one, at once', async () => {
    const [a, b, c] = await start(['Ann', 'Ben', 'Cem']);
    put(a, Z0, 25); put(b, Z0 + 300, 25, SLOW); put(c, Z0 + 700, 25);
    give(a); await p.go(1000, undefined, 1);
    b.wall(); await p.go(900 + 2 * LAG, undefined, 1); b.clear();
    expect([b.crashes, a.session.remotes[you(b)].visible, a.session.remotes[you(c)].visible]).toEqual([1, false, true]);
    const lands = vi.spyOn(a.sim, 'comeBack'), back = now(a) + 300;
    over[you(a)] = { back: { life: 1, ms: back, z: Math.round(a.z), far: true, with: you(b) } }; tell();
    await p.go(500, undefined, 1);
    expect(lands).toHaveBeenCalledTimes(1);
    expect(lands.mock.calls[0][0]).toBeGreaterThan(b.z + 30);
    expect(lands.mock.calls[0][0]).toBeLessThan(c.z);
  }, 60_000);

  it('from zero on it does nothing, and a leap that was under way ends there', async () => {
    const [a, b] = await start(['Ann', 'Ben']);
    put(a, Z0, 25); put(b, Z0 + 400, 25);
    give(a); await p.go(600, undefined, 1);
    expect(a.session.nobodyAhead).toBe(true);
    const from = p.world.sent.length, lands = vi.spyOn(a.sim, 'comeBack'), zero = now(a) - 10;
    over[you(a)] = { back: { life: 1, ms: now(a) + 200, z: Math.round(a.z), far: true, with: you(b) } };
    bomb!.holds[0].zero = zero; tell();
    a.session.toggleRestart();
    await p.go(500, undefined, 1);
    a.session.toggleRestart();
    expect([a.session.nobodyAhead, a.session.voting, said(a, 'catchUp', from), said(a, 'restart', from)]).toEqual([false, 'none', [], []]);
    endHold(bomb!, now(a), true); tell();
    await p.go(1500, undefined, 1);
    expect(lands).not.toHaveBeenCalled();
    expect(a.crashes).toBe(1);
  }, 60_000);
});

describe('the bang', () => {
  const sees = (x: Page, who: Page): boolean => x.session.remotes[you(who)].visible;
  const wreck = (x: Page, who: Page): boolean => x.director.wrecks.hasPlayer(you(who));
  /** It has gone off in the car of `x`, a moment ago. */
  const bang = (x: Page): void => { const t = now(x) - 20; bomb!.holds[bomb!.holds.length - 1].zero = t - 150; endHold(bomb!, t, true); tell(); };

  it.each([['it drives', false], ['it lies there after a crash already', true]] as const)('%s: one crash, a wreck on every screen, and it never comes back', async (_how, lies) => {
    const [a, b] = await start(['Ann', 'Ben']);
    put(a, Z0, 25); put(b, Z0 + 40, 25, SLOW);
    give(a); await p.go(800, undefined, 1);
    const from = p.world.sent.length, y = a.sim.snapshot.carCurr.y;
    if (lies) { a.wall(); await p.go(700 + 2 * LAG, undefined, 1); a.clear(); expect(a.crashes).toBe(1); expect(a.session.comesBack).toBe(true); }
    let high = 0;
    bang(a);
    await p.go(1000 + 2 * LAG, () => { high = Math.max(high, a.sim.snapshot.carCurr.y - y); }, 1);
    if (!lies) expect(high).toBeGreaterThan(1);
    expect([a.crashes, said(a, 'crash', from)[0]?.msg.t, a.director.flow.crashed, a.session.comesBack]).toEqual([1, 'crash', true, false]);
    expect([sees(b, a), wreck(b, a)]).toEqual([false, true]);
    // (The room of this test has it back by now. No page believes that.)
    await p.go(COME_BACK_MS + 1500 + 2 * LAG, undefined, 2);
    expect([a.crashes, a.director.flow.crashed, sees(b, a), wreck(b, a)]).toEqual([1, true, false, true]);
  }, 60_000);

  it('the room has put us out in the same moment: our own page still shows it from our car, and tells the room nothing more', async () => {
    const [a, b] = await start(['Ann', 'Ben']);
    put(a, Z0, 25); put(b, Z0 + 40, 25, SLOW);
    give(a); await p.go(800, undefined, 1);
    const from = p.world.sent.length;
    over[you(a)] = { status: 'out' }; bang(a);
    await p.go(300, undefined, 1);
    expect([a.crashes, a.director.flow.source, a.session.localCrashView, a.session.viewing, a.session.blowing]).toEqual([1, 'drive', true, false, false]);
    expect(said(a, 'crash', from)).toEqual([]);
  }, 60_000);

  it('whoever rides in the bomb car sees it as their picture gets there', async () => {
    const [a, b, c] = await start(['Ann', 'Ben', 'Cem']);
    c.session.leaveCar(); await p.go(1000 + 2 * LAG, undefined, 3);
    c.session.chooseRole('passenger', { car: you(a), seat: 1 }); await p.go(1000 + 2 * LAG, undefined, 3);
    put(a, Z0, 25); put(b, Z0 + 40, 25, SLOW);
    give(a); await p.go(4500, undefined, 1);
    expect([c.session.viewMode, c.session.holder]).toEqual(['ride', you(a)]);
    const t = now(a);
    bang(a);
    let at = Number.NaN;
    await p.go(2500 + 4 * LAG, () => { if (Number.isNaN(at) && c.director.flow.crashed) at = c.session.timelineMs(); }, 1);
    expect(at).toBeGreaterThanOrEqual(t - 21); expect(at).toBeLessThan(t + 200);
    expect([c.director.flow.source, c.session.holder]).toEqual(['ride', -1]);
  }, 60_000);
});

describe('given the bomb while away', () => {
  it('after a crash: the holder is right on every screen meanwhile, and the car comes back with the fast engine and the ghost of any comeback', async () => {
    const [a, b, c] = await start(['Ann', 'Ben', 'Cem']);
    c.session.leaveCar(); await p.go(1000 + 2 * LAG, undefined, 3);
    c.session.chooseRole('passenger', { car: you(b), seat: 1 }); await p.go(1000 + 2 * LAG, undefined, 3);
    put(a, Z0, 25); put(b, Z0 + 40, 25);
    give(a); await p.go(4500, undefined, 1);
    a.speed = 20; b.wall();
    await p.go(700, undefined, 1); b.clear();
    const crash = b.sim.snapshot.crash!.runMs;
    give(b, crash); await p.go(300, undefined, 1);
    expect([b.crashes, engine(b), engine(a), a.session.holder, b.session.holder, b.session.holding, b.session.comesBack, b.session.nobodyAhead]).toEqual([1, 'police', 'runner', you(b), you(b), true, true, false]);
    expect(a.session.holderAway).toBeGreaterThan(-20); // (where it lies)
    const real = b.sim.comeBack.bind(b.sim), with_: string[] = [];
    vi.spyOn(b.sim, 'comeBack').mockImplementation((...how) => { with_.push(engine(b)); real(...how); });
    await p.go(COME_BACK_MS + 200 + 2 * LAG, () => { expect(c.session.holder).toBe(holdAt(bomb!, c.session.timelineMs())!.slot); }, 1);
    expect(with_).toEqual(['police']);
    await p.go(1000, undefined, 1);
    expect([b.director.flow.crashed, engine(b), b.sim.snapshot.ghost, b.session.holding, a.session.holder]).toEqual([false, 'police', true, true, you(b)]);
    await p.go(1500 + 2 * LAG, undefined, 1);
    expect([c.session.viewMode, c.session.holder, c.session.tuneNow(you(b))]).toEqual(['ride', you(b), 'police']);
  }, 60_000);

  it('with the page hidden: where the car was goes to the room before the news of it, and it is the bomb car from the first step after', async () => {
    const [a, b] = await start(['Ann', 'Ben']);
    put(a, Z0, 25); put(b, Z0 + 300, 25);
    give(a); await p.go(1130, undefined, 1);
    const from = p.world.sent.length, at = poseRunMs(b.sim.snapshot);
    b.session.setHidden(true); b.on = false;
    const pause = said(b, 'pause', from)[0];
    expect(pause?.msg).toEqual({ t: 'pause', paused: true });
    expect(Math.abs(placeBefore(b, pause.i) - at)).toBeLessThan(1);
    give(b, now(a));
    await p.go(2500, undefined, 1);
    expect([a.session.holder, b.session.holder, engine(a), engine(b)]).toEqual([you(b), you(b), 'runner', 'runner']); // (its page stands still)
    b.session.setHidden(false); b.on = true;
    const first: string[] = [], step = b.sim.step.bind(b.sim);
    vi.spyOn(b.sim, 'step').mockImplementation((input) => { first.push(engine(b)); step(input); });
    await p.go(1000, undefined, 1);
    expect(first[0]).toBe('police');
    expect([b.sim.snapshot.ghost, b.session.holding, b.crashes]).toEqual([true, true, 0]);
  }, 60_000);
});
