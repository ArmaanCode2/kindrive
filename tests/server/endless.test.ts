// Endless respawns in the room: which modes have them, who picks them, what a crash costs, and what is left of the wrecks.
import { describe, expect, it } from 'vitest';
import { BLIND_BACK_MS } from '../../src/game/copilot';
import { PARTY } from '../../src/game/party';
import { choiceOf, CRUISE, endlessOf, gateZ, picksEndless, RACE_LAST_CALL_MS, startZ, type RaceChoice } from '../../src/game/race';
import { CAR_STATE_BYTES, CAR_STATE_TYPE, COME_BACK_MS, MAX_CLAIMS_PER_DRIVER, SEAT_HOLD_MS, type BodyState, type CrashReport } from '../../src/net/protocol';
import { Harness, type Sock } from './harness';

function frameAt(z: number, runMs: number, v: number): ArrayBuffer {
  const b = new Uint8Array(CAR_STATE_BYTES), dv = new DataView(b.buffer);
  b[0] = CAR_STATE_TYPE;
  dv.setInt32(1, Math.round(runMs), true); dv.setInt32(13, Math.round(z * 100), true); dv.setInt16(17, 60, true); dv.setInt16(27, Math.round(v * 100), true);
  return b.buffer;
}
const body = (z: number, v = 20): BodyState => ({ px: 0, py: 0.6, pz: z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: v, wx: 0, wy: 0, wz: 0 });

/** Drivers who go straight on, in the mode that is picked. */
class Run {
  readonly h = new Harness();
  readonly socks: Sock[];
  readonly z: number[]; readonly v: number[];
  constructor(n: number, race: RaceChoice, endless: boolean | null = true) {
    this.socks = Array.from({ length: n }, () => this.h.join());
    this.z = this.socks.map((_, i) => startZ(i)); this.v = this.socks.map(() => 40);
    this.h.send(this.socks[0], { t: 'race', race });
    if (endless !== null) this.h.send(this.socks[0], { t: 'endless', endless });
  }
  get room() { return this.h.room.snapshot()!; }
  get runMs(): number { return this.h.t - this.room.run!.t0; }
  p(i: number) { return this.room.players.find((q) => q.id === i)!; }
  start(): this {
    this.h.advance(11_000);
    for (const s of this.socks) this.h.send(s, { t: 'ready', ready: true });
    expect(this.room.phase).toBe('running'); this.h.toT0();
    return this;
  }
  pass(ms: number): void {
    for (let left = ms; left > 0 && this.room.phase === 'running'; left -= 200) {
      const dt = Math.min(200, left); this.h.advance(dt);
      for (const q of this.room.players) if (this.room.phase === 'running' && (q.status === 'driving' || q.status === 'paused')) { this.z[q.id] += (this.v[q.id] * dt) / 1000; this.h.frameFrom(this.socks[q.id], frameAt(this.z[q.id], this.runMs, this.v[q.id])); }
    }
  }
  crash(i: number, life = this.p(i).back?.life ?? 0): void {
    const state: CrashReport = { ...body(this.z[i], this.v[i]), dx: 0, dy: 0, dz: 1 };
    this.h.send(this.socks[i], { t: 'crash', runMs: this.runMs, state, ...(life > 0 ? { life } : {}) });
  }
  /** Away, and then on the road again a little behind. */
  back(i: number): void { this.z[i] -= 50 + (this.v[i] * COME_BACK_MS) / 1000; this.pass(COME_BACK_MS + 400); }
  claim(i: number, id: number, ahead = 3): void { this.h.send(this.socks[i], { t: 'claim', id, runMs: this.runMs, state: body(this.z[i] + ahead) }); }
}

