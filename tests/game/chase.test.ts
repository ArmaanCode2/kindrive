// The rules of the police chase (game/chase.ts): who is police when, what counts as right behind somebody, and the clock.
import { describe, expect, it } from 'vitest';
import { behind, CATCH_KEPT_MS, CATCH_MS, CatchClocks, catchesFrom, ChaseTrack, FRESH_MS, HEAD_START_MS, isPolice, policeFor, reachOf, TOOK_OVER, WITH_MS, type ChaseState } from '../../src/game/chase';
import { ChaseSight } from '../../src/game/chaseSight';
import type { RemoteCar } from '../../src/game/multiplayer';
import { choiceOf, compareResults, winnersOf } from '../../src/game/race';
import type { SimSnapshot } from '../../src/game/snapshot';
import type { PlayerInfo } from '../../src/net/protocol';
import { specOf, DRIVING } from '../../src/vehicle/cars';

const chase = (first: number, ...joined: ChaseState['joined']): ChaseState => ({ first, runners: 2, joined });

describe('who is police', () => {
  it('one of up to four, two of more', () => { expect([2, 4, 5, 8].map(policeFor)).toEqual([1, 1, 2, 2]); });

  it('from the start, or from the moment they joined', () => {
    const c = chase(0b10, { slot: 3, ms: 30_000, by: 1 });
    expect([isPolice(c, 1, -3000), isPolice(c, 3, 29_999), isPolice(c, 3, 30_000), isPolice(c, 0, 99_999)]).toEqual([true, false, true, false]);
    expect([catchesFrom(chase(0, { slot: 2, ms: 1000, by: TOOK_OVER }), 2), catchesFrom(chase(0, { slot: 2, ms: 40_000, by: TOOK_OVER }), 2)]).toEqual([HEAD_START_MS + FRESH_MS, 40_000 + FRESH_MS]);
    expect([catchesFrom(c, 1), catchesFrom(c, 3), catchesFrom(c, 0)]).toEqual([HEAD_START_MS, 30_000 + FRESH_MS, Infinity]);
  });
});

describe('right behind', () => {
  it('up to 30 m, about a lane to the side, along the road wherever it leads', () => {
    for (const a of [0, 0.4, -0.5]) {
      const at = (along: number, side: number) => behind(0, 0, 40 * Math.sin(a), 40 * Math.cos(a), along * Math.sin(a) + side * Math.cos(a), along * Math.cos(a) - side * Math.sin(a), 40 * Math.sin(a), 40 * Math.cos(a));
      expect(at(20, 0)).toBeCloseTo(20, 6);
      expect(at(29, 4)).toBeCloseTo(29, 6);
      expect(at(31, 0)).toBe(-1);
      expect(at(15, 5.5)).toBe(-1); // two lanes over
      expect(at(-3, 0)).toBe(-1); // in front of them
    }
  });

  it('also when the runner stands', () => {
    expect(behind(0, 0, 0, 20, 1, 12, 0, 0)).toBeCloseTo(12, 6);
    expect(behind(0, 0, 0, 0, 1, 12, 0, 0)).toBeCloseTo(Math.hypot(1, 12), 6);
  });
});

describe('the clock', () => {
  it('runs while somebody is behind, waits a second, and starts over after that', () => {
    const c = new CatchClocks();
    for (let t = 0; t <= 5000; t += 200) c.step(0, t, 1);
    expect(c.ms[0]).toBe(5000);
    for (let t = 5200; t <= 6000; t += 200) c.step(0, t, -1);
    expect(c.ms[0]).toBe(5000);
    c.step(0, 6000.5, 2); // another car goes on with it
    expect(c.by[0]).toBe(2);
    for (let t = 6200; t <= 8000; t += 200) c.step(0, t, -1);
    expect(c.ms[0]).toBe(0);
  });

  it('stands while the runner is away after a crash and for 15 seconds after it, and goes on when police are behind them again', () => {
    const c = new CatchClocks(), run = (from: number, to: number, by: number): void => { for (let t = from; t <= to; t += 200) c.step(0, t, by); };
    run(0, 5000, 1);
    for (let t = 5200; t < 8800; t += 200) c.away(0, t);
    expect([c.ms[0], c.waits(0, 8600)]).toEqual([5000, CATCH_KEPT_MS]);
    run(8800, 20_000, -1);
    expect([c.ms[0], c.waits(0, 20_000)]).toEqual([5000, 8600 + CATCH_KEPT_MS - 20_000]);
    run(20_200, 21_200, 2);
    expect([c.ms[0], c.waits(0, 21_200)]).toEqual([6000, 0]);
    run(21_400, 22_200, -1);
    expect(c.ms[0]).toBe(6000);
    run(22_400, 24_000, -1); // (found and lost again: a clock like any other)
    expect([c.ms[0], c.waits(0, 24_000)]).toEqual([0, 0]);
    // Nobody was behind them: nothing waits.
    c.away(0, 24_200); c.step(0, 24_400, 1); c.step(0, 24_600, 1);
    expect(c.ms[0]).toBe(200);
  });
});

