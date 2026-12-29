// Two Drivers in the room: the teams, hearts and seats it shares with Co-pilot (copilot.test.ts), and what is different: nobody at the pedals.
import { describe, expect, it } from 'vitest';
import { BLIND_BACK_MS, GUIDE_AWAY_MS } from '../../src/game/copilot';
import { choiceOf, gateZ, startZ } from '../../src/game/race';
import { CAR_STATE_BYTES, CAR_STATE_TYPE, type CrashReport } from '../../src/net/protocol';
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
  constructor(n: number) {
    this.socks = Array.from({ length: n }, () => this.h.join());
    this.z = this.socks.map((_, i) => startZ(i)); this.v = this.socks.map(() => 0);
    this.h.send(this.socks[0], { t: 'race', race: choiceOf('duo', 3) });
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
  pass(ms: number): void {
    for (let left = ms; left > 0 && this.room.phase === 'running'; left -= 200) {
      const dt = Math.min(200, left); this.h.advance(dt);
      for (const q of this.room.players) if (this.room.phase === 'running' && q.status === 'driving' && q.connected) { this.z[q.id] += (this.v[q.id] * dt) / 1000; this.h.frameFrom(this.socks[q.id], frameAt(this.z[q.id], this.runMs, this.v[q.id])); }
      this.h.sync();
    }
  }
  crash(i: number, life = 0, more: object = {}): void {
    const state: CrashReport = { px: 0, py: 0.6, pz: this.z[i], qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: this.v[i], wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 };
    this.h.send(this.socks[i], { t: 'crash', runMs: this.runMs, state, ...(life > 0 ? { life } : {}), ...more });
  }
  finish(i: number): void { this.z[i] = gateZ(3) + 1; this.h.frameFrom(this.socks[i], frameAt(this.z[i], this.runMs, 30)); this.h.send(this.socks[i], { t: 'finish', runMs: this.runMs }); }
}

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

  it('nobody at the pedals: the one from the back moves up, and after that the car drives on without a place', () => {
    const e = new Evening(3).start(); e.v[0] = 40; e.pass(2000);
    e.h.drop(e.socks[1]); e.pass(GUIDE_AWAY_MS + 400);
    expect(e.p(2).seat).toEqual({ car: 0, seat: 1 });
    e.h.drop(e.socks[2]); e.pass(GUIDE_AWAY_MS + 400);
    expect(e.room.play!.duo![0].alone).toBe(true);
    expect(e.room.raceEnds).toBeUndefined(); // (it is still on its way)
    expect(e.p(0).status).toBe('driving');
    e.pass(75_000 - e.runMs); e.finish(0);
    expect(e.p(0).finish).toBeGreaterThan(0);
    e.pass(8000);
    expect(e.room.results![0]).toMatchObject({ id: 0, outcome: 'alone' });
    expect(e.room.players.some((q) => q.wins)).toBe(false);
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
