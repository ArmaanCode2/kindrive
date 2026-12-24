// Co-pilot in the room: teams, hearts, the peek, taps, a guide who goes, the end, wins and the seats of the next round.
import { describe, expect, it } from 'vitest';
import { BLIND_BACK_MS, BLIND_LAST_CALL_MS, GUIDE_AWAY_MS, PEEK_COST_MS, type BlindCar } from '../../src/game/copilot';
import { awardsOf, PARTY } from '../../src/game/party';
import { choiceOf, gateZ, modeOf, officialMs, RACE_ROLL_OUT_MS, startZ, type RaceChoice } from '../../src/game/race';
import { CAR_STATE_BYTES, CAR_STATE_TYPE, type CrashReport } from '../../src/net/protocol';
import { Harness, type Sock } from './harness';

function frameAt(z: number, runMs: number, v: number): ArrayBuffer {
  const b = new Uint8Array(CAR_STATE_BYTES), dv = new DataView(b.buffer);
  b[0] = CAR_STATE_TYPE;
  dv.setInt32(1, Math.round(runMs), true); dv.setInt32(13, Math.round(z * 100), true); dv.setInt16(17, 60, true); dv.setInt16(27, Math.round(v * 100), true);
  return b.buffer;
}

/** `n` players; the mode is picked, nobody has a seat yet. */
class Evening {
  readonly h = new Harness();
  readonly socks: Sock[];
  readonly z: number[]; readonly v: number[];
  constructor(n: number, race: RaceChoice = choiceOf('copilot', 5)) {
    this.socks = Array.from({ length: n }, () => this.h.join());
    this.z = this.socks.map((_, i) => startZ(i)); this.v = this.socks.map(() => 0);
    this.h.send(this.socks[0], { t: 'race', race });
  }
  get room() { return this.h.room.snapshot()!; }
  get blind(): BlindCar[] { return this.room.play!.blind!; }
  get runMs(): number { return this.h.t - this.room.run!.t0; }
  p(i: number) { return this.room.players.find((q) => q.id === i)!; }
  sit(i: number, car: number, seat: number): void { this.h.advance(1000); this.h.send(this.socks[i], { t: 'role', role: 'passenger', seat: { car, seat } }); }
  start(): void {
    this.h.advance(11_000);
    for (const s of this.socks) if (!s.closed) this.h.send(s, { t: 'ready', ready: true });
    expect(this.room.phase).toBe('running'); this.h.toT0(); this.z.forEach((_, i) => { this.z[i] = startZ(i); });
  }
  /** Time goes on; every driver says where the car is. */
  pass(ms: number): void {
    for (let left = ms; left > 0 && this.room.phase === 'running'; left -= 200) {
      const dt = Math.min(200, left); this.h.advance(dt);
      for (const q of this.room.players) if (this.room.phase === 'running' && q.status === 'driving' && q.connected) { this.z[q.id] += (this.v[q.id] * dt) / 1000; this.h.frameFrom(this.socks[q.id], frameAt(this.z[q.id], this.runMs, this.v[q.id])); }
      this.h.sync();
    }
  }
  crash(i: number, life = 0): void {
    const state: CrashReport = { px: 0, py: 0.6, pz: this.z[i], qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: this.v[i], wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 };
    this.h.send(this.socks[i], { t: 'crash', runMs: this.runMs, state, ...(life > 0 ? { life } : {}) });
  }
  finish(i: number): void { this.z[i] = gateZ(this.room.run!.race.km) + 1; this.h.frameFrom(this.socks[i], frameAt(this.z[i], this.runMs, 30)); this.h.send(this.socks[i], { t: 'finish', runMs: this.runMs }); }
}

