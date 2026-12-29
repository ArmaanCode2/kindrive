// Pass the Bomb in the room: the draw, hits, crashing and hiding in front of the bomb car, zero and the bang, R, who leaves, the end, and a
// room that slept.
import { describe, expect, it } from 'vitest';
import { FIRST_BOMB_MS, HIT_WAIT_MS, holdNow, NEXT_BOMB_MS, ROUND_MS, type BombState, type Hold } from '../../src/game/bomb';
import { choiceOf, RACE_ROLL_OUT_MS } from '../../src/game/race';
import { CAR_STATE_BYTES, CAR_STATE_TYPE, DRIVER_GRACE_MS, type CrashReport } from '../../src/net/protocol';
import { HIT_BURST } from '../../server/bombRules';
import { Harness, type Sock } from './harness';

function frameAt(x: number, z: number, runMs: number, v: number): ArrayBuffer {
  const b = new Uint8Array(CAR_STATE_BYTES), dv = new DataView(b.buffer);
  b[0] = CAR_STATE_TYPE;
  dv.setInt32(1, Math.round(runMs), true); dv.setInt32(9, Math.round(x * 100), true); dv.setInt32(13, Math.round(z * 100), true); dv.setInt16(17, 60, true); dv.setInt16(27, Math.round(v * 100), true);
  return b.buffer;
}
/** Two of the usual car, one right behind the other: bumper to bumper, m. */
const LONG = 4.265;

/** `n` players on the road, 1 km from each other, and everybody 30 m/s fast. */
class Round {
  readonly h = new Harness();
  readonly socks: Sock[];
  readonly z: number[]; readonly v: number[];
  private readonly hidden = new Set<number>();
  constructor(readonly n: number, seed = 0x9e3779b9, readonly step = 100) {
    this.h.seed = seed;
    this.socks = Array.from({ length: n }, () => this.h.join());
    this.z = this.socks.map((_, i) => 1000 * (i + 1)); this.v = this.socks.map(() => 30);
    this.h.send(this.socks[0], { t: 'race', race: choiceOf('bomb') });
    this.h.advance(11_000);
    for (const s of this.socks) this.h.send(s, { t: 'ready', ready: true });
    expect(this.room.phase).toBe('running');
    this.h.toT0();
  }
  get room() { return this.h.room.snapshot()!; }
  get runMs(): number { return this.h.t - this.room.run!.t0; }
  get bomb(): BombState { return this.room.play!.bomb!; }
  get hold(): Hold | null { return holdNow(this.bomb); }
  get last(): Hold { return this.bomb.holds[this.bomb.holds.length - 1]; }
  p(i: number) { return this.room.players.find((q) => q.id === i)!; }
  /** Time goes on; every car that is on the road says where it is. */
  pass(ms: number, who: readonly number[] = this.socks.map((_, i) => i)): this {
    for (let left = ms; left > 0 && this.room.phase === 'running'; left -= this.step) {
      const dt = Math.min(this.step, left); this.h.advance(dt);
      for (const i of who) {
        this.z[i] += (this.v[i] * dt) / 1000;
        const run = this.room.run, q = this.room.players.find((x) => x.id === i);
        if (run === null || q === undefined || !(q.status === 'driving' || q.status === 'paused') || this.hidden.has(i) || !q.connected || (q.back !== undefined && !q.back.far && this.h.t - run.t0 < q.back.ms)) continue;
        this.h.frameFrom(this.socks[i], frameAt(0, this.z[i], this.h.t - run.t0, this.v[i]));
      }
      this.h.sync();
    }
    return this;
  }
  until(runMs: number): this { return this.pass(runMs - this.runMs); }
  /** Until somebody has the bomb, and it has begun. Who, and all the others. */
  drawn(): [number, ...number[]] {
    while (this.hold === null) this.pass(this.step);
    this.until(Math.max(this.runMs, this.hold.ms) + 200);
    const h = this.hold.slot;
    return [h, ...this.socks.map((_, i) => i).filter((i) => i !== h && this.p(i).status === 'driving')];
  }
  /** The car of `i` drives so far ahead of that of `h` (its middle, m), for a moment already. */
  ahead(h: number, i: number, m: number): this { this.z[i] = this.z[h] + m; return this.pass(300); }
  hit(by: number, car: number, ms = this.runMs, push = 4, more: object = {}): void { this.h.send(this.socks[by], { t: 'hit', car, runMs: ms, push, ...more }); }
  crash(i: number, ms = this.runMs): void {
    const life = this.p(i).back?.life ?? 0;
    const state: CrashReport = { px: 0, py: 0.6, pz: this.z[i], qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: this.v[i], wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 };
    this.h.send(this.socks[i], { t: 'crash', runMs: ms, state, ...(life > 0 ? { life } : {}) });
  }
  leap(i: number): void { this.h.send(this.socks[i], { t: 'catchUp' }); }
  hide(i: number, paused = true): void { if (paused) this.hidden.add(i); else this.hidden.delete(i); this.h.send(this.socks[i], { t: 'pause', paused }); }
  leave(i: number): void { this.h.send(this.socks[i], { t: 'leaveCar' }); }
  sleep(): void { this.h.hibernate(this.socks); this.h.room.alarm(); this.h.sync(); }
  crashes(of: number, seenBy: number) { return this.socks[seenBy].all('event').flatMap((m) => (m.kind === 'crash' && m.car === of ? [m] : [])); }
  /** Until it has gone off; the page of whoever had it says how they crashed, if it does. */
  bang(says = true): Hold {
    const had = this.last;
    while (this.last.ms === had.ms && this.last.end === undefined) this.pass(this.step);
    if (says && this.p(this.last.slot).status === 'driving') this.crash(this.last.slot);
    return this.last;
  }
}

