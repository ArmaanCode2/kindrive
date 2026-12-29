// Two Drivers in the room: the teams, hearts and seats it shares with Co-pilot (copilot.test.ts), and what is different: nobody at the pedals.
import { describe, expect, it } from 'vitest';
import { PEDALS_BURST, PEDALS_PER_SECOND } from '../../server/room';
import { BLIND_BACK_MS, GUIDE_AWAY_MS } from '../../src/game/copilot';
import { choiceOf, gateZ, startZ } from '../../src/game/race';
import { CAR_STATE_BYTES, CAR_STATE_TYPE, type CrashReport } from '../../src/net/protocol';
import { encodePedals, PEDALS_BYTES } from '../../src/net/pedalFrames';
import { Harness, type Sock } from './harness';

function frameAt(z: number, runMs: number, v: number): ArrayBuffer {
  const b = new Uint8Array(CAR_STATE_BYTES), dv = new DataView(b.buffer);
  b[0] = CAR_STATE_TYPE;
  dv.setInt32(1, Math.round(runMs), true); dv.setInt32(13, Math.round(z * 100), true); dv.setInt16(17, 60, true); dv.setInt16(27, Math.round(v * 100), true);
  return b.buffer;
}

class Evening {
  readonly h = new Harness();
  readonly socks: Sock[];
  readonly z: number[]; readonly v: number[];
  constructor(n: number, race = choiceOf('duo', 3)) {
    this.socks = Array.from({ length: n }, () => this.h.join());
    this.z = this.socks.map((_, i) => startZ(i)); this.v = this.socks.map(() => 0);
    this.h.send(this.socks[0], { t: 'race', race });
  }
  get room() { return this.h.room.snapshot()!; }
  get runMs(): number { return this.h.t - this.room.run!.t0; }
  p(i: number) { return this.room.players.find((q) => q.id === i)!; }
  start(): this {
    this.h.advance(11_000);
    for (const s of this.socks) this.h.send(s, { t: 'ready', ready: true });
    expect(this.room.phase).toBe('running'); this.h.toT0(); this.z.forEach((_, i) => { this.z[i] = startZ(i); });
    return this;
  }
  /** Time goes on: the drivers say where they are, and the pages of the others that they are there (not those of `dead`). */
  pass(ms: number, dead: readonly number[] = []): void {
    for (let left = ms; left > 0 && this.room.phase === 'running'; left -= 200) {
      const dt = Math.min(200, left); this.h.advance(dt);
      for (const q of this.room.players) if (this.room.phase === 'running' && q.status === 'driving' && q.connected) { this.z[q.id] += (this.v[q.id] * dt) / 1000; this.h.frameFrom(this.socks[q.id], frameAt(this.z[q.id], this.runMs, this.v[q.id])); }
      if (this.room.phase === 'running' && left % 2000 < 200) for (const q of this.room.players) if (q.status !== 'driving' && q.connected && !dead.includes(q.id)) this.h.send(this.socks[q.id], { t: 'ping', t1: left });
      this.h.sync();
    }
  }
  crash(i: number, life = 0, more: object = {}): void {
    const state: CrashReport = { px: 0, py: 0.6, pz: this.z[i], qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: this.v[i], wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 };
    this.h.send(this.socks[i], { t: 'crash', runMs: this.runMs, state, ...(life > 0 ? { life } : {}), ...more });
  }
  finish(i: number): void { this.z[i] = gateZ(3) + 1; this.h.frameFrom(this.socks[i], frameAt(this.z[i], this.runMs, 30)); this.h.send(this.socks[i], { t: 'finish', runMs: this.runMs }); }
}

/** The one in the back (slot 2) looks away, or comes back. */
const hide2 = (e: Evening, paused: boolean): void => { e.h.send(e.socks[2], { t: 'pause', paused }); };

/** Full gas, or what is said. */
function pedals(seq: number, runId: number, brake = 0): ArrayBuffer {
  const v = new DataView(new ArrayBuffer(PEDALS_BYTES));
  encodePedals(seq, runId, { throttle: brake > 0 ? 0 : 1, brake, handbrake: false }, v);
  return v.buffer as ArrayBuffer;
}

