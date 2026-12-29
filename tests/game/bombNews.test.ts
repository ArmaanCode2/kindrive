// What is said in a round of Pass the Bomb: to a driver, a rider and a watcher; each once, one at a time.
import { describe, expect, it } from 'vitest';
import { draw, endHold, newBomb, pass, type BombState } from '../../src/game/bomb';
import { BombNews, NEED_MS, SOON_MS, type BombSeen } from '../../src/game/bombNews';

const NAMES = ['Ann', 'Ben', 'Cem', 'Dia'];
type Seen = { -readonly [K in keyof BombSeen]: BombSeen[K] } & { x: number[]; z: number[] };

/** Somebody's page: the picture is `late` ms in the past, and there is one every 50 ms. */
function page(you: number, over: Partial<Seen> = {}, late = 0) {
  const said: { at: number; big: string; small: string; sure: boolean }[] = [], sounds: string[] = [];
  const news = new BombNews({ tell: (big, small, sure) => { said.push({ at: s.now, big, small, sure }); }, sound: (n) => { sounds.push(n); } });
  const s: Seen = {
    b: null, runId: 1, t: 0, now: 0, you, me: you, part: 'driver', still: 0b111, down: 0, away: 0, x: [0, 4, 8], z: [1000, 1080, 700], leapTo: -1, key: 'R',
    name: (i) => NAMES[i], far: (m) => `${Math.round(m)} m`, ...over,
  };
  const run = (b: BombState | null, from: number, to: number): void => { for (let t = from; t < to; t += 50) { s.b = b; s.t = t - late; s.now = 100_000 + t; news.frame(s); } };
  return { s, news, said, sounds, run, sign: news.sign, get big() { return said.map((m) => m.big); }, get last() { const m = said[said.length - 1]; return m ? `${m.big} | ${m.small}` : ''; } };
}
/** No message comes while the one before is still needed, unless it is about whoever reads it; and none comes twice. */
function calm(p: ReturnType<typeof page>): void {
  for (let i = 1; i < p.said.length; i++) if (!p.said[i].sure) expect(p.said[i].at - p.said[i - 1].at, p.said[i].big).toBeGreaterThanOrEqual(NEED_MS);
  const all = p.said.map((m) => `${m.big} | ${m.small}`); expect(new Set(all).size).toBe(all.length);
}

/** Ben is drawn, gives it to Ann, she to Cem, who blows up; then Ann is drawn and blows up: Ben wins. */
function round(pages: ReturnType<typeof page>[]): void {
  const b = newBomb(3), all = (from: number, to: number): void => { for (const p of pages) p.run(b, from, to); };
  all(-3000, 5000); draw(b, 1, 5000); all(5000, 12_000); pass(b, 0, 12_000); all(12_000, 20_000); pass(b, 2, 20_000); all(20_000, 44_200);
  endHold(b, 44_200, true); all(44_200, 44_600); for (const p of pages) p.s.still = 0b011; all(44_600, 49_200);
  draw(b, 0, 49_200); all(49_200, 79_300); endHold(b, 79_300, true); b.won = 1; b.next = null; for (const p of pages) p.s.still = 0b010; all(79_300, 86_000);
}

