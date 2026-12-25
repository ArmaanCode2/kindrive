// Phase 5, step 5: positions and heads over the links, against the real room rules with a slow way to the room.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newCarStateRecord } from '../../src/net/codec';
import type { CarStateRecord } from '../../src/net/contracts';
import { createPlaybackClock, createRemoteCarTracker } from '../../src/net/index';
import { LINK_CAR, LINK_CAR_BYTES, LINK_HEAD, LINK_HEAD_BYTES } from '../../src/net/linkFrames';
import { MAX_FRAME_DEVIATION_M } from '../../src/net/remoteCars';
import { CAR_FLAG, CAR_STATE_BYTES, DRIVER_GRACE_MS, START_DELAY_MS, type CrashReport } from '../../src/net/protocol';
import { Rng } from '../../src/core/prng';
import { RoomWorld, client, type Client } from './roomWorld';

const SPEED = 30;
const z = (runMs: number) => 20 + (SPEED * runMs) / 1000;

/** A driver at 30 m/s: sends 20 positions a second on the shared clock, as the game does. */
class Driver {
  tick = 0;
  flags = 0;
  on = true;
  standing = false;
  readonly rec = newCarStateRecord();
  constructor(readonly c: Client) {}
  runMs(): number {
    const run = this.c.conn.room?.run;
    return run ? Math.max(0, this.c.conn.clock.now() - run.t0) : 0;
  }
  send(): void {
    const me = this.c.conn.room?.players.find((p) => p.id === this.c.conn.you);
    this.tick += 3;
    if (!this.on || (me?.status !== 'driving' && me?.status !== 'paused')) return;
    const r = this.rec;
    r.tick = this.tick & 0xffff;
    r.runMs = Math.round(this.runMs());
    r.flags = this.flags;
    r.playerId = 6; // (a wrong one: nobody may believe it)
    r.px = 1;
    if (!this.standing) r.pz = z(r.runMs);
    r.vz = this.standing ? 0 : SPEED;
    this.c.conn.sendCarState(r);
  }
}

/** Positions sent to the room. */
const binaries = (w: RoomWorld, name: string) => w.sent.filter((s) => s.name === name && typeof s.data !== 'string' && s.data.byteLength >= CAR_STATE_BYTES).reduce((n, s) => n + Math.floor((s.data as ArrayBuffer).byteLength / CAR_STATE_BYTES), 0);
/** Messages with positions or heads in them: what the free plan counts. */
const messages = (w: RoomWorld, name: string) => w.sent.filter((s) => s.name === name && typeof s.data !== 'string').length;
/** World z of the last position in a message. */
const newestZ = (data: ArrayBuffer) => new DataView(data).getInt32((Math.floor(data.byteLength / CAR_STATE_BYTES) - 1) * CAR_STATE_BYTES + 13, true) / 100;

