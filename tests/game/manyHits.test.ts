// Forty cars hit in one life of a car, with whole pages in the real room: the driver, a friend and somebody who joins late see the same
// wrecks, and none of the forty is on the road for anybody.
import { afterEach, beforeAll, expect, it } from 'vitest';
import { CRUISE } from '../../src/game/race';
import { MAX_CLAIMS_PER_DRIVER } from '../../src/net/protocol';
import { initPhysics } from '../../src/physics/physics';
import { Page, Party } from './pages';

beforeAll(async () => { await initPhysics(); });
let p: Party;
afterEach(() => { p.dispose(); });

it('the driver, a friend and a late one have the same wrecks after forty hits in one life', async () => {
  p = new Party();
  const [ann, ben] = await p.start({ ...CRUISE }, ['Ann', 'Ben']), HITS = 40, FIRST = 700_000;
  for (const x of [ann, ben]) x.speed = 20;
  await p.go(3000, undefined, 3);
  const lie = (x: Page) => Array.from({ length: x.director.wrecks.trafficCount }, (_, i) => x.director.wrecks.trafficAt(i).id).sort((a, b) => a - b);
  for (let i = 0; i < HITS; i++) {
    const at = ann.sim.snapshot.carCurr;
    // (Every other one is told a little late: in the order of their times they are another row than in the one the room hears of them.)
    expect(ann.session.sendClaim(FIRST + i, ann.session.runMs() - (i % 2) * 400, { px: at.x, py: 0.6, pz: ann.z + 5, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 20, wx: 0, wy: 0, wz: 0 })).toBe(true);
    await p.go(250, undefined, 3);
  }
  const cem = new Page(p.world, 'Cem');
  p.pages.push(cem);
  await p.go(6000, undefined, 3);
  expect(cem.session.viewing || cem.session.viewMode === 'none').toBe(true);
  const last = Array.from({ length: MAX_CLAIMS_PER_DRIVER }, (_, i) => FIRST + HITS - MAX_CLAIMS_PER_DRIVER + i);
  for (const x of [ann, ben, cem]) {
    expect(lie(x), x.name).toEqual(last);
    for (let i = 0; i < HITS; i++) expect(x.director.wrecks.isClaimed(FIRST + i) && x.sim.snapshot.removedIds.has(FIRST + i), `${x.name} ${i}`).toBe(true);
  }
  // One more: the oldest goes for all three.
  const at = ann.sim.snapshot.carCurr;
  ann.session.sendClaim(FIRST + HITS, ann.session.runMs(), { px: at.x, py: 0.6, pz: ann.z + 5, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 20, wx: 0, wy: 0, wz: 0 });
  await p.go(4000, undefined, 3);
  for (const x of [ann, ben, cem]) expect(lie(x), x.name).toEqual([...last.slice(1), FIRST + HITS]);
}, 60_000);