describe('a whole round', () => {
  it('for a driver who gets it, gives it on, and goes out in the end', () => {
    const p = page(0); round([p]); calm(p);
    expect(p.big).toEqual(['Ben has the bomb', 'Ben gave you the bomb', 'You passed it to Cem', 'Cem blew up', 'The next bomb is yours', 'The bomb went off', 'Ben wins']);
    expect(p.said[1].small).toBe('Hit somebody else. Hitting back only after 3 s'); expect(p.said[3].small).toBe('The bomb came from you. 2 are left'); expect(p.said[5].small).toBe('You are out');
    expect(p.said.map((m) => m.sure)).toEqual([false, true, false, false, true, true, false]); expect(p.sounds).toEqual(['over', 'go']);
  });
  it('for the one who wins', () => {
    const p = page(1); p.s.z = [1000, 5000, 700]; round([p]); calm(p);
    expect(p.big).toEqual(['You have the bomb!', 'You passed it to Ann', 'Cem has the bomb now', 'Cem blew up', 'Ann gets the next bomb', 'Ann blew up', 'You win!'].flatMap((t, i) => (i === 1 ? ['Nobody is ahead', t] : [t])));
    expect(p.said.find((m) => m.big === 'Nobody is ahead')!.small).toBe('R puts you behind Ann');
    expect(p.last).toBe('You win! | You are the last one left'); expect(p.sounds).toEqual(['go']);
  });
  it('for a rider and for a watcher, whose picture is later: the same story, and how far it is from the car they see', () => {
    const rider = page(3, { me: 1, part: 'rider' }, 150), watcher = page(3, { me: 2, part: 'watcher' }, 200); round([rider, watcher]);
    for (const p of [rider, watcher]) {
      calm(p); expect(p.big).toEqual(['Ben has the bomb', 'Ann has the bomb now', 'Cem has the bomb now', 'Cem blew up', 'Ann gets the next bomb', 'Ann blew up', 'Ben wins']);
      expect(p.said.every((m) => !m.sure)).toBe(true);
    }
    expect(rider.said[1].small).toBe('From Ben, 80 m behind you'); expect(watcher.said[1].small).toBe('From Ben, 300 m ahead of Cem'); expect(rider.said[3].small).toBe('The bomb came from Ann. 2 are left');
    expect(rider.said[0].at - 105_000).toBeGreaterThanOrEqual(150);
  });
  it('and nothing at all in a mode without a bomb', () => { const p = page(0); p.run(null, 0, 60_000); expect(p.said).toEqual([]); expect(p.sounds).toEqual([]); expect(p.sign.on).toBe(false); });
});

describe('who gets it lying there or hidden', () => {
  /** Ben has the bomb since 5 s; Ann gets it at 12 s. */
  const lies = (p: ReturnType<typeof page>, down: number): BombState => { const b = newBomb(3); draw(b, 1, 5000); p.run(b, 0, 12_000); p.s.down = down; p.run(b, 12_000, 12_150); pass(b, 0, 12_000); p.run(b, 12_150, 15_000); return b; };
  it('learns the rule once, and the sign goes on saying whose the bomb is', () => {
    const p = page(0), b = lies(p, 0b001);
    expect(p.last).toBe('Ben gave you the bomb | A crash in front of it does not save you'); expect(p.said[p.said.length - 1].sure).toBe(true);
    expect([p.sign.on, p.sign.mine, p.sign.who, p.sign.where]).toEqual([true, true, 'You have the bomb', 'Back soon. The timer runs on']);
    p.s.down = 0; pass(b, 1, 16_000); p.run(b, 15_000, 20_000); p.s.down = 1; pass(b, 0, 20_000); p.run(b, 20_000, 22_000);
    expect(p.last).toBe('Ben gave you the bomb | The timer runs on until you are back');
  });
  it('whoever gave it hears that the crash did not help', () => { const p = page(1); lies(p, 0b001); expect(p.last).toBe('You passed it to Ann | Their crash did not save them'); });
  it('whoever hid the page is told when they come back, however long ago it was', () => {
    const p = page(0), b = newBomb(3); draw(b, 1, 5000); p.run(b, 0, 12_000); pass(b, 0, 12_500); p.run(b, 20_000, 21_000);
    expect(p.last).toBe('Ben gave you the bomb | Hiding the page does not save you');
  });
});