describe('a runner who stays back after a crash', () => {
  it('gains nothing by it: while all police are ahead the time does not run out', () => {
    const c = new CatchClocks(), run = (from: number, to: number, by: number, any: boolean): void => { for (let t = from; t <= to; t += 200) c.step(0, t, by, any); };
    run(0, 6000, 1, true);
    for (let t = 6200; t < 9800; t += 200) c.away(0, t);
    run(9800, 100_000, -1, false);
    expect([c.ms[0], c.stands(0, 100_000), c.waits(0, 100_000)]).toEqual([6000, true, CATCH_KEPT_MS]);
    // Past the police: from here on it does, and they have to be found.
    run(100_200, 110_000, -1, true);
    expect([c.ms[0], c.stands(0, 110_000), c.waits(0, 110_000)]).toEqual([6000, false, CATCH_KEPT_MS - 10_000]);
    run(110_200, 116_000, -1, true);
    expect(c.ms[0]).toBe(0);
  });

  it('the room sees it by the places', () => {
    // Police behind for 6 s; the runner is back 200 m behind them and stays there for a minute, then passes and has them right behind for two seconds.
    const track = new ChaseTrack(), now = chase(0b1), gone = HEAD_START_MS + 6000, again = gone + 3600, pass = again + 60_000, out: number[] = [];
    for (let t = HEAD_START_MS - 1000; t <= pass + 6000 && out.length === 0; t += 200) {
      if (t === gone) track.leave(1, gone, again);
      track.note(0, t, 0, 0.04 * t, 0, 40);
      if (t < gone) track.note(1, t, 0, 0.04 * t + 20, 0, 40); else if (t >= again) track.note(1, t, 0, 0.04 * t + (t < pass ? -200 : 20), 0, 40);
      while (track.look(now, 0, t, () => true) > 0) { for (const c of track.caught) out.push(c.ms); break; }
    }
    expect(out.length).toBe(1);
    expect(Math.abs(out[0] - pass - 2000)).toBeLessThanOrEqual(400);
  });
});

describe('police who were right behind a runner as they crashed', () => {
  const at = HEAD_START_MS, clocks = (gap?: number): { c: CatchClocks; t: number } => {
    // Police 0 and 2 behind runner 1 for 5 s, police 2 not in the last two; then the runner lies there.
    const c = new CatchClocks(gap); let t = at;
    for (; t <= at + 5000; t += 200) { c.sees(1, 0, t); if (t <= at + 3000) c.sees(1, 2, t); c.step(1, t, 0); }
    for (; t < at + 8800; t += 200) c.away(1, t);
    return { c, t };
  };
  it('may come back with them, all who were behind them at that moment and nobody else, once for each crash', () => {
    const { c, t } = clocks();
    expect([c.lost(0, t), c.lost(2, t), c.lost(3, t), clocks(3000).c.lost(2, t)]).toEqual([1, -1, -1, 1]);
    c.takes(1, 0, t);
    expect(c.lost(0, t)).toBe(-1);
    // Found, and another crash.
    for (let k = t; k <= t + 1400; k += 200) { c.sees(1, 0, k); c.step(1, k, 0); }
    expect(c.lost(0, t + 1400)).toBe(-1);
    c.away(1, t + 1600);
    expect([c.lost(0, t + 1600), c.ms[1]]).toEqual([1, 6400]);
  });

  it('until five seconds after the runner is back, and not once they have found them by themselves', () => {
    const { c, t } = clocks();
    c.step(1, t, -1, false);
    expect([c.lost(0, t + WITH_MS), c.lost(0, t + WITH_MS + 200)]).toEqual([1, -1]);
    for (let k = t + 200; k <= t + 1400; k += 200) c.step(1, k, 0);
    expect(c.lost(0, t + 1400)).toBe(-1);
  });

  it('whoever crashes themselves has their own way back', () => {
    const { c, t } = clocks();
    c.leaves(0);
    expect(c.lost(0, t)).toBe(-1);
    // The room sees it by the places: both of them are off the road.
    const track = new ChaseTrack(), now = chase(0b1), gone = at + 5000;
    for (let k = at - 1000; k <= gone + 1000; k += 200) {
      if (k === gone) track.leave(1, gone, gone + 3500);
      if (k === gone + 600) track.leave(0, k, k + 3500);
      if (k < gone + 600) track.note(0, k, 0, 0.04 * k, 0, 40);
      if (k < gone) track.note(1, k, 0, 0.04 * k + 20, 0, 40);
      track.look(now, 0, k, () => true);
      expect(track.lost(0), `${k - gone} ms`).toBe(k >= gone && k < gone + 600 ? 1 : -1);
    }
  });

  it('nobody has a clock on a runner who has none', () => {
    const c = new CatchClocks();
    c.step(1, at, -1); c.away(1, at + 200);
    expect(c.lost(0, at + 200)).toBe(-1);
  });
});

