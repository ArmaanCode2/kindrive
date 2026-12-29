// Two Drivers with whole pages: real cars, links and room. One page steers and moves the car, another one has gas and brake.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/prng';
import { GUIDE_AWAY_MS } from '../../src/game/copilot';
import { PEDALS_LOST_BRAKE } from '../../src/game/pedals';
import { choiceOf, gateZ, type RaceChoice } from '../../src/game/race';
import { PEDALS_BYTES } from '../../src/net/pedalFrames';
import { initPhysics } from '../../src/physics/physics';
import { specOf } from '../../src/vehicle/cars';
import { LAG, Party, type Page } from './pages';

beforeAll(async () => { await initPhysics(); });
let p: Party;
afterEach(() => { p.dispose(); });

/** Ann steers, Ben has the pedals and keeps the car at 25 m/s, Cem sits in the back: some seconds into the run. */
async function team(names = ['Ann', 'Ben', 'Cem'], links: (name: string) => boolean = () => true, race: RaceChoice = choiceOf('duo', 3)): Promise<Page[]> {
  p = new Party();
  await p.start(race, names, links);
  p.pages[1].speed = 25;
  await p.go(6000 + 4 * LAG, undefined, 3);
  return p.pages;
}
/** Ben presses these from now on, and keeps no speed any more. */
function press(ben: Page, throttle: number, brake = 0, handbrake = false): void {
  ben.speed = 0;
  ben.foot.throttle = throttle; ben.foot.brake = brake; ben.foot.handbrake = handbrake;
}
/** Pedals that went to the room from the page of `name`. */
const toRoom = (name?: string): number => p.world.sent.filter((s) => (name === undefined || s.name === name) && typeof s.data !== 'string' && s.data.byteLength === PEDALS_BYTES).length;
/** Until the first team is in and the room is back in the lobby: whoever steers says when they are through the gate (Game.raceStep). */
async function toTheGate(ann: Page, km: number): Promise<void> {
  let told = false;
  for (let i = 0; i < 40 && ann.room.phase === 'running'; i++) {
    await p.go(3000, () => { if (!told && ann.z >= gateZ(km)) { told = true; ann.session.reportFinish(ann.sim.snapshot.runTime * 1000); } }, 3);
  }
  await p.news(2);
}
/** The page is behind another one: no pictures any more. */
function hide(x: Page, hidden: boolean): void { x.session.setHidden(hidden); x.on = !hidden; }

