// How much traffic there is, with whole pages in the real room: whoever drives, rides, watches, comes late or reloads has the same
// cars on the road. What the traffic follows from (seed, mode, level) is taken from each page by itself and only then worked
// out: the conveyor's own setting is one for this whole test, so asking it afterwards would prove nothing.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { choiceOf, CRUISE, trafficOf } from '../../src/game/race';
import { START_DELAY_MS } from '../../src/net/protocol';
import { initPhysics } from '../../src/physics/physics';
import { carsInRange, DEFAULT_TRAFFIC, setTrafficAmount, TRAFFIC_LEVELS, type TrafficCar } from '../../src/traffic/conveyor';
import { Page, Party } from './pages';

beforeAll(async () => { await initPhysics(); });
let p: Party;
afterEach(() => { p.dispose(); setTrafficAmount('normal'); });

/** What this page works its traffic out from: a driver's was put on the simulation, everybody else's is what the game asks the session for (trackSceneRun). */
function rules(x: Page) {
  const s = x.session;
  if (s.driving) { expect(x.given).toEqual({ seed: s.timelineSeed, race: s.timelineRace, traffic: s.timelineTraffic }); return x.given!; }
  return { seed: s.timelineSeed, race: s.timelineRace, traffic: s.timelineTraffic };
}
/** The cars it has around 3 km at run time 100 s. */
function cars(x: Page): string {
  const r = rules(x), out: TrafficCar[] = [];
  setTrafficAmount(trafficOf(r.race), r.traffic);
  return JSON.stringify(out.slice(0, carsInRange(r.seed, 100, 2500, 3500, out)));
}
function same(traffic: string, pages = p.pages): void {
  expect(pages.map((x) => rules(x).traffic)).toEqual(pages.map(() => traffic));
  const [first, ...rest] = pages.map(cars);
  expect(first.length).toBeGreaterThan(100);
  for (const r of rest) expect(r).toBe(first);
}
/** Everybody presses R: the next run, at run time 0. */
async function again(): Promise<void> {
  const was = p.pages[0].room.run!.runId;
  await p.go(1000, undefined, 3);
  for (const x of p.pages) x.session.toggleRestart();
  for (let i = 0; i < 40 && p.pages[0].room.run?.runId !== was + 1; i++) await p.go(500, undefined, 3);
  expect(p.pages[0].room.run!.runId).toBe(was + 1);
  await p.go(START_DELAY_MS + 400, undefined, 3);
}