describe('what a page shows of the clocks', () => {
  it('a runner who lies there: the clock stands, however long the word of the room that they come back takes', () => {
    const c = chase(0b1), players = [0, 1].map((id) => ({ id, status: 'driving', role: 'driver' }) as unknown as PlayerInfo), sim = { carCurr: { x: 0, z: 1020 }, velocity: { x: 0, z: 40 }, originZ: 0 } as unknown as SimSnapshot;
    for (const own of [-1, 1]) {
      const sight = new ChaseSight(), remotes = [1000, 1020].map((pz) => ({ visible: true, faded: false, pose: { px: 0, pz, vx: 0, vz: 40 } }) as unknown as RemoteCar);
      for (let t = HEAD_START_MS; t <= HEAD_START_MS + 5000; t += 100) sight.look(c, players, remotes, own, sim, t, reachOf('normal'));
      remotes[1].visible = false;
      for (let t = HEAD_START_MS + 5100; t <= HEAD_START_MS + 8000; t += 100) sight.look(c, players, remotes, -1, sim, t, reachOf('normal'), 0b10);
      expect(Math.round(sight.clock(1) / 1000)).toBe(5); expect(sight.waits(1)).toBeGreaterThan(14_000); expect(sight.lost(0)).toBe(1);
    }
  });

  it('a clock that runs comes before one that only waits, however much has passed on that', () => {
    const c = chase(0b1), sight = new ChaseSight(), z = [1000, 1020, 5000], open = reachOf('normal');
    const players = [0, 1, 2].map((id) => ({ id, status: 'driving', role: 'driver' }) as unknown as PlayerInfo), remotes = z.map((pz) => ({ visible: true, faded: false, pose: { px: 0, pz, vx: 0, vz: 40 } }) as unknown as RemoteCar);
    const sim = { carCurr: { x: 0, z: 0 }, velocity: { x: 0, z: 40 }, originZ: 0 } as unknown as SimSnapshot;
    const look = (from: number, to: number): void => { for (let t = from; t <= to; t += 100) sight.look(c, players, remotes, -1, sim, t, open); };
    look(HEAD_START_MS, HEAD_START_MS + 6000);
    expect([sight.catching(0), Math.round(sight.clock(1) / 1000)]).toEqual([1, 6]);
    // Runner 1 crashes and comes back behind the police, who are after runner 2 by then.
    (players[1] as { back?: object }).back = { life: 1, ms: HEAD_START_MS + 9600, z: 0 }; remotes[1].visible = false;
    look(HEAD_START_MS + 6100, HEAD_START_MS + 9500);
    remotes[1].visible = true; remotes[1].pose.pz = 700;
    look(HEAD_START_MS + 9600, HEAD_START_MS + 12_000);
    expect([sight.catching(0), sight.waits(1) > 0, sight.stands(1)]).toEqual([1, true, true]);
    remotes[2].pose.pz = 1015;
    look(HEAD_START_MS + 12_100, HEAD_START_MS + 13_500);
    expect([sight.catching(0), sight.waits(2)]).toEqual([2, 0]);
  });
});