describe('Two Drivers, whole pages', () => {
  it.each([['over the direct link', true], ['through the room only', false]] as const)('two, %s: the one beside them has the pedals, all the way to the gate', async (_, direct) => {
    const [ann, ben] = await team(['Ann', 'Ben'], () => direct), you = ann.session.you;
    expect([ann, ben].map((x) => x.session.duoPart)).toEqual(['steers', 'pedals']);
    expect([ann, ben].map((x) => x.session.seatOnly)).toEqual([true, true]);
    expect([ann, ben].map((x) => [x.session.blindfold, x.session.guiding])).toEqual([[false, false], [false, false]]);
    expect(ann.v).toBeGreaterThan(18 - LAG / 50); // (Ann's own foot is on the brake: her page wants to stand)
    expect(ann.sim.car.spec).toBe(specOf(ann.sim.car.id, 'blind')); expect(ben.session.tuneNow(you)).toBe('blind');

    press(ben, 1); await p.go(500 + 2 * LAG);
    expect(ann.sim.snapshot.throttle).toBe(1); expect(ann.session.inputs).toMatchObject({ throttle: 1, brake: 0 }); expect(ann.session.pedalsHeard).toBe(true);
    press(ben, 0, 1); await p.go(20);
    expect(ben.session.inputs).toMatchObject({ throttle: 0, brake: 1 }); // (their own page shows it at once)
    await p.go(280 + 2 * LAG); expect(ann.sim.snapshot.brake).toBe(1); expect(ann.sim.snapshot.throttle).toBe(0);
    press(ben, 0, 0, true); await p.go(300 + 2 * LAG); expect(ann.sim.snapshot.handbrake).toBe(true);

    const n = toRoom(); press(ben, 1); await p.go(2000);
    if (direct) expect(toRoom()).toBe(0); else { expect(toRoom() - n).toBeGreaterThan(15); expect(toRoom() - n).toBeLessThan(23); }
    expect(toRoom('Ann')).toBe(0);

    press(ben, 0); ben.speed = 45; await toTheGate(ann, 3);
    expect(ann.room.phase).toBe('lobby');
    for (const x of [ann, ben]) expect(x.room.results).toMatchObject([{ id: you, outcome: 'finished', with: [{ nickname: 'Ben' }] }]);
    expect(ben.me.role).toBe('driver'); expect(ann.me.seat).toEqual({ car: ben.session.you, seat: 1 }); // (the seats have moved on)
    expect([ann, ben].map((x) => [x.session.duoPart, x.session.seatOnly])).toEqual([[null, false], [null, false]]);
  }, 120_000);

  it('full gas is 200 km/h', async () => {
    const [ann, ben] = await team(['Ann', 'Ben']); press(ben, 1); await p.go(25_000, undefined, 3);
    expect(ann.v * 3.6).toBeGreaterThan(180); expect(ann.v * 3.6).toBeLessThan(204);
  }, 60_000);

  it('the third one just rides, and sees what both do', async () => {
    const [ann, ben, cem] = await team(), you = ann.session.you;
    expect(cem.session.duoPart).toBe('back'); expect(cem.session.seatOnly).toBe(true); expect(cem.session.lostPedals).toBe(false);
    for (const x of [ann, ben, cem]) expect(x.session.team).toEqual({ slot: you, hits: 0, crew: [0, 1, 2] });
    press(ben, 1); cem.foot.brake = 1; await p.go(1000 + 3 * LAG);
    expect(ann.sim.snapshot.brake).toBe(0); expect(toRoom('Cem')).toBe(0);
    expect(cem.session.inputs.throttle).toBeCloseTo(1, 1); expect(cem.session.inputs.brake).toBe(0);
    expect(Math.abs(cem.session.inputs.wheel)).toBeLessThanOrEqual(1); expect(ben.session.inputs.wheel).toBe(cem.session.inputs.wheel);
    press(ben, 0, 1); await p.go(800 + 3 * LAG); expect(cem.session.inputs).toMatchObject({ throttle: 0, handbrake: false }); expect(cem.session.inputs.brake).toBeCloseTo(1, 1);
  }, 60_000);

  it('no news from the pedals: the car lets go and brakes gently, and takes them again', async () => {
    const [ann, ben] = await team(['Ann', 'Ben']); press(ben, 1); await p.go(500 + 2 * LAG);
    ben.on = false; await p.go(500 + 2 * LAG);
    expect(ann.sim.snapshot.throttle).toBe(0); expect(ann.sim.snapshot.brake).toBeCloseTo(PEDALS_LOST_BRAKE); expect(ann.session.pedalsHeard).toBe(false);
    ben.on = true; await p.go(300 + 2 * LAG); expect(ann.sim.snapshot.throttle).toBe(1); expect(ann.session.team!.alone).toBeUndefined();
  }, 60_000);

  it.each([['the link loses one in twenty and shakes', true], ['the room is slow and shakes', false]] as const)('a slow line: %s, and the pedals stay down', async (_, direct) => {
    const [ann, ben] = await team(['Ann', 'Ben'], () => direct), rng = new Rng(7), { rtc } = p.world;
    if (direct) { rtc.delayMs = 150; rtc.drop = () => rng.next() < 0.05; rtc.extraMs = () => 40 * rng.next(); } else p.world.roomMs = 300;
    press(ben, 1); await p.go(1500 + 2 * LAG);
    let lost = 0, n = 0;
    await p.go(8000, () => { if (!direct) p.world.slower.set('Ann', n % 60 < 30 ? 0 : 150); n++; if (ann.sim.snapshot.throttle < 1) lost++; });
    expect(lost).toBe(0);
  }, 60_000);

  it('hidden for ten seconds: the one in the back moves up; whoever comes back rides and is told so', async () => {
    const [ann, ben, cem] = await team(); press(ben, 1); await p.go(400 + 2 * LAG);
    hide(ben, true); await p.go(200 + 2 * LAG); expect(ann.sim.snapshot.throttle).toBe(0); // (at once: no foot is on it)
    await p.go(GUIDE_AWAY_MS + 1500 + 3 * LAG, undefined, 3);
    expect([cem.session.duoPart, ann.session.duoPart, ann.session.team!.alone]).toEqual(['pedals', 'steers', undefined]);
    hide(ben, false); cem.speed = 25; await p.go(6000 + 3 * LAG, undefined, 3);
    expect([ben.session.duoPart, ben.session.lostPedals, cem.session.lostPedals, ben.session.seatOnly]).toEqual(['back', true, false, true]);
    expect(ann.v).toBeGreaterThan(18); expect(ann.sim.snapshot.brake).toBeLessThan(0.5); // (Ben's foot is still down, and reaches nothing)
  }, 60_000);

  it('hidden, and nobody in the back: whoever steers has both, the view stays inside, and the other one gets nothing back', async () => {
    const [ann, ben] = await team(['Ann', 'Ben']); press(ben, 0); hide(ben, true); await p.go(GUIDE_AWAY_MS + 1500 + 3 * LAG, undefined, 3);
    expect(ann.session.team!.alone).toBe(true); expect([ann.session.duoPart, ann.session.seatOnly]).toEqual(['steers', true]);
    ann.speed = 25; await p.go(6000, undefined, 3); expect(ann.v).toBeGreaterThan(18); expect(ann.session.inputs.throttle).toBeGreaterThan(0);
    hide(ben, false); press(ben, 0, 1); await p.go(2000 + 3 * LAG, undefined, 3);
    expect([ben.session.duoPart, ben.session.lostPedals, ben.session.seatOnly]).toEqual(['back', true, true]);
    expect(ann.v).toBeGreaterThan(18); expect(ann.sim.snapshot.brake).toBeLessThan(0.5);
  }, 60_000);

  it('the page with the pedals is opened again, and then the one that steers', async () => {
    await team(['Ann', 'Ben']);
    const ben = p.reload('Ben'); ben.speed = 25; await p.go(6000 + 8 * LAG, undefined, 3);
    expect([ben.session.duoPart, ben.session.lostPedals]).toEqual(['pedals', false]); expect(p.pages[0].v).toBeGreaterThan(18);
    const ann = p.reload('Ann'); await p.go(7000 + 8 * LAG, undefined, 3);
    expect([ann.session.duoPart, ann.session.driving, ann.session.team!.alone]).toEqual(['steers', true, undefined]);
    expect(ann.v).toBeGreaterThan(15); press(ben, 0, 1); await p.go(300 + 2 * LAG); expect(ann.sim.snapshot.brake).toBe(1);
  }, 60_000);

  it('somebody leaves: alone to the gate, without a place', async () => {
    const [ann, ben] = await team(['Ann', 'Ben']); ann.speed = 45; ben.session.chooseRole('spectator'); await p.go(800); await p.news(2);
    expect(ann.session.team!.alone).toBe(true); expect([ben.session.duoPart, ben.session.lostPedals, ben.session.seatOnly]).toEqual([null, false, false]);
    expect(ann.session.comesBack).toBe(true); // (its hearts are still there)
    await toTheGate(ann, 3); expect(ann.room.results).toMatchObject([{ id: ann.session.you, outcome: 'alone' }]);
  }, 120_000);

  it('alone in the room: a plain drive with both', async () => {
    p = new Party(); const [ann] = await p.start(choiceOf('duo', 3), ['Ann']); ann.speed = 25; await p.go(6000, undefined, 3);
    expect(ann.session.duo).toBeNull(); expect([ann.session.duoPart, ann.session.seatOnly]).toEqual([null, false]); expect(ann.v).toBeGreaterThan(18);
  }, 60_000);

  it('a crash costs a heart, everybody reads what both did, and the same two drive on', async () => {
    const [ann, ben, cem] = await team(), you = ann.session.you;
    press(ben, 1); await p.go(1000 + 2 * LAG, undefined, 3);
    p.world.roomMs = 700 + 2 * LAG; // (so that the direct word is first, and the page says it twice)
    ann.wall(); await p.go(900 + 2 * LAG);
    expect(ann.crashes).toBe(1);
    const mine = ann.session.didIn(you)!; expect(mine.did).toMatchObject({ gas: 100, brake: 0 }); expect(Math.abs(mine.did.wheel)).toBeLessThanOrEqual(100);
    expect(ann.session.inputs).toEqual({ throttle: 0, brake: 0, handbrake: false, wheel: 0 });
    expect(ben.session.didIn(you)).toEqual(mine); expect(cem.session.didIn(you)).toEqual(mine);
    expect(ben.session.team!.hits).toBe(0); // (the room has not said a word yet)
    await p.go(2500 + 4 * LAG, undefined, 3); ann.clear(); expect(ben.session.team!.hits).toBe(1); expect(ben.session.didIn(you)).toEqual(mine);
    const told = p.world.sent.filter((s) => s.name === 'Ann' && typeof s.data === 'string' && s.data.startsWith('{"t":"crash"')).map((s) => (JSON.parse(s.data as string) as { did?: unknown }).did);
    expect(told.length).toBeGreaterThan(1); for (const did of told) expect(did).toEqual(mine.did);
    expect([...ann.tab.values()].some((v) => v.includes('"did"'))).toBe(true); // (and over a reload)
    press(ben, 0); ben.speed = 25; await p.go(7000 + 4 * LAG, undefined, 3);
    expect(ann.me.status).toBe('driving'); expect(ann.v).toBeGreaterThan(10); expect(ben.session.duoPart).toBe('pedals');
  }, 60_000);

  it('the wheel is what the front wheels do, not the key: the same on every page, and little after a short tap', async () => {
    const [ann, ben, cem] = await team(), you = ann.session.you;
    ann.key = 0.3; await p.go(400 + LAG); const wheel = ann.session.inputs.wheel;
    expect(wheel).toBeGreaterThan(0.1); for (const x of [ben, cem]) expect(x.session.inputs.wheel).toBeCloseTo(wheel, 1);
    ann.key = null; await p.go(3000, undefined, 3);
    ann.key = 1; await p.go(130); ann.wall(); await p.go(900 + 2 * LAG); // (the wall comes 0.15 s later: the key was down a quarter of a second before it, and only just)
    expect(ann.crashes).toBe(1);
    const { did } = ann.session.didIn(you)!;
    expect(did.wheel).toBeGreaterThan(0); expect(did.wheel).toBeLessThan(60);
    for (const x of [ben, cem]) expect(x.session.didIn(you)!.did).toEqual(did);
  }, 60_000);

  it('a foot on the pedals is a sign of life for whoever steers', async () => {
    const [ann, ben] = await team(['Ann', 'Ben']); press(ben, 0); await p.go(1000 + 2 * LAG); const at = ann.session.touchedAt;
    await p.go(1000); expect(ann.session.touchedAt).toBe(at); press(ben, 0.4); await p.go(300 + 2 * LAG); expect(ann.session.touchedAt).toBeGreaterThan(at);
  }, 60_000);
});