describe('one at a time', () => {
  it('what is about us comes at once, what is not waits; and whatever was overtaken is left out', () => {
    const p = page(0), b = newBomb(3); p.run(b, 0, 5000); draw(b, 1, 5000); p.run(b, 5000, 5300); pass(b, 0, 5300); p.run(b, 5300, 5400);
    expect(p.big).toEqual(['Ben has the bomb', 'Ben gave you the bomb']);
    const q = page(0), c = newBomb(3); q.run(c, 0, 5000); draw(c, 1, 5000); q.run(c, 5000, 5300); pass(c, 2, 5300); q.run(c, 5300, 5600); pass(c, 1, 8400); q.run(c, 8400, 12_000);
    expect(q.big).toEqual(['Ben has the bomb', 'Ben has the bomb now']); calm(q);
  });
  it('two left: they may hit back, and after a pass one gets away', () => {
    const p = page(0, { still: 0b011 }), b = newBomb(2); p.run(b, 0, 5000); draw(b, 1, 5000); p.run(b, 5000, 9000); pass(b, 0, 9000); p.run(b, 9000, 9100); expect(p.last).toBe('Ben gave you the bomb | You can hit back in 3 s');
    const q = page(1, { still: 0b011 }), c = newBomb(2); q.run(c, 0, 5000); draw(c, 1, 5000); q.run(c, 5000, 9000); pass(c, 0, 9000); q.run(c, 9000, 9100); expect(q.last).toBe('You passed it to Ann | Get away: they can hit back in 3 s');
  });
  it('somebody leaves with it; but nobody "leaves" who has won with it', () => {
    const p = page(0), b = newBomb(3); draw(b, 1, 5000); p.run(b, 4000, 9000); p.s.still = 0b101; endHold(b, 9000, false); p.run(b, 9000, 9100); expect(p.last).toBe('Ben left with the bomb | 2 are left');
    const q = page(0, { still: 0b011 }), c = newBomb(2); draw(c, 0, 5000); q.run(c, 4000, 9000); q.s.still = 1; endHold(c, 9000, false); c.next = null; c.won = 0; q.run(c, 9000, 11_000); expect(q.big[q.big.length - 1]).toBe('You win!'); expect(q.big).not.toContain('Ann left with the bomb');
  });
  it('whoever comes in the middle hears nothing old, and another run begins anew', () => {
    const p = page(0), b = newBomb(3); draw(b, 1, 5000); p.run(b, 14_000, 16_000); expect(p.said).toEqual([]); expect(p.sign.who).toBe('Ben has the bomb');
    p.run(null, 16_000, 17_000); p.s.runId = 2; const c = newBomb(3); draw(c, 1, 5000); p.run(c, 4000, 6000); expect(p.big).toEqual(['Ben has the bomb']);
  });
});

describe('hints', () => {
  it('too soon to hit back: when the two are inside each other, once for each pass', () => {
    const p = page(0), b = newBomb(3); p.run(b, 0, 5000); draw(b, 1, 5000); p.run(b, 5000, 9000); pass(b, 0, 9000); p.s.x = [0, 0.5, 8]; p.s.z = [1000, 1002, 1500]; p.run(b, 9000, 12_000);
    expect(p.big.filter((t) => t === 'Too soon!')).toHaveLength(1); expect(p.last).toMatch(/^Too soon! \| You can hit Ben in [12] s$/);
  });
  it('the others brake or dodge; and a runner learns what to do when it is right behind', () => {
    const p = page(1); p.s.z = [1120, 1080, 700]; const b = newBomb(3); draw(b, 1, 5000); p.run(b, 4000, 20_000); expect(p.big).toEqual(['You have the bomb!', 'They will brake or dodge']);
    const q = page(0); q.s.z = [1120, 1080, 700]; q.run(b, 4000, 20_000); expect(q.big).toEqual(['Ben has the bomb', 'The bomb is behind you']); expect(q.last).toContain('A crash does not save you');
  });
  it('none while one lies there, and none about R when somebody is ahead', () => {
    const p = page(1, { down: 0b010 }); p.s.z = [500, 1080, 700]; const b = newBomb(3); draw(b, 1, 5000); p.run(b, 4000, 15_000); expect(p.big).toEqual(['You have the bomb!']);
    const q = page(1); q.s.z = [1230, 1080, 700]; q.run(b, 4000, 15_000); expect(q.big).toEqual(['You have the bomb!']);
  });
});