describe('the draw', () => {
  it('comes 5 s after the start, half a second ahead so that everybody knows in time; 30 s, or 20 with five or more', () => {
    for (const n of [2, 3, 5, 8]) {
      const e = new Round(n);
      expect(e.bomb).toEqual({ drivers: n, n: 0, passes: 0, holds: [], next: FIRST_BOMB_MS, won: -1 });
      e.until(4400); expect(e.hold).toBeNull();
      e.until(4600); expect(e.hold).toMatchObject({ ms: 5000, zero: n >= 5 ? 25_000 : 35_000, by: -1 });
      expect(e.bomb).toMatchObject({ n: 1, next: null });
      expect(e.h.stored!.play!.bomb).toEqual(e.bomb); // (saved at once)
    }
  });

  it('takes one by chance', () => {
    const who = new Set<number>();
    for (let k = 1; k <= 12; k++) who.add(new Round(3, k * 7_654_321, 200).drawn()[0]);
    expect(who.size).toBeGreaterThan(1);
  });

  it('alone one simply drives', () => {
    const e = new Round(1);
    e.pass(8000);
    expect(e.room.play).toBeUndefined();
    e.leap(0); e.hit(0, 0);
    expect(e.p(0).back).toBeUndefined();
  });

  it('leaves out whose page has been hidden for three seconds, not for a moment, and takes them if there is nobody else', () => {
    for (let k = 1; k <= 8; k++) {
      const e = new Round(3, k * 1_234_567);
      e.until(1000); e.hide(0); e.hide(1); e.until(4700);
      expect(e.hold!.slot).toBe(2);
    }
    const who = new Set<number>();
    for (let k = 1; k <= 12; k++) { const e = new Round(3, k * 1_234_567); e.until(4000); e.hide(0); e.hide(1); e.until(4700); who.add(e.hold!.slot); }
    expect(who.size).toBeGreaterThan(1);
    const all = new Round(2); all.until(1000); all.hide(0); all.hide(1);
    all.h.idle(all.h.t + 6000); all.h.sync(); // (nobody sends anything: the room wakes up by itself)
    expect(all.hold).not.toBeNull();
  });

  it('also takes who lies there after a crash: that is no way out', () => {
    const e = new Round(2); e.until(4300); e.crash(0); e.crash(1); e.pass(500);
    expect(e.hold).not.toBeNull();
  });
});

describe('a hit', () => {
  it('passes it on at once if the one who was hit says so, with 3 s less, counted for the giver', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.ahead(h, r, LONG + 0.2);
    const ms = e.runMs - 40; e.hit(r, h, ms, 0.4);
    expect(e.hold).toEqual({ slot: r, ms, zero: ms + 27_000, by: h });
    expect(e.bomb.passes).toBe(1);
    expect(e.h.stored!.players[h]).toMatchObject({ passes: 1, held: ms - 5000 });
    expect(e.h.stored!.play!.bomb).toEqual(e.bomb);
  });

  it('if only the bomb car felt it, waits 0.4 s and looks at the places; a graze is none', () => {
    const e = new Round(3), [h, r, far] = e.drawn(); e.ahead(h, r, LONG + 0.2);
    e.hit(h, r, e.runMs, 0.9); e.pass(600); expect(e.hold!.slot).toBe(h);
    e.hit(h, far); e.pass(600); expect(e.hold!.slot).toBe(h);
    const ms = e.runMs; e.hit(h, r, ms, 1.2);
    e.pass(HIT_WAIT_MS - 100); expect(e.hold!.slot).toBe(h);
    e.pass(200); expect(e.hold).toMatchObject({ slot: r, ms, by: h });
  });

  it('is not believed from far away, from long ago, from the future, or between two others', () => {
    const e = new Round(3), [h, r, other] = e.drawn();
    e.hit(r, h); expect(e.hold!.slot).toBe(h);
    e.ahead(h, r, LONG + 0.2); e.pass(1000);
    e.hit(r, h, e.runMs - 1600); e.hit(r, h, e.runMs + 5000); e.hit(other, r); e.hit(r, other); e.pass(600);
    expect(e.hold!.slot).toBe(h);
    e.hit(r, h, e.runMs + 30); // (a clock that is a little ahead)
    expect(e.hold).toMatchObject({ slot: r, ms: e.runMs });
  });

  it('goes to the first of two', () => {
    const e = new Round(3), [h, a, b] = e.drawn(); e.z[b] = e.z[h] - LONG - 0.2; e.ahead(h, a, LONG + 0.2);
    const ms = e.runMs; e.hit(h, b, ms - 60); e.hit(a, h, ms);
    expect(e.hold).toMatchObject({ slot: b, ms: ms - 60 });
  });

  it('does not go back for 3 s, but on to a third one at once', () => {
    const e = new Round(3), [h, r, third] = e.drawn(); e.ahead(h, r, LONG + 0.2); e.hit(r, h);
    const at = e.hold!.ms; e.pass(1000); e.hit(h, r); e.pass(600); expect(e.hold!.slot).toBe(r);
    e.until(at + 3000); e.hit(h, r); expect(e.hold).toMatchObject({ slot: h, by: r, zero: at + 3000 + 24_000 });
    e.ahead(h, third, LONG + 0.2); e.hit(third, h); expect(e.hold).toMatchObject({ slot: third, by: h });
    e.ahead(third, r, LONG + 0.2); e.hit(r, third); expect(e.hold).toMatchObject({ slot: r, by: third });
    expect(e.bomb.passes).toBe(4);
  });

  it('a crash does not undo a hit before it, and a car that lies there cannot be hit', () => {
    const e = new Round(2), [h, r] = e.drawn(); e.ahead(h, r, -LONG - 0.2); // (behind the bomb car: crashing there gives nobody the bomb)
    const ms = e.runMs; e.crash(r); e.crash(h); e.hit(h, r, ms - 50); e.pass(HIT_WAIT_MS + 200);
    expect(e.hold).toMatchObject({ slot: r, ms: ms - 50 });
    const f = new Round(2), [g, s] = f.drawn(); f.ahead(g, s, -LONG - 0.2);
    f.crash(s); f.pass(400); f.hit(g, s); f.hit(s, g); f.pass(600);
    expect(f.hold!.slot).toBe(g);
  });

  it('without a direct link two that were on top of each other have touched, if the places say so', () => {
    const e = new Round(2), [h, r] = e.drawn(); e.ahead(h, r, 3); e.pass(300);
    e.hit(h, r, e.runMs, 0, { near: true }); expect(e.hold!.slot).toBe(r);
    const f = new Round(2), [g, s] = f.drawn(); f.ahead(g, s, 12); f.hit(s, g, f.runMs, 0, { near: true }); expect(f.hold!.slot).toBe(g);
  });

  it('is not heard when written in another order: that would get round its limit', () => {
    const e = new Round(2), [h, r] = e.drawn(); e.ahead(h, r, LONG + 0.2);
    e.h.room.message(e.socks[h], `{ "t": "hit", "car": ${r}, "runMs": ${e.runMs}, "push": 5 }`); e.pass(800); expect(e.hold!.slot).toBe(h);
  });
  it('has a limit of its own, and a flood closes the socket', () => {
    const e = new Round(2), [h, r] = e.drawn();
    for (let i = 0; i < HIT_BURST + 6; i++) e.hit(h, r, e.runMs, 0.1);
    e.socks[h].clear(); e.h.send(e.socks[h], { t: 'ping', t1: 1 });
    expect(e.socks[h].last('pong')).toBeDefined();
    for (let i = 0; i < 40; i++) { e.pass(100); for (let k = 0; k < 6; k++) e.hit(h, r, e.runMs, 0.1); }
    expect(e.socks[h].closed).not.toBeNull();
    expect(e.socks[r].closed).toBeNull();
  });
});