describe('teams in the lobby', () => {
  it('"Make teams" seats everybody, whoever presses it, only in this mode and only in the lobby', () => {
    const e = new Evening(5); e.h.send(e.socks[4], { t: 'role', role: 'spectator' }); e.h.advance(1000);
    e.h.send(e.socks[3], { t: 'teams' });
    const seats = e.room.players.map((q) => (q.role === 'driver' ? 'D' : q.role === 'passenger' ? `${q.seat!.car}:${q.seat!.seat}` : 'S')); expect(seats).toEqual(['D', '0:1', 'D', '2:1', '0:2']);
    const race = new Evening(3, choiceOf('race', 5)); race.h.send(race.socks[0], { t: 'teams' }); expect(race.room.players.every((q) => q.role === 'driver')).toBe(true);
  });
  it('whoever would drive alone gets a team when the run starts; those who have one keep it', () => {
    const e = new Evening(4); e.sit(3, 1, 1); e.start();
    expect(e.blind.map((c) => c.crew)).toEqual([[0, 2], [1, 3]]); expect(e.p(2)).toMatchObject({ role: 'passenger', status: 'riding', seat: { car: 0, seat: 1 } }); expect(e.p(3).seat).toEqual({ car: 1, seat: 1 });
  });
  it('whoever drives the team is away and all the others are ready: it starts, and the guide drives', () => {
    const e = new Evening(3); e.sit(1, 0, 1); e.sit(2, 0, 2); e.h.drop(e.socks[0]); e.start();
    expect([1, 2].map((i) => [e.p(i).role, e.p(i).seat])).toEqual([['driver', null], ['passenger', { car: 1, seat: 1 }]]); expect(e.blind.map((c) => [c.slot, c.crew])).toEqual([[1, [1, 2]]]);
  });
  it('those who only watch start nothing', () => {
    const e = new Evening(2); for (const s of e.socks) { e.h.advance(1000); e.h.send(s, { t: 'role', role: 'spectator' }); } e.h.advance(11_000); for (const s of e.socks) e.h.send(s, { t: 'ready', ready: true }); expect(e.room.phase).toBe('lobby');
  });
  it('a friend who is away at the start is nobody\'s guide', () => {
    const e = new Evening(3); e.sit(1, 0, 1); e.sit(2, 0, 2); e.h.drop(e.socks[1]); e.h.advance(1000); e.start();
    expect(e.blind).toEqual([{ slot: 0, hits: 0, crew: [0, 2] }]); expect(e.p(2).seat).toEqual({ car: 0, seat: 1 });
  });
  it('alone one simply drives to the gate', () => { const e = new Evening(1); e.start(); expect(e.room.play).toBeUndefined(); e.v[0] = 30; e.pass(3000); e.crash(0); expect(e.room.phase).toBe('lobby'); });
});

describe('hearts', () => {
  it('a hard hit costs one and five seconds, the others stay in the car; with the third the team is out', () => {
    const e = new Evening(4); e.start(); e.v[0] = e.v[2] = 30; e.pass(10_000);
    for (const life of [0, 1]) {
      const at = e.runMs; e.crash(0, life); expect(e.blind[0].hits).toBe(life + 1); expect(e.p(0).status).toBe('driving'); expect(e.p(0).back!.life).toBe(life + 1);
      expect(e.p(0).back!.ms - at).toBeGreaterThanOrEqual(BLIND_BACK_MS); expect(e.p(0).back!.ms - at).toBeLessThan(BLIND_BACK_MS + 300); expect(e.p(1)).toMatchObject({ status: 'riding', seat: { car: 0, seat: 1 } });
      e.crash(0, life); expect(e.blind[0].hits).toBe(life + 1); // told again: nothing
      e.pass(9000);
    }
    e.crash(0, 2); expect(e.blind[0].hits).toBe(3); expect(e.p(0).status).toBe('out'); expect(e.p(1).status).toBe('spectating'); expect(e.room.phase).toBe('running');
    e.finish(2); expect(e.p(2).finish).toBeUndefined(); // (5 km in half a minute: nobody believes that)
  });
});