describe('the sign', () => {
  it('announces the first one, then says who has it, how far, and on which side', () => {
    const p = page(0), b = newBomb(3); p.run(b, 0, 5000 - SOON_MS); expect(p.sign.on).toBe(false);
    p.run(b, 5000 - SOON_MS, 5000); expect([p.sign.on, p.sign.wait, p.sign.who]).toEqual([true, true, 'First bomb']);
    draw(b, 1, 5000); p.run(b, 5000, 6000); expect([p.sign.wait, p.sign.mine, p.sign.who, p.sign.where, p.sign.mark, p.sign.markFar]).toEqual([false, false, 'Ben has the bomb', '80 m ahead of you', 'Ben', '80 m ahead']);
    p.s.z = [1000, 917, 700]; p.run(b, 6000, 6200); expect([p.sign.where, p.sign.markFar]).toEqual(['85 m behind you', '85 m behind']);
    p.s.z = [1000, 1003, 700]; p.run(b, 6200, 6400); expect(p.sign.where).toBe('Right beside you');
    p.s.z = [1000, Number.NaN, 700]; p.s.down = 0b010; p.run(b, 6400, 6600); expect([p.sign.where, p.sign.mark]).toEqual(['Crashed. The timer runs on', '']);
  });
  it('tells whoever has it whom to go after, or what R does', () => {
    const p = page(1), b = newBomb(3); draw(b, 1, 5000); p.s.z = [1140, 1080, 700]; p.run(b, 5000, 6000); expect([p.sign.mine, p.sign.who, p.sign.where, p.sign.mark]).toEqual([true, 'You have the bomb', 'Ann is 60 m ahead', '']);
    p.s.z = [1000, 1080, 700]; p.run(b, 6000, 6200); expect(p.sign.where).toBe('R: back behind Ann');
    p.s.leapTo = 0; p.run(b, 6200, 6400); expect(p.sign.where).toBe('Soon behind Ann');
  });
  it('whoever gave it knows how long they are safe; a watcher has no edges', () => {
    const p = page(1), b = newBomb(3); draw(b, 1, 5000); p.run(b, 4000, 9000); pass(b, 0, 9000); p.run(b, 9000, 9100); expect(p.sign.where).toBe('Safe from them for 3 s'); p.run(b, 9100, 12_200); expect(p.sign.where).toBe('80 m behind you');
    const w = page(3, { me: 0, part: 'watcher' }); w.run(b, 9500, 10_000); expect([w.sign.on, w.sign.mine, w.sign.mark]).toEqual([true, false, '']);
  });
  it('is gone once somebody has won', () => { const p = page(0), b = newBomb(2); draw(b, 1, 5000); p.run(b, 5000, 6000); endHold(b, 6000, true); b.next = null; b.won = 0; p.run(b, 6000, 7000); expect(p.sign.on).toBe(false); });
});

describe('wrecks and the end', () => {
  it('a wreck ahead is nobody to hit: R is named, as the room has it', () => {
    const p = page(1); p.s.z = [500, 1000, 1080]; p.s.down = 0b100; const b = newBomb(3); draw(b, 1, 5000); p.run(b, 4000, 20_000);
    expect(p.sign.where).toContain('Ann'); expect(p.big).toContain('Nobody is ahead'); expect(p.big).not.toContain('They will brake or dodge');
  });
  it('nor is a hidden page, unless there is nobody else', () => {
    const p = page(1); p.s.z = [500, 1000, 1080]; p.s.away = 0b100; const b = newBomb(3); draw(b, 1, 5000); p.run(b, 4000, 9000); expect(p.sign.where).toContain('Ann');
    p.s.away = 0b101; p.run(b, 9000, 9200); expect(p.sign.where).toContain('Cem');
  });
  it('the last bang leaves one, also when the room is back in the lobby already', () => {
    const p = page(1), b = newBomb(2); draw(b, 0, 5000); p.run(b, 4000, 35_000);
    endHold(b, 35_200, true); b.won = 1; b.next = null; p.s.still = 0; p.run(b, 35_200, 36_000);
    expect(p.said.find((m) => m.big === 'Ann blew up')!.small).toBe('One is left');
  });
});

describe('ten minutes', () => {
  it('the last minute is said once, and in the end all who are left have won', () => {
    const pages = [0, 1, 2].map((you) => page(you)), b = newBomb(3); draw(b, 0, 530_000); b.holds[0].zero = 600_000;
    for (const p of pages) p.run(b, 529_000, 600_100);
    endHold(b, 600_200, true); b.won = 1; b.tied = 0b110; b.next = null; for (const p of pages) { p.s.still = 0; p.run(b, 600_200, 606_000); }
    for (const p of pages) expect(p.big.filter((t) => t === 'One minute left')).toHaveLength(1);
    expect(pages[0].last).toBe('Time is up | Ben and Cem win'); expect(pages[1].last).toBe('You win! | Time is up. So does Cem'); expect(pages[2].last).toBe('You win! | Time is up. So does Ben');
    expect(pages[1].said.find((m) => m.big === 'Ann blew up')!.small).toBe('2 are left');
  });
});