describe('crashing or hiding right in front of the bomb car', () => {
  it('a runner who crashes no more than 30 m ahead of it gets the bomb and comes back with it, its timer running', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.ahead(h, r, 29);
    const ms = e.runMs; e.crash(r); expect(e.hold!.slot).toBe(h);
    e.pass(HIT_WAIT_MS + 100);
    expect(e.hold).toEqual({ slot: r, ms, zero: ms + 27_000, by: h });
    expect(e.p(r).status).toBe('driving'); expect(e.p(r).back!.life).toBe(1);
    e.until(ms + 5000); expect(e.hold!.slot).toBe(r);
    expect(e.bang()).toMatchObject({ slot: r, zero: ms + 27_000, bang: true });
    expect(e.h.stored!.outcomes[r]).toMatchObject({ outcome: 'bombed', by: h });
    expect(e.h.stored!.players[h]!.passes).toBe(1);
  });

  it('nor does hiding the page save anybody, by the newest places', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.ahead(h, r, 20);
    const ms = e.runMs; e.hide(r); e.pass(HIT_WAIT_MS + 100); e.hide(r, false);
    expect(e.hold).toMatchObject({ slot: r, ms, by: h });
    expect(e.bomb.passes).toBe(1);
  });

  it('not from further ahead, nor behind it', () => {
    for (const m of [31, 200, -6]) for (const way of ['crash', 'hide'] as const) {
      const e = new Round(3), [h, r] = e.drawn(); e.ahead(h, r, m); e[way](r); e.pass(700);
      expect(e.hold!.slot, `${m} m, ${way}`).toBe(h);
    }
  });

  it('not while the bomb car itself lies there, is away or in its leap', () => {
    const lies = new Round(3), [a, b] = lies.drawn(); lies.ahead(a, b, 20); lies.crash(a); lies.pass(100); lies.crash(b); lies.pass(700); expect(lies.hold!.slot).toBe(a);
    // (Its crash was the earlier one, but is told of later.)
    const late = new Round(3), [c, d] = late.drawn(); late.ahead(c, d, 20); const ms = late.runMs; late.crash(d, ms); late.crash(c, ms - 50); late.pass(700); expect(late.hold!.slot).toBe(c);
    const away = new Round(3), [f, g] = away.drawn(); away.ahead(f, g, 20); away.hide(f); away.crash(g); away.pass(700); expect(away.hold!.slot).toBe(f);
    const leaps = new Round(2), [i, k] = leaps.drawn(); leaps.ahead(i, k, 201); leaps.leap(i); expect(leaps.p(i).back!.far).toBe(true);
    leaps.z[k] = leaps.z[i] + 20; leaps.pass(300); leaps.crash(k); leaps.pass(700); expect(leaps.hold!.slot).toBe(i);
  });

  it('not within the 3 s in which they may not be hit back, nor after zero', () => {
    const e = new Round(2), [h, r] = e.drawn(); e.ahead(h, r, LONG + 0.2); e.hit(r, h); e.ahead(r, h, 20);
    e.crash(h); e.pass(700); expect(e.hold!.slot).toBe(r);
    const f = new Round(3), [g, s] = f.drawn(); f.ahead(g, s, 20); f.until(35_050); f.crash(s); f.pass(1000);
    expect(f.last).toMatchObject({ slot: g, bang: true });
  });

  it('not if the place of one of them is not known, nor for a lost connection', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.ahead(h, r, 20); e.sleep(); e.pass(200, [r]); e.crash(r); e.pass(700, [r]);
    expect(e.crashes(r, h)).toHaveLength(1); expect(e.hold!.slot).toBe(h);
    const f = new Round(3), [g, s] = f.drawn(); f.ahead(g, s, 20); f.h.drop(f.socks[s]); f.pass(700); expect(f.hold!.slot).toBe(g);
  });

  it('is one pass with the hit that was the crash, whoever tells of it and in whatever order', () => {
    for (const order of [['crash', 'own', 'other'], ['other', 'crash', 'own'], ['own', 'crash', 'other'], ['crash', 'other'], ['other', 'crash']]) {
      const e = new Round(3), [h, r] = e.drawn(); e.ahead(h, r, LONG + 0.2);
      const ms = e.runMs;
      for (const what of order) { if (what === 'crash') e.crash(r, ms + 50); else if (what === 'own') e.hit(r, h, ms); else e.hit(h, r, ms); }
      e.pass(1000);
      expect(e.bomb.passes, order.join()).toBe(1);
      expect(e.hold, order.join()).toMatchObject({ slot: r, by: h, ms });
    }
  });

  it('of several in one moment the earliest gets it, once', () => {
    const e = new Round(4), [h, a, b, c] = e.drawn(); e.z[b] = e.z[h] + 12; e.z[c] = e.z[h] + 25; e.ahead(h, a, 20);
    const ms = e.runMs; e.crash(a, ms); e.crash(b, ms - 60); e.crash(c, ms - 20); e.pass(1000);
    expect(e.bomb.passes).toBe(1);
    expect(e.hold).toMatchObject({ slot: b, ms: ms - 60 });
  });
});

