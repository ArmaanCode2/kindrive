// The police chase in the room: who begins, catches, crashes, the gate, the end, results and turns.
import { describe, expect, it } from 'vitest';
import { CATCH_KEPT_MS, CATCH_MS, CHASE_MS_PER_KM, FRESH_MS, HEAD_START_MS, reachOf, TOOK_OVER } from '../../src/game/chase';
import { SPIKES } from '../../src/game/spikes';
import { choiceOf, gateZ, RACE_ROLL_OUT_MS, startZ } from '../../src/game/race';
import { CAR_STATE_BYTES, CAR_STATE_TYPE, COME_BACK_MS, type CrashReport } from '../../src/net/protocol';
import type { TrafficLevel } from '../../src/traffic/conveyor';
import { Harness, type Sock } from './harness';

function frameAt(x: number, z: number, runMs: number, v: number): ArrayBuffer {
  const b = new Uint8Array(CAR_STATE_BYTES), dv = new DataView(b.buffer);
  b[0] = CAR_STATE_TYPE;
  dv.setInt32(1, Math.round(runMs), true);
  dv.setInt32(9, Math.round(x * 100), true);
  dv.setInt32(13, Math.round(z * 100), true);
  dv.setInt16(17, 60, true);
  dv.setInt16(27, Math.round(v * 100), true);
  return b.buffer;
}

interface Car { x: number; z: number; v: number }

/** Cars that go where the test says, five places a second. */
class Drive {
  readonly h = new Harness();
  readonly socks: Sock[];
  readonly cars: Car[];
  constructor(n: number, km = 5, endless = true, traffic?: TrafficLevel) {
    this.socks = Array.from({ length: n }, () => this.h.join());
    this.cars = this.socks.map((_, i) => ({ x: 0, z: startZ(i), v: 0 }));
    this.h.send(this.socks[0], { t: 'race', race: choiceOf('chase', km) });
    if (!endless) this.h.send(this.socks[0], { t: 'endless', endless });
    if (traffic) this.h.send(this.socks[0], { t: 'traffic', traffic });
    this.ready();
  }
  ready(): void {
    for (const s of this.socks) this.h.send(s, { t: 'ready', ready: true });
    expect(this.room.phase).toBe('running');
    this.h.toT0();
    this.cars.forEach((c, i) => { c.z = startZ(i); c.v = 0; });
  }
  get room() { return this.h.room.snapshot()!; }
  get chase() { return this.room.play!.chase!; }
  get runMs(): number { return this.h.t - this.room.run!.t0; }
  get cop(): number { return Math.log2(this.chase.first); }
  /** Where the room believes a car to be, m. */
  believed(i: number): number { return (this.h.room as unknown as { raceZ: Float64Array }).raceZ[i]; }
  /** The slots that are no police from the start. */
  get runners(): number[] { return this.socks.map((_, i) => i).filter((i) => ((this.chase.first >> i) & 1) === 0); }
  tell(i: number): void { this.h.frameFrom(this.socks[i], frameAt(this.cars[i].x, this.cars[i].z, this.runMs, this.cars[i].v)); }
  pass(ms: number, quiet: number[] = []): void {
    for (let left = ms; left > 0 && this.room.phase === 'running'; left -= 200) {
      const dt = Math.min(200, left);
      this.h.advance(dt);
      this.cars.forEach((c, i) => { c.z += (c.v * dt) / 1000; if (this.room.phase === 'running' && !quiet.includes(i) && this.room.players[i].status === 'driving') this.tell(i); });
    }
  }
  crash(i: number, life = 0): void {
    const c = this.cars[i], state: CrashReport = { px: c.x, py: 0.6, pz: c.z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: c.v, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 };
    this.h.send(this.socks[i], { t: 'crash', runMs: this.runMs, state, ...(life > 0 ? { life } : {}) });
  }
  finish(i: number): void {
    this.cars[i].z = gateZ(this.room.run!.race.km) + 1;
    this.tell(i);
    this.h.send(this.socks[i], { t: 'finish', runMs: this.runMs });
  }
}