describe('positions over the links', () => {
  let w: RoomWorld;
  let drivers: Driver[];
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    w = new RoomWorld();
    w.roomMs = 600; // the owner's way to the room: 1.2 s from one player to another
  });
  afterEach(() => vi.restoreAllMocks());

  /** Everybody in the room, ready, and the run at its start. */
  async function start(n: number, links: (i: number) => boolean = () => true): Promise<Client[]> {
    const all = Array.from({ length: n }, (_, i) => client(w, `p${i}`, links(i)));
    await w.advance(6000);
    for (const c of all) c.conn.sendControl({ t: 'ready', ready: true });
    drivers = all.map((c) => new Driver(c));
    await drive(1300 + START_DELAY_MS);
    return all;
  }
  /** Every driver sends every 50 ms. */
  async function drive(ms: number, each?: () => void): Promise<void> {
    for (let t = 0; t < ms; t += 50) {
      for (const d of drivers) d.send();
      await w.advance(50);
      each?.();
    }
  }
  const lateness = (c: Client, r: CarStateRecord) => c.conn.clock.now() - c.conn.room!.run!.t0 - r.runMs;

  it('arrive in milliseconds instead of over a second, once each, in order, with the sender\'s real slot', async () => {
    const [a] = await start(2);
    await drive(3000);
    a.cars.length = 0;
    let worst = 0;
    await drive(5000, () => { const last = a.cars.at(-1); if (last) worst = Math.max(worst, lateness(a, last)); });
    expect(a.cars.length).toBeGreaterThan(95);
    expect(worst).toBeLessThan(100);
    expect(new Set(a.cars.map((r) => r.playerId))).toEqual(new Set([1]));
    const ticks = a.cars.map((r) => r.tick);
    expect(ticks).toEqual([...new Set(ticks)].sort((x, y) => x - y));
  });

  it('the room gets 5 a second while everybody is direct, in one message, and nobody is taken for silent', async () => {
    const all = await start(3);
    await drive(2000);
    w.sent.length = 0;
    await drive(10_000);
    for (let i = 0; i < 3; i++) {
      expect(binaries(w, `p${i}`)).toBeGreaterThanOrEqual(45);
      expect(binaries(w, `p${i}`)).toBeLessThanOrEqual(76);
      expect(messages(w, `p${i}`)).toBeLessThanOrEqual(27); // a slow way to the room: every 400 ms
      expect(w.hub.player(i)?.status).toBe('driving');
    }
    expect(all[0].conn.room?.phase).toBe('running');
  });

  it('with a quick way to the room one message a second is enough, 5 positions in each', async () => {
    w.roomMs = 40;
    await start(3);
    await drive(2000);
    w.sent.length = 0;
    await drive(10_000);
    for (let i = 0; i < 3; i++) {
      expect(messages(w, `p${i}`)).toBeGreaterThanOrEqual(9);
      expect(messages(w, `p${i}`)).toBeLessThanOrEqual(12);
      expect(binaries(w, `p${i}`)).toBeGreaterThanOrEqual(45);
      expect(w.hub.player(i)?.status).toBe('driving');
    }
  });

  it('a link that dies with a quick way to the room: the car keeps its place although the room heard of it once a second', async () => {
    w.roomMs = 40;
    const [a] = await start(2);
    await drive(4000);
    const tracker = createRemoteCarTracker();
    const pose = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false };
    let seen = a.cars.length - 1, worst = 0;
    const play = (ms: number) => drive(ms, () => {
      tracker.fallbackAgeMs = a.conn.relayAgeMs!(1);
      for (; seen < a.cars.length; seen++) tracker.push(a.cars[seen]);
      const t = a.conn.clock.now() - a.conn.room!.run!.t0;
      if (tracker.sample(t, pose)) worst = Math.max(worst, Math.abs(z(t) - pose.pz));
    });
    await play(1000);
    w.rtc.dead = w.rtc.blocked = w.rtc.silentClose = true;
    await play(5000);
    expect(worst).toBeLessThan(4);
  });

  it('one player who needs the room\'s copies: everybody sends 20 a second there, and that player sees every car', async () => {
    const [a, , c] = await start(3, (i) => i !== 2);
    await drive(3000);
    w.sent.length = 0;
    c.cars.length = a.cars.length = 0;
    await drive(5000);
    expect(binaries(w, 'p0')).toBeGreaterThan(90);
    for (const from of [0, 1]) expect(c.cars.filter((r) => r.playerId === from).length).toBeGreaterThan(90);
    // The direct pair among them still has its short way.
    expect(a.cars.filter((r) => r.playerId === 1).length).toBeGreaterThan(90);
    expect(lateness(a, a.cars.filter((r) => r.playerId === 1).at(-1)!)).toBeLessThan(120);
    expect(lateness(a, a.cars.filter((r) => r.playerId === 2).at(-1)!)).toBeGreaterThan(1000);
  });

  it('alone in the room, 5 a second are enough', async () => {
    await start(1);
    await drive(1000);
    w.sent.length = 0;
    await drive(4000);
    expect(binaries(w, 'p0')).toBeLessThanOrEqual(32);
    expect(messages(w, 'p0')).toBeLessThanOrEqual(11);
    expect(w.hub.player(0)?.status).toBe('driving');
  });

  it('somebody joining in the middle gets 20 a second until their links are up', async () => {
    await start(2);
    await drive(3000);
    const late = client(w, 'late');
    await drive(2500);
    w.sent.length = 0;
    await drive(500);
    expect(binaries(w, 'p0')).toBeGreaterThanOrEqual(8);
    await drive(8000);
    w.sent.length = 0;
    await drive(2000);
    expect(late.conn.mesh!.phase(0)).toBe('open');
    expect(messages(w, 'p0')).toBeLessThanOrEqual(6);
  });

  it('loss and overtaking: still in order, no copy taken for news, and the viewing delay stays short', async () => {
    const rng = new Rng(7);
    w.rtc.drop = () => rng.next() < 0.03;
    w.rtc.extraMs = () => (rng.next() < 0.2 ? 80 : 0);
    const [a] = await start(2);
    await drive(3000);
    a.cars.length = 0;
    const playback = createPlaybackClock();
    let seen = 0;
    await drive(12_000, () => {
      for (; seen < a.cars.length; seen++) playback.observe(a.cars[seen].runMs, a.conn.clock.now() - a.conn.room!.run!.t0);
    });
    const ticks = a.cars.map((r) => r.tick);
    expect(ticks).toEqual([...new Set(ticks)].sort((x, y) => x - y));
    expect(a.cars.length).toBeGreaterThan(180); // of 240: 3% lost, 20% overtaken (an older position is no news)
    expect(playback.delayMs).toBeLessThan(300);
  });

  it('a link that dies in the middle: the room\'s copies take over, the car never jumps, and it goes back when the link does', async () => {
    const [a] = await start(2);
    await drive(4000);
    a.cars.length = 0;
    const tracker = createRemoteCarTracker();
    const pose = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false };
    let seen = 0, last = Number.NaN, lastAt = 0, worst = 0, behind = 0;
    const frame = () => {
      for (; seen < a.cars.length; seen++) tracker.push(a.cars[seen]);
      const t = a.conn.clock.now() - a.conn.room!.run!.t0;
      if (!tracker.sample(t, pose)) return;
      if (last === last) worst = Math.max(worst, Math.abs(pose.pz - last - (pose.vz * (t - lastAt)) / 1000));
      last = pose.pz; lastAt = t;
      behind = z(t) - pose.pz;
    };
    /** 60 frames a second, 20 positions a second. */
    const play = async (ms: number) => {
      for (let t = 0; t < ms; t += 50) {
        for (const d of drivers) d.send();
        for (const dt of [17, 17, 16]) { await w.advance(dt); frame(); }
      }
    };
    await play(2000);
    expect(Math.abs(behind)).toBeLessThan(0.5);
    w.rtc.dead = w.rtc.blocked = w.rtc.silentClose = true;
    await play(6000);
    expect(lateness(a, a.cars.at(-1)!)).toBeGreaterThan(1000);
    w.sent.length = 0;
    await play(1000);
    expect(binaries(w, 'p1')).toBeGreaterThan(18); // 20 a second again
    expect(worst).toBeLessThan(1);
    w.rtc.dead = w.rtc.blocked = false;
    await play(16_000);
    expect(lateness(a, a.cars.at(-1)!)).toBeLessThan(100);
    expect(Math.abs(behind)).toBeLessThan(0.5);
    expect(worst).toBeLessThan(1);
    expect(MAX_FRAME_DEVIATION_M).toBeLessThan(1);
  });

  it('a link that dies in the middle: the car keeps its speed until the room\'s copies come', async () => {
    const [a] = await start(2);
    await drive(4000);
    expect(a.conn.relayAgeMs!(1)).toBeGreaterThan(1000);
    const tracker = createRemoteCarTracker();
    const pose = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false };
    let seen = a.cars.length - 1, worst = 0;
    const play = (ms: number) => drive(ms, () => {
      tracker.fallbackAgeMs = a.conn.relayAgeMs!(1);
      for (; seen < a.cars.length; seen++) tracker.push(a.cars[seen]);
      const t = a.conn.clock.now() - a.conn.room!.run!.t0;
      if (tracker.sample(t, pose)) worst = Math.max(worst, Math.abs(z(t) - pose.pz));
    });
    await play(1000);
    expect(worst).toBeLessThan(0.5);
    w.rtc.dead = w.rtc.blocked = w.rtc.silentClose = true;
    await play(5000);
    expect(worst).toBeLessThan(10); // 20 m if it slowed down after a quarter of a second
  });

  it('whoever stops hearing us says so through the room: 20 a second at the latest when the last heartbeat runs out', async () => {
    w.roomMs = 50;
    const [, b] = await start(2);
    await drive(4000);
    w.sent.length = 0;
    w.rtc.dead = w.rtc.blocked = w.rtc.silentClose = true;
    let told = 0;
    await drive(1600, () => { told += w.sent.some((s) => s.name === 'p0' && typeof s.data === 'string' && s.data.includes('"deaf"')) ? 1 : 0; });
    expect(told).toBeGreaterThan(8); // within about 1.2 s (700 ms, and the next heartbeat)
    expect(b.conn.mesh!.hearsUsAt(0)).toBe(Number.NEGATIVE_INFINITY);
    w.sent.length = 0;
    await drive(1000);
    expect(binaries(w, 'p1')).toBeGreaterThan(17);
  });

  it('a hit traffic car is claimed with our newest position at the room, so the claim is not too far from it', async () => {
    const [a] = await start(2);
    await drive(3000);
    w.sent.length = 0;
    const d = drivers[0]; d.send();
    a.conn.sendControl({ t: 'claim', id: 5, runMs: d.rec.runMs, state: { px: 1, py: 0, pz: d.rec.pz + 5, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 20, wx: 0, wy: 0, wz: 0 } });
    const mine = w.sent.filter((s) => s.name === 'p0');
    expect(mine.map((s) => (typeof s.data === 'string' ? JSON.parse(s.data).t : 'positions'))).toEqual(['positions', 'claim']);
    expect(newestZ(mine[0].data as ArrayBuffer)).toBeCloseTo(d.rec.pz, 1);
  });

  it('at 30 fps, where positions come 33 and 67 ms apart, whoever needs the room gets each as it comes', async () => {
    await start(3, (i) => i !== 2);
    await drive(2000);
    w.sent.length = 0;
    const waits: number[] = [];
    for (let t = 0; t < 3000; t += 100) for (const step of [67, 33]) {
      const before = messages(w, 'p0');
      for (const d of drivers) d.send();
      waits.push(messages(w, 'p0') - before);
      await w.advance(step);
    }
    expect(waits.every((n) => n === 1)).toBe(true);
    expect(binaries(w, 'p0')).toBe(messages(w, 'p0'));
  });

  it('somebody who joins in the middle gets our newest position first, not all that waited for the next message', async () => {
    w.roomMs = 40;
    const [a] = await start(2);
    for (const more of [2000, 2350, 2700]) { // (at any moment of the second a message is filled)
      await drive(more);
      const n = a.conn.room!.players.length, late = client(w, `late${n}`);
      let known = -1;
      await drive(1500, () => { if (known < 0 && a.conn.room!.players.length > n) known = w.sent.length; });
      expect(known).toBeGreaterThan(0);
      const after = w.sent.slice(known).filter((s) => s.name === 'p0' && typeof s.data !== 'string');
      expect((after[0].data as ArrayBuffer).byteLength).toBeLessThan(2 * CAR_STATE_BYTES);
      late.conn.close();
      await drive(1500);
    }
  });

  it('a friend who had the tab hidden for a while is not taken for one with a slow way', async () => {
    w.roomMs = 40;
    const [a] = await start(2);
    await drive(3000);
    const usual = a.conn.relayAgeMs!(1);
    const b = drivers[1];
    b.flags = CAR_FLAG.PAUSED; b.send(); b.on = false;
    await drive(6000);
    b.flags = 0; b.on = true;
    await drive(3000);
    expect(a.conn.relayAgeMs!(1)).toBeLessThan(usual + 300);
  });

  it('through the room the head rides along with the positions, and a day that is half used up halves the messages', async () => {
    const [a, , c] = await start(3, (i) => i !== 2);
    await drive(3000);
    const drive10 = async (ms: number) => { let n = 0; await drive(ms, () => { if (n++ % 2 === 0) a.conn.sendHeadState({ playerId: 0, yaw: 0.5, pitch: 0 }); }); };
    w.sent.length = 0;
    c.heads.length = 0;
    await drive10(5000);
    expect(messages(w, 'p0')).toBeGreaterThan(90);
    expect(messages(w, 'p0')).toBeLessThanOrEqual(102); // (150 if the heads went by themselves)
    expect(c.heads.filter((h) => h.playerId === 0).length).toBeGreaterThan(30);
    w.hub.room.setDay(true, false);
    w.flush();
    await drive(1500);
    expect(a.conn.room?.thrift).toBe(true);
    w.sent.length = 0;
    await drive10(5000);
    expect(messages(w, 'p0')).toBeLessThanOrEqual(52);
    expect(binaries(w, 'p0')).toBeGreaterThan(90); // no position is lost
  });

  it('a driver who loses the room, not the links: friends see their car brake at once', async () => {
    const [a, b] = await start(2);
    await drive(3000);
    w.sockets[1].ws.cut();
    drivers[1].flags = CAR_FLAG.PAUSED; // (the game brakes)
    a.cars.length = 0;
    const sure = vi.spyOn(b.conn.mesh!, 'sendSure');
    let late = 0;
    await drive(1000, () => { late = Math.max(late, lateness(a, a.cars.at(-1)!)); });
    expect(late).toBeLessThan(100);
    expect(a.cars.length).toBeGreaterThan(15);
    expect(a.cars.every((r) => (r.flags & CAR_FLAG.PAUSED) !== 0)).toBe(true);
    expect(sure.mock.calls.length).toBeLessThanOrEqual(8); // the change goes the sure way, not every position
  });

  it('a hidden tab: its PAUSED position reaches everybody, over the room and the links, although nothing repeats it', async () => {
    const [a] = await start(2);
    await drive(3000);
    w.rtc.drop = () => true; // the lossy channel loses exactly this one
    w.sent.length = 0;
    const [, b] = drivers;
    b.flags = CAR_FLAG.PAUSED;
    b.send();
    b.on = false;
    await w.advance(30);
    expect(a.cars.at(-1)!.flags & CAR_FLAG.PAUSED).toBeTruthy();
    expect(messages(w, 'p1')).toBe(1);
    await w.advance(3000); // the room's late copies, without the flag, change nothing
    expect(a.cars.at(-1)!.flags & CAR_FLAG.PAUSED).toBeTruthy();
  });

  it('the newest position goes to the room right before leaveCar and crash, whatever the pace', async () => {
    for (const how of ['leaveCar', 'crash'] as const) {
      w = new RoomWorld();
      await start(2);
      await drive(3050);
      const d = drivers[0];
      w.sent.length = 0;
      for (let i = 0; i < 3; i++) { d.send(); await w.advance(50); } // some of them are held back
      w.sent.length = 0;
      const state: CrashReport = { px: 1, py: 0, pz: d.rec.pz, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: SPEED, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 };
      d.c.conn.sendControl(how === 'crash' ? { t: 'crash', runMs: d.rec.runMs, state } : { t: 'leaveCar' });
      expect(w.sent.map((s) => (typeof s.data === 'string' ? JSON.parse(s.data).t : newestZ(s.data)))).toEqual([expect.closeTo(d.rec.pz, 1), how]);
      d.on = false;
      await drive(2000);
      expect(w.hub.player(0)?.status).toBe('out');
    }
  });

  it('a new run: a direct position that overtakes the room\'s message is not taken into the old run', async () => {
    const all = await start(2);
    await drive(9000);
    const [a, b] = all;
    for (const c of all) c.conn.sendControl({ t: 'restart', press: true });
    w.slower.set('p0', 900); // b hears of the new run long before a does
    const old = a.conn.room!.run!.runId;
    a.cars.length = 0;
    let bad = 0;
    await drive(6000, () => {
      const id = a.conn.room!.run!.runId;
      for (const r of a.cars.splice(0)) if (id === old && r.runMs < 5000) bad++;
    });
    expect(a.conn.room!.run!.runId).toBe(old + 1);
    expect(bad).toBe(0);
    expect(b.cars.length).toBeGreaterThan(0);
    a.cars.length = 0;
    await drive(1000);
    expect(a.cars.length).toBeGreaterThan(18); // and the new run's positions are taken
  });
});