describe('zero', () => {
  it('goes off as soon as everybody has been heard of from after it, and whoever had it is out', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.until(34_900); expect(e.hold!.slot).toBe(h);
    e.bang(false);
    expect(e.last).toMatchObject({ slot: h, bang: true });
    expect(e.last.end! - 35_000).toBeGreaterThanOrEqual(120); expect(e.last.end! - 35_000).toBeLessThan(400);
    expect(e.bomb.next).toBe(e.last.end! + NEXT_BOMB_MS);
    e.crash(h);
    expect(e.p(h)).toMatchObject({ status: 'out' }); expect(e.p(h).back).toBeUndefined();
    expect(e.crashes(h, r)).toHaveLength(1);
    expect(e.h.stored!.outcomes[h]).toMatchObject({ outcome: 'bombed', timeMs: 35_000, by: -1, held: 30_000 });
    e.pass(2000); expect(e.crashes(h, r)).toHaveLength(1);
  });

  it('waits no longer than 0.7 s for a page that says nothing', () => {
    const e = new Round(3), [h, r, silent] = e.drawn(); e.until(34_800); e.pass(800, [h, r]); expect(e.hold!.slot).toBe(h);
    e.pass(200, [h, r]); expect(e.last.bang).toBe(true); expect(e.p(silent).status).toBe('driving');
  });

  it('a hit from before it that is told after it counts, and one that is thought about is waited for', () => {
    const e = new Round(2), [h, r] = e.drawn(); e.ahead(h, r, LONG + 0.2); e.until(35_100); e.hit(r, h, 34_980);
    expect(e.hold).toMatchObject({ slot: r, ms: 34_980, zero: 34_980 + 27_000 });
    const f = new Round(2), [g, s] = f.drawn(); f.ahead(g, s, LONG + 0.2); f.until(35_100); f.hit(g, s, 34_980); f.pass(300);
    expect(f.last.end).toBeUndefined(); f.pass(200); expect(f.hold).toMatchObject({ slot: s, ms: 34_980 });
    const l = new Round(2), [k, m] = l.drawn(); l.ahead(k, m, LONG + 0.2); l.until(35_100); l.hit(m, k, 35_010); l.pass(200); expect(l.last).toMatchObject({ slot: k, bang: true });
  });

  it('those who ride in the car are thrown out with the driver, and watch', () => {
    const e = new Round(3), [h, r, rider] = e.drawn(); e.leave(rider); e.h.send(e.socks[rider], { t: 'role', role: 'passenger', seat: { car: h, seat: 1 } });
    expect(e.p(rider).status).toBe('riding');
    e.bang(); expect(e.crashes(h, r)[0]).toMatchObject({ occupants: [h, rider], seats: [0, 1] });
    expect(e.p(rider).status).toBe('spectating');
  });

  it('a page that never says how it blew up: the room does, 1.2 s later; nobody comes back or leaves instead', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.bang(false); e.pass(1000); expect(e.p(h).status).toBe('driving');
    e.pass(400); expect(e.p(h).status).toBe('out');
    const [c] = e.crashes(h, r); expect(c.runMs).toBe(e.last.end); expect(c.after!.vy).toBeGreaterThan(0); expect(Math.abs(c.state.pz - e.z[h])).toBeLessThan(20);
    const f = new Round(3), [g, s] = f.drawn(); f.bang(false); f.leap(g); expect(f.p(g).back).toBeUndefined(); f.leave(g);
    expect(f.h.stored!.outcomes[g]).toMatchObject({ outcome: 'bombed', timeMs: 35_000 }); expect(f.crashes(g, s)).toHaveLength(1);
  });

  it('with the page hidden or the line gone the car blows up in the same step', () => {
    for (const how of ['hide', 'drop'] as const) {
      const e = new Round(3), [h, r] = e.drawn(); e.until(30_000); if (how === 'hide') e.hide(h); else e.h.drop(e.socks[h]);
      e.bang(false); expect(e.p(h).status, how).toBe('out'); expect(e.crashes(h, r)).toHaveLength(1); expect(e.h.stored!.outcomes[h]!.outcome).toBe('bombed');
    }
  });

  it('a bomb car that crashes keeps it, its timer runs on; if it lies there at zero it is out, without a second crash', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.until(20_000); e.crash(h); e.pass(5000); expect(e.hold).toMatchObject({ slot: h, zero: 35_000 }); expect(e.p(h).back!.life).toBe(1);
    e.until(34_000); e.crash(h); e.bang(false); expect(e.p(h).status).toBe('out'); expect(e.last.end! - 35_000).toBeLessThan(400); expect(e.crashes(h, r)).toHaveLength(2);
    expect(e.h.stored!.outcomes[h]).toMatchObject({ outcome: 'bombed', timeMs: 35_000 });
  });

  it('when all of them lie there and nobody sends anything, the room wakes up by itself', () => {
    const e = new Round(2), [h, r] = e.drawn(); e.until(34_500); e.crash(r); e.crash(h);
    e.h.idle(e.h.t + 900); expect(e.last).toMatchObject({ slot: h, bang: true }); expect(e.p(h).status).toBe('out'); expect(e.bomb.won).toBe(r);
  });
});