describe('the pedals through the room', () => {
  /** Who got how many since the last time. */
  const heard = (e: Evening): number[] => e.socks.map((s) => { const n = s.binaries.filter((b) => b.length === PEDALS_BYTES).length; s.clear(); return n; });
  const run = (e: Evening): number => e.room.run!.runId;

  it('go to the driver of that car alone, and only from its front seat', () => {
    const e = new Evening(5).start(); heard(e); // (Ann and Ben with Eve in the back; Cem and Dan)
    e.h.frameFrom(e.socks[1], pedals(1, run(e))); expect(heard(e)).toEqual([1, 0, 0, 0, 0]);
    e.h.frameFrom(e.socks[3], pedals(1, run(e))); expect(heard(e)).toEqual([0, 0, 1, 0, 0]);
    for (const i of [0, 2, 4]) e.h.frameFrom(e.socks[i], pedals(1, run(e)));
    expect(heard(e)).toEqual([0, 0, 0, 0, 0]);
  });

  it('exactly as they came', () => {
    const e = new Evening(2).start(); e.socks[0].clear();
    e.h.frameFrom(e.socks[1], pedals(700, run(e), 0.5));
    expect(e.socks[0].binaries.map((b) => [...b])).toEqual([[...new Uint8Array(pedals(700, run(e), 0.5))]]);
  });

  it('not of another run, not of another kind, not in the lobby', () => {
    const e = new Evening(2); e.h.frameFrom(e.socks[1], pedals(1, 1)); expect(heard(e)).toEqual([0, 0]);
    e.start(); heard(e);
    e.h.frameFrom(e.socks[1], pedals(1, run(e) + 1));
    const odd = pedals(1, run(e)); new Uint8Array(odd)[0] = 9; e.h.frameFrom(e.socks[1], odd);
    expect(heard(e)).toEqual([0, 0]);
    expect(e.socks.every((s) => s.closed === null)).toBe(true);
  });

  it('no more than a page sends, and too many close nothing', () => {
    const e = new Evening(2).start(); heard(e);
    for (let i = 0; i < 30; i++) { e.h.advance(33); e.h.frameFrom(e.socks[1], pedals(i, run(e))); }
    const n = heard(e)[0];
    expect(n).toBeGreaterThanOrEqual(10); expect(n).toBeLessThanOrEqual(PEDALS_PER_SECOND + PEDALS_BURST);
    expect(e.socks[1].closed).toBeNull();
  });

  it('none in any other mode', () => {
    const e = new Evening(2, choiceOf('copilot', 3)).start(); heard(e);
    expect(e.p(1).seat).toEqual({ car: 0, seat: 1 });
    e.h.frameFrom(e.socks[1], pedals(1, run(e))); expect(heard(e)).toEqual([0, 0]);
  });
});