describe('the peek', () => {
  it('counts once, only for who drives blind, and costs five seconds at the gate: a team that peeked may come in first and be second', () => {
    const e = new Evening(4); e.start(); e.v[0] = e.v[2] = 36;
    e.pass(5000); e.h.send(e.socks[1], { t: 'peek', runMs: e.runMs }); expect(e.blind[0].peek).toBeUndefined();
    e.h.send(e.socks[0], { t: 'peek', runMs: e.runMs }); const at = e.blind[0].peek!; expect(at).toBeGreaterThan(4000); e.pass(2000); e.h.send(e.socks[0], { t: 'peek', runMs: e.runMs }); expect(e.blind[0].peek).toBe(at);
    e.pass(130_000); e.v[0] = 0; const ms = e.runMs; e.finish(0); expect(e.p(0).finish).toBe(Math.round(officialMs(ms, 0, 5) + PEEK_COST_MS)); expect(e.room.raceEnds! - e.h.t).toBe(BLIND_LAST_CALL_MS);
    e.pass(2000); e.finish(2); expect(e.p(2).finish!).toBeLessThan(e.p(0).finish!);
    e.pass(RACE_ROLL_OUT_MS + 1000); expect(e.room.phase).toBe('lobby'); expect(e.room.results!.map((r) => [r.id, r.with])).toEqual([[2, [{ id: 3, nickname: 'p3' }]], [0, [{ id: 1, nickname: 'p1' }]]]);
    expect(e.room.players.map((q) => q.wins ?? 0)).toEqual([0, 0, 1, 1]); // the whole team has won
  });
});

describe('taps', () => {
  it('go from the guide to the driver alone, at most four a second, and not at all when the leader has switched them off', () => {
    const e = new Evening(5); e.sit(4, 0, 2); e.start(); e.pass(1000); for (const s of e.socks) s.clear();
    const heard = (i: number) => e.socks[i].all('event').filter((m) => m.kind === 'tap').length;
    const [, guide, back] = e.blind[0].crew; e.h.send(e.socks[back], { t: 'tap', way: 'left' }); expect(heard(0)).toBe(0); // from the back seat: no
    for (let i = 0; i < 6; i++) { e.h.send(e.socks[guide], { t: 'tap', way: 'left' }); e.h.advance(110); }
    expect(heard(0)).toBeGreaterThan(1); expect(heard(0)).toBeLessThan(4); expect(e.socks.map((_, i) => heard(i)).filter((n) => n > 0).length).toBe(1);
    e.h.send(e.socks[guide], { t: 'tap', way: 'up' }); expect(e.socks[guide].last('error')?.code).toBe('BAD_MESSAGE');
    const off = new Evening(2, choiceOf('copilot', 5, false, { taps: false })); off.start(); off.pass(1000); off.socks[0].clear(); off.h.send(off.socks[1], { t: 'tap', way: 'left' }); expect(off.socks[0].all('event').length).toBe(0);
  });
});

