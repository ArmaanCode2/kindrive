// A crash that is not the end: the car comes back in the middle of the run (police chase), on the driver's page, on the
// others', for riders and watchers who see the past, after a reload. Whole pages, real impacts, the real room.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { choiceOf, CRUISE } from '../../src/game/race';
import { COME_BACK_MS } from '../../src/net/protocol';
import { initPhysics } from '../../src/physics/physics';
import { LAG, Party, type Page } from './pages';

beforeAll(async () => { await initPhysics(); });
let p: Party;
afterEach(() => { p.dispose(); });

const FIRST = (x: Page): number => Math.log2(x.room.play!.chase!.first);

/** Two or more drivers on the way, 20 s into a chase. `cop`: the police car, `run`: a runner. */
async function chase(names = ['Ann', 'Ben'], links: (n: string) => boolean = () => true): Promise<{ cop: Page; run: Page }> {
  p = new Party();
  await p.start(choiceOf('chase', 10), names, links);
  const cop = p.pages.find((x) => x.session.you === FIRST(x))!, run = p.pages.find((x) => x !== cop && x.me.role === 'driver')!;
  // (The police start ten seconds later: the others wait for them, not too near.)
  for (const x of p.pages) x.speed = x === cop ? 32 : 15;
  await p.go(20_000, undefined, 3);
  for (const x of p.pages) x.speed = 30;
  return { cop, run };
}

/** `who` drives into a wall; the simulation finds the crash by itself. */
async function crash(who: Page): Promise<void> {
  const before = who.crashes;
  who.wall();
  await p.go(900, undefined, 1);
  expect(who.crashes).toBe(before + 1);
  who.clear();
}

const sees = (page: Page, who: Page): boolean => page.session.remotes[who.session.you].visible;
const wreck = (page: Page, who: Page): boolean => page.director.wrecks.hasPlayer(who.session.you);
const life = (page: Page, who: Page): number => page.room.players.find((q) => q.id === who.session.you)!.back?.life ?? 0;