describe('a crash over the links', () => {
  let w: RoomWorld;
  let drivers: Driver[];
  beforeEach(() => { vi.spyOn(console, 'info').mockImplementation(() => {}); w = new RoomWorld(); w.roomMs = 600; });
  afterEach(() => vi.restoreAllMocks());

  async function run(): Promise<Client[]> {
    const all = ['a', 'b', 'c'].map((n) => client(w, n, n !== 'c'));
    await w.advance(6000);
    for (const c of all) c.conn.sendControl({ t: 'ready', ready: true });
    drivers = all.map((c) => new Driver(c));
    await drive(1300 + START_DELAY_MS + 4000);
    return all;
  }
  async function drive(ms: number): Promise<void> {
    for (let t = 0; t < ms; t += 50) { for (const d of drivers) d.send(); await w.advance(50); }
  }
  const crashOf = (d: Driver, over: Partial<CrashReport> = {}): CrashReport =>
    ({ px: 1, py: 0, pz: d.rec.pz, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: SPEED, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1, ...over });
  const roomCrashes = (c: Client) => c.messages.filter((m) => m.t === 'event' && m.kind === 'crash');

  it('reaches a linked friend in milliseconds, once, however often it is repeated to the room; the others hear it from the room', async () => {
    const [a, b, c] = await run();
    const after = { vx: 0, vy: 0, vz: 4, wy: 0.1 };
    const msg = { t: 'crash', runMs: Math.round(drivers[1].runMs()), state: crashOf(drivers[1]), after } as const;
    b.conn.sendControl(msg);
    await w.advance(20);
    expect(a.crashes).toEqual([{ car: 1, runMs: msg.runMs, state: msg.state, after }]);
    expect(roomCrashes(a)).toEqual([]);
    const texts = vi.spyOn(b.conn.mesh!, 'sendText');
    b.conn.sendControl(msg); // the game repeats it until the room has us out
    await w.advance(1300);
    expect(texts).not.toHaveBeenCalled();
    expect(a.crashes).toHaveLength(1);
    expect(c.crashes).toEqual([]);
    for (const x of [a, b, c]) expect(roomCrashes(x)).toHaveLength(1);
    expect(roomCrashes(a)[0]).toMatchObject({ car: 1, runMs: msg.runMs, state: msg.state, after });
  });

  it('reaches a linked friend while the crashing player\'s way to the room is down', async () => {
    const [a, b] = await run();
    w.sockets.find((s) => s.sock.name === 'b')!.ws.cut();
    await w.advance(20);
    expect(b.conn.state).toBe('reconnecting');
    b.conn.sendControl({ t: 'crash', runMs: Math.round(drivers[1].runMs()), state: crashOf(drivers[1]) });
    await w.advance(20);
    expect(a.crashes).toMatchObject([{ car: 1 }]);
  });

  it('after our crash our positions no longer go to friends directly, and the room has the newest one', async () => {
    const [a, b] = await run();
    w.sent.length = 0;
    drivers[1].send();
    b.conn.sendControl({ t: 'crash', runMs: Math.round(drivers[1].runMs()), state: crashOf(drivers[1]) });
    const last = w.sent.filter((s) => s.name === 'b' && typeof s.data !== 'string').at(-1)!;
    expect(newestZ(last.data as ArrayBuffer)).toBeCloseTo(drivers[1].rec.pz, 1);
    await w.advance(20);
    a.cars.length = 0;
    await drive(400);
    expect(a.cars.filter((r) => r.playerId === 1)).toEqual([]);
  });

  it.each<[string, (d: Driver) => unknown]>([
    ['another run', (d) => ({ k: 'crash', run: 9, runMs: Math.round(d.runMs()), state: crashOf(d) })],
    ['a place far from the car', (d) => ({ k: 'crash', run: 1, runMs: Math.round(d.runMs()), state: crashOf(d, { pz: d.rec.pz + 40 }) })],
    ['a place high above the car', (d) => ({ k: 'crash', run: 1, runMs: Math.round(d.runMs()), state: crashOf(d, { py: 100 }) })],
    ['a speed the car never had', (d) => ({ k: 'crash', run: 1, runMs: Math.round(d.runMs()), state: crashOf(d, { vz: 150 }) })],
    ['a motion after the impact faster than the car', (d) => ({ k: 'crash', run: 1, runMs: Math.round(d.runMs()), state: crashOf(d), after: { vx: 120, vy: 0, vz: 0, wy: 0 } })],
    ['a spin after the impact no car can have', (d) => ({ k: 'crash', run: 1, runMs: Math.round(d.runMs()), state: crashOf(d), after: { vx: 0, vy: 0, vz: 5, wy: 40 } })],
    ['a time in the future', (d) => ({ k: 'crash', run: 1, runMs: Math.round(d.runMs()) + 5000, state: crashOf(d) })],
    ['a time long ago', (d) => ({ k: 'crash', run: 1, runMs: 0, state: crashOf(d) })],
    ['a run time that is no whole number', (d) => ({ k: 'crash', run: 1, runMs: 5000.5, state: crashOf(d) })],
    ['a state out of bounds', (d) => ({ k: 'crash', run: 1, runMs: Math.round(d.runMs()), state: crashOf(d, { vz: 900 }) })],
    ['a bad motion after the impact', (d) => ({ k: 'crash', run: 1, runMs: Math.round(d.runMs()), state: crashOf(d), after: { vx: 'x' } })],
    ['another kind', () => ({ k: 'claim' })],
    ['null', () => null],
  ])('%s: ignored', async (_what, make) => {
    const [a, b] = await run();
    if (_what === 'a time long ago') await drive(7000);
    b.conn.mesh!.sendText(0, JSON.stringify(make(drivers[1])));
    b.conn.mesh!.sendText(0, '{not json');
    await w.advance(50);
    expect(a.crashes).toEqual([]);
    expect(a.conn.mesh!.phase(1)).toBe('open');
  });

  it('says "car 0 crashed" about somebody else: it is taken as the sender\'s own', async () => {
    const [a, b] = await run();
    b.conn.mesh!.sendText(0, JSON.stringify({ k: 'crash', car: 2, run: 1, runMs: Math.round(drivers[1].runMs()), state: { ...crashOf(drivers[1]), car: 2 } }));
    await w.advance(50);
    expect(a.crashes.map((c) => c.car)).toEqual([1]);
    expect(Object.keys(a.crashes[0].state)).not.toContain('car');
  });

  it('a car that stood still and was thrown forward by a bus: taken, the room allows that too', async () => {
    const [a, b] = await run();
    const d = drivers[1];
    for (let i = 0; i < 20; i++) { d.standing = true; for (const x of drivers) x.send(); await w.advance(50); }
    const state = crashOf(d, { vz: 0 }), after = { vx: 0, vy: 0, vz: 27, wy: 0.5 };
    b.conn.sendControl({ t: 'crash', runMs: Math.round(d.runMs()), state, after });
    await w.advance(20);
    expect(a.crashes).toMatchObject([{ car: 1, after }]);
    await w.advance(1300);
    expect(roomCrashes(a)[0]).toMatchObject({ after }); // the room leaves it as it is
  });

  it('from somebody who is out: ignored', async () => {
    const [a, b] = await run();
    b.conn.sendControl({ t: 'leaveCar' });
    await w.advance(1500);
    b.conn.mesh!.sendText(0, JSON.stringify({ k: 'crash', run: 1, runMs: Math.round(drivers[1].runMs()), state: crashOf(drivers[1]) }));
    await w.advance(50);
    expect(a.crashes).toEqual([]);
  });
});