describe('which runs have endless respawns', () => {
  it('a cruise, a race and Co-pilot when they are picked, a chase unless it is switched off, never a strict race or Last one out; in a party night as each mode usually is', () => {
    const cases: [RaceChoice, boolean, boolean][] = [
      [{ ...CRUISE }, true, true], [choiceOf('race', 5), true, true], [choiceOf('race', 5, true), true, false], [choiceOf('last'), true, false], [choiceOf('chase', 5), true, true], [choiceOf('copilot', 3), true, true],
      [{ ...CRUISE }, false, false], [choiceOf('chase', 5), false, false], ...PARTY.map((r): [RaceChoice, boolean, boolean] => [{ ...r }, true, r.mode === 'chase' || r.mode === 'bomb']), ...PARTY.map((r): [RaceChoice, boolean, boolean] => [{ ...r }, false, r.mode === 'chase' || r.mode === 'bomb']),
    ];
    for (const [race, picked, has] of cases) expect(endlessOf(race, picked), JSON.stringify([race, picked])).toBe(has);
    expect(endlessOf(CRUISE)).toBe(false);
    expect([CRUISE, choiceOf('race', 5, true), choiceOf('last'), choiceOf('chase', 5), PARTY[0]].map(picksEndless)).toEqual([true, false, false, true, false]);
  });

  it('the leader alone picks them, a run keeps what it began with, and the choice outlives a room that slept', () => {
    const r = new Run(2, { ...CRUISE }, null), [a, b] = r.socks;
    expect([r.room.endless, 'endless' in r.room]).toEqual([undefined, false]);
    r.h.send(b, { t: 'endless', endless: true });
    expect(r.room.endless).toBeUndefined();
    const writes = r.h.writes;
    r.h.send(a, { t: 'endless', endless: true });
    expect(r.room.endless).toBe(true);
    expect(r.h.writes).toBe(writes); // (the attachments have it)
    r.h.hibernate(r.socks);
    expect(r.room.endless).toBe(true);
    r.start(); r.pass(3000);
    r.h.send(a, { t: 'endless', endless: false });
    expect([r.room.endless, r.room.run!.endless]).toEqual([undefined, true]);
    r.h.send(a, { t: 'endless', endless: 1 });
    expect(a.last('error')?.code).toBe('BAD_MESSAGE');
  });

  it('cannot be picked where a mode has none: it would be on in the next one', () => {
    const r = new Run(2, choiceOf('last'), true);
    expect(r.room.endless).toBeUndefined();
    r.h.advance(1000); r.h.send(r.socks[0], { t: 'race', race: { ...CRUISE } });
    expect(r.room.endless).toBeUndefined();
  });

  it('are as they were before a chase, also after the room slept', () => {
    const r = new Run(2, { ...CRUISE }, null), [a] = r.socks;
    r.h.send(a, { t: 'race', race: choiceOf('chase', 5) });
    expect(r.room.endless).toBe(true);
    r.h.hibernate(r.socks);
    r.h.advance(1000);
    r.h.send(a, { t: 'race', race: choiceOf('race', 5) });
    expect(r.room.endless).toBeUndefined();
  });
});