describe('a crashed car comes back', () => {
  it.each([['linked directly', true], ['through the room only', false]] as const)('%s: gone, a wreck, back, and it can crash again', async (_how, links) => {
    const { cop, run } = await chase(['Ann', 'Ben'], () => links);
    expect([sees(run, cop), wreck(run, cop)]).toEqual([true, false]);
    for (let n = 1; n <= 2; n++) {
      await crash(cop);
      await p.news(2);
      const at = cop.z; // (the wreck has hardly moved: a wall)
      for (const x of [cop, run]) {
        expect(life(x, cop)).toBe(n);
        expect(x.room.players.map((q) => q.status)).toEqual(['driving', 'driving']);
      }
      expect(cop.director.flow.crashed).toBe(true);
      expect([sees(run, cop), wreck(run, cop)]).toEqual([false, true]);
      if (n === 1) expect(run.sim.snapshot.ragdollCount).toBe(1); // (the second time it is too far behind for that)
      let shown = 0;
      await p.go(COME_BACK_MS - 1500 - 2 * LAG, () => { if (sees(run, cop)) shown++; }, 2);
      expect(shown).toBe(0); // nothing of it before its time
      await p.go(1800, undefined, 1);
      await p.news(2);
      expect(cop.director.flow.crashed).toBe(false);
      expect(cop.sim.snapshot.crash).toBeNull();
      expect([sees(run, cop), wreck(run, cop), run.sim.snapshot.ragdollCount, cop.sim.snapshot.ragdollCount]).toEqual([true, false, 0, 0]);
      // A little behind its accident, and not near the runner; on the road, on both screens at the same place.
      expect(cop.z - at).toBeGreaterThan(-60);
      expect(cop.z - at).toBeLessThan(30);
      expect(Math.abs(run.session.remotes[cop.session.you].pose.pz - cop.z)).toBeLessThan(4 + LAG / 50);
      await p.go(5000, undefined, 2);
      expect(cop.v).toBeGreaterThan(24); // it drives
      expect(cop.crashes).toBe(n); // and has not crashed once more by itself
      expect(life(run, cop)).toBe(n);
    }
  }, 60_000);

  it('a page opened again while the car is away gets it back at its time', async () => {
    const { cop, run } = await chase();
    await crash(cop);
    const at = cop.z;
    await p.go(700, undefined, 2);
    const again = p.reload(cop.name);
    again.speed = 30;
    await p.go(COME_BACK_MS + 1500, undefined, 2);
    await p.news(6);
    expect(again.session.driving).toBe(true);
    expect(life(run, again)).toBe(1);
    expect(again.z - at).toBeGreaterThan(-60);
    expect(again.z - at).toBeLessThan(90 + LAG / 4);
    expect([sees(run, again), wreck(run, again)]).toEqual([true, false]);
    await p.go(3000, undefined, 2);
    expect(again.v).toBeGreaterThan(20);
  }, 60_000);

  it('a page opened again while the car is away does not drive from the start until then', async () => {
    const { cop } = await chase();
    await crash(cop);
    const at = cop.z, again = p.reload(cop.name);
    again.speed = 30;
    let early = 0, waited = 0;
    await p.go(COME_BACK_MS, () => {
      const back = again.session.state.room && again.me.back, ms = again.session.presentRunMs();
      if (!back || !(ms < back.ms)) return;
      waited++;
      if (again.given) early++;
    }, 1);
    if (LAG < 500) expect(waited).toBeGreaterThan(30); // (or it knows of nothing before the car is back)
    expect(early).toBe(0);
    await p.go(1500, undefined, 1);
    await p.news(4);
    expect(again.session.driving).toBe(true);
    expect(again.z - at).toBeGreaterThan(-60);
    expect(again.z - at).toBeLessThan(90 + LAG / 4);
  }, 60_000);

  it('a page opened again after the return has the car where it was, not at the start', async () => {
    const { cop, run } = await chase();
    await crash(cop);
    await p.go(COME_BACK_MS + 3000, undefined, 2);
    const at = cop.z, again = p.reload(cop.name);
    again.speed = 30;
    await p.go(1500, undefined, 2);
    await p.news(6);
    expect(again.session.driving).toBe(true);
    expect(again.z).toBeGreaterThan(at - 5 - LAG / 50);
    expect(again.z).toBeLessThan(at + 80 + LAG / 4);
    expect(life(run, again)).toBe(1);
    await p.go(4000, undefined, 2); // (a ghost at first: it cannot crash)
    await crash(again); // the next one is its second
    await p.news(2);
    expect(life(run, again)).toBe(2);
  }, 60_000);

  it('a crash the room never heard of before the reload is told after it, and the car comes back', async () => {
    const { cop, run } = await chase();
    const before = cop.crashes;
    cop.wall();
    for (let i = 0; i < 60 && cop.crashes === before; i++) await p.go(17, undefined, 1);
    expect(cop.crashes).toBe(before + 1);
    const again = p.reload(cop.name); // in the very moment
    again.speed = 30;
    await p.go(COME_BACK_MS + 4000, undefined, 2);
    expect(life(run, again)).toBe(1);
    expect([sees(run, again), wreck(run, again)]).toEqual([true, false]);
    expect(again.z).toBeGreaterThan(300); // (not at the start)
  }, 60_000);

  it('a runner comes back as a runner, 50 m behind the place and half as fast as before the blow, also when the page was opened again meanwhile', async () => {
    const { run, cop } = await chase();
    for (const reload of [false, true]) {
      // (Twice as fast as the traffic for a moment: longer, and it would run into somebody by itself.)
      const who = p.pages.find((x) => x.name === run.name)!, { x, z } = who.sim.snapshot.velocity, k = 60 / Math.hypot(x, z);
      who.sim.car.body.setLinvel({ x: x * k, y: 0, z: z * k }, true); who.sim.car.syncWheels(); who.speed = 60;
      await p.go(120, undefined, 1);
      const v = who.v;
      expect(v).toBeGreaterThan(56);
      let at = 0;
      who.wall();
      await p.go(900, () => { const c = who.sim.snapshot.crash; if (c && at === 0) at = c.pz; }, 1);
      who.clear();
      const now = reload ? p.reload(who.name) : who;
      now.speed = 30;
      let first = Number.NaN, fast = 0;
      await p.go(COME_BACK_MS + 6 * LAG, () => { const crashed = now.director.flow.crashed || now.z < at - 90 || (reload && now.z < 200); if (Number.isNaN(first) && !crashed && life(cop, now) === (reload ? 2 : 1) && now.session.runMs() >= now.me.back!.ms) { first = now.z; fast = now.v; } }, 1);
      expect(at - first).toBeGreaterThan(45);
      expect(at - first).toBeLessThan(55);
      expect(Math.abs(fast - v / 2)).toBeLessThan(2);
      expect(now.session.police(now.session.you)).toBe(false);
      expect(cop.room.play!.chase!.joined).toEqual([]);
      await p.go(9000, undefined, 2);
      expect(now.crashes).toBe(reload ? 0 : 1);
    }
  }, 120_000);

  it('a passenger falls out, and sits in the car again when it is back', async () => {
    p = new Party();
    await p.start(choiceOf('chase', 10), ['Ann', 'Ben', 'Cem']);
    // Cem rides with whoever is police in the second run (the first one starts to find that out).
    for (const x of p.pages) x.session.leaveCar();
    await p.go(8000, undefined, 3);
    const cem = p.pages[2];
    cem.session.chooseRole('passenger', { car: 0, seat: 1 });
    await p.go(600, undefined, 3);
    await p.again();
    for (const x of p.pages) x.speed = 30;
    await p.go(20_000, undefined, 3);
    const ann = p.pages[0];
    expect(cem.me.status).toBe('riding');
    await crash(ann);
    await p.go(700, undefined, 2);
    expect(cem.me.status).toBe('riding'); // still theirs
    expect(cem.director.flow.source).toBe('ride');
    await p.go(COME_BACK_MS + 1000, undefined, 2);
    expect(cem.director.flow.crashed).toBe(false);
    expect([sees(cem, ann), wreck(cem, ann)]).toEqual([true, false]);
    expect(Math.abs(cem.session.remotes[0].pose.pz - ann.z)).toBeLessThan(60);
  }, 90_000);

  it('in a cruise a crash is the end, and with the switch of the leader it is not, for one alone and for those who ride', async () => {
    p = new Party();
    await p.start(CRUISE, ['Ann', 'Ben']);
    const [ann, ben] = p.pages;
    expect([ann.session.endless, ann.session.comesBack]).toEqual([false, false]);
    ben.session.chooseEndless(true); // (not theirs to pick)
    ann.session.chooseEndless(true);
    expect([ann.session.endless, ben.session.endless]).toEqual([true, false]);
    await p.go(1500, undefined, 3);
    expect(ben.session.endless).toBe(true);
    expect(ann.session.comesBack).toBe(false); // (this run began without)
    for (const x of p.pages) x.session.leaveCar();
    await p.go(8000, undefined, 3);
    ben.session.chooseRole('passenger', { car: 0, seat: 1 });
    await p.go(600, undefined, 3);
    await p.again();
    expect(ann.room.run!.endless).toBe(true);
    ann.speed = 30;
    await p.go(12_000, undefined, 3);
    for (let n = 1; n <= 2; n++) {
      expect([ann.session.comesBack, ben.session.comesBack]).toEqual([true, true]);
      await crash(ann);
      await p.news(2);
      expect(life(ben, ann)).toBe(n);
      await p.go(COME_BACK_MS + 600, undefined, 2);
      expect([ann.director.flow.crashed, ben.director.flow.crashed, ben.me.status]).toEqual([false, false, 'riding']);
      expect(ann.v).toBeGreaterThan(15);
      expect(ben.director.flow.phase).toBe('none'); // (no menu)
      await p.go(4000, undefined, 2);
    }
    ann.session.leaveCar();
    await p.go(5000, undefined, 3);
    expect(ann.room.results!.map((r) => r.outcome)).toEqual(['left']);
  }, 90_000);

  it('whoever watches on a slow connection sees the crash first, then the car back, in this order', async () => {
    const { cop, run } = await chase(['Ann', 'Ben', 'Slow'], (n) => n !== 'Slow');
    const slow = p.pages[2] === cop || p.pages[2] === run ? null : p.pages[2];
    const watcher = slow ?? p.pages.find((x) => x !== cop)!;
    watcher.session.leaveCar();
    p.world.slower.set(watcher.name, 900);
    await p.go(4000, undefined, 2);
    expect(watcher.session.viewing).toBe(true);
    const states: string[] = [];
    const note = () => { const s = wreck(watcher, cop) ? 'wreck' : sees(watcher, cop) ? 'car' : 'gone'; if (states[states.length - 1] !== s) states.push(s); };
    cop.wall();
    await p.go(1000, note, 1);
    cop.clear();
    await p.go(COME_BACK_MS + 4000, note, 1);
    // (For a frame between two of them nothing may be there.)
    expect(states.filter((s) => s !== 'gone')).toEqual(['car', 'wreck', 'car']);
  }, 60_000);

  it('whoever comes in after the return sees a whole car and no crash', async () => {
    const { cop } = await chase();
    await crash(cop);
    await p.go(COME_BACK_MS + 2000, undefined, 2);
    p.pages.push(new (cop.constructor as new (...a: unknown[]) => Page)(p.world, 'Late', true));
    await p.go(6000, undefined, 2);
    const late = p.pages[p.pages.length - 1];
    expect(late.session.viewing || late.me.status === 'waiting').toBe(true);
    expect(wreck(late, cop)).toBe(false);
    expect(late.sim.snapshot.ragdollCount).toBe(0);
  }, 60_000);

  it('a run that ends while the car is away still counts how far it came', async () => {
    const { cop, run } = await chase();
    await crash(cop);
    await p.go(500, undefined, 2);
    for (const x of [run, cop]) x.session.leaveCar();
    await p.go(5000, undefined, 3);
    expect(run.room.phase).toBe('lobby');
    for (const r of run.room.results!) expect(r.distance).toBeGreaterThan(200);
  }, 60_000);
});