describe('a guide who goes', () => {
  it('is replaced from the back seat: at once when the seat is empty, after ten seconds without a connection', () => {
    const e = new Evening(3); e.sit(1, 0, 1); e.sit(2, 0, 2); e.start(); e.v[0] = 20; e.pass(3000);
    e.h.send(e.socks[1], { t: 'role', role: 'spectator' }); expect(e.p(2).seat).toEqual({ car: 0, seat: 1 }); expect(e.blind[0].alone).toBeUndefined();
    const f = new Evening(3); f.sit(1, 0, 1); f.sit(2, 0, 2); f.start(); f.v[0] = 20; f.pass(3000); f.h.drop(f.socks[1]);
    f.pass(GUIDE_AWAY_MS - 1000); expect(f.p(2).seat).toEqual({ car: 0, seat: 2 }); f.pass(1500); expect(f.p(2).seat).toEqual({ car: 0, seat: 1 }); expect(f.p(1).seat).toEqual({ car: 0, seat: 2 }); expect(f.blind[0].alone).toBeUndefined();
  });
  it('who comes back in time finds the seat as it was', () => {
    const e = new Evening(2); e.start(); e.v[0] = 20; e.pass(3000); const name = e.socks[1].name; e.h.drop(e.socks[1]); e.pass(6000); e.socks[1] = e.h.join(name); e.pass(8000);
    expect(e.blind[0].alone).toBeUndefined(); expect(e.p(1)).toMatchObject({ status: 'riding', seat: { car: 0, seat: 1 } });
  });
  it('with nobody in the back the team no longer counts: it drives on, has no place, and nobody waits for it', () => {
    const e = new Evening(4); e.start(); e.v[0] = e.v[2] = 36; e.pass(5000); e.h.send(e.socks[1], { t: 'role', role: 'spectator' });
    expect(e.blind[0].alone).toBe(true); expect(e.p(0).status).toBe('driving'); expect(e.room.raceEnds).toBeUndefined();
    e.pass(131_000); e.finish(0); expect(e.p(0).finish).toBeUndefined(); e.finish(2); e.pass(RACE_ROLL_OUT_MS + 1000);
    expect(e.room.results!.map((r) => [r.id, r.outcome])).toEqual([[2, 'finished'], [0, 'alone']]); expect(e.room.players.map((q) => q.wins ?? 0)).toEqual([0, 0, 1, 1]);
    const two = new Evening(2); two.start(); two.pass(5000); two.h.send(two.socks[1], { t: 'role', role: 'spectator' }); two.pass(RACE_ROLL_OUT_MS + 1000); expect(two.room.phase).toBe('lobby'); expect(two.room.results![0].outcome).toBe('alone');
  });
});

describe('what the review found', () => {
  it('a guide who is away for a moment at the start sits this run out and guides again in the next one', () => {
    const e = new Evening(2); e.sit(1, 0, 1); const name = e.socks[1].name; e.h.drop(e.socks[1]); e.h.advance(1000); e.start(); expect(e.room.play).toBeUndefined(); // Ann simply drives
    e.socks[1] = e.h.join(name); e.pass(2000); e.h.send(e.socks[0], { t: 'leaveCar' }); expect(e.room.phase).toBe('lobby'); expect(e.p(1)).toMatchObject({ role: 'passenger', seat: { car: 0, seat: 1 } });
    e.start(); expect(e.blind).toEqual([{ slot: 0, hits: 0, crew: [0, 1] }]);
  });
  it('and if somebody else has the seat by then, they still get a team', () => {
    const e = new Evening(3); e.sit(1, 0, 1); const name = e.socks[1].name; e.h.drop(e.socks[1]); e.h.advance(1000); e.start();
    expect(e.blind.map((b) => b.crew)).toEqual([[0, 2]]); expect(e.p(1)).toMatchObject({ role: 'driver', seat: null }); e.socks[1] = e.h.join(name); e.pass(2000); e.h.send(e.socks[0], { t: 'leaveCar' }); e.start(); expect(e.blind.map((b) => b.crew)).toEqual([[2, 0, 1]]);
  });
  it('a team without its guide decides nothing: cars that stand still end the run, and a restart gives nobody a win', () => {
    const e = new Evening(4); e.start(); e.pass(5000); e.h.send(e.socks[1], { t: 'role', role: 'spectator' }); e.pass(6 * 60_000); expect(e.room.phase).toBe('lobby');
    const f = new Evening(6); f.start(); f.v[2] = 30; f.pass(3000); f.h.send(f.socks[1], { t: 'role', role: 'spectator' }); for (const life of [0, 1, 2]) { f.crash(2, life); f.pass(9000); } expect(f.p(2).status).toBe('out'); expect(f.room.phase).toBe('running');
    f.h.toRestartable(); for (const s of f.socks) f.h.send(s, { t: 'restart', press: true }); f.h.sync(); expect(f.room.run!.runId).toBe(2); expect(f.room.players.map((q) => q.wins ?? 0)).toEqual([0, 0, 0, 0, 0, 0]);
  });
  it('no peek from a wreck', () => { const e = new Evening(4); e.start(); e.v[0] = 30; e.pass(5000); e.crash(0); e.h.send(e.socks[0], { t: 'peek', runMs: e.runMs }); expect(e.blind[0].peek).toBeUndefined(); e.pass(6000); e.h.send(e.socks[0], { t: 'peek', runMs: e.runMs }); expect(e.blind[0].peek).toBeGreaterThan(0); });
});

