// The police chase with whole pages: real cars, links and room. What each page shows and does when somebody is caught.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { reachOf } from '../../src/game/chase';
import { choiceOf } from '../../src/game/race';
import { initPhysics } from '../../src/physics/physics';
import { specOf } from '../../src/vehicle/cars';
import { Party, type Page } from './pages';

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
