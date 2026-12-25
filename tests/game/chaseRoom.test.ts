// The police chase with whole pages: real cars, links and room. What each page shows and does when somebody is caught.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { reachOf } from '../../src/game/chase';
import { choiceOf } from '../../src/game/race';
import { COME_BACK_MS } from '../../src/net/protocol';
import { initPhysics } from '../../src/physics/physics';
import { specOf } from '../../src/vehicle/cars';
import { ROAD } from '../../src/world/road';
import { LAG, Party, type Page } from './pages';

beforeAll(async () => { await initPhysics(); });
let p: Party;
afterEach(() => { p.dispose(); });

/** A chase under way: the police car 20 s in, on the line of the others. */
async function chase(names: string[], runnerSpeed = 14): Promise<{ cop: Page; runners: Page[] }> {
  p = new Party();
  await p.start(choiceOf('chase', 10), names);
  const first = p.pages[0].room.play!.chase!.first;
  const cop = p.pages.find((x) => ((first >> x.session.you) & 1) === 1)!, runners = p.pages.filter((x) => x !== cop);
  runners.forEach((r, i) => { r.speed = runnerSpeed + 6 * i; });
  cop.speed = 30;
  return { cop, runners };
}

/** Keeps `cop` 15 m behind `r`. */
const follow = (cop: Page, r: Page) => (): void => { cop.speed = Math.max(4, r.v + 0.4 * (r.z - 15 - cop.z)); };