describe('after a round', () => {
  it('the seats move on by one, and once more, until everybody has driven; a restart keeps them', () => {
    const e = new Evening(3); e.sit(1, 0, 1); e.sit(2, 0, 2); const order: number[][] = [];
    for (let round = 0; round < 3; round++) {
      e.start(); const d = e.blind[0].slot; order.push(e.blind[0].crew); e.v.fill(0); e.pass(3000);
      if (round === 0) { e.h.toRestartable(); for (const s of e.socks) e.h.send(s, { t: 'restart', press: true }); expect(e.blind[0].crew).toEqual([0, 1, 2]); e.h.toT0(); e.pass(1000); }
      e.h.send(e.socks[d], { t: 'leaveCar' }); expect(e.room.phase).toBe('lobby');
    }
    expect(order).toEqual([[0, 1, 2], [1, 2, 0], [2, 0, 1]]);
  });
  it('somebody who has chosen another seat meanwhile keeps the choice', () => {
    const e = new Evening(4); e.sit(1, 0, 1); e.sit(3, 2, 1); e.start(); e.pass(2000); e.h.send(e.socks[1], { t: 'role', role: 'driver' }); // (from the next run on)
    e.h.send(e.socks[0], { t: 'leaveCar' }); e.h.send(e.socks[2], { t: 'leaveCar' });
    expect(e.p(0).role).toBe('driver'); expect(e.p(1).role).toBe('driver'); expect(e.p(3).role).toBe('driver'); expect(e.p(2).seat).toEqual({ car: 3, seat: 1 });
  });
  it('a room that slept in the middle of a run knows its teams, their hearts and the peek', () => {
    const e = new Evening(4); e.start(); e.v[0] = 30; e.pass(8000); e.h.send(e.socks[0], { t: 'peek', runMs: e.runMs }); e.crash(0); const was = JSON.stringify(e.blind); e.h.hibernate(e.socks); e.h.sync();
    e.pass(1000); expect(JSON.stringify(e.blind)).toBe(was);
  });
});