describe('R', () => {
  it('puts the bomb car behind the nearest one if nobody is within 200 m ahead, as often as it takes', () => {
    const e = new Round(3), [h, a, b] = e.drawn(); e.z[a] = e.z[h] + 190; e.z[b] = e.z[h] - 900; e.pass(300);
    e.leap(h); expect(e.p(h).back).toBeUndefined();
    e.leap(a); expect(e.p(a).back).toBeUndefined();
    e.z[a] = e.z[h] + 950; e.pass(300);
    e.leap(h); expect(e.p(h).back).toMatchObject({ life: 1, far: true, with: b }); expect(e.p(h).back!.ms - e.runMs).toBe(1500);
    const { ms } = e.p(h).back!; e.leap(h); expect(e.p(h).back!.life).toBe(1);
    e.until(ms - 100); e.z[h] = e.z[b] - 30; e.pass(400); // (down the road, further than any car drives)
    e.z[b] = e.z[h] - 500; e.pass(200); e.leap(h); expect(e.p(h).back).toMatchObject({ life: 2, with: b });
    e.until(e.p(h).back!.ms - 100); e.z[h] = e.z[b] - LONG - 0.2; e.pass(400); e.hit(h, b); e.pass(600);
    expect(e.hold!.slot).toBe(b);
  });

  it('who lies there or is away is not who it goes to, unless there is nobody else', () => {
    const e = new Round(3), [h, a, b] = e.drawn(); e.z[a] = e.z[h] + 100; e.z[b] = e.z[h] + 700; e.pass(300); e.hide(a); e.pass(100);
    e.leap(h); expect(e.p(h).back).toMatchObject({ with: b });
    const f = new Round(2), [g, s] = f.drawn(); f.ahead(g, s, 300); f.crash(s); f.leap(g); expect(f.p(g).back).toBeUndefined();
    const k = new Round(2), [i, j] = k.drawn(); k.ahead(i, j, 300); k.hide(j); k.leap(i); expect(k.p(i).back).toMatchObject({ with: j });
  });

  it('not from zero on; a leap that is under way then ends where the car was seen last', () => {
    const e = new Round(2), [h, r] = e.drawn(); e.until(35_000); e.leap(h); expect(e.p(h).back).toBeUndefined();
    const f = new Round(2), [g, s] = f.drawn(); f.until(34_300); f.leap(g); expect(f.p(g).back!.far).toBe(true); f.bang(false);
    expect(f.p(g).status).toBe('out'); const [c] = f.crashes(g, s); expect(c).toMatchObject({ life: 1, runMs: f.last.end }); expect(Math.abs(c.state.pz - f.z[g])).toBeLessThan(20);
    expect(e.p(r).back).toBeUndefined();
  });
});

describe('who leaves', () => {
  it('takes the bomb along without a bang, and the next one is drawn 5 s later', () => {
    const e = new Round(3), [h] = e.drawn(); e.until(12_000); e.leave(h);
    expect(e.last).toMatchObject({ slot: h, end: 12_000 }); expect(e.last.bang).toBeUndefined(); expect(e.bomb.next).toBe(17_000);
    expect(e.h.stored!.outcomes[h]).toMatchObject({ outcome: 'left', held: 7000 });
    e.until(16_600); expect(e.hold).toMatchObject({ ms: 17_000, zero: 47_000, by: -1 }); expect(e.hold!.slot).not.toBe(h); expect(e.bomb).toMatchObject({ n: 2, passes: 0 });
  });

  it('a lost connection has 15 s, and the timer runs on', () => {
    const e = new Round(3), [h] = e.drawn(); e.until(10_000); e.h.drop(e.socks[h]); e.pass(DRIVER_GRACE_MS - 500); expect(e.hold!.slot).toBe(h);
    e.pass(1000); expect(e.p(h).status).toBe('out'); expect(e.last.bang).toBeUndefined(); expect(e.bomb.next).toBe(25_000 + NEXT_BOMB_MS);
    const f = new Round(3), [g] = f.drawn(); f.until(25_000); f.h.drop(f.socks[g]); f.bang(false); expect(f.h.stored!.outcomes[g]!.outcome).toBe('bombed');
  });

  it('whoever comes back in time still has it', () => {
    const e = new Round(3), [h] = e.drawn(); e.until(10_000); const { name } = e.socks[h]; e.h.drop(e.socks[h]); e.pass(5000); e.socks[h] = e.h.join(name); e.pass(1000);
    expect(e.p(h).status).toBe('driving'); expect(e.hold).toMatchObject({ slot: h, zero: 35_000 });
    expect(e.socks[h].last('welcome')!.room.play!.bomb).toEqual(e.bomb);
  });

  it('with a hit that is still thought about: it is decided first', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.ahead(h, r, LONG + 0.2); const ms = e.runMs; e.hit(h, r, ms); e.leave(h);
    expect(e.hold).toMatchObject({ slot: r, ms, by: h });
    expect(e.h.stored!.outcomes[h]).toMatchObject({ outcome: 'left', passes: 1 });
  });

  it('the last runner, between zero and the bang: the bomb goes off first, and they have won', () => {
    const e = new Round(2), [h, r] = e.drawn(); e.until(35_050); e.leave(r);
    expect(e.last).toMatchObject({ slot: h, bang: true }); expect(e.bomb.won).toBe(r);
    e.crash(h); expect(e.room.phase).toBe('lobby');
    expect(e.room.results!.map((q) => [q.id, q.outcome])).toEqual([[r, 'won'], [h, 'bombed']]);
  });
});