describe('a crash with endless respawns', () => {
  it('in a race costs time and nothing else, as often as it happens; whoever is through the gate first has won', () => {
    const r = new Run(2, choiceOf('race', 5)).start();
    r.pass(10_000);
    for (let life = 0; life < 5; life++) {
      const at = r.runMs;
      r.crash(0);
      expect(r.p(0)).toMatchObject({ status: 'driving', back: { life: life + 1 } });
      expect(r.p(0).back!.ms - at).toBe(COME_BACK_MS);
      r.back(0); r.pass(5000);
    }
    while (r.z[1] < gateZ(5)) r.pass(200);
    r.h.send(r.socks[1], { t: 'finish', runMs: r.runMs });
    expect(r.room.raceEnds! - r.h.t).toBe(RACE_LAST_CALL_MS);
    while (r.z[0] < gateZ(5) && r.room.phase === 'running') r.pass(200);
    r.h.send(r.socks[0], { t: 'finish', runMs: r.runMs });
    expect(r.p(0).finish!).toBeGreaterThan(r.p(1).finish! + 5 * COME_BACK_MS);
    r.pass(10_000);
    expect(r.room.results!.map((x) => [x.id, x.outcome])).toEqual([[1, 'finished'], [0, 'finished']]);
  });

  it('nobody is at the gate by crashing: the place after it is held to what they could have driven', () => {
    const r = new Run(2, choiceOf('race', 5)).start();
    r.pass(10_000);
    r.crash(0);
    r.pass(COME_BACK_MS - 200);
    r.z[0] = gateZ(5) + 1;
    r.v[0] = 0;
    r.pass(1000);
    r.h.send(r.socks[0], { t: 'finish', runMs: 60_000 });
    expect(r.p(0).finish).toBeUndefined();
  });

  it('through the gate and then crashed: the result stands, and they are out', () => {
    const r = new Run(2, choiceOf('race', 5)).start();
    r.v[0] = 60; r.v[1] = 30;
    while (r.z[0] < gateZ(5)) r.pass(200);
    r.h.send(r.socks[0], { t: 'finish', runMs: r.runMs });
    expect(r.p(0).finish).toBeGreaterThan(0);
    r.crash(0);
    expect(r.p(0).status).toBe('out');
  });

  it('in a cruise passengers keep their seat; without them a crash is the end as before', () => {
    const r = new Run(3, { ...CRUISE });
    r.h.send(r.socks[2], { t: 'role', role: 'passenger', seat: { car: 0, seat: 1 } });
    r.start(); r.pass(8000);
    r.crash(0);
    expect([r.p(0).status, r.p(2).status, r.p(2).seat]).toEqual(['driving', 'riding', { car: 0, seat: 1 }]);
    r.back(0);
    expect(r.p(0).back!.life).toBe(1);
    const o = new Run(2, { ...CRUISE }, false).start();
    o.pass(8000); o.crash(0);
    expect(o.p(0)).toMatchObject({ status: 'out' }); expect(o.p(0).back).toBeUndefined();
  });

  it('Co-pilot: hearts do not run out, each hit costs its five seconds', () => {
    const r = new Run(2, choiceOf('copilot', 5));
    r.h.send(r.socks[1], { t: 'role', role: 'passenger', seat: { car: 0, seat: 1 } });
    r.start(); r.pass(5000);
    for (let hit = 1; hit <= 5; hit++) {
      const at = r.runMs;
      r.crash(0);
      expect(r.room.play!.blind![0].hits).toBe(hit);
      expect(r.p(0)).toMatchObject({ status: 'driving', back: { life: hit } });
      expect(r.p(0).back!.ms - at).toBe(BLIND_BACK_MS);
      expect(r.p(1).status).toBe('riding');
      expect(r.h.stored!.play!.blind![0].hits).toBe(hit); // (saved at once: nothing else knows of it when the room falls asleep)
      r.z[0] -= 200; r.pass(BLIND_BACK_MS + 3000);
    }
    r.h.send(r.socks[0], { t: 'leaveCar' });
    expect(r.room.results![0].hits).toBe(5);
  });
});