describe('the console line about a run', () => {
  it('delay, share of direct positions, loss and correction per player, once, when the run is over', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'info').mockImplementation((l: string) => { lines.push(l); });
    const w = new RoomWorld();
    const [a, b] = [client(w, 'Ann'), client(w, 'Ben')];
    await w.advance(1500);
    for (const c of [a, b]) c.conn.sendControl({ t: 'ready', ready: true });
    const drivers = [new Driver(a), new Driver(b)];
    const rng = new Rng(3);
    w.rtc.drop = () => rng.next() < 0.03;
    for (let t = 0; t < 13_000; t += 50) { for (const d of drivers) d.send(); await w.advance(50); }
    expect(lines.filter((l) => l.includes('run 1.'))).toEqual([]);
    for (const c of [a, b]) c.conn.sendControl({ t: 'leaveCar' });
    await w.advance(1000);
    const run = lines.filter((l) => l.startsWith('[links] run 1.'));
    expect(run).toHaveLength(2);
    expect(run[0]).toMatch(/(Ann|Ben): \d+ positions, 100% direct, [1-5]\.\d% lost on the link, delay median \d+ ms, p95 \d+ ms, largest correction in a frame 0\.42 m$/);
    expect(Number(/p95 (\d+)/.exec(run[0])![1])).toBeLessThan(80);
    vi.restoreAllMocks();
  });
});