describe('the end', () => {
  it('the next bomb comes 5 s after the bang with a whole timer, and the last one left has won: 2, 3, 5 and 8 players', () => {
    for (const n of [2, 3, 5, 8]) {
      const e = new Round(n, 0x9e3779b9, 200), out: number[] = [];
      for (let k = 1; k < n; k++) {
        const h = e.drawn()[0]; expect(e.hold!.zero - e.hold!.ms).toBe(n >= 5 ? 20_000 : 30_000); expect(e.bomb.n).toBe(k);
        const { end } = e.bang(); out.unshift(h);
        if (k < n - 1) expect(e.bomb.next).toBe(end! + NEXT_BOMB_MS);
      }
      const { won } = e.bomb; expect(out).not.toContain(won); expect(e.bomb.next).toBeNull(); expect(e.p(won).status).toBe('driving');
      expect(e.room.raceEnds! - e.h.t).toBe(RACE_ROLL_OUT_MS);
      e.pass(RACE_ROLL_OUT_MS + 400); expect(e.room.phase).toBe('lobby');
      expect(e.room.results!.map((r) => r.id)).toEqual([won, ...out]);
      expect(e.room.results!.map((r) => r.outcome)).toEqual(['won', ...out.map(() => 'bombed')]);
      expect(e.p(won).wins).toBe(1); expect(e.room.players.filter((q) => q.wins)).toHaveLength(1);
    }
  });

  it('the results say how often, how long and from whom, also after more passes than the room keeps; a new round begins at nothing', () => {
    const e = new Round(2), [a, b] = e.drawn(); let [h, r] = [a, b];
    for (let k = 0; k < 7; k++) { e.until(Math.max(e.runMs, e.hold!.ms + 3000)); e.ahead(h, r, LONG + 0.2); e.hit(r, h); [h, r] = [r, h]; expect(e.hold).toMatchObject({ slot: h, by: r }); }
    expect(e.hold!.zero - e.hold!.ms).toBe(10_000);
    e.bang(); e.pass(RACE_ROLL_OUT_MS + 400);
    const by = new Map(e.room.results!.map((q) => [q.id, q]));
    expect(by.get(a)).toMatchObject({ passes: 4, outcome: 'won' }); expect(by.get(b)).toMatchObject({ passes: 3, outcome: 'bombed', by: a, held: 10_000 });
    e.h.advance(11_000); for (const s of e.socks) e.h.send(s, { t: 'ready', ready: true });
    expect(e.room.phase).toBe('running'); expect(e.bomb).toMatchObject({ n: 0, holds: [] });
    expect(e.h.stored!.players.slice(0, 2).map((p) => [p!.passes, p!.held])).toEqual([[undefined, undefined], [undefined, undefined]]);
  });

  it('the last one left may still have the bomb: it ends without a bang', () => {
    const e = new Round(2), [h, r] = e.drawn(); e.until(10_000); e.leave(r);
    expect(e.bomb).toMatchObject({ won: h, next: null }); expect(e.last.end).toBe(10_000); expect(e.last.bang).toBeUndefined();
    e.pass(RACE_ROLL_OUT_MS + 400); expect(e.room.results!.map((q) => [q.id, q.outcome])).toEqual([[h, 'won'], [r, 'left']]);
  });

  it('a crash of the winner changes nothing', () => {
    const e = new Round(2), [h, r] = e.drawn(); e.bang(); expect(e.bomb.won).toBe(r); e.crash(r);
    expect(e.room.phase).toBe('lobby'); expect(e.room.results!.map((q) => [q.id, q.outcome])).toEqual([[r, 'won'], [h, 'bombed']]);
  });

  it('everybody gone at the same moment: the run ends by itself, and whoever lasted longer has won', () => {
    const e = new Round(3); e.drawn(); e.until(8000); for (const s of e.socks) { e.h.drop(s); e.h.advance(100); }
    e.h.idle(e.h.t + 20_000);
    expect(e.room.phase).toBe('lobby'); expect(e.room.results!.filter((q) => q.outcome === 'won').map((q) => q.id)).toEqual([2]);
    e.h.idle(e.h.t + 2 * 60 * 60_000); expect(e.h.room.snapshot()).toBeNull();
  });
});