describe('the same traffic for everybody', () => {
  it('at every level: who drives, rides, watches, comes late and reloads', async () => {
    p = new Party();
    const [ann, ben, cem, dan] = await p.start(CRUISE, ['Ann', 'Ben', 'Cem', 'Dan']);
    same(DEFAULT_TRAFFIC);
    for (const x of [ann, ben, cem, dan]) x.session.leaveCar();
    await p.go(9000, undefined, 3); // (the end of the run, and what is shown of it)
    expect(ann.room.phase).toBe('lobby');
    cem.session.chooseRole('passenger', { car: ben.session.you, seat: 1 });
    dan.session.chooseRole('spectator');
    ben.session.chooseTraffic('packed'); // (not his to pick)
    await p.go(1500, undefined, 3);
    expect(p.pages.map((x) => x.session.traffic)).toEqual(p.pages.map(() => DEFAULT_TRAFFIC));
    let first = true;
    for (const level of TRAFFIC_LEVELS) {
      ann.session.chooseTraffic(level);
      expect(ann.session.traffic).toBe(level); // (at once, before the room has it)
      await p.go(300, undefined, 3);
      expect(p.pages.map((x) => x.session.traffic)).toEqual(p.pages.map(() => level));
      if (first) await p.again(); else await again();
      first = false;
      expect([ann, cem, dan].map((x) => x.session.viewMode)).toEqual(['drive', 'ride', 'spectate']);
      same(level);
      if (level === 'light') { p.reload('Ben'); await p.go(3000, undefined, 3); expect(p.pages[1].session.driving).toBe(true); same(level); }
      if (level === 'busy') { p.pages.push(new Page(p.world, 'Eve')); await p.go(3000, undefined, 3); expect(p.pages[4].session.viewMode).toBe('spectate'); same(level); }
    }
    // The run is over: everybody still sees the end of it, also when the leader has already picked another level for the next one.
    for (const x of p.pages) if (x.session.driving) x.session.leaveCar();
    await p.go(400, undefined, 3);
    ann.session.chooseTraffic('calm');
    await p.go(400, undefined, 3);
    expect(p.pages.map((x) => [x.session.inEpilogue, x.session.traffic])).toEqual(p.pages.map(() => [true, 'calm']));
    same('packed');
  }, 120_000);

  it.each([['race', 5], ['last', 0], ['chase', 5]] as const)('in the mode %s too, and in Co-pilot it is as light as always', async (mode, km) => {
    p = new Party();
    const [ann] = await p.start(choiceOf(mode, km), ['Ann', 'Ben', 'Cem']);
    same(DEFAULT_TRAFFIC);
    ann.session.chooseTraffic('packed');
    await again();
    same('packed');
    ann.session.chooseRace(choiceOf('copilot', 5));
    await again();
    expect(ann.room.run!.race.mode).toBe('copilot');
    expect(ann.session.traffic).toBe('packed'); // (kept for the mode after it)
    same(DEFAULT_TRAFFIC);
  }, 120_000);

  it('the leader changes it in the last moment before the start, in the countdown, and leaves with a pick on its way', async () => {
    p = new Party();
    for (const n of ['Ann', 'Ben', 'Cem']) { p.pages.push(new Page(p.world, n)); await p.go(400, undefined, 3); }
    await p.go(3000, undefined, 3);
    const [ann, ben, cem] = p.pages;
    // The others are ready; the leader says so too, and picks in the same moment: whatever the room makes of it, all have the same.
    for (const x of [ben, cem]) x.session.toggleReady();
    await p.go(500, undefined, 3);
    ann.session.toggleReady();
    ann.session.chooseTraffic('packed');
    await p.go(1000, undefined, 3);
    expect(ann.room.phase).toBe('running');
    same(DEFAULT_TRAFFIC); // (it was a moment too late: that is for the next run)
    expect(p.pages.map((x) => x.session.traffic)).toEqual(['packed', 'packed', 'packed']);
    ann.session.chooseTraffic('calm'); // (in the countdown)
    await p.go(START_DELAY_MS, undefined, 3);
    same(DEFAULT_TRAFFIC);
    await again();
    same('calm');
    // The leader's connection goes right behind the pick: it reaches the room, or it does not.
    ann.session.chooseTraffic('busy');
    for (const s of p.world.sockets) if (s.sock.name === 'Ann' && !s.ws.closing) s.ws.cut();
    await p.go(200, undefined, 3);
    same('calm');
    await p.go(8000, undefined, 3); // (she is back, and says it again)
    same('calm');
    const next = ben.session.traffic;
    expect(p.pages.map((x) => x.session.traffic)).toEqual([next, next, next]);
    await again();
    same(next);
    // And for good: the next leader has what the room has, and may change it.
    ann.on = false; ann.session.close(); p.pages.splice(0, 1);
    await p.go(1500, undefined, 3);
    expect(ben.me.leader).toBe(true);
    same(next, p.pages);
    ben.session.chooseTraffic('light');
    await p.go(500, undefined, 3);
    expect(p.pages.map((x) => x.session.traffic)).toEqual(['light', 'light']);
    ann.sim.dispose();
  }, 120_000);

  it('the room slept in the middle of the run: who comes then has the same as the others', async () => {
    p = new Party();
    const [ann] = await p.start(CRUISE, ['Ann', 'Ben']);
    ann.session.chooseTraffic('packed');
    await again();
    ann.session.chooseTraffic('normal'); // (not saved yet when it falls asleep)
    await p.go(500, undefined, 3);
    p.world.hub.hibernate(p.world.sockets.map((s) => s.sock));
    p.pages.push(new Page(p.world, 'Cem'));
    p.reload('Ben');
    await p.go(3000, undefined, 3);
    same('packed');
    expect(p.pages.map((x) => x.session.traffic)).toEqual(p.pages.map(() => DEFAULT_TRAFFIC));
  }, 120_000);

  it('a room this page has just made starts with what was picked in the menu', async () => {
    p = new Party();
    const page = new Page(p.world, 'Ann', true, undefined, { traffic: 'busy' });
    p.pages.push(page);
    await p.go(1500, undefined, 3);
    expect(page.room.traffic).toBe('busy');
    p.pages.push(new Page(p.world, 'Ben', true, undefined, { traffic: 'calm' })); // (only the leader's counts)
    await p.go(1500, undefined, 3);
    expect(p.pages.map((x) => x.session.traffic)).toEqual(['busy', 'busy']);
  });
});