describe('what the room would have filtered is filtered', () => {
  let w: RoomWorld;
  beforeEach(() => { vi.spyOn(console, 'info').mockImplementation(() => {}); w = new RoomWorld(); });
  afterEach(() => vi.restoreAllMocks());

  async function pair(): Promise<{ a: Client; b: Client; car: (over?: { run?: number; bytes?: number; type?: number }) => ArrayBuffer }> {
    const [a, b] = [client(w, 'a'), client(w, 'b')];
    await w.advance(1500);
    for (const c of [a, b]) c.conn.sendControl({ t: 'ready', ready: true });
    await w.advance(START_DELAY_MS + 500);
    let n = 0;
    const car = (over: { run?: number; bytes?: number; type?: number } = {}) => {
      const buf = new ArrayBuffer(over.bytes ?? LINK_CAR_BYTES), v = new DataView(buf);
      v.setUint8(0, over.type ?? LINK_CAR);
      v.setUint16(2, ++n, true);
      v.setUint16(4, over.run ?? a.conn.room!.run!.runId, true);
      v.setUint8(6, 1);
      v.setInt32(7, 300 + n, true);
      v.setUint8(11, 0); // says it is player 0
      v.setUint16(13, 100 + n, true);
      return buf;
    };
    a.cars.length = 0;
    return { a, b, car };
  }

  it('a well-formed one is taken as its sender\'s; another run, another size or type is not', async () => {
    const { a, b, car } = await pair();
    b.conn.mesh!.sendState(0, car());
    for (const over of [{ run: 77 }, { bytes: 43 }, { bytes: 60 }, { type: 9 }]) b.conn.mesh!.sendState(0, car(over));
    const wrongInside = car();
    new DataView(wrongInside).setUint8(6, 2); // not a car frame inside
    b.conn.mesh!.sendState(0, wrongInside);
    await w.advance(50);
    expect(a.cars.map((r) => r.playerId)).toEqual([1]);
  });

  it('positions of somebody who is out, riding or watching are ignored; so are heads of who is out', async () => {
    const { a, b, car } = await pair();
    b.conn.sendControl({ t: 'leaveCar' });
    await w.advance(500);
    expect(w.hub.player(1)?.status).toBe('out');
    b.conn.mesh!.sendState(0, car());
    const head = new ArrayBuffer(LINK_HEAD_BYTES);
    new DataView(head).setUint8(0, LINK_HEAD);
    new DataView(head).setUint8(4, 2);
    b.conn.mesh!.sendState(0, head);
    await w.advance(50);
    expect(a.cars).toEqual([]);
    expect(a.heads).toEqual([]);
  });

  it('nothing is taken in the lobby', async () => {
    const [a, b] = [client(w, 'a'), client(w, 'b')];
    await w.advance(1500);
    const buf = new ArrayBuffer(LINK_CAR_BYTES);
    new DataView(buf).setUint8(0, LINK_CAR);
    new DataView(buf).setUint8(6, 1);
    b.conn.mesh!.sendState(0, buf);
    await w.advance(50);
    expect(a.cars).toEqual([]);
  });

  it('heads: direct at once, overtaken ones and the room\'s late copies ignored, and none to the room while everybody is direct', async () => {
    w.roomMs = 300;
    const [a, b] = [client(w, 'a'), client(w, 'b')];
    client(w, 'c', false);
    await w.advance(3000);
    for (const c of ['a', 'b', 'c']) void c;
    w.hub.room.snapshot();
    for (const s of w.sockets) s.ws.send(JSON.stringify({ t: 'ready', ready: true }));
    await w.advance(START_DELAY_MS + 1500);
    a.heads.length = 0;
    for (const yaw of [0.5, 1]) { b.conn.sendHeadState({ playerId: 1, yaw, pitch: 0 }); await w.advance(100); }
    expect(a.heads.map((h) => [h.playerId, Math.round(h.yaw * 10) / 10])).toEqual([[1, 0.5], [1, 1]]);
    await w.advance(1500); // copies: c needs them, a does not
    expect(a.heads).toHaveLength(2);
  });

  it('a driver lost for good is out by the room\'s rule, although its link still stands', async () => {
    const { a } = await pair();
    w.sockets[1].ws.cut();
    vi.spyOn(w.sockets[1].ws, 'send');
    await w.advance(300);
    expect(a.conn.room!.players[1].connected).toBe(false);
    expect(DRIVER_GRACE_MS).toBe(15_000);
  });
});
