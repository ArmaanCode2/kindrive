// Co-pilot with whole pages: real cars, links and room. Who is blind when, taps from page to page, hits, the peek, a guide who goes.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Tap } from '../../src/game/copilot';
import { choiceOf } from '../../src/game/race';
import { initPhysics } from '../../src/physics/physics';
import { specOf } from '../../src/vehicle/cars';
import { Party, type Page } from './pages';

beforeAll(async () => { await initPhysics(); });
let p: Party;
afterEach(() => { p.dispose(); });

/** Ann drives, Ben guides, Cem sits in the back: some seconds into the run. */
async function team(names = ['Ann', 'Ben', 'Cem'], links: (name: string) => boolean = () => true): Promise<Page[]> {
  p = new Party();
  await p.start(choiceOf('copilot', 5), names, links);
  p.pages[0].speed = 25;
  await p.go(6000, undefined, 3);
  return p.pages;
}

describe('co-pilot, whole pages', () => {
  it('the driver is blind and sees from the seat alone, the guide sees everything from anywhere, the one in the back from the seat', async () => {
    const [ann, ben, cem] = await team();
    expect([ann, ben, cem].map((x) => x.session.blindfold)).toEqual([true, false, false]);
    expect([ann, ben, cem].map((x) => x.session.guiding)).toEqual([false, true, false]);
    expect([ann, ben, cem].map((x) => x.session.seatOnly)).toEqual([true, false, true]);
    for (const x of [ann, ben, cem]) expect(x.session.team).toEqual({ slot: ann.session.you, hits: 0, crew: [0, 1, 2] });
    expect(ann.sim.car.spec).toBe(specOf(ann.sim.car.id, 'blind')); expect(ben.session.viewMode).toBe('ride');
    ann.speed = 60; await p.go(25_000, undefined, 3); expect(ann.v * 3.6).toBeLessThan(204); expect(ann.v * 3.6).toBeGreaterThan(180); // no faster than 200 km/h
  }, 60_000);

  it.each([['straight from page to page', true], ['through the room without a direct link', false]] as const)('taps arrive %s, only the guide\'s, and not too many', async (_, direct) => {
    const [ann, ben, cem] = await team(['Ann', 'Ben', 'Cem'], () => direct), felt: Tap[] = [], wrong: Tap[] = [];
    ann.session.onTap = (w) => felt.push(w); ben.session.onTap = cem.session.onTap = (w) => wrong.push(w);
    expect(cem.session.tap('left')).toBe(false); expect(ann.session.tap('left')).toBe(false);
    for (const w of ['left', 'right', 'faster', 'brake'] as const) { expect(ben.session.tap(w)).toBe(true); expect(ben.session.tap(w)).toBe(false); await p.go(400); }
    await p.news(2); expect(felt).toEqual(['left', 'right', 'faster', 'brake']); expect(wrong).toEqual([]);
  }, 60_000);

  it('a hard hit costs a heart, the same car goes on with the same people, and after the third it is over', async () => {
    const [ann, ben] = await team(['Ann', 'Ben']);
    for (let hit = 1; hit <= 3; hit++) {
      expect(ann.session.comesBack).toBe(hit < 3); // (known before the hit: the page shows the right thing at once)
      ann.wall(); await p.go(5000, undefined, 3); ann.clear(); expect(ann.crashes).toBe(hit);
      if (hit === 3) break; // (nobody else is on the road: the run ends with it)
      expect(ann.session.blind![0].hits).toBe(hit);
      expect(ann.session.comesBack).toBe(true); await p.go(9000, undefined, 3);
      expect(ann.me.status).toBe('driving'); expect(ann.v).toBeGreaterThan(10); expect(ann.session.blindfold).toBe(true); expect(ben.session.guiding).toBe(true); expect(ben.session.watchedCar).toBe(ann.session.you);
    }
    await p.go(4000, undefined, 3); expect(ann.room.phase).toBe('lobby'); expect(ann.room.results![0]).toMatchObject({ outcome: 'crashed', with: [{ id: ben.session.you, nickname: 'Ben' }] });
    // The seats have moved on: Ben drives next, Ann guides.
    expect(ben.me.role).toBe('driver'); expect(ann.me.seat).toEqual({ car: ben.session.you, seat: 1 });
  }, 90_000);

  it('one peek, and the cloth comes off when nobody is there to guide', async () => {
    const [ann, ben] = await team(['Ann', 'Ben']);
    expect(ben.session.peek()).toBe(false); expect(ann.session.peek()).toBe(true); expect(ann.session.peek()).toBe(false); await p.go(600); await p.news(2); expect(ben.session.blind![0].peek).toBeGreaterThan(5000); expect(ann.session.peek()).toBe(false);
    ben.session.chooseRole('spectator'); await p.go(800); await p.news(2); expect(ann.session.team!.alone).toBe(true); expect([ann.session.blindfold, ann.session.seatOnly, ann.session.driving]).toEqual([false, false, true]);
  }, 60_000);

  it('nothing to see from a wreck; and a guide who goes while it lies there does not keep the car down', async () => {
    const [ann, ben] = await team(['Ann', 'Ben']); ann.wall(); await p.go(1500, undefined, 3); ann.clear(); expect(ann.session.peek()).toBe(false); expect(ann.session.comesBack).toBe(true);
    ben.session.chooseRole('spectator'); await p.go(1000, undefined, 3); await p.news(1); expect(ann.session.team!.alone).toBe(true); expect(ann.session.comesBack).toBe(true); await p.go(4200, undefined, 3); /* (a ghost still: it does not look out for the traffic) */ expect(ann.v).toBeGreaterThan(10); expect(ann.session.comesBack).toBe(false);
  }, 60_000);

  it('a peek without a connection is none; one that is on its way when it goes is told again', async () => {
    const [ann, ben] = await team(['Ann', 'Ben']); const down = (): void => { for (const s of p.world.sockets) if (s.sock.name === 'Ann' && !s.ws.closing) s.ws.cut(); };
    down(); await p.go(100); expect(ann.session.peek()).toBe(false); await p.go(6000, undefined, 3); expect(ann.session.peek()).toBe(true); down(); await p.go(8000, undefined, 3); expect(ben.session.blind![0].peek).toBeGreaterThan(0);
  }, 60_000);

  it('nobody is tapped in a race', async () => {
    p = new Party(); await p.start(choiceOf('race', 5), ['Ann', 'Ben']); const [ann, ben] = p.pages; let felt = 0; ann.session.onTap = () => { felt++; }; await p.go(2000, undefined, 3);
    ben.session.chooseRole('passenger', { car: ann.session.you, seat: 1 }); await p.go(1500, undefined, 3); expect(ben.session.tap('left')).toBe(false); (ann.session as unknown as { tapped(from: number, way: string): void }).tapped(ben.session.you, 'left'); expect(felt).toBe(0);
  }, 60_000);
});
