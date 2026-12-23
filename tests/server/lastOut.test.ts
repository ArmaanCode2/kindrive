// Last one out in the room: who goes at a cut, what a crash around it does, the last one left, and the score of the evening.
import { describe, expect, it } from 'vitest';
import { CUT_WAIT_MS, FIRST_CUT_MS } from '../../src/game/lastOut';
import { choiceOf, RACE_ROLL_OUT_MS, startZ } from '../../src/game/race';
import { CAR_STATE_BYTES, CAR_STATE_TYPE, type CrashReport } from '../../src/net/protocol';
import { Harness, type Sock } from './harness';

function frameAt(z: number, runMs: number, v: number): ArrayBuffer {
  const b = new Uint8Array(CAR_STATE_BYTES), dv = new DataView(b.buffer);
  b[0] = CAR_STATE_TYPE;
  dv.setInt32(1, Math.round(runMs), true);
  dv.setInt32(9, 150, true);
  dv.setInt32(13, Math.round(z * 100), true);
  dv.setInt16(17, 60, true);
  dv.setInt16(27, Math.round(v * 100), true);
  return b.buffer;
}
const crashAt = (z: number, v: number): CrashReport => ({ px: 1.5, py: 0.6, pz: z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: v, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 });

/** Cars that each drive at one speed from their start, and say where they are five times a second. */
class Drive {
  readonly h = new Harness();
  readonly socks: Sock[];
  constructor(readonly speeds: number[], setup: (h: Harness, socks: Sock[]) => void = () => {}) {
    this.socks = speeds.map(() => this.h.join());
    this.h.send(this.socks[0], { t: 'race', race: choiceOf('last') });
    setup(this.h, this.socks);
    this.ready();
  }
  ready(): void {
    for (const s of this.socks) this.h.send(s, { t: 'ready', ready: true });
    expect(this.room.phase).toBe('running');
    this.h.toT0();
  }
  get room() { return this.h.room.snapshot()!; }
  get cut() { return this.room.play?.cut; }
  get runMs(): number { return this.h.t - this.room.run!.t0; }
  z(i: number, runMs = this.runMs): number { return startZ(i) + (this.speeds[i] * runMs) / 1000; }
  on(i: number): boolean { return this.room.players[i].status === 'driving'; }
  tell(i: number, runMs = this.runMs): void { this.h.frameFrom(this.socks[i], frameAt(this.z(i, runMs), runMs, this.speeds[i])); }
  /** Until run time `to`; cars in `quiet` say nothing. */
  until(to: number, quiet: number[] = []): void {
    while (this.room.phase === 'running' && this.runMs < to) {
      this.h.advance(Math.min(200, to - this.runMs));
      this.speeds.forEach((_, i) => { if (this.room.phase === 'running' && !quiet.includes(i) && this.on(i)) this.tell(i); });
    }
  }
  crash(i: number, runMs = this.runMs): void { this.h.send(this.socks[i], { t: 'crash', runMs, state: crashAt(this.z(i), this.speeds[i]) }); }
}
const status = (d: Drive) => d.room.players.map((p) => p.status);