describe('a hidden page has no feet', () => {
  const hide = (e: Evening, i: number, paused = true): void => { e.h.send(e.socks[i], { t: 'pause', paused }); };

  it('everybody hears whom the game waits for, and after ten seconds it is over for all', () => {
    const e = new Evening(5).start(); e.v[0] = e.v[2] = 30; e.pass(2000); expect(e.room.play!.stop).toBeUndefined();
    const at = e.runMs; hide(e, 1); e.pass(400); expect(e.room.play!.stop!.id).toBe(1); expect(e.room.play!.stop!.at).toBeCloseTo(at + GUIDE_AWAY_MS, -2);
    e.pass(GUIDE_AWAY_MS - 1000); expect(e.room.phase).toBe('running'); expect(e.p(1).seat).toEqual({ car: 0, seat: 1 });
    e.pass(1200); expect(e.room.phase).toBe('lobby');
    expect(e.room.results!.map((r) => [r.outcome, r.by])).toEqual([['stopped', 1], ['stopped', 1]]); expect(e.room.players.some((q) => q.wins)).toBe(false);
  });

  it('back in time: it goes on, and nothing is waited for', () => {
    const e = new Evening(3).start(); e.v[0] = 30; e.pass(2000); hide(e, 1); e.pass(9000); hide(e, 1, false); e.pass(300);
    expect(e.room.play!.stop).toBeUndefined(); e.pass(15_000); expect(e.room.phase).toBe('running');
  });

  it('a page that falls silent is waited for as well, and no longer once it is heard of again', () => {
    const e = new Evening(3).start(); e.v[0] = 30; e.pass(2000); const at = e.runMs;
    for (let i = 0; i < 28; i++) { e.h.advance(200); for (const k of [1, 2]) e.h.send(e.socks[k], { t: 'ping', t1: i }); e.h.sync(); } // (Ann is connected, but nothing comes from there)
    expect(e.p(0).status).toBe('paused'); expect(e.room.play!.stop!.id).toBe(0); expect(e.room.play!.stop!.at).toBeCloseTo(at + GUIDE_AWAY_MS, -2);
    e.h.frameFrom(e.socks[0], frameAt(e.z[0], e.runMs, 30)); e.h.sync(); expect(e.p(0).status).toBe('driving'); expect(e.room.play!.stop).toBeUndefined();
    e.pass(15_000); expect(e.room.phase).toBe('running');
  });

  it('a room that slept through both: it names whoever was gone first', () => {
    const e = new Evening(4).start(); e.v[0] = e.v[2] = 30; e.pass(2000); e.h.drop(e.socks[2]); e.h.advance(1000); e.h.drop(e.socks[0]); for (const k of [1, 3]) e.h.send(e.socks[k], { t: 'ping', t1: 1 });
    e.h.t += 20_000; e.h.room.alarm(); e.h.sync(); expect(e.room.phase).toBe('lobby'); expect(e.room.results!.map((r) => r.by)).toEqual([2, 2]);
  });

  it('a dead line that nobody has closed: whoever has the pedals or rides along is missed all the same', () => {
    for (const i of [1, 2]) {
      const e = new Evening(3).start(); e.v[0] = 30; e.pass(2000); const at = e.runMs; e.pass(8000, [i]);
      expect(e.p(i).connected).toBe(true); expect(e.room.play!.stop!.id).toBe(i); expect(Math.abs(e.room.play!.stop!.at - at - GUIDE_AWAY_MS)).toBeLessThan(2500);
      e.h.send(e.socks[i], { t: 'ping', t1: 1 }); e.h.sync(); expect(e.room.play!.stop).toBeUndefined(); // (heard of again)
      e.pass(14_000, [i]); expect(e.room.phase).toBe('lobby'); expect(e.room.results!.map((r) => [r.outcome, r.by])).toEqual([['stopped', i]]);
    }
  });

  it('whoever left the back seat to watch, and then the room, is missed by nobody', () => {
    const e = new Evening(3).start(); e.v[0] = 30; e.pass(2000);
    e.h.send(e.socks[2], { t: 'role', role: 'spectator' }); e.pass(1000); expect(e.p(2).status).toBe('spectating'); e.h.drop(e.socks[2]); e.pass(70_000);
    expect(e.room.players.map((q) => q.id)).toEqual([0, 1]); expect(e.room.phase).toBe('running'); expect(e.room.play!.duo![0].crew).toEqual([0, 1]);
  });

  it('the one in the back may look away; whoever steers may not', () => {
    const e = new Evening(3).start(); e.v[0] = 30; e.pass(2000); hide(e, 2); e.pass(15_000); expect(e.room.phase).toBe('running');
    hide(e, 0); e.pass(9500); expect(e.room.play!.stop!.id).toBe(0); expect(e.room.phase).toBe('running'); e.h.advance(1000); e.h.room.alarm(); e.h.sync(); expect(e.room.phase).toBe('lobby');
  });

  it('a short look at something else costs nothing', () => {
    const e = new Evening(3).start(); e.v[0] = 30; e.pass(2000);
    for (let i = 0; i < 4; i++) { hide(e, 1); e.pass(6000); hide(e, 1, false); e.pass(1000); }
    expect(e.p(1).seat).toEqual({ car: 0, seat: 1 });
  });

  it('the ten seconds begin with the start: whoever looked away before it still has the pedals', () => {
    const e = new Evening(2); e.h.advance(11_000);
    e.h.send(e.socks[1], { t: 'ready', ready: true }); hide(e, 1); e.h.advance(15_000);
    e.h.send(e.socks[0], { t: 'ready', ready: true }); expect(e.room.phase).toBe('running');
    e.h.toT0(); e.z.forEach((_, i) => { e.z[i] = startZ(i); }); e.pass(3000); expect(e.room.phase).toBe('running');
    hide(e, 1, false); e.pass(15_000); expect(e.room.phase).toBe('running');
  });

  it('"I am here again" is never lost, however often they go back and forth', () => {
    const e = new Evening(3).start(); e.v[0] = 30; e.pass(2000);
    for (let i = 0; i < 12; i++) { hide(e, 1); hide(e, 1, false); }
    e.pass(GUIDE_AWAY_MS + 2000); expect(e.p(1).seat).toEqual({ car: 0, seat: 1 });
  });

  it('a room that slept in between knows it, too', () => {
    const e = new Evening(2).start(); e.v[0] = 30; e.pass(2000);
    hide(e, 1); e.pass(5000); e.h.hibernate(e.socks); e.pass(4000); expect(e.room.phase).toBe('running');
    e.pass(1600); expect(e.room.phase).toBe('lobby');
  });

  it('a guide of Co-pilot may look away as long as they like', () => {
    const e = new Evening(3, choiceOf('copilot', 5)).start(); e.v[0] = 30; e.pass(2000);
    hide(e, 1); e.pass(3 * GUIDE_AWAY_MS); expect(e.p(1).seat).toEqual({ car: 0, seat: 1 }); expect(e.room.play!.blind![0].alone).toBeUndefined();
  });
});