describe('police chase', () => {
  it('one is police, bumping is on, there is a time limit', () => {
    const d = new Drive(3);
    expect(d.chase.joined).toEqual([]);
    expect([1, 2, 4]).toContain(d.chase.first);
    expect(d.room.run!.bumping).toBe(true);
    expect(d.room.raceEnds).toBe(d.room.run!.t0 + 5 * CHASE_MS_PER_KM);
  });

  it('with five drivers two are police; alone one simply drives to the gate', () => {
    const d = new Drive(5);
    expect(d.runners.length).toBe(3);
    const one = new Drive(1);
    expect(one.room.play).toBeUndefined();
    expect(one.room.raceEnds).toBeUndefined();
    one.cars[0].v = 50;
    one.pass(5000);
    one.crash(0);
    expect(one.room.players[0].back).toMatchObject({ life: 1 }); // (respawns are on in this mode, for one as for eight)
    const off = new Drive(1, 5, false);
    off.cars[0].v = 50;
    off.pass(5000);
    off.crash(0);
    expect(off.room.phase).toBe('lobby'); // a crash is the end there
  });

  it('eight seconds right behind a runner, and they are police; with nobody left it ends', () => {
    const d = new Drive(2), [r] = d.runners, c = d.cop;
    d.pass(HEAD_START_MS);
    d.cars[r] = { x: 0, z: 1000, v: 40 }; d.cars[c] = { x: 1, z: 980, v: 40 };
    d.pass(CATCH_MS - 400);
    expect(d.chase.joined).toEqual([]);
    d.pass(1000);
    expect(d.chase.joined).toEqual([{ slot: r, ms: expect.any(Number), by: c }]);
    expect(d.chase.joined[0].ms - HEAD_START_MS).toBeGreaterThanOrEqual(CATCH_MS);
    expect(d.chase.joined[0].ms - HEAD_START_MS).toBeLessThanOrEqual(CATCH_MS + 400);
    d.pass(RACE_ROLL_OUT_MS + 600);
    const room = d.room;
    expect(room.phase).toBe('lobby');
    expect(room.results!.map((x) => [x.id, x.outcome, x.catches])).toEqual([[r, 'caught', undefined], [c, 'police', 1]]);
    expect(room.players[c].wins).toBe(1);
    expect(room.players[r].wins).toBeUndefined();
  });

  it('a runner through the gate has got away and wins; the police cannot finish', () => {
    const d = new Drive(3), [a, b] = d.runners, c = d.cop;
    // (One drives as fast as it takes to be at the gate in 100 s; the other is slower.)
    d.cars[a].v = 52; d.cars[b].v = 20;
    d.pass(100_000);
    d.cars[a].v = 0;
    d.finish(c);
    expect(d.room.players[c].finish).toBeUndefined();
    d.finish(a);
    expect(d.room.players[a].finish).toBeGreaterThan(0);
    // Right behind somebody who is through: nothing happens.
    d.cars[c] = { x: 0, z: d.cars[a].z - 10, v: 0 };
    d.pass(12_000);
    expect(d.chase.joined).toEqual([]);
    expect(d.room.phase).toBe('running');
    d.crash(b); // the last one: nobody has caught them, so they are no police, and it goes on
    expect(d.chase.joined).toEqual([]);
    expect(d.room.players[b]).toMatchObject({ status: 'driving', back: { life: 1 } });
    d.h.send(d.socks[b], { t: 'leaveCar' });
    d.pass(RACE_ROLL_OUT_MS + 600);
    expect(d.room.results!.map((x) => [x.id, x.outcome])).toEqual([[a, 'finished'], [b, 'left'], [c, 'police']]);
    expect(d.room.players.map((p) => p.wins ?? 0)).toEqual([0, 1, 2].map((i) => (i === a ? 1 : 0)));
  });

  it('the police lay spikes ahead of the runner in front: not at the start, then once a minute, and not right before the gate', () => {
    const d = new Drive(3), c = d.cop, [a, b] = d.runners, lay = (i: number, lane: unknown = 1) => d.h.send(d.socks[i], { t: 'spikes', lane });
    d.cars[a].v = 34; d.cars[b].v = 30; d.cars[c].v = 25; d.pass(HEAD_START_MS + 5000); lay(c); expect(d.chase.spikes).toBeUndefined(); // too early
    d.pass(SPIKES.first - HEAD_START_MS); lay(a); expect(d.chase.spikes).toBeUndefined(); // a runner
    lay(c); const s = d.chase.spikes!; expect(s).toMatchObject({ lane: 1, by: c }); expect(Math.abs(s.z - d.cars[a].z - 500)).toBeLessThan(60); expect(Math.abs(s.ms - (d.h.t - d.room.run!.t0))).toBeLessThan(5);
    d.pass(55_000); lay(c, 0); expect(d.chase.spikes).toEqual(s); d.pass(6000); lay(c, 0); expect(d.chase.spikes!.lane).toBe(0); expect(d.chase.spikes!.ms).toBeGreaterThan(s.ms + 60_000);
    lay(c, 3); expect(d.socks[c].last('error')?.code).toBe('BAD_MESSAGE');
    const e = new Drive(3); for (const r of e.runners) e.cars[r].v = 60; e.pass(74_000); expect(e.room.phase).toBe('running'); e.h.send(e.socks[e.cop], { t: 'spikes', lane: 1 }); expect(e.chase.spikes).toBeUndefined();
  });

  it('a crash gives another life: gone at first, back a few seconds later, places from before are refused', () => {
    const d = new Drive(3), c = d.cop, [r] = d.runners;
    d.cars[c].v = 40;
    d.pass(15_000);
    d.socks[r].clear();
    d.crash(c);
    const { back, status } = d.room.players[c];
    expect(status).toBe('driving');
    expect(back).toEqual({ life: 1, z: Math.round(d.cars[c].z), ms: expect.any(Number) }); // (no `far`: it was a crash)
    expect(back!.ms - d.runMs).toBe(COME_BACK_MS);
    expect(d.socks[r].messages.filter((m) => m.t === 'event' && m.kind === 'crash').length).toBe(1);
    d.crash(c); // told again
    d.crash(c, 1); // made up: that life has not begun
    expect(d.room.players[c].back!.life).toBe(1);
    const frames = () => d.socks[r].sent.filter((m) => typeof m !== 'string').length, before = frames();
    d.pass(COME_BACK_MS - 400, d.runners.concat());
    expect(frames()).toBe(before); // nothing of the car is passed on
    expect(d.room.players[c].status).toBe('driving'); // nor is it thought lost
    d.cars[c].z = 100;
    d.pass(1000);
    expect(frames()).toBeGreaterThan(before);
    d.crash(c, 1);
    expect(d.room.players[c].back!.life).toBe(2);
  });

  it('whoever comes in after the return hears nothing of the crash; before it they do', () => {
    const d = new Drive(2), c = d.cop;
    d.cars[c].v = 40;
    d.pass(15_000);
    d.crash(c);
    const crashes = (s: Sock) => s.messages.filter((m) => m.t === 'event' && m.kind === 'crash').length;
    expect(crashes(d.h.join('early'))).toBe(1);
    d.pass(COME_BACK_MS + 1000);
    expect(crashes(d.h.join('late'))).toBe(0);
  });

  it('police far behind may come back to the others, but not all the time', () => {
    const d = new Drive(2), c = d.cop, [r] = d.runners;
    d.cars[r].v = 60;
    d.pass(HEAD_START_MS + 2000);
    d.h.send(d.socks[c], { t: 'catchUp' });
    expect(d.room.players[c].back).toMatchObject({ life: 1 });
    expect(d.room.players[c].back!.ms - d.runMs).toBeLessThan(2000);
    d.pass(3000);
    d.h.send(d.socks[c], { t: 'catchUp' }); // still far, but too soon
    expect(d.room.players[c].back!.life).toBe(1);
    d.h.send(d.socks[r], { t: 'catchUp' }); // a runner never
    expect(d.room.players[r].back).toBeUndefined();
    d.pass(9000);
    d.h.send(d.socks[c], { t: 'catchUp' });
    expect(d.room.players[c].back!.life).toBe(2);
    d.cars[c] = { x: 0, z: d.cars[r].z - 200, v: 60 };
    d.pass(12_000);
    d.h.send(d.socks[c], { t: 'catchUp' }); // near enough
    expect(d.room.players[c].back!.life).toBe(2);
  });

  it('when the time is up, whoever still runs has not got away', () => {
    const d = new Drive(2), [r] = d.runners, c = d.cop;
    d.cars[r].v = 5;
    d.pass(5 * CHASE_MS_PER_KM + 1000);
    expect(d.room.phase).toBe('lobby');
    expect(d.room.results!.map((x) => [x.id, x.outcome])).toEqual([[r, 'late'], [c, 'police']]);
    expect(d.room.players[c].wins).toBe(1);
  });

  it('caught just before the gate counts, also when the room hears of the gate first', () => {
    const d = new Drive(3), [r, far] = d.runners, c = d.cop, gate = gateZ(5);
    d.cars[r].v = d.cars[c].v = d.cars[far].v = 50;
    d.cars[c].z = d.cars[r].z - 60; d.cars[far].z = d.cars[r].z + 200; // (nobody near anybody)
    while (d.cars[r].z < gate - 50 * 8.4) d.pass(200);
    // From here on right behind them; what the third car says comes late, so that the room has to wait.
    d.cars[c].z = d.cars[r].z - 20;
    let through = false;
    for (let i = 0; i < 60 && d.room.phase === 'running' && d.chase.joined.length === 0; i++) {
      d.pass(200, i > 20 ? [far] : []); // (silent for more than five seconds it would count as away, and nobody waits)
      if (!through && d.cars[r].z >= gate) { through = true; d.h.send(d.socks[r], { t: 'finish', runMs: d.runMs }); }
    }
    expect(through).toBe(true);
    expect(d.chase.joined).toEqual([{ slot: r, ms: expect.any(Number), by: c }]);
    expect(d.room.players[r].finish).toBeUndefined();
    expect(d.room.raceEnds).toBe(d.room.run!.t0 + 5 * CHASE_MS_PER_KM); // (the third one has all the time there was)
  });

  it('police who come back to a fast runner on a full road are believed at once, though the room hears of the runner once a second', () => {
    const d = new Drive(2, 5, true, 'packed'), c = d.cop, [r] = d.runners;
    d.cars[r].v = 60;
    d.pass(HEAD_START_MS + 2000);
    d.h.send(d.socks[c], { t: 'catchUp' });
    d.pass(1600, [c]);
    d.pass(900, [c, r]);
    d.cars[c] = { x: 0, z: d.cars[r].z - reachOf('packed').near, v: 60 };
    d.tell(c);
    expect(d.believed(c)).toBeCloseTo(d.cars[c].z, 1);
    // No further than that.
    d.cars[c].z = d.cars[r].z - 5; d.tell(c);
    expect(d.believed(c)).toBeLessThan(d.cars[c].z - 50);
  });

  it('police who come back when no runner is on the road are where they were, not where they say', () => {
    const d = new Drive(3), c = d.cop;
    for (const r of d.runners) d.cars[r].v = 60;
    d.pass(HEAD_START_MS + 2000);
    d.h.send(d.socks[c], { t: 'catchUp' });
    d.pass(1600, [c]);
    for (const r of d.runners) d.crash(r);
    d.cars[c] = { x: 0, z: 4000, v: 60 };
    d.pass(400);
    expect(d.believed(c)).toBeLessThan(500);
  });

  for (const then of ['crashes', 'leaves the car', 'wants a rematch like everybody'] as const) {
    it(`caught just before the gate counts, also when the runner ${then} before the room knows of it`, () => {
      const d = new Drive(3), [r, far] = d.runners, c = d.cop, gate = gateZ(5);
      d.cars[r].v = d.cars[c].v = d.cars[far].v = 50;
      d.cars[c].z = d.cars[r].z - 60; d.cars[far].z = d.cars[r].z + 200;
      while (d.cars[r].z < gate - 50 * 8.6) d.pass(200);
      d.cars[c].z = d.cars[r].z - 20;
      // The third car is silent for the last second before the gate, so the room waits with the catch.
      while (d.cars[r].z < gate) d.pass(200, d.cars[r].z > gate - 60 ? [far] : []);
      d.h.send(d.socks[r], { t: 'finish', runMs: d.runMs });
      expect(d.chase.joined).toEqual([]);
      expect(d.room.players[r].finish).toBeGreaterThan(0); // for now
      if (then === 'crashes') d.crash(r);
      else if (then === 'leaves the car') d.h.send(d.socks[r], { t: 'leaveCar' });
      else {
        d.h.send(d.socks[far], { t: 'leaveCar' }); // (nobody is left to catch)
        for (const s of d.socks) d.h.send(s, { t: 'restart', press: true });
        expect(d.room.phase).toBe('running');
        expect([d.room.players[c].wins, d.room.players[r].wins]).toEqual([1, undefined]);
        return;
      }
      d.pass(2000);
      expect(d.chase.joined).toEqual([{ slot: r, ms: expect.any(Number), by: c }]);
      d.h.send(d.socks[far], { t: 'leaveCar' });
      d.pass(RACE_ROLL_OUT_MS + 600);
      expect(d.room.phase).toBe('lobby');
      expect(d.room.results!.find((x) => x.id === r)).toMatchObject({ outcome: 'caught' });
      expect(d.room.results!.find((x) => x.id === c)).toMatchObject({ outcome: 'police', catches: 1 });
      expect([d.room.players[c].wins, d.room.players[r].wins]).toEqual([1, undefined]);
    });
  }

  for (const then of ['crashes', 'leaves the car'] as const) {
    it(`police who ${then === 'crashes' ? 'crash' : 'leave the car'} right after their eight seconds have caught the runner`, () => {
      const d = new Drive(4), [r, far, more] = d.runners, c = d.cop;
      d.pass(HEAD_START_MS);
      d.cars[far] = { x: 0, z: 2000, v: 40 }; d.cars[more] = { x: 0, z: 2100, v: 40 }; d.cars[r] = { x: 0, z: 1000, v: 40 }; d.cars[c] = { x: 1, z: 980, v: 40 };
      d.pass(CATCH_MS - 400);
      d.pass(1000, [far]); // (the room does not know yet)
      expect(d.chase.joined).toEqual([]);
      if (then === 'crashes') d.crash(c); else d.h.send(d.socks[c], { t: 'leaveCar' });
      d.pass(2000);
      expect(d.chase.joined).toContainEqual({ slot: r, ms: expect.any(Number), by: c });
    });
  }

  it('a crash before the eight seconds are over ends them, and the next life begins at nought', () => {
    const d = new Drive(3), [r, far] = d.runners, c = d.cop;
    d.pass(HEAD_START_MS);
    d.cars[far] = { x: 0, z: 2000, v: 40 }; d.cars[r] = { x: 0, z: 1000, v: 40 }; d.cars[c] = { x: 1, z: 980, v: 40 };
    d.pass(CATCH_MS - 1000);
    d.crash(c);
    d.cars[c].z = d.cars[r].z - 20; // (right behind them again when it is back)
    d.pass(COME_BACK_MS + 5000);
    expect(d.chase.joined).toEqual([]);
    d.pass(CATCH_MS);
    expect(d.chase.joined).toEqual([{ slot: r, ms: expect.any(Number), by: c }]);
  });

  it('a rematch right after the end: the win of the police counts; one in the middle of a chase counts for nobody', () => {
    const d = new Drive(2), [r] = d.runners, c = d.cop;
    d.cars[r].v = 30;
    d.pass(12_000);
    for (const s of d.socks) d.h.send(s, { t: 'restart', press: true });
    expect(d.room.players.map((p) => p.wins ?? 0)).toEqual([0, 0]);
    d.h.toT0();
    const [r2] = d.runners, c2 = d.cop;
    expect(c2).toBe(r); // it is their turn
    d.cars[r2] = { x: 0, z: 100, v: 30 }; d.cars[c2] = { x: 0, z: 20, v: 0 };
    d.pass(12_000);
    d.h.send(d.socks[r2], { t: 'leaveCar' });
    for (const s of d.socks) d.h.send(s, { t: 'restart', press: true });
    expect(d.room.phase).toBe('running');
    expect(d.room.players[c2].wins).toBe(1);
    expect(d.room.players[r2].wins).toBeUndefined();
    expect(c).toBe(r2);
  });

  it('bumping and endless respawns are on when the chase is picked, can be switched off, and are afterwards as they were', () => {
    const d = new Drive(2), [a] = d.socks;
    expect([d.room.run!.bumping, d.room.run!.endless]).toEqual([true, true]);
    for (const s of d.socks) d.h.send(s, { t: 'leaveCar' });
    expect([d.room.bumping, d.room.endless]).toEqual([true, true]);
    d.h.send(a, { t: 'race', race: choiceOf('race') });
    expect([d.room.bumping, d.room.endless]).toEqual([undefined, undefined]);
    d.h.send(a, { t: 'race', race: choiceOf('chase', 5) });
    d.h.advance(2000);
    d.h.send(a, { t: 'bumping', bumping: false });
    d.h.send(a, { t: 'endless', endless: false });
    d.h.advance(20_000);
    d.ready();
    expect([d.room.run!.bumping, d.room.run!.endless]).toEqual([undefined, undefined]);
  });

  it('without respawns a runner who crashes is out, and never police; the police come back all the same', () => {
    const d = new Drive(3, 5, false), [a, b] = d.runners, c = d.cop;
    d.cars[a].v = 40; d.cars[b].v = 30; d.cars[c].v = 20;
    d.pass(15_000);
    d.crash(a);
    expect(d.chase.joined).toEqual([]);
    expect(d.room.players[a]).toMatchObject({ status: 'out' });
    expect(d.room.players[a].back).toBeUndefined();
    d.crash(c);
    expect(d.room.players[c]).toMatchObject({ status: 'driving', back: { life: 1 } });
    d.pass(COME_BACK_MS + 1000);
    d.crash(b);
    d.pass(RACE_ROLL_OUT_MS + 600);
    expect(d.room.results!.map((x) => [x.id, x.outcome])).toEqual([[b, 'crashed'], [a, 'crashed'], [c, 'police']]);
    expect(d.room.players[c].wins).toBe(1);
  });

  /** A runner with police behind them, and the third car silent for a second: the room does not know yet what the police say. */
  const nearly = (stays: boolean): { d: Drive; r: number; c: number; far: number } => {
    const d = new Drive(3, 5, false), [r, far] = d.runners, c = d.cop;
    d.pass(HEAD_START_MS);
    d.cars[far] = { x: 0, z: 2000, v: 40 }; d.cars[r] = { x: 0, z: 1000, v: 40 }; d.cars[c] = { x: 1, z: 980, v: 40 };
    d.pass(CATCH_MS - 400);
    if (!stays) d.cars[c].z -= 200;
    d.pass(1000, [far]);
    expect(d.chase.joined).toEqual([]);
    d.socks[c].clear();
    d.crash(r); d.crash(r); // (told again: nobody has answered)
    expect(d.socks[c].messages.filter((m) => m.t === 'event' && m.kind === 'crash')).toHaveLength(1);
    return { d, r, c, far };
  };

  it('without respawns a runner who was caught just before the crash drives on as police', () => {
    const { d, r, c } = nearly(true);
    d.pass(2000);
    expect(d.chase.joined).toEqual([{ slot: r, ms: expect.any(Number), by: c }]);
    expect(d.room.players[r]).toMatchObject({ status: 'driving', back: { life: 1 } });
    d.pass(COME_BACK_MS + 1000);
    expect([d.room.phase, d.room.players[r].status]).toEqual(['running', 'driving']);
  });

  it('and one who was not is out, as they crashed', () => {
    const { d, r, far } = nearly(false), at = d.runMs;
    d.pass(2000);
    expect(d.chase.joined).toEqual([]);
    expect(d.room.players[r]).toMatchObject({ status: 'out' });
    expect(d.room.players[r].back).toBeUndefined();
    d.h.send(d.socks[far], { t: 'leaveCar' });
    d.pass(RACE_ROLL_OUT_MS + 600);
    const result = d.room.results!.find((x) => x.id === r)!;
    expect(result.outcome).toBe('crashed'); expect(Math.abs(result.timeMs - at)).toBeLessThan(5);
  });

  describe.each(['send nothing more', 'close the page', 'leave the car', 'hide the tab'] as const)('without respawns, and right after the crash the only police %s', (then) => {
    it.each([['caught just before it: back as police', true], ['not caught: out, as they crashed', false]] as const)('%s', (_, caught) => {
      const d = new Drive(2, 5, false), [r] = d.runners, c = d.cop;
      d.pass(HEAD_START_MS);
      d.cars[r] = { x: 0, z: 1000, v: 40 }; d.cars[c] = { x: 1, z: 980, v: 40 };
      d.pass(CATCH_MS - 400);
      if (!caught) { d.cars[c].z -= 200; d.pass(200); }
      d.pass(800, [c]);
      expect(d.chase.joined).toEqual([]);
      d.crash(r);
      const at = d.runMs, s = d.socks[c];
      expect(d.room.players[r]).toMatchObject({ status: 'driving' }); expect(d.room.players[r].back).toBeUndefined();
      // (It lies there: places and hits of it are no news for anybody.)
      s.clear(); d.cars[r].z += 5; d.tell(r); d.h.send(d.socks[r], { t: 'claim', id: 7, runMs: d.runMs, state: { px: 0, py: 0.6, pz: d.cars[r].z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 9, wx: 0, wy: 0, wz: 0 } });
      expect(s.sent.filter((m) => typeof m !== 'string' || m.includes('"claim"'))).toEqual([]);
      if (then === 'close the page') d.h.drop(s); else if (then === 'leave the car') d.h.send(s, { t: 'leaveCar' }); else if (then === 'hide the tab') d.h.send(s, { t: 'pause', paused: true });
      d.h.idle(d.h.t + 2050); // (nobody says anything: the room looks by itself)
      if (caught) {
        expect(d.chase.joined).toEqual([{ slot: r, ms: expect.any(Number), by: c }]);
        expect(d.room.players[r]).toMatchObject({ status: 'driving', back: { life: 1 } });
        expect(d.room.players[r].back!.ms - at).toBeLessThan(COME_BACK_MS + 10);
        return;
      }
      if (d.room.phase === 'running') { expect(d.chase.joined).toEqual([]); expect(d.room.players[r].status).toBe('out'); d.h.idle(d.h.t + RACE_ROLL_OUT_MS + 600); }
      const out = d.room.results!.find((x) => x.id === r)!;
      expect(out.outcome).toBe('crashed'); expect(Math.abs(out.timeMs - at)).toBeLessThan(5);
    });
  });

  it('without respawns a runner who leaves the crash at once was not driving any more: crashed, not gone, or caught', () => {
    for (const stays of [true, false]) {
      const { d, r } = nearly(stays);
      d.h.send(d.socks[r], { t: 'leaveCar' });
      expect(d.room.players[r].status).toBe('out');
      d.pass(1500);
      for (const s of d.socks) if (d.room.phase === 'running') d.h.send(s, { t: 'leaveCar' });
      expect(d.room.results!.find((x) => x.id === r)!.outcome).toBe(stays ? 'caught' : 'crashed');
    }
  });

  it('R right after the crash, before the room has looked that far, never takes them to a runner further on', () => {
    const d = new Drive(3), [r, far] = d.runners, c = d.cop, back = () => d.room.players[c].back;
    d.pass(HEAD_START_MS);
    d.cars[far] = { x: 0, z: 1000, v: 40 }; d.cars[r] = { x: 0, z: 600, v: 40 }; d.cars[c] = { x: 1, z: 580, v: 40 };
    d.pass(4000);
    d.pass(800, [far]); // (over a link to the others: the room hears of them once a second)
    d.crash(r);
    for (let t = 0; t < 600; t += 200) { d.h.send(d.socks[c], { t: 'catchUp' }); expect(back()).toBeUndefined(); d.pass(200, [far]); }
    d.pass(400);
    d.h.send(d.socks[c], { t: 'catchUp' });
    expect(back()).toMatchObject({ with: r, far: true });
  });

  it('police on their way back from far behind are seen driving on until they leap there, and nothing of it counts', () => {
    const d = new Drive(2), c = d.cop, [r] = d.runners, back = () => d.room.players[c].back!, seen = () => d.socks[r].binaries.filter((b) => b[5] === c).length;
    d.cars[r].v = 60; d.cars[c].v = 10;
    d.pass(HEAD_START_MS + 2000);
    d.h.send(d.socks[c], { t: 'catchUp' });
    const { ms } = back();
    d.socks[r].clear();
    d.pass(1000);
    expect(seen()).toBe(5);
    d.crash(c); d.h.send(d.socks[c], { t: 'catchUp' });
    expect(back()).toMatchObject({ life: 1, ms }); expect(d.believed(c)).toBeNaN();
    d.pass(ms - d.runMs + 200, [c]);
    d.cars[c] = { x: 0, z: d.cars[r].z - reachOf('normal').near, v: 60 }; d.tell(c);
    expect(d.believed(c)).toBeCloseTo(d.cars[c].z, 0);
  });

  it('a page whose clock runs ahead does not have its police car back sooner, however often it crashes', () => {
    const d = new Drive(2, 5, false), c = d.cop, [r] = d.runners, from = d.h.writes;
    d.pass(HEAD_START_MS);
    for (let t = 0; t < 60_000; t += 100) {
      d.h.advance(100);
      const b = d.room.players[c].back;
      d.h.frameFrom(d.socks[c], frameAt(0, d.cars[c].z, Math.max(b?.ms ?? 0, d.runMs), 0));
      d.crash(c, b?.life ?? 0);
      if (t % 1000 === 0) d.tell(r);
    }
    const { life } = d.room.players[c].back!;
    expect(life).toBeGreaterThan(10); expect(life).toBeLessThan(42);
    expect(d.h.writes - from).toBeLessThan(60);
  });

  it('police whose page fell silent do not count as here when the chase is over', () => {
    const d = new Drive(3), c = d.cop;
    d.cars.forEach((q, i) => { q.v = 20 + 8 * i; });
    d.pass(HEAD_START_MS + 5000);
    d.pass(90_000, [c]);
    expect(d.room.players[c]).toMatchObject({ status: 'out', away: true });
    for (const i of d.runners) d.h.send(d.socks[i], { t: 'leaveCar' });
    expect(d.room.phase).toBe('lobby');
    expect(d.room.results!.find((x) => x.id === c)!.outcome).toBe('police');
    expect(d.room.players.map((q) => q.away)).toEqual([0, 1, 2].map((i) => i === c));
  });

  it.each([['leaves the car', false], ['loses the line', true]] as const)('a runner who %s right after a crash does not keep the police from the next one', (_, line) => {
    const d = new Drive(4), c = d.cop, [a, b, far] = d.runners;
    d.pass(HEAD_START_MS);
    d.cars[far] = { x: 0, z: 900, v: 45 }; d.cars[b] = { x: 0, z: 640, v: 40 }; d.cars[a] = { x: 0, z: 600, v: 40 }; d.cars[c] = { x: 1, z: 580, v: 40 };
    d.pass(3000);
    d.crash(a); d.pass(400);
    if (line) d.h.drop(d.socks[a]); else d.h.send(d.socks[a], { t: 'leaveCar' });
    d.cars[c].z = d.cars[b].z - 20;
    d.pass(3000, [a]);
    d.crash(b); d.pass(400, [a]);
    d.h.send(d.socks[c], { t: 'catchUp' });
    expect(d.room.players[c].back).toMatchObject({ with: b });
  });

  it('R brings nobody behind a runner who has got away since, nor behind a second crash they were not near', () => {
    const d = new Drive(3), c = d.cop, [r, far] = d.runners;
    d.pass(HEAD_START_MS);
    const near = gateZ(5) - 300;
    for (let z = 900; z < near + 900; z += 900) { const at = Math.min(z, near); d.cars[far] = { x: 0, z: at + 60, v: 0 }; d.cars[r] = { x: 0, z: at, v: 0 }; d.cars[c] = { x: 1, z: at - 120, v: 0 }; d.pass(10_000); }
    d.cars[c].z = near - 20;
    d.pass(3000);
    d.crash(r); d.pass(COME_BACK_MS + 200, [r]);
    d.finish(r);
    expect(d.room.players[r].finish).toBeDefined();
    d.h.send(d.socks[c], { t: 'catchUp' });
    expect(d.room.players[c].back).toBeUndefined();

    const e = behind(), lives = () => e.d.room.players[e.c].back;
    e.d.cars[e.c].v = 80; // (they shoot past)
    e.d.pass(COME_BACK_MS + 100, [e.r]);
    e.d.cars[e.r].z -= 200; e.d.pass(800);
    e.d.crash(e.r, 1);
    e.d.h.send(e.d.socks[e.c], { t: 'catchUp' });
    expect(lives()).toBeUndefined();
    e.d.pass(600); e.d.h.send(e.d.socks[e.c], { t: 'catchUp' });
    expect(lives()).toBeUndefined();
  });

  it('police who come back with a runner nobody knows a place of are not believed to be wherever they say', () => {
    const { d, r, c } = behind();
    d.pass(400);
    d.h.send(d.socks[c], { t: 'catchUp' });
    const back = d.room.players[c].back!;
    expect(back.with).toBe(r);
    d.h.hibernate(d.socks); // (it knows no places any more)
    d.pass(back.ms - d.runMs + 200, [0, 1, 2]);
    d.cars[c] = { x: 0, z: back.z + 3000, v: 40 }; d.tell(c);
    expect(Math.abs(d.believed(c) - back.z)).toBeLessThan(1);
  });

  /** The police car 20 m behind a runner for five seconds, then the runner crashes. */
  const behind = (): { d: Drive; r: number; c: number } => {
    const d = new Drive(3), [r, far] = d.runners, c = d.cop;
    d.pass(HEAD_START_MS);
    d.cars[far] = { x: 0, z: 1100, v: 45 }; d.cars[r] = { x: 0, z: 1000, v: 40 }; d.cars[c] = { x: 1, z: 980, v: 40 };
    d.pass(CATCH_MS - 3000);
    d.crash(r);
    return { d, r, c };
  };

  it('police who were right behind a runner as they crashed come back with them, and the clock goes on where it was', () => {
    const { d, r, c } = behind(), back = (i: number) => d.room.players[i].back;
    d.pass(400);
    for (let i = 0; i < 3; i++) d.h.send(d.socks[c], { t: 'catchUp' }); // (told again does no harm)
    expect(back(c)).toEqual({ life: 1, ms: back(r)!.ms + 300, z: expect.any(Number), far: true, with: r });
    d.pass(back(r)!.ms - d.runMs + 100, [c, r]);
    d.cars[r] = { x: 0, z: 1200, v: 25 }; d.tell(r);
    d.pass(300, [c]);
    d.cars[c] = { x: 1, z: d.cars[r].z - 20, v: 25 }; d.tell(c);
    expect(d.believed(c)).toBeCloseTo(d.cars[c].z, 1);
    const from = d.runMs;
    d.h.send(d.socks[c], { t: 'catchUp' });
    expect(back(c)!.life).toBe(1); // (and not again for the same crash)
    d.pass(5000);
    expect(d.chase.joined).toEqual([{ slot: r, ms: expect.any(Number), by: c }]);
    expect(Math.abs(d.chase.joined[0].ms - from - 3200)).toBeLessThan(600);
  });

  it('but not police who were behind nobody, nor much later, nor the one who crashed', () => {
    const { d, r, c } = behind(), lives = (i: number) => d.room.players[i].back?.life ?? 0;
    d.h.send(d.socks[r], { t: 'catchUp' });
    expect(lives(r)).toBe(1); // (their crash)
    d.cars[c].v = 20; d.cars[r].z -= 50;
    d.pass(COME_BACK_MS + 5600);
    d.h.send(d.socks[c], { t: 'catchUp' });
    expect(lives(c)).toBe(0);
    const o = new Drive(3), [a, far] = o.runners;
    o.pass(HEAD_START_MS);
    o.cars[far] = { x: 0, z: 1100, v: 45 }; o.cars[a] = { x: 0, z: 1000, v: 40 }; o.cars[o.cop] = { x: 1, z: 900, v: 40 };
    o.pass(5000); o.crash(a); o.pass(400);
    o.h.send(o.socks[o.cop], { t: 'catchUp' });
    expect(o.room.players[o.cop].back).toBeUndefined();
  });

  it.each([['right away', 0], ['only after the clock has waited long enough', CATCH_KEPT_MS]] as const)('a crash is no way out: police behind them again %s', (_, later) => {
    const d = new Drive(3), [r, far] = d.runners, c = d.cop;
    d.pass(HEAD_START_MS);
    d.cars[far] = { x: 0, z: 2000, v: 40 }; d.cars[r] = { x: 0, z: 1000, v: 40 }; d.cars[c] = { x: 1, z: 980, v: 40 };
    d.pass(CATCH_MS - 1000);
    d.crash(r);
    d.pass(COME_BACK_MS - 200);
    expect(d.chase.joined).toEqual([]);
    if (later > 0) { d.cars[r].z = d.cars[c].z + 200; d.pass(later + 1000); }
    d.cars[r].z = d.cars[c].z + 20; // (right in front of them again)
    const from = d.runMs;
    d.pass(CATCH_MS + 1000);
    expect(d.chase.joined).toEqual([{ slot: r, ms: expect.any(Number), by: c }]);
    const took = d.chase.joined[0].ms - from;
    if (later > 0) expect(took).toBeGreaterThan(CATCH_MS - 600); else expect(took).toBeLessThan(2000); // (a second was left)
  });

  it('after a crash nobody is believed to be further than they could have driven, and police from far behind not right behind a runner', () => {
    const d = new Drive(3), [r, far] = d.runners, c = d.cop;
    d.cars[r].v = 40; d.cars[far].v = 41; d.cars[c].v = 20;
    d.pass(30_000);
    d.crash(r);
    d.pass(COME_BACK_MS - 200);
    d.cars[r].z = gateZ(5) - 100; // (made up)
    d.pass(1000);
    d.finish(r);
    expect(d.room.players[r].finish).toBeUndefined();
    d.h.send(d.socks[c], { t: 'catchUp' });
    expect(d.room.players[c].back).toMatchObject({ far: true });
    d.cars[c] = { x: 0, z: d.cars[far].z - 10, v: 41 };
    d.cars[r].v = 0;
    d.pass(1000);
    const joined = d.chase.joined.length;
    for (let i = 0; i < 20; i++) { d.cars[c].z = d.cars[far].z - 10; d.pass(200); }
    expect(d.chase.joined.length).toBe(joined);
  });

  it('without respawns a crash a little ahead of the clock of the room ends the chase as well', () => {
    const d = new Drive(2, 5, false), [r] = d.runners;
    d.cars[r].v = 30;
    d.pass(12_000);
    const q = d.cars[r];
    d.h.send(d.socks[r], { t: 'crash', runMs: d.runMs + 60, state: { px: q.x, py: 0.6, pz: q.z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: q.v, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 } });
    d.pass(RACE_ROLL_OUT_MS + 600);
    expect(d.room.phase).toBe('lobby');
  });

  it('a crash a moment before the catch, told after it, does not make anybody police twice', () => {
    const d = new Drive(3), [r, far] = d.runners, c = d.cop;
    d.pass(HEAD_START_MS);
    d.cars[far] = { x: 0, z: 1100, v: 45 }; d.cars[r] = { x: 0, z: 1000, v: 40 }; d.cars[c] = { x: 1, z: 980, v: 40 };
    d.pass(CATCH_MS + 1000);
    expect(d.chase.joined.length).toBe(1);
    const q = d.cars[r];
    d.h.send(d.socks[r], { t: 'crash', runMs: d.chase.joined[0].ms - 60, state: { px: q.x, py: 0.6, pz: q.z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: q.v, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 } });
    expect(d.chase.joined.length).toBe(1);
    expect(d.room.players[r].back!.life).toBe(1);
  });

  it('when the police leave, the runner furthest back takes over; a single runner is left alone', () => {
    const d = new Drive(4), c = d.cop, [a, b, e] = d.runners;
    d.cars[a].v = 30; d.cars[b].v = 20; d.cars[e].v = 40;
    d.pass(15_000);
    d.h.send(d.socks[c], { t: 'leaveCar' });
    expect(d.chase.joined).toEqual([{ slot: b, ms: expect.any(Number), by: TOOK_OVER }]);
    d.h.send(d.socks[b], { t: 'leaveCar' });
    expect(d.chase.joined.length).toBe(2);
    d.h.send(d.socks[a], { t: 'leaveCar' });
    expect(d.chase.joined.length).toBe(2);
    expect(d.room.phase).toBe('running');
  });

  it('whoever takes over in the head start gives it to the others as well', () => {
    const d = new Drive(4), c = d.cop;
    d.pass(1000);
    d.cars.forEach((q, i) => { q.v = 20; q.z = startZ(i); });
    d.h.send(d.socks[c], { t: 'leaveCar' });
    const [{ slot, by }] = d.chase.joined;
    expect(by).toBe(TOOK_OVER);
    d.runners.filter((i) => i !== slot).forEach((i, k) => { d.cars[i].z = d.cars[slot].z + 10 + 5 * k; }); // right in front of them all the time
    while (d.runMs < HEAD_START_MS + FRESH_MS + CATCH_MS - 400) { d.pass(200); expect(d.chase.joined.length).toBe(1); }
    d.pass(3000);
    expect(d.chase.joined.length).toBeGreaterThan(1);
  });

  it('nobody with a hidden tab takes over while somebody else is there', () => {
    const d = new Drive(4), c = d.cop, [a, b, e] = d.runners;
    d.cars[a].v = 30; d.cars[b].v = 20; d.cars[e].v = 40;
    d.pass(15_000);
    d.h.send(d.socks[b], { t: 'pause', paused: true });
    d.h.send(d.socks[c], { t: 'leaveCar' });
    expect(d.chase.joined).toEqual([{ slot: a, ms: expect.any(Number), by: TOOK_OVER }]);
  });

  it('a newcomer is not police again and again while somebody only watches', () => {
    const d = new Drive(3), seen: number[] = [];
    const round = () => { seen.push(d.cop); for (const s of d.socks) d.h.send(s, { t: 'leaveCar' }); d.h.advance(20_000); d.ready(); };
    for (const s of d.socks) d.h.send(s, { t: 'leaveCar' });
    d.h.advance(20_000);
    d.h.send(d.socks[2], { t: 'role', role: 'spectator' });
    d.ready();
    for (let i = 0; i < 4; i++) round();
    d.socks.push(d.h.join('new'));
    d.cars.push({ x: 0, z: 0, v: 0 });
    round();
    seen.length = 0;
    for (let i = 0; i < 2; i++) round();
    expect(seen).not.toEqual([3, 3]);
  });

  it('bumping is as it was before the chase also when the room slept in between', () => {
    const h = new Harness(), a = h.join(), b = h.join();
    h.send(a, { t: 'bumping', bumping: true });
    h.send(a, { t: 'race', race: choiceOf('chase', 5) });
    h.hibernate([a, b]); // (before anything was saved)
    h.send(a, { t: 'race', race: choiceOf('race') });
    expect(h.room.snapshot()!.bumping).toBe(true);
  });

  it('a newcomer is not police again and again until they have caught up with the others', () => {
    const d = new Drive(2), seen: number[] = [];
    const round = () => { seen.push(d.cop); for (const s of d.socks) d.h.send(s, { t: 'leaveCar' }); d.h.advance(20_000); d.ready(); };
    for (let i = 0; i < 4; i++) round();
    d.socks.push(d.h.join('new'));
    d.cars.push({ x: 0, z: 0, v: 0 });
    for (const s of d.socks) d.h.send(s, { t: 'leaveCar' });
    d.h.advance(20_000);
    d.ready();
    seen.length = 0;
    for (let i = 0; i < 6; i++) round();
    expect(seen.filter((s) => s === 2).length).toBe(2); // two of six
  });

  it('everybody is police once before anybody is twice', () => {
    const d = new Drive(4), seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(d.cop);
      for (const s of d.socks) d.h.send(s, { t: 'leaveCar' });
      expect(d.room.phase).toBe('lobby');
      d.h.advance(20_000);
      d.ready();
    }
    expect(new Set(seen).size).toBe(4);
  });

  it('goes on after the room was away for a moment: roles and lives stay', () => {
    const d = new Drive(3), [r] = d.runners;
    d.cars[r].v = 40;
    d.pass(15_000);
    d.crash(r);
    const before = d.chase;
    d.h.hibernate(d.socks);
    expect(d.chase).toEqual(before);
    expect(d.room.players[r].back!.life).toBe(1);
    d.pass(COME_BACK_MS + 1000);
    expect(d.room.players[r].status).toBe('driving');
  });

  it('knows how many runners began, also in a chase saved before the room kept that', () => {
    expect([2, 3, 6].map((n) => new Drive(n).chase.runners)).toEqual([1, 2, 4]);
    const d = new Drive(3); d.pass(5000); delete (d.h.stored!.play!.chase as unknown as Record<string, unknown>).runners; d.h.hibernate(d.socks); expect(d.chase.runners).toBe(2);
  });

  it('a new run knows nothing of the lives of the last one', () => {
    const d = new Drive(2), c = d.cop;
    d.cars[c].v = 40;
    d.pass(15_000);
    d.crash(c);
    for (const s of d.socks) d.h.send(s, { t: 'restart', press: true });
    expect(d.room.players.some((p) => p.back !== undefined)).toBe(false);
  });
});