/** Cars at constant speed on a straight road; places five times a second, in bundles once a second, as with direct links. */
function drive(chaseNow: ChaseState, cars: { x: number; z: number; v: number; late?: number }[], until: number, there: (slot: number, t: number) => boolean = () => true, from = 9000): { slot: number; ms: number; by: number }[] {
  const track = new ChaseTrack(), caught: { slot: number; ms: number; by: number }[] = [];
  const here = (1 << cars.length) - 1;
  for (let now = from; now <= until; now += 100) {
    cars.forEach((c, i) => {
      if ((now / 100 + 3 * i) % 10 !== 0) return;
      for (let t = now - 900 - (c.late ?? 0); t <= now - (c.late ?? 0); t += 200) track.note(i, t, c.x, c.z + (c.v * t) / 1000, 0, c.v);
    });
    while (track.look(chaseNow, here, now, there) > 0) for (const c of track.caught) { caught.push({ ...c }); chaseNow.joined.push({ ...c }); }
  }
  return caught;
}

describe('a car that crashes and comes back', () => {
  it('counts where it was before until the crash, and never on the way between the two places', () => {
    const track = new ChaseTrack(), now = chase(0b1), out: number[] = [], gone = HEAD_START_MS + 5000, again = gone + 4000;
    for (let t = HEAD_START_MS - 1000; t <= again + CATCH_MS + 400 && out.length === 0; t += 200) {
      if (t === gone) track.leave(0, gone, again);
      track.note(1, t, 0, 0.04 * t, 0, 40);
      if (t < gone || t >= again) track.note(0, t, 0, 0.04 * t - 20, 0, 40);
      while (track.look(now, 0, t, () => true) > 0) { for (const c of track.caught) out.push(c.ms); break; }
    }
    // Five seconds before the crash do not count together with what comes after it.
    expect(out).toEqual([again + CATCH_MS]);
  });

  it('a runner takes the clock along: what was left of it is all they have after the crash', () => {
    const track = new ChaseTrack(), now = chase(0b1), out: number[] = [], from = HEAD_START_MS, gone = from + 5000, again = gone + 3600;
    for (let t = from - 1000; t <= again + CATCH_MS && out.length === 0; t += 200) {
      if (t === gone) track.leave(1, gone, again);
      track.note(0, t, 0, 0.04 * t - 20, 0, 40);
      if (t < gone || t >= again) track.note(1, t, 0, 0.04 * t, 0, 40);
      while (track.look(now, 0, t, () => true) > 0) { for (const c of track.caught) out.push(c.ms); break; }
    }
    expect(out.length).toBe(1);
    expect(Math.abs(out[0] - (again + CATCH_MS - 5000))).toBeLessThanOrEqual(400);
  });

  it('a catch just before the crash is known although the room looks at it later', () => {
    const track = new ChaseTrack(), now = chase(0b1), end = HEAD_START_MS + CATCH_MS + 200;
    track.look(now, 0, HEAD_START_MS - 200, () => true);
    for (let t = HEAD_START_MS - 200; t < end - 1000; t += 200) { track.note(1, t, 0, 0.04 * t, 0, 40); track.note(0, t, 0, 0.04 * t - 20, 0, 40); expect(track.look(now, 0b11, t, () => true)).toBe(0); }
    for (let t = end - 1000; t < end; t += 200) { track.note(1, t, 0, 0.04 * t, 0, 40); track.note(0, t, 0, 0.04 * t - 20, 0, 40); }
    track.leave(0, end, end + 4000);
    expect(track.look(now, 0b10, end, () => true)).toBe(1);
    expect(track.caught).toEqual([{ slot: 1, ms: HEAD_START_MS + CATCH_MS, by: 0 }]);
  });
});

describe('on a full road', () => {
  it('police count from further away and a longer gap is forgiven, for the room as for the pages', () => {
    const open = reachOf('normal'), full = reachOf('packed');
    expect([reachOf('calm'), reachOf('light')]).toEqual([open, open]);
    expect(full.within).toBeGreaterThan(open.within); expect(full.gap).toBeGreaterThan(open.gap); expect(full.far).toBeLessThan(open.far);
    for (const [reach, caught] of [[open, 0], [full, 1]] as const) {
      const track = new ChaseTrack(), now = chase(0b1); let n = 0; track.on = reach;
      for (let t = HEAD_START_MS - 1000; t <= HEAD_START_MS + CATCH_MS + 1000 && n === 0; t += 200) {
        track.note(1, t, 0, 0.04 * t, 0, 40); track.note(0, t, 0, 0.04 * t - open.within - 5, 0, 40);
        n = track.look(now, 0, t, () => true);
      }
      expect(n).toBe(caught);
    }
  });
});