describe('police chase, whole pages', () => {
  it('eight seconds behind a runner: both pages count down, then all pages have the same catch, and the car gets the engine of the police', async () => {
    const { cop, runners: [r, far] } = await chase(['Ann', 'Ben', 'Cem'], 25);
    const you = r.session.you;
    expect(cop.session.heldMs()).toBeGreaterThan(0);
    await p.go(9500, undefined, 3);
    expect(cop.z).toBeLessThan(40); // it waited
    expect(r.sim.car.spec).toBe(specOf(r.sim.car.id, 'runner'));
    expect(cop.sim.car.spec).toBe(specOf(cop.sim.car.id, 'police'));
    r.speed = 12; far.speed = 34;
    let most = 0, least = 9, joinedAt = Number.NaN;
    await p.go(60_000, () => {
      if (!Number.isNaN(joinedAt)) return;
      follow(cop, r)();
      const c = r.session.sight.clock(you);
      if (c > 0) { most = Math.max(most, c); least = Math.min(least, r.session.sight.secondsLeft(you)); }
      if (r.session.police(you)) joinedAt = r.session.runMs();
    }, 2);
    expect(most).toBeGreaterThan(7000);
    expect(most).toBeLessThan(8000); // it never says more than the room
    expect(least).toBe(1);
    const joined = r.room.play!.chase!.joined;
    expect(joined).toEqual([{ slot: you, ms: expect.any(Number), by: cop.session.you }]);
    for (const x of p.pages) expect(x.room.play!.chase!.joined).toEqual(joined);
    // From here on it is a police car: no clock runs for it, on no page, and nobody hurries.
    for (const x of p.pages) expect([x.session.sight.clock(you), x.session.sight.catching(cop.session.you), x.session.sight.near(cop.session.you)]).toEqual([0, -1, false]);
    expect(r.sim.car.spec).toBe(specOf(r.sim.car.id, 'police'));
    expect(far.session.policeMask).toBe((1 << you) | (1 << cop.session.you));
  }, 60_000);

  it('a crash is no way out: the clock waits on every page, goes on when police are behind again, and all pages have the same catch', async () => {
    const { cop, runners: [r, far] } = await chase(['Ann', 'Ben', 'Cem'], 25), you = r.session.you, joined = () => r.room.play!.chase!.joined;
    await p.go(9500, undefined, 3);
    r.speed = 12; far.speed = 34;
    for (let i = 0; i < 400 && !(r.session.sight.clock(you) > 5000); i++) await p.go(100, follow(cop, r), 2);
    const clock = r.session.sight.clock(you);
    expect(clock).toBeGreaterThan(5000); expect(joined()).toEqual([]);
    r.wall(); await p.go(900, undefined, 1); r.clear();
    expect(r.crashes).toBe(1);
    // It lies there, then it is back, and stays behind the police, who have gone on: that time does not run out.
    cop.speed = 26; r.speed = 16;
    // (The others see it where it is from the first picture on.)
    let off = 0, seen = 0;
    await p.go(COME_BACK_MS + 4500, () => { if (r.director.flow.crashed) return; for (const x of [cop, far]) if (x.session.remotes[you].visible) { seen++; off = Math.max(off, Math.abs(x.session.remotes[you].pose.pz - r.z)); } }, 1);
    expect(seen).toBeGreaterThan(300); expect(off).toBeLessThan(6);
    expect(r.director.flow.crashed).toBe(false);
    const stood = p.pages.map((x) => x.session.sight.clock(you));
    for (const [i, x] of p.pages.entries()) { expect(x.session.sight.waits(you), x.name).toBeGreaterThan(14_000); expect(x.session.sight.stands(you), x.name).toBe(true); expect(stood[i], x.name).toBeGreaterThan(clock - 500); expect(Math.abs(stood[i] - stood[0]), x.name).toBeLessThan(700); }
    // The police let them pass and are behind them again: what was left of the clock is all they have.
    let from = Number.NaN;
    const hunt = follow(cop, r);
    r.lane = ROAD.laneOffset(0, -1); // (cars can touch here)
    for (let i = 0; i < 400 && joined().length === 0; i++) { await p.go(100, () => { if (r.z < cop.z + 2) cop.speed = 8; else hunt(); }, 2); if (Number.isNaN(from) && r.session.sight.waits(you) === 0) from = r.session.runMs(); }
    expect(joined()).toEqual([{ slot: you, ms: expect.any(Number), by: cop.session.you }]);
    expect(joined()[0].ms - from).toBeLessThan(8000 - stood[p.pages.indexOf(r)] + 700);
    await p.go(600, undefined, 2);
    for (const x of p.pages) { expect(x.room.play!.chase!.joined).toEqual(joined()); expect(x.session.sight.waits(you)).toBe(0); }
  }, 60_000);

  it('R brings the police back with the runner who crashed in front of them: right behind, on the same clock, and it is no vote', async () => {
    const { cop, runners: [r, far] } = await chase(['Ann', 'Ben', 'Cem'], 25), you = r.session.you, joined = () => r.room.play!.chase!.joined;
    await p.go(9500, undefined, 3);
    r.speed = 25; far.speed = 34;
    for (let i = 0; i < 400 && !(r.session.sight.clock(you) > 4000); i++) await p.go(100, follow(cop, r), 2);
    const clock = r.session.sight.clock(you);
    expect(clock).toBeGreaterThan(4000); expect(cop.session.lostRunner).toBe(-1);
    r.wall(); await p.go(500, undefined, 1); r.clear(); await p.news(1);
    expect([cop.session.lostRunner, cop.session.voting, far.session.lostRunner]).toEqual([you, 'none', -1]);
    cop.speed = 34;
    cop.session.toggleRestart(); await p.go(300, undefined, 1); cop.session.toggleRestart();
    await p.go(700, undefined, 1); await p.news(2);
    expect(cop.me.back).toMatchObject({ with: you, far: true }); expect(cop.me.restart).toBe(false);
    r.speed = 25;
    let first = Number.NaN;
    for (let i = 0; i < 100 && joined().length === 0; i++) {
      await p.go(100, () => { const back = cop.me.back!.ms; if (cop.session.runMs() > back + 100 + LAG && !r.director.flow.crashed) { if (Number.isNaN(first)) first = r.z - cop.z; follow(cop, r)(); } }, 1);
    }
    expect(first).toBeGreaterThan(10); expect(first).toBeLessThan(45); // (behind them; a lane or a gap further where there is no room)
    expect(joined()).toEqual([{ slot: you, ms: expect.any(Number), by: cop.session.you }]);
    expect(joined()[0].ms - cop.me.back!.ms).toBeLessThan(8000 - clock + 1500);
    expect([cop.crashes, r.crashes]).toEqual([0, 1]);
  }, 60_000);

  it.each([[300, false], [700, false], [300, true]] as const)('R on a slow line, %i ms one way (the police crash while they wait for the runner: %s)', async (ms, crashes) => {
    const { cop, runners: [r, far] } = await chase(['Ann', 'Ben', 'Cem'], 25), you = r.session.you, joined = () => r.room.play!.chase!.joined;
    p.world.rtc.delayMs = p.world.roomMs = ms;
    await p.go(9500, undefined, 3);
    r.speed = 25; far.speed = 34;
    for (let i = 0; i < 400 && !(cop.session.sight.clock(you) > 4000); i++) await p.go(100, follow(cop, r), 2);
    r.wall(); await p.go(500, undefined, 1); r.clear();
    for (let i = 0; i < 30 && cop.session.lostRunner !== you; i++) await p.go(100, undefined, 1);
    expect(cop.session.lostRunner).toBe(you);
    cop.speed = 34;
    cop.session.toggleRestart();
    while (!(cop.session.runMs() > (cop.me.back?.ms ?? Infinity))) { if (crashes && cop.me.back) r.on = false; await p.go(50, undefined, 1); }
    expect(cop.me.back).toMatchObject({ with: you, far: true });
    if (crashes) { cop.wall(); await p.go(600, undefined, 1); cop.clear(); expect(cop.crashes).toBe(1); r.on = true; await p.go(600, undefined, 1); }
    r.speed = 25;
    await p.go(2500, () => { if (!cop.director.flow.crashed && cop.z < r.z) follow(cop, r)(); }, 1);
    expect(cop.director.flow.crashed).toBe(false);
    if (crashes) { expect(cop.me.status).toBe('driving'); expect(cop.v).toBeGreaterThan(5); return; }
    expect(r.z - cop.z).toBeGreaterThan(5); expect(r.z - cop.z).toBeLessThan(60);
    for (let i = 0; i < 100 && joined().length === 0; i++) await p.go(100, follow(cop, r), 1);
    expect(joined()).toEqual([{ slot: you, ms: expect.any(Number), by: cop.session.you }]);
    // (Everybody sees the police car there, not where it was.)
    expect(Math.abs(far.session.remotes[cop.session.you].pose.pz - cop.z)).toBeLessThan(30);
  }, 90_000);

  it('police who come back to the others from far behind drive on until the leap, for a runner as for whoever sits in the car', async () => {
    const { cop, runners } = await chase(['Ann', 'Ben', 'Cem', 'Dan'], 30), [r, far, rider] = runners, you = cop.session.you;
    rider.session.leaveCar(); await p.go(1000 + 2 * LAG, undefined, 3);
    rider.session.chooseRole('passenger', { car: you, seat: 1 });
    r.speed = 32; far.speed = 36;
    await p.go(10_000, undefined, 3);
    expect([rider.session.viewMode, rider.session.watchedCar]).toEqual(['ride', you]);
    cop.speed = 6;
    for (let i = 0; i < 300 && !cop.session.farBehind; i++) await p.go(100, undefined, 3);
    cop.speed = 32;
    cop.session.toggleRestart();
    const seen = [r, rider].map((x) => ({ x, hidden: 0, leaps: 0, last: Number.NaN, worst: 0 }));
    await p.go(4500 + 4 * LAG, () => {
      for (const s of seen) {
        const q = s.x.session.remotes[you];
        if (!q.visible) { s.hidden++; continue; }
        const step = Math.abs(q.pose.pz - s.last);
        if (step > 60) s.leaps++; else if (step > s.worst) s.worst = step;
        s.last = q.pose.pz;
      }
    }, 1);
    expect(cop.me.back).toMatchObject({ life: 1, far: true });
    for (const s of seen) { expect([s.hidden, s.leaps], s.x.name).toEqual([0, 1]); expect(s.worst, s.x.name).toBeLessThan(3); expect(Math.abs(s.last - cop.z), s.x.name).toBeLessThan(15 + LAG / 10); }
  }, 90_000);

  it('police cars stay police cars until the results are there', async () => {
    const { cop, runners: [r] } = await chase(['Ann', 'Ben'], 28);
    await p.go(13_000, undefined, 3);
    r.session.leaveCar();
    let after = 0;
    await p.go(30_000, () => {
      for (const x of p.pages) if (x.session.inEpilogue) { after++; expect(x.session.policeMask).toBe(1 << cop.session.you); }
    }, 3);
    expect(after).toBeGreaterThan(20);
    for (const x of p.pages) expect([x.room.phase, x.session.inEpilogue, x.session.policeMask]).toEqual(['lobby', false, 0]);
    expect(cop.me.wins).toBe(1);
  }, 60_000);

  it('left far behind, R brings the police back to the others; pressed twice it is no vote for a restart', async () => {
    const { cop, runners: [r] } = await chase(['Ann', 'Ben'], 32);
    await p.go(11_000, undefined, 3);
    cop.speed = 6;
    await p.go(9000, undefined, 3);
    expect(r.z - cop.z).toBeGreaterThan(reachOf('normal').far);
    expect(cop.session.farBehind).toBe(true);
    expect(r.session.farBehind).toBe(false);
    expect([cop.session.voting, r.session.voting]).toEqual(['none', 'now']); // (the run menu has no button for a vote then)
    cop.speed = 32;
    cop.session.toggleRestart();
    await p.go(300, undefined, 2);
    expect(cop.session.voting).toBe('none'); // (on the way back)
    cop.session.toggleRestart();
    await p.go(2500, undefined, 2);
    expect(cop.me.restart).toBe(false);
    expect(r.z - cop.z).toBeGreaterThan(120);
    expect(r.z - cop.z).toBeLessThan(270);
    expect(r.session.remotes[cop.session.you].visible).toBe(true);
    expect(r.director.wrecks.hasPlayer(cop.session.you)).toBe(false);
    await p.go(2000, undefined, 2);
    expect(cop.session.voting).toBe('now');
  }, 60_000);
});