describe('what is saved and told', () => {
  it('a crash with endless respawns writes nothing by itself, and a room that slept knows the life all the same', () => {
    const r = new Run(2, { ...CRUISE }).start();
    r.pass(30_000);
    const writes = r.h.writes;
    let n = 0;
    for (; n < 6; n++) { r.crash(0); r.back(0); r.pass(1000); }
    expect(r.h.writes - writes).toBeLessThanOrEqual(3); // (one every 20 s at most)
    r.crash(0);
    r.h.hibernate(r.socks);
    expect(r.p(0).back!.life).toBe(n + 1);
    r.back(0);
    expect(r.p(0).status).toBe('driving');
  });

  it('a room that lost its last seconds takes the life of the page, but not one that is made up', () => {
    const r = new Run(2, { ...CRUISE }).start();
    r.pass(30_000);
    const old = structuredClone(r.h.stored!);
    for (let i = 0; i < 2; i++) { r.crash(0); r.back(0); r.pass(1000); }
    r.h.stored = old;
    r.h.room = r.h.make(); // (started again: no socket, and what it saved last)
    r.socks.forEach((s, i) => { r.socks[i] = r.h.join(s.name); });
    r.pass(1000);
    expect(r.p(0).back).toBeUndefined();
    r.crash(0, 50);
    expect(r.p(0).back).toBeUndefined();
    r.crash(0, 2);
    expect(r.p(0).back).toMatchObject({ life: 3 });
  });

  it('whoever comes later hears of wrecks that lie there, and of the others only that these cars are gone', () => {
    const r = new Run(3, { ...CRUISE }).start();
    r.pass(8000);
    r.claim(0, 11); r.claim(0, 12); r.claim(1, 21);
    r.crash(0);
    const told = (name: string) => { const s = r.h.join(name), all = heard(s); r.h.drop(s); return all; }; // (gone again: nobody waits for them)
    const heard = (s: Sock) => ({ claims: s.messages.flatMap((m) => (m.t === 'event' && m.kind === 'claim' ? [m.id] : [])), gone: s.messages.flatMap((m) => (m.t === 'event' && m.kind === 'gone' ? m.ids : [])), crashes: s.messages.filter((m) => m.t === 'event' && m.kind === 'crash').length });
    expect(told('early')).toEqual({ claims: [11, 12, 21], gone: [], crashes: 1 });
    r.back(0);
    expect(told('late')).toEqual({ claims: [21], gone: [11, 12], crashes: 0 });
    r.claim(1, 11); // (it has left the schedule for good)
    expect(told('later').claims).toEqual([21]);
    r.h.advance(1000);
    for (const s of r.socks) r.h.send(s, { t: 'leaveCar' });
    r.start();
    r.pass(1000);
    expect(told('next').gone).toEqual([]);
  });

  it('whoever leaves the room for good leaves nothing behind: their wrecks go, for those who are there as for whoever comes later', () => {
    const r = new Run(3, { ...CRUISE }).start(), lists = r.h.room as unknown as { told: Map<string, string>; wrecks: Map<number, unknown>; claimsBy: Uint8Array };
    r.pass(8000);
    r.claim(1, 21); r.claim(0, 11); r.claim(0, 12); r.crash(0);
    r.socks[1].clear();
    r.h.drop(r.socks[0]);
    for (let t = 0; t < SEAT_HOLD_MS + 1000; t += 200) { r.h.advance(200); for (const i of [1, 2]) { r.z[i] += 8; r.h.frameFrom(r.socks[i], frameAt(r.z[i], r.runMs, 40)); } }
    expect(r.room.players.map((q) => q.id)).toEqual([1, 2]);
    expect(r.socks[1].messages.flatMap((m) => (m.t === 'event' && m.kind === 'gone' ? m.ids : []))).toEqual([11, 12]);
    expect([[...lists.told.keys()], [...lists.wrecks.keys()], lists.claimsBy[0]]).toEqual([['claim21'], [21], 0]);
    const s = r.h.join('late');
    expect(s.messages.flatMap((m) => (m.t === 'event' && m.kind === 'gone' ? m.ids : []))).toEqual([11, 12]);
  });

  it('a driver may hit as many cars as they like: the oldest wrecks go, and a new life begins with none', () => {
    const r = new Run(1, { ...CRUISE }).start();
    r.pass(8000);
    let id = 100;
    const hit = (n: number): number => { r.socks[0].clear(); for (let i = 0; i < n; i++) { r.claim(0, id++); r.pass(400); } return r.socks[0].messages.filter((m) => m.t === 'event' && m.kind === 'claim').length; };
    const late = () => { const s = r.h.join('late'), m = s.messages, all = [m.flatMap((e) => (e.t === 'event' && e.kind === 'claim' ? [e.id] : [])), m.flatMap((e) => (e.t === 'event' && e.kind === 'gone' ? e.ids : []))]; r.h.drop(s); return all; };
    const ids = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i), n = MAX_CLAIMS_PER_DRIVER + 5;
    expect(hit(n)).toBe(n);
    expect(r.socks[0].messages.flatMap((m) => (m.t === 'event' && m.kind === 'gone' ? m.ids : []))).toEqual(ids(100, 105)); // (everybody is told which: no page has to guess)
    expect(late()).toEqual([ids(105, 100 + n), ids(100, 105)]);
    r.claim(0, 102); // (let go is not back on the schedule)
    r.crash(0); r.back(0);
    expect(hit(5)).toBe(5);
    expect(late()).toEqual([ids(100 + n, 105 + n), ids(100, 100 + n)]);
  });
});