describe('late, asleep, and the other modes', () => {
  it('whoever comes in later sees the same bomb, and is not in the round', () => {
    const e = new Round(2); e.drawn(); e.until(12_000); const s = e.h.join();
    expect(s.last('welcome')!.room.play!.bomb).toEqual(e.bomb);
    expect(e.p(2).status).toBe('waiting');
    e.bang(); expect(e.bomb.won).toBeGreaterThanOrEqual(0); expect(e.bomb.won).toBeLessThan(2);
  });

  it('a room that slept while somebody had it: the same bomb, the timer run on, and hits are judged as before', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.ahead(h, r, LONG + 0.2); const before = e.bomb; e.sleep(); expect(e.bomb).toEqual(before);
    e.pass(400); const ms = e.runMs; e.hit(h, r, ms); e.pass(600); expect(e.hold).toMatchObject({ slot: r, ms, by: h });
    const own = new Round(3), [g, s] = own.drawn(); own.ahead(g, s, LONG + 0.2); own.sleep(); own.hit(s, g); expect(own.hold!.slot).toBe(g); own.pass(600); expect(own.hold!.slot).toBe(s);
    const f = new Round(3), [k] = f.drawn(); f.until(33_000); f.h.advance(3000); f.sleep(); expect(f.last).toMatchObject({ slot: k, bang: true, end: 36_000 });
  });

  it('a room that slept between the bang and the crash: they are out, by the bomb, and nobody draws them again', () => {
    const e = new Round(3), [h, ...others] = e.drawn(); e.bang(false); e.sleep(); expect(e.p(h).status).toBe('driving'); e.leap(h); expect(e.p(h).back).toBeUndefined();
    e.pass(1500, others); expect(e.p(h).status).toBe('out'); expect(e.h.stored!.outcomes[h]).toMatchObject({ outcome: 'bombed', timeMs: 35_000, by: -1, held: 30_000 });
    e.pass(5000); expect(others).toContain(e.hold!.slot);
    const f = new Round(2), [g, s] = f.drawn(); f.bang(false); f.h.advance(9000); f.sleep(); expect(f.bomb.won).toBe(s); expect(f.p(g).status).toBe('out');
  });

  it('a room that slept past the next draw: the new bomb has its whole timer', () => {
    const e = new Round(3); e.drawn(); e.bang(); e.pass(1000); e.h.advance(9000); e.sleep();
    expect(e.hold!.ms).toBe(e.runMs); expect(e.hold!.zero - e.hold!.ms).toBe(30_000);
  });

  it('in the other modes nothing of this happens', () => {
    const h = new Harness(), [a, b] = h.startRun(2); h.toT0(); h.advance(6000); h.drive(400, [a, b]);
    h.send(a, { t: 'hit', car: 1, runMs: 6300, push: 5 }); h.send(b, { t: 'catchUp' });
    expect(h.room.snapshot()!.play).toBeUndefined(); expect(h.player(1)!.back).toBeUndefined();
  });
});

describe('on lines of different length', () => {
  it('whoever crashes in front of a bomb car whose places come late gets the bomb as well', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.ahead(h, r, 20);
    const others = [0, 1, 2].filter((i) => i !== h); e.pass(450, others); // (nothing of the bomb car for 0.45 s: it is on its way)
    e.z[h] += 30 * 0.45; const ms = e.runMs; e.crash(r);
    expect(e.hold!.slot).toBe(h);
    e.pass(700); expect(e.hold).toMatchObject({ slot: r, by: h, ms });
  });
  it('and whoever hides', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.v[h] = 45; e.ahead(h, r, 35);
    e.pass(450, [0, 1, 2].filter((i) => i !== h)); e.z[h] += 45 * 0.45; e.hide(r); // (35 m by the last place of the bomb car, 24 m in truth)
    e.pass(700); expect(e.hold).toMatchObject({ slot: r, by: h });
  });
  it('and whoever hides, although nothing of them comes any more from a while before', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.v[h] = 45; e.ahead(h, r, 25);
    e.pass(450, [0, 1, 2].filter((i) => i !== h && i !== r)); e.z[h] += 45 * 0.45; e.z[r] += e.v[r] * 0.45; e.hide(r);
    e.pass(900); expect(e.hold).toMatchObject({ slot: r, by: h });
  });
  it('a crash after zero holds nothing up', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.until(34_400); e.ahead(h, r, 20);
    e.until(35_050); const others = [0, 1, 2].filter((i) => i !== h); e.pass(450, others); e.crash(r); e.pass(300, others);
    expect(e.last).toMatchObject({ slot: h, bang: true }); expect(e.last.end!).toBeLessThan(35_900);
  });
  it('but not if it turns out to have been far behind', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.ahead(h, r, 60);
    e.pass(450, [0, 1, 2].filter((i) => i !== h)); e.z[h] += 30 * 0.45; e.crash(r);
    e.pass(1200); expect(e.hold!.slot).toBe(h);
  });
});

describe('a bomb car that would be back just after zero', () => {
  it('is not waited for: it goes off as soon as with anybody else', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.until(31_550); e.crash(h); expect(e.p(h).back!.ms).toBeGreaterThan(34_999); expect(e.p(h).back!.ms).toBeLessThan(35_200);
    e.pass(1700 + 35_000 - e.runMs, [0, 1, 2].filter((i) => i !== h)); expect(e.last).toMatchObject({ slot: h, bang: true }); expect(e.last.end!).toBeLessThan(35_450); expect(e.p(r).status).toBe('driving');
  });
});