describe('Two Drivers in the room', () => {
  it('seats everybody in teams, a third one in the back, and nobody is blind', () => {
    const e = new Evening(5).start();
    expect(e.room.play).toEqual({ duo: [{ slot: 0, hits: 0, crew: [0, 1, 4] }, { slot: 2, hits: 0, crew: [2, 3] }] });
  });

  it('a hit costs a heart and 5 seconds, the third one is the end', () => {
    const e = new Evening(4).start(); e.v[0] = e.v[2] = 40; e.pass(3000);
    for (let life = 0; life < 3; life++) {
      const at = e.runMs; e.crash(0, life);
      expect(e.room.play!.duo![0].hits).toBe(life + 1);
      if (life < 2) { expect(e.p(0).back!.ms).toBeCloseTo(at + BLIND_BACK_MS, -1); e.pass(8000); }
    }
    expect(e.p(0).status).toBe('out');
    expect(e.p(2).status).toBe('driving');
  });

  it('a lost connection: whoever it is, and wherever they sit', () => {
    for (const i of [0, 1, 4]) {
      const e = new Evening(5).start(); e.v[0] = e.v[2] = 30; e.pass(2000); e.h.drop(e.socks[i]);
      e.pass(GUIDE_AWAY_MS - 600); expect([e.room.phase, e.room.play!.stop!.id]).toEqual(['running', i]);
      e.pass(1200); expect(e.room.phase).toBe('lobby'); expect(e.room.results!.every((r) => r.outcome === 'stopped' && r.by === i)).toBe(true);
    }
  });

  it('a page that is opened again in time goes on where it was', () => {
    const e = new Evening(2).start(); e.v[0] = 30; e.pass(2000); e.h.drop(e.socks[1]); e.pass(8000); e.socks[1] = e.h.join('p1'); e.pass(5000);
    expect(e.room.phase).toBe('running'); expect(e.room.play!.stop).toBeUndefined(); expect(e.p(1)).toMatchObject({ connected: true, seat: { car: 0, seat: 1 } });
  });

  it('also at the last moment, however long before the loss their page had said something', () => {
    const e = new Evening(3).start(); e.v[0] = 30; e.pass(2000); e.h.drop(e.socks[1]); e.pass(9600); expect(e.room.phase).toBe('running');
    e.socks[1] = e.h.join('p1'); e.pass(4000); expect(e.room.phase).toBe('running'); expect(e.room.play!.stop).toBeUndefined();
  });

  it('a newcomer in the place of a driver who is out disturbs nobody', () => {
    const e = new Evening(4).start(); e.v[0] = e.v[2] = 20; e.pass(3000);
    for (let life = 0; life < 3; life++) { e.crash(0, life); e.pass(8000); }
    expect(e.p(0).status).toBe('out'); e.h.drop(e.socks[0]); e.pass(62_000); expect(e.room.players.some((q) => q.id === 0)).toBe(false);
    e.socks[0] = e.h.join('new'); expect(e.p(0).status).toBe('waiting'); e.pass(8000); expect(e.room.phase).toBe('running');
    e.socks[2].clear(); e.h.send(e.socks[2], { t: 'ping', t1: 1 }); expect(e.socks[2].last('pong')).toBeDefined(); expect(e.p(2).status).toBe('driving');
  });

  it('whoever looked away in the back, with a page that slept, does not end it by coming back', () => {
    const e = new Evening(3).start(); e.v[0] = 30; e.pass(2000); hide2(e, true); e.pass(20_000, [2]); expect(e.room.phase).toBe('running');
    hide2(e, false); e.pass(3000); expect(e.room.phase).toBe('running'); expect(e.room.play!.stop).toBeUndefined();
  });

  it('whoever gives up the pedals for a back seat ends it, as the question says', () => {
    const e = new Evening(2).start(); e.v[0] = 30; e.pass(2000); e.h.send(e.socks[1], { t: 'role', role: 'passenger', seat: { car: 0, seat: 2 } }); e.pass(300);
    expect(e.room.phase).toBe('lobby'); expect(e.room.results!.map((r) => [r.outcome, r.by])).toEqual([['stopped', 1]]);
  });

  it('a page that spoke in the countdown still has its five seconds after the start', () => {
    const e = new Evening(2); e.h.advance(11_000); for (const s of e.socks) e.h.send(s, { t: 'ready', ready: true }); e.h.advance(500); e.h.send(e.socks[1], { t: 'ping', t1: 1 });
    e.h.toT0(); e.z.forEach((_, i) => { e.z[i] = startZ(i); }); e.pass(4600, [1]); expect(e.room.play!.stop).toBeUndefined(); e.pass(1000, [1]); expect(e.room.play!.stop!.id).toBe(1);
  });

  it('whoever leaves the car does not come back: it is over at once', () => {
    const e = new Evening(4).start(); e.v[0] = e.v[2] = 30; e.pass(2000); e.h.send(e.socks[0], { t: 'leaveCar' }); e.pass(300);
    expect(e.room.phase).toBe('lobby'); expect(e.room.results!.map((r) => r.outcome)).toEqual(['stopped', 'stopped']); expect(e.room.players.some((q) => q.wins)).toBe(false);
  });

  it('a team that is through has won all the same, and one out of hearts keeps nobody waiting', () => {
    const e = new Evening(4).start(); e.v[0] = 50; e.v[2] = 10; e.pass(75_000 - e.runMs); e.finish(0); expect(e.p(0).finish).toBeGreaterThan(0);
    e.h.drop(e.socks[1]); e.pass(12_000); expect(e.room.phase).toBe('running'); // (theirs is over)
    e.h.drop(e.socks[3]); e.pass(GUIDE_AWAY_MS + 600); expect(e.p(2).status).toBe('out'); e.pass(8000); expect(e.room.phase).toBe('lobby'); // (the first ones roll out)
    expect(e.room.results!.map((r) => [r.id, r.outcome])).toEqual([[0, 'finished'], [2, 'stopped']]); expect(e.p(0).wins).toBe(1);
    const f = new Evening(4).start(); f.v[0] = f.v[2] = 30; f.pass(3000);
    for (let life = 0; life < 3; life++) { f.crash(0, life); f.pass(8000); }
    f.h.drop(f.socks[1]); f.pass(15_000); expect(f.room.phase).toBe('running');
    f.h.drop(f.socks[3]); f.pass(GUIDE_AWAY_MS + 600); expect(f.room.phase).toBe('lobby'); expect(f.room.players.some((q) => q.wins)).toBe(false);
  });

  it('the first team at the gate wins, everybody in it, and the seats move on', () => {
    const e = new Evening(4).start(); e.v[0] = e.v[2] = 40; e.pass(75_000); e.finish(2); e.pass(1000); e.finish(0); e.pass(8000);
    expect(e.room.phase).toBe('lobby');
    expect(e.room.results!.map((r) => r.id)).toEqual([2, 0]);
    expect([0, 1, 2, 3].map((i) => e.p(i).wins)).toEqual([undefined, undefined, 1, 1]);
    expect(e.p(1).role).toBe('driver');
    expect(e.p(0).seat).toEqual({ car: 1, seat: 1 });
  });

  it('what each of them did before a crash goes to everybody', () => {
    const e = new Evening(2).start(); e.v[0] = 40; e.pass(3000);
    e.h.sync(); e.crash(0, 0, { did: { gas: 100, brake: 0, wheel: -40 } });
    expect(JSON.stringify(e.socks[1].sent)).toContain('did');
  });
});