describe('the room', () => {
  it('catches a runner after eight seconds, not a moment before, and the first police not in their head start', () => {
    const out = drive(chase(0b1), [{ x: 0, z: 0, v: 40 }, { x: 1, z: 20, v: 40 }], 30_000);
    expect(out).toEqual([{ slot: 1, ms: HEAD_START_MS + CATCH_MS, by: 0 }]);
  });

  it('does not catch whoever is too far away, or drives away in time', () => {
    expect(drive(chase(0b1), [{ x: 0, z: 0, v: 40 }, { x: 1, z: 45, v: 40 }], 40_000)).toEqual([]);
    expect(drive(chase(0b1), [{ x: 0, z: 0, v: 40 }, { x: 1, z: -390, v: 42 }], 60_000).length).toBe(0); // passes with 2 m/s more: 15 s in front... from 195 s on
  });

  it('a chain: whoever was caught catches the next one, after three seconds', () => {
    const out = drive(chase(0b1), [{ x: 0, z: 0, v: 40 }, { x: 1, z: 20, v: 40 }, { x: 2, z: 45, v: 40 }], 40_000);
    expect(out).toEqual([{ slot: 1, ms: 18_000, by: 0 }, { slot: 2, ms: 18_000 + FRESH_MS + CATCH_MS, by: 1 }]);
  });

  it('a car that is not there (crashed, through the gate) neither catches nor is caught', () => {
    const cars = [{ x: 0, z: 0, v: 40 }, { x: 1, z: 20, v: 40 }];
    expect(drive(chase(0b1), cars, 30_000, (s, t) => !(s === 0 && t > 12_000 && t < 20_000))).toEqual([{ slot: 1, ms: 28_000, by: 0 }]);
    expect(drive(chase(0b1), cars, 30_000, (s) => s !== 1)).toEqual([]);
  });

  it('places that come late change nothing, and a silent car stops nobody for long', () => {
    expect(drive(chase(0b1), [{ x: 0, z: 0, v: 40, late: 400 }, { x: 1, z: 20, v: 40 }], 30_000)).toEqual([{ slot: 1, ms: 18_000, by: 0 }]);
    const out = drive(chase(0b1), [{ x: 0, z: 0, v: 40 }, { x: 1, z: 20, v: 40 }, { x: 0, z: 900, v: 0, late: 1e6 }], 30_000);
    expect(out).toEqual([{ slot: 1, ms: 18_000, by: 0 }]);
  });
});

describe('cars and results', () => {
  it('all cars are the same underneath, the police clearly faster, also than the fastest car there is', () => {
    const a = specOf('swift', 'runner'), b = specOf('brz', 'runner'), c = specOf('swift', 'police');
    expect([a.topSpeed, a.mass, a.engine.torque]).toEqual([b.topSpeed, b.mass, b.engine.torque]);
    expect(c.topSpeed / a.topSpeed).toBeCloseTo(1.15, 6);
    expect(c.engine.torque / a.engine.torque).toBeCloseTo(1.45, 6);
    expect(c.topSpeed).toBeGreaterThan(Math.max(...Object.values(DRIVING).map((d) => d.topSpeed)));
    expect(c.brakes).toBeGreaterThan(a.brakes);
    expect(a).toBe(b);
    expect(specOf('brz')).toBe(DRIVING.sports);
    expect(specOf('brz', 'runner')).toBe(b);
  });

  it('whoever got away first, then how long the others lasted, then the police by their catches', () => {
    const r = (id: number, outcome: string, timeMs: number, more: object = {}) => ({ id, outcome, timeMs, distance: 1000, ...more });
    const list = [r(0, 'police', 90_000, { catches: 1 }), r(1, 'caught', 40_000), r(2, 'finished', 200_000, { raceMs: 200_000 }), r(3, 'crashed', 60_000), r(4, 'police', 90_000, { catches: 3 }), r(5, 'late', 240_000)];
    list.sort((a, b) => compareResults('chase', a, b));
    expect(list.map((x) => x.id)).toEqual([2, 5, 3, 1, 4, 0]);
    expect(winnersOf('chase', list)).toEqual([2]);
    expect(winnersOf('chase', list.filter((x) => x.id !== 2))).toEqual([4, 0]);
    // (Whoever was caught and then caught somebody has won with them.)
    expect(winnersOf('chase', list.filter((x) => x.id !== 2).map((x) => (x.id === 1 ? { ...x, catches: 1 } : x)))).toEqual([1, 4, 0]);
  });

  it('the usual gate is at 10 km', () => { expect(choiceOf('chase').km).toBe(10); expect(choiceOf('chase', 20).km).toBe(20); });
});