describe('the seats belong to Co-pilot', () => {
  const roles = (e: Evening) => e.room.players.map((q) => (q.seat ? `${q.role} ${q.seat.car}/${q.seat.seat}` : q.role));
  it('after it everybody drives, rides or watches again as they had chosen, also those the teams needed', () => {
    const e = new Evening(4, choiceOf('race', 5)), pick = (race: RaceChoice) => { e.h.advance(1000); e.h.send(e.socks[0], { t: 'race', race }); }; e.sit(2, 1, 1); e.h.advance(1000); e.h.send(e.socks[3], { t: 'role', role: 'spectator' });
    const own = ['driver', 'driver', 'passenger 1/1', 'spectator']; expect(roles(e)).toEqual(own); pick(choiceOf('copilot', 5)); e.h.advance(1000); e.h.send(e.socks[0], { t: 'teams' }); expect(roles(e)).toEqual(['driver', 'driver', 'passenger 1/1', 'passenger 0/1']);
    pick(choiceOf('race', 5)); expect(roles(e)).toEqual(own); pick(choiceOf('copilot', 5)); e.h.advance(1000); e.h.send(e.socks[0], { t: 'teams' }); e.start(); e.pass(2000); for (const i of [0, 1]) e.h.send(e.socks[i], { t: 'leaveCar' });
    expect(e.room.phase).toBe('lobby'); expect(roles(e)).toEqual(['passenger 3/1', 'passenger 2/1', 'driver', 'driver']); pick(PARTY[0]); expect(roles(e)).toEqual(own);
  });
  it('also when the next mode is picked during the run, and a choice made meanwhile holds', () => {
    const e = new Evening(2); e.start(); e.pass(2000); e.h.send(e.socks[0], { t: 'race', race: choiceOf('race', 5) }); e.h.send(e.socks[0], { t: 'leaveCar' }); expect(roles(e)).toEqual(['driver', 'driver']);
    const f = new Evening(3); f.h.send(f.socks[0], { t: 'teams' }); expect(roles(f)).toEqual(['driver', 'passenger 0/1', 'passenger 0/2']); f.h.advance(1000); f.h.send(f.socks[2], { t: 'role', role: 'spectator' }); f.h.advance(1000); f.h.send(f.socks[0], { t: 'race', race: PARTY[0] }); expect(roles(f)).toEqual(['driver', 'driver', 'spectator']);
  });
  it('a party night goes on with whoever went out early and is still here, but needs two who drive', () => {
    const e = new Evening(2, PARTY[0]); e.start(); e.v[0] = 30; e.pass(3000); e.h.send(e.socks[1], { t: 'leaveCar' }); e.pass(80_000); expect(e.p(1).away).toBe(true); e.h.send(e.socks[0], { t: 'leaveCar' }); expect(e.room.phase).toBe('lobby'); expect(modeOf(e.room.race)).toBe('last');
    const w = new Evening(2, PARTY[0]); w.h.advance(1000); w.h.send(w.socks[1], { t: 'role', role: 'spectator' }); w.start(); w.pass(3000); w.h.send(w.socks[0], { t: 'leaveCar' }); expect(w.room.phase).toBe('lobby'); expect(modeOf(w.room.race)).toBe('race');
  });
  it('the award for the best guide goes to whoever guides at the gate', () => {
    const e = new Evening(3); e.start(); expect(e.blind.map((b) => b.crew)).toEqual([[0, 1, 2]]); e.v[0] = 36; e.pass(5000); e.h.send(e.socks[1], { t: 'role', role: 'spectator' }); e.pass(131_000); e.finish(0); e.pass(RACE_ROLL_OUT_MS + 1000); expect(e.room.phase).toBe('lobby');
    expect(e.room.results![0].with!.map((w) => w.id)).toEqual([2, 1]); expect(awardsOf(e.room.results!, 'copilot').map((a) => [a.kind, a.id])).toEqual([['guide', 2]]);
  });
});