describe('Co-pilot is as it was', () => {
  it('sends no pedals and takes none, and a guide who looks away stays the guide', async () => {
    const [ann, ben, cem] = await team(undefined, undefined, choiceOf('copilot', 5)); ann.speed = 25; ben.foot.throttle = 1; ben.foot.brake = 1; await p.go(6000, undefined, 3);
    expect(toRoom()).toBe(0); expect([ann, ben, cem].map((x) => x.session.duoPart)).toEqual([null, null, null]); expect([ann, ben, cem].map((x) => x.session.seatOnly)).toEqual([true, false, true]);
    for (let i = 0; i < 20; i++) { ben.conn.sendPedals!(ann.session.you, { throttle: 0, brake: 1, handbrake: true }, true); await p.go(50); }
    expect(ann.v).toBeGreaterThan(18); expect(ann.sim.snapshot.handbrake).toBe(false);
    hide(ben, true); await p.go(GUIDE_AWAY_MS + 3000, undefined, 3); hide(ben, false);
    expect(ben.session.guiding).toBe(true); expect(ann.session.blindfold).toBe(true); expect(ann.session.team!.alone).toBeUndefined();
  }, 60_000);

  it('a crash there says nothing of pedals', async () => {
    const [ann, ben] = await team(['Ann', 'Ben'], undefined, choiceOf('copilot', 5)); ann.speed = 25; await p.go(5000, undefined, 3);
    ann.wall(); await p.go(3000 + 3 * LAG, undefined, 3); ann.clear();
    expect(ann.crashes).toBe(1); expect([ann, ben].map((x) => x.session.didIn(ann.session.you))).toEqual([null, null]);
    expect(p.world.sent.some((s) => typeof s.data === 'string' && s.data.includes('"did"'))).toBe(false);
  }, 60_000);
});