describe('a bomb car that was to come back just before zero', () => {
  it('but whose page is hidden blows up where it lay, for everybody', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.until(31_000); e.crash(h); const back = e.p(h).back!.ms; expect(back).toBeLessThan(35_000);
    e.pass(300); e.hide(h); const before = e.crashes(h, r).length;
    e.until(36_500); expect(e.last).toMatchObject({ slot: h, bang: true });
    expect(e.crashes(h, r)).toHaveLength(before + 1); expect(e.crashes(h, r).at(-1)).toMatchObject({ life: 1 });
  });
});

describe('a room that slept knows no last places', () => {
  it('so nothing blows up at the start of the road, whatever happened to that car before', () => {
    const e = new Round(3), [h, r] = e.drawn(); e.crash(h); e.pass(8000); expect(e.p(h).back!.ms).toBeLessThan(e.runMs);
    e.until(28_000); const before = e.crashes(h, r).length; e.hide(h); e.sleep(); e.pass(100, [r]); e.until(36_500);
    expect(e.last).toMatchObject({ slot: h, bang: true }); expect(e.p(h).status).toBe('out');
    for (const c of e.crashes(h, r).slice(before)) { expect(c.state.pz).toBeGreaterThan(500); expect(Math.hypot(c.state.qx, c.state.qy, c.state.qz, c.state.qw)).toBeCloseTo(1, 1); }
  });
});

describe('a room that wakes up late', () => {
  it('whoever had been away for too long before zero has not outlasted the bomb car', () => {
    const e = new Round(2), [h, r] = e.drawn(); e.until(14_000); e.h.drop(e.socks[r]);
    e.until(28_900); expect(e.p(r).status).toBe('paused');
    e.h.t += 35_900 - 28_900; e.h.room.alarm(); e.h.sync();
    expect(e.room.play?.bomb?.won ?? e.room.results?.find((x) => x.outcome === 'won')?.id).toBe(h);
  });
});

describe('ten minutes at the most', () => {
  /** A round at `runMs` with a fresh bomb: those before it never went off (they were passed on, at last to `h`). */
  const late = (n: number, runMs: number): [Round, number, ...number[]] => {
    const e = new Round(n); let [h, ...others] = e.drawn();
    while (e.runMs < runMs) { // (each hit lies 4 s after the one before)
      const r = others[0]; e.v.fill(30); e.ahead(h, r, LONG + 0.2); e.hit(r, h); e.z[r] += 500; [h, others] = [r, [...others.slice(1), h]]; e.until(Math.min(runMs + 1, e.runMs + 4000));
      expect(e.hold!.slot).toBe(h);
    }
    return [e, h, ...others];
  };

  it('no timer runs further: the bomb goes off then, and all who are left win', () => {
    const [e, h, ...others] = late(4, 593_000); expect(e.hold!.zero).toBe(ROUND_MS); const won = others.reduce((m, i) => m | (1 << i), 0);
    e.bang(); expect(e.last).toMatchObject({ slot: h, bang: true, zero: ROUND_MS });
    e.pass(8000); expect(e.room.phase).toBe('lobby');
    expect(e.room.results!.map((r) => [r.id, r.outcome])).toEqual([...others.sort((a, b) => a - b).map((i) => [i, 'won']), [h, 'bombed']]);
    expect(others.map((i) => e.p(i).wins)).toEqual([1, 1, 1]); expect(e.p(h).wins ?? 0).toBe(0); expect(won).toBeGreaterThan(0);
  });

  it('a pass a moment before it leaves the next one only that moment', () => {
    const [e, h, r] = late(3, 598_000); e.v.fill(30); e.ahead(h, r, LONG + 0.2); e.hit(r, h); expect(e.hold).toMatchObject({ slot: r, zero: ROUND_MS });
    e.bang(); e.pass(8000); expect(e.room.results!.filter((x) => x.outcome === 'won').map((x) => x.id)).not.toContain(r);
  });

  it('no new bomb that could not run ten seconds', () => {
    const [e, h, ...others] = late(3, 580_000); e.until(e.hold!.zero - 100); expect(e.hold!.zero).toBeGreaterThan(585_000); expect(e.hold!.zero).toBeLessThan(ROUND_MS);
    e.bang(); expect(e.last).toMatchObject({ slot: h, bang: true }); e.pass(7500); expect(e.room.phase).toBe('lobby');
    expect(e.room.results!.filter((x) => x.outcome === 'won').map((x) => x.id)).toEqual(others.sort((a, b) => a - b));
  });

  it('nor if the room comes to it late: the round is over, and nobody blows up any more', () => {
    const [e, h, ...others] = late(3, 574_000); e.until(e.hold!.zero - 100); expect(e.hold!.zero).toBeLessThan(585_000);
    e.bang(); expect(e.last).toMatchObject({ slot: h, bang: true }); e.pass(1500); e.h.t = e.room.run!.t0 + 596_000; e.h.room.alarm(); e.h.sync();
    expect(e.hold).toBeNull(); e.pass(8000); expect(e.room.phase).toBe('lobby'); expect(e.room.results!.filter((x) => x.outcome === 'bombed').map((x) => x.id)).toEqual([h]); expect(others).toHaveLength(2);
  });

  it('also when nobody looks: the room wakes up for it', () => {
    const [e, h, ...others] = late(3, 592_000); for (const i of [h, ...others]) e.hide(i);
    e.h.t += 9000; e.h.room.alarm(); e.h.sync(); expect(e.last).toMatchObject({ slot: h, bang: true }); e.h.t += 3000; e.h.room.alarm(); e.h.sync();
    expect(e.bomb.tied ?? e.room.results?.length).toBeTruthy();
  });
});