describe('Last one out', () => {
  it('after a minute the last car goes, then the next one, and who is left has won', () => {
    const d = new Drive([40, 30, 35]), t0 = d.room.run!.t0;
    expect(d.cut).toEqual({ at: t0 + FIRST_CUT_MS, n: 0, out: -1, won: -1 });
    d.until(FIRST_CUT_MS - 1);
    expect(status(d)).toEqual(['driving', 'driving', 'driving']);
    d.until(FIRST_CUT_MS + 200);
    expect(status(d)).toEqual(['driving', 'out', 'driving']);
    expect(d.cut).toEqual({ at: t0 + FIRST_CUT_MS + 30_000, n: 1, out: 1, won: -1 }); // two are left: a short duel
    d.until(FIRST_CUT_MS + 30_200);
    expect(status(d)).toEqual(['driving', 'out', 'out']);
    expect(d.cut).toEqual({ at: null, n: 2, out: 2, won: 0 });
    expect(d.room.raceEnds).toBe(t0 + FIRST_CUT_MS + 30_000 + RACE_ROLL_OUT_MS);
    d.until(FIRST_CUT_MS + 30_200 + RACE_ROLL_OUT_MS + 400);
    const room = d.room;
    expect(room.phase).toBe('lobby');
    expect(room.play).toBeUndefined();
    expect(room.raced).toEqual(choiceOf('last'));
    expect(room.results!.map((r) => [r.id, r.outcome, r.timeMs])).toEqual([[0, 'won', expect.any(Number)], [2, 'cut', FIRST_CUT_MS + 30_000], [1, 'cut', FIRST_CUT_MS]]);
    expect(room.players.map((p) => p.wins)).toEqual([1, undefined, undefined]);
    // The next one counts on.
    d.h.advance(20_000);
    d.ready();
    d.until(FIRST_CUT_MS + 37_000);
    expect(d.room.players[0].wins).toBe(2);
  });

  it('with many cars the cuts come every half a minute, with four and three every 45 seconds', () => {
    const d = new Drive([50, 48, 46, 44, 42, 40]), at: number[] = [], t0 = d.room.run!.t0;
    for (let n = 0; d.room.phase === 'running' && d.cut?.at != null; ) {
      d.until(d.runMs + 200);
      if (d.cut && d.cut.n > n) { n = d.cut.n; at.push((d.cut.at ?? 0) > 0 ? (d.cut.at! - t0) / 1000 : 0); }
    }
    expect(at).toEqual([90, 135, 180, 210, 0]);
  });

  it('looks at where the cars were at the moment, not at whose news are older', () => {
    // Car 1 is behind, but its last word is new; car 0 is 15 m ahead and has not said anything for 0.9 s.
    const d = new Drive([30, 30]);
    d.speeds[1] = 30 - 15 / 60 - (startZ(1) - startZ(0)) / 60;
    d.until(FIRST_CUT_MS - 900);
    d.until(FIRST_CUT_MS + 100, [0]);
    expect(d.cut!.n).toBe(0); // waits for car 0
    d.h.advance(100); d.tell(0);
    expect(d.cut).toMatchObject({ n: 1, out: 1, won: 0 });
  });

  it('does not wait for ever: a car that stays silent is carried on', () => {
    const d = new Drive([40, 30, 36]);
    d.until(FIRST_CUT_MS - 200);
    d.until(FIRST_CUT_MS + CUT_WAIT_MS - 200, [2]);
    expect(d.cut!.n).toBe(0);
    d.until(FIRST_CUT_MS + CUT_WAIT_MS + 200, [2]);
    expect(d.cut).toMatchObject({ n: 1, out: 1 });
  });

  it('a crash right after the cut changes nothing: the crashed one has won, the other was last', () => {
    const d = new Drive([40, 30]);
    d.until(FIRST_CUT_MS - 100);
    d.h.advance(300); // (nobody has said a word since)
    d.crash(0, FIRST_CUT_MS + 150);
    expect(d.room.phase).toBe('lobby');
    expect(d.room.results!.map((r) => [r.id, r.outcome])).toEqual([[0, 'won'], [1, 'cut']]);
  });

  it('and a crash before it, told after it, comes first', () => {
    const d = new Drive([40, 30]);
    d.until(FIRST_CUT_MS - 100);
    d.h.advance(300);
    d.crash(0, FIRST_CUT_MS - 50);
    expect(status(d)).toEqual(['out', 'driving']);
    d.h.advance(CUT_WAIT_MS);
    d.tell(1);
    expect(d.cut).toMatchObject({ at: null, n: 0, won: 1 });
  });

  it('a crash that leaves two makes the clock short; one that leaves one ends it', () => {
    const d = new Drive([40, 35, 30]);
    d.until(10_000);
    d.crash(1);
    expect(d.cut!.at! - d.h.t).toBe(30_000);
    d.until(20_000);
    expect(d.cut!.at! - d.room.run!.t0).toBe(40_000);
    d.crash(2);
    expect(d.cut).toMatchObject({ at: null, won: -1 }); // (the other one may have crashed just before)
    d.until(20_000 + CUT_WAIT_MS + 200);
    expect(d.cut).toMatchObject({ at: null, won: 0 });
    d.crash(0); // the winner may crash as well: it has won
    expect(d.room.results!.map((r) => [r.id, r.outcome])).toEqual([[0, 'won'], [2, 'crashed'], [1, 'crashed']]);
  });

  it('whoever leaves or stands still goes at the next cut, or at once', () => {
    const d = new Drive([40, 0, 30]);
    d.until(20_000);
    d.h.send(d.socks[2], { t: 'leaveCar' });
    expect(status(d)).toEqual(['driving', 'driving', 'out']);
    d.until(50_300);
    expect(d.cut).toMatchObject({ n: 1, out: 1, won: 0 });
  });

  it('alone, one simply drives', () => {
    const d = new Drive([40]);
    expect(d.room.play).toBeUndefined();
    d.until(FIRST_CUT_MS + 5000);
    expect(status(d)).toEqual(['driving']);
  });

  it('a car that jumps ahead is not believed', () => {
    const d = new Drive([40, 38]);
    d.until(FIRST_CUT_MS - 400);
    d.h.advance(200);
    d.h.frameFrom(d.socks[1], frameAt(9000, d.runMs, 40));
    d.tell(0);
    d.h.advance(300);
    d.h.frameFrom(d.socks[1], frameAt(9010, d.runMs, 40));
    d.tell(0);
    d.h.advance(CUT_WAIT_MS); d.tell(0);
    expect(d.cut).toMatchObject({ out: 1, won: 0 });
  });

  it('two crash nearly together: whoever lasted longer has won, whichever news come first', () => {
    const d = new Drive([40, 35]);
    d.until(20_000);
    d.crash(0, d.runMs - 200);
    d.h.advance(100);
    d.crash(1, d.runMs - 400); // it crashed earlier, and is heard of later
    expect(d.room.phase).toBe('lobby');
    expect(d.room.results!.map((r) => [r.id, r.outcome])).toEqual([[0, 'won'], [1, 'crashed']]);
    expect(d.room.players[0].wins).toBe(1);
  });

  it('two from the start have the whole first minute, whoever joins, votes or loses the connection', () => {
    const d = new Drive([40, 35]), at = d.cut!.at;
    d.until(5000);
    d.h.join('late');
    d.h.send(d.socks[1], { t: 'restart', restart: true });
    d.until(6000);
    expect(d.cut!.at).toBe(at);
  });

  it('the last two have their half minute, also when the third crashes just before a cut', () => {
    const d = new Drive([40, 35, 38]);
    d.until(FIRST_CUT_MS - 5000);
    d.crash(2);
    expect(d.cut!.at! - d.h.t).toBe(30_000);
  });

  it('a rematch while the winner rolls out: the win counts', () => {
    const d = new Drive([40, 30]);
    d.until(FIRST_CUT_MS + 1000);
    expect(d.cut!.won).toBe(0);
    for (const s of d.socks) d.h.send(s, { t: 'restart', restart: true });
    expect(d.room.phase).toBe('running');
    expect(d.cut!.won).toBe(-1);
    expect(d.room.players[0].wins).toBe(1);
  });

  it('a room that wakes up over a cut asks where the cars are before it takes one', () => {
    const d = new Drive([40, 30, 35]);
    d.until(FIRST_CUT_MS - 1000);
    d.h.advance(900);
    d.h.hibernate(d.socks);
    d.h.advance(200);
    d.tell(1); d.tell(2); d.tell(0);
    expect(d.cut!.n).toBe(0);
    d.until(FIRST_CUT_MS + 6000);
    expect(d.cut).toMatchObject({ n: 1, out: 1 });
  });

  it('of the last two, whoever is not there loses', () => {
    const d = new Drive([40, 30]);
    d.until(FIRST_CUT_MS - 1000);
    d.h.drop(d.socks[0]); // the leader
    while (d.runMs < FIRST_CUT_MS + 1000) { d.h.advance(200); d.tell(1); }
    expect(d.cut).toMatchObject({ out: 0, won: 1 });
  });

  it('a page that claims a great speed is not carried far by it', () => {
    const d = new Drive([40, 38]);
    d.until(FIRST_CUT_MS - 1400);
    d.h.frameFrom(d.socks[1], frameAt(d.z(1), d.runMs, 300));
    d.until(FIRST_CUT_MS + CUT_WAIT_MS + 200, [1]);
    expect(d.cut).toMatchObject({ out: 1, won: 0 });
  });

  it('a place from the run before does not count', () => {
    const d = new Drive([40, 38]);
    d.until(FIRST_CUT_MS + 5000);
    for (const s of d.socks) d.h.send(s, { t: 'restart', restart: true });
    d.h.toT0();
    d.h.frameFrom(d.socks[0], frameAt(80, FIRST_CUT_MS + 4900, 0));
    d.until(FIRST_CUT_MS + 400);
    expect(d.cut).toMatchObject({ n: 1, out: 1, won: 0 });
  });

  it('goes on after the room was away for a moment', () => {
    const d = new Drive([40, 30, 35]);
    d.until(30_000);
    d.h.hibernate(d.socks);
    expect(d.cut).toMatchObject({ n: 0, won: -1 });
    d.until(FIRST_CUT_MS + 200);
    expect(d.cut).toMatchObject({ n: 1, out: 1 }); // (at once: it knows again which moment it waits for)
  });

  it('gets worse and worse weather when the leader left it to chance, and else what was picked', () => {
    expect(new Drive([40, 30]).room.run!.sky).toEqual({ weather: 'rising', time: 'random' });
    const d = new Drive([40, 30], (h, s) => h.send(s[0], { t: 'sky', sky: { weather: 'fog', time: 'day' } }));
    expect(d.room.run!.sky).toEqual({ weather: 'fog', time: 'day' });
    expect(d.room.sky).toEqual({ weather: 'fog', time: 'day' });
  });

  it('a new player in a freed slot starts without wins', () => {
    const d = new Drive([40, 30]);
    d.until(FIRST_CUT_MS + 7000);
    expect(d.room.players[0].wins).toBe(1);
    d.h.drop(d.socks[0]);
    d.h.idle(d.h.t + 61_000);
    d.h.join('new');
    expect(d.room.players[0].wins).toBeUndefined();
  });
});