describe('what the second review found', () => {
  const roles = (e: Evening) => e.room.players.map((q) => (q.seat ? `${q.role} ${q.seat.car}/${q.seat.seat}` : q.role));
  const say = (e: Evening, i: number, msg: unknown) => { e.h.advance(1000); e.h.send(e.socks[i], msg); }, pick = (e: Evening, race: RaceChoice) => say(e, e.room.players.find((q) => q.leader)!.id, { t: 'race', race }), race = choiceOf('race', 5), copilot = choiceOf('copilot', 5);
  it('a guide whose driver goes gets a team at the next start and does not only watch', () => {
    const e = new Evening(4); say(e, 0, { t: 'teams' }); expect(roles(e)).toEqual(['driver', 'passenger 0/1', 'driver', 'passenger 2/1']); say(e, 0, { t: 'role', role: 'spectator' }); expect(roles(e)).toEqual(['spectator', 'driver', 'driver', 'passenger 2/1']);
    e.start(); expect(e.blind.map((b) => b.crew)).toEqual([[2, 3, 1]]); const f = new Evening(2, race); f.sit(1, 0, 1); say(f, 0, { t: 'role', role: 'spectator' }); expect(roles(f)).toEqual(['spectator', 'spectator']); // (in the other modes as ever)
    const g = new Evening(4); say(g, 0, { t: 'teams' }); g.h.drop(g.socks[0]); g.h.advance(61_000); g.h.sync(); expect(roles(g)).toEqual(['driver', 'driver', 'passenger 2/1']); // (closed the page)
  });
  it('nobody rides with a stranger who has the place of a friend who left', () => {
    const e = new Evening(4, race); e.sit(2, 1, 1); pick(e, copilot); e.sit(2, 0, 1); expect(roles(e)).toEqual(['driver', 'driver', 'passenger 0/1', 'driver']); e.h.drop(e.socks[1]); e.h.advance(61_000); e.h.sync(); expect(e.room.players.length).toBe(3);
    e.socks[1] = e.h.join('new'); expect(e.p(1).nickname).toBe('new'); pick(e, race); expect(roles(e)).toEqual(['driver', 'driver', 'driver', 'driver']);
  });
  it('what everybody had chosen outlives a room that sleeps before it has saved', () => {
    const e = new Evening(3); e.h.advance(21_000); e.h.sync(); /* (who is here is saved, what follows is not) */ say(e, 0, { t: 'teams' }); expect(roles(e)).toEqual(['driver', 'passenger 0/1', 'passenger 0/2']); say(e, 2, { t: 'role', role: 'spectator' }); e.h.hibernate(e.socks); expect(roles(e)).toEqual(['driver', 'passenger 0/1', 'spectator']); pick(e, race); expect(roles(e)).toEqual(['driver', 'driver', 'spectator']);
    e.h.hibernate(e.socks); pick(e, copilot); e.sit(2, 0, 1); e.h.hibernate(e.socks); pick(e, race); expect(roles(e)).toEqual(['driver', 'driver', 'spectator']);
  });
  it('whoever was away while the teams were made rides with their friend again afterwards', () => {
    const e = new Evening(4, race); e.sit(2, 1, 1); const name = e.socks[2].name; e.h.drop(e.socks[2]); pick(e, copilot); say(e, 0, { t: 'teams' }); expect(roles(e)).toEqual(['driver', 'passenger 0/1', 'driver', 'passenger 0/2']);
    e.socks[2] = e.h.join(name); pick(e, race); expect(roles(e)).toEqual(['driver', 'driver', 'passenger 1/1', 'driver']);
  });
  it('a watcher at the wheel who says that they want to drive drives on after Co-pilot', () => {
    const e = new Evening(2, race); say(e, 0, { t: 'role', role: 'spectator' }); pick(e, copilot); say(e, 1, { t: 'teams' }); expect(roles(e)).toEqual(['driver', 'passenger 0/1']); say(e, 0, { t: 'role', role: 'driver' }); pick(e, race); expect(roles(e)).toEqual(['driver', 'driver']);
  });
  it('nor does one who had only watched, and who took the seat themselves; and a rider is with their friend again afterwards', () => {
    const e = new Evening(4, race); e.sit(1, 0, 1); say(e, 0, { t: 'role', role: 'spectator' }); expect(roles(e)).toEqual(['spectator', 'spectator', 'driver', 'driver']); pick(e, copilot); e.sit(1, 2, 1); say(e, 2, { t: 'role', role: 'spectator' }); expect(roles(e)).toEqual(['spectator', 'driver', 'spectator', 'driver']);
    const f = new Evening(4, race); f.sit(2, 1, 1); pick(f, copilot); f.sit(1, 0, 1); expect(roles(f)).toEqual(['driver', 'passenger 0/1', 'driver', 'driver']); pick(f, race); expect(roles(f)).toEqual(['driver', 'driver', 'passenger 1/1', 'driver']);
  });
  it('somebody is left to drive when a guide goes and the room restarts right after the seats have changed', () => {
    const e = new Evening(2); e.sit(0, 1, 1); e.h.advance(21_000); e.h.sync(); say(e, 1, { t: 'role', role: 'spectator' }); expect(roles(e)).toEqual(['driver', 'spectator']); e.sit(1, 0, 1); e.h.drop(e.socks[0]); e.h.hibernate([e.socks[1]]); expect(roles(e)).toEqual(['driver', 'passenger 0/1']);
  });
  it('never two people on one seat, also when a page asks for too much at once', () => {
    const e = new Evening(4, race); e.sit(1, 0, 1); pick(e, copilot); e.sit(1, 3, 1); e.sit(2, 0, 1); e.start(); e.pass(2000); for (let i = 0; i < 8; i++) e.h.send(e.socks[1], { t: 'car', car: i % 2 ? 'swift' : 'brz' }); e.h.send(e.socks[1], { t: 'role', role: 'driver' });
    e.h.send(e.socks[0], { t: 'race', race }); for (const i of [0, 3]) e.h.send(e.socks[i], { t: 'leaveCar' }); expect(e.room.phase).toBe('lobby'); const seats = e.room.players.filter((q) => q.seat).map((q) => `${q.seat!.car}/${q.seat!.seat}`); expect(new Set(seats).size).toBe(seats.length);
  });
  it('two riders who have swapped their cars for Co-pilot are both back in their own afterwards', () => {
    const e = new Evening(4, race); e.sit(1, 0, 1); e.sit(2, 3, 1); pick(e, copilot); e.sit(2, 0, 2); e.sit(1, 3, 1); e.sit(2, 0, 1); expect(roles(e)).toEqual(['driver', 'passenger 3/1', 'passenger 0/1', 'driver']); pick(e, race); expect(roles(e)).toEqual(['driver', 'passenger 0/1', 'passenger 3/1', 'driver']);
  });
  it('whatever happens in the seats during Co-pilot, everybody is at their own choice again after it, and never two on one seat', () => {
    let seed = 7; const random = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    for (let night = 0; night < 60; night++) {
      const n = 3 + random(4), e = new Evening(n, race); e.h.advance(21_000); e.h.sync(); // (who is here is saved from now on: a room that sleeps before that lets them join again)
      for (let k = 0; k < 4; k++) { const i = 1 + random(n - 1); if (random(4) === 0) say(e, i, { t: 'role', role: 'spectator' }); else e.sit(i, random(n), 1 + random(3)); }
      const own = roles(e); pick(e, copilot);
      // Seats alone: whoever says that they want to drive or watch has made a choice that holds.
      for (let k = 0; k < 8; k++) { if (random(4) === 0) say(e, random(n), { t: 'teams' }); else e.sit(random(n), random(n), 1 + random(3)); const seats = e.room.players.filter((q) => q.seat).map((q) => `${q.seat!.car}/${q.seat!.seat}`); expect(new Set(seats).size).toBe(seats.length); for (const q of e.room.players) if (q.seat) expect(e.p(q.seat.car).role).toBe('driver'); }
      if (random(2) === 0) e.h.hibernate(e.socks);
      pick(e, race); expect(roles(e), `night ${night}`).toEqual(own);
    }
  });
  it('a watcher whom a team has put at the wheel says that they want to drive and leaves: that holds, also if the room sleeps then', () => {
    const e = new Evening(2, race); say(e, 0, { t: 'role', role: 'spectator' }); pick(e, copilot); say(e, e.room.players.find((q) => q.leader)!.id, { t: 'teams' }); expect(roles(e)).toEqual(['driver', 'passenger 0/1']);
    e.h.advance(21_000); e.h.sync(); e.h.advance(21_000); e.h.sync(); e.h.join(); say(e, 0, { t: 'role', role: 'driver' }); e.h.drop(e.socks[0]); e.h.hibernate([e.socks[1]]); e.h.advance(1000); e.h.join('p0');
    pick(e, race); expect(e.p(0).role).toBe('driver');
  });
});
