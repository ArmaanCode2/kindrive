// What the room keeps of a run's crashes: whoever joins or reloads in the middle hears of every crash and
// claimed traffic car so far, a restarted room does not undo a crash, and the speed after the impact goes
// out with the crash when it is believable.
import { describe, expect, it } from 'vitest';
import type { BodyMotion, CrashReport } from '../../src/net/protocol';
import { CAR_STATE_BYTES, CAR_STATE_TYPE, MAX_WRECK_NOTES } from '../../src/net/protocol';
import { Harness, type Sock } from './harness';

const V = 30;
const Z = 100;
const state = (over: Partial<CrashReport> = {}): CrashReport => ({
  px: 1.5, py: 0.6, pz: Z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: V, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1, ...over,
});
const after = (over: Partial<BodyMotion> = {}): BodyMotion => ({ vx: 2, vy: 0, vz: 18, wy: 1.5, ...over });
const body = () => { const { dx: _x, dy: _y, dz: _z, ...b } = state(); return b; };

function frame(): ArrayBuffer {
  const b = new Uint8Array(CAR_STATE_BYTES);
  const dv = new DataView(b.buffer);
  b[0] = CAR_STATE_TYPE;
  dv.setInt32(9, 150, true);
  dv.setInt32(13, Z * 100, true);
  dv.setInt16(17, 60, true);
  dv.setInt16(27, V * 100, true);
  return b.buffer;
}

/** A run of n players, two seconds in, everybody driving at 30 m/s. */
function run(n: number): { h: Harness; socks: Sock[]; at: number } {
  const h = new Harness();
  const socks = h.startRun(n);
  h.toT0();
  for (let i = 0; i < 40; i++) {
    h.advance(50);
    for (const s of socks) h.room.message(s, frame());
    h.sync();
  }
  return { h, socks, at: 2000 };
}

const events = (s: Sock) => s.all('event');

describe('joining in the middle of a run', () => {
  it('a newcomer and a reloader hear of every crash and claim of this run, after the welcome, in order', () => {
    const { h, socks: [a, b], at } = run(3);
    h.send(a, { t: 'claim', id: 77, runMs: at - 100, state: body() });
    h.send(a, { t: 'crash', runMs: at, state: state() });
    h.send(b, { t: 'claim', id: 78, runMs: at, state: body() });
    const told = events(b);
    expect(told.map((e) => e.kind)).toEqual(['claim', 'crash', 'claim']);
    const late = h.join('late');
    expect(events(late)).toEqual(told);
    expect(late.messages[0].t).toBe('welcome');
    h.drop(b);
    const again = h.join('p1');
    expect(again.last('welcome')?.you).toBe(1);
    expect(events(again)).toEqual(told);
  });

  it('how wrecks move on reaches everybody; a newcomer hears the newest of each, after the crash itself', () => {
    const { h, socks: [a, b], at } = run(3);
    const slid = (dz: number) => ({ ...body(), pz: Z + dz });
    h.send(a, { t: 'claim', id: 77, runMs: at - 100, state: body() });
    h.send(a, { t: 'crash', runMs: at, state: state() });
    h.advance(1000);
    h.send(a, { t: 'wreck', id: -1, runMs: at + 500, state: slid(12) });
    h.send(a, { t: 'wreck', id: 77, runMs: at + 600, state: slid(20) });
    h.send(a, { t: 'wreck', id: -1, runMs: at + 900, state: slid(18) });
    const told = events(b) as { kind: string; id?: number; by?: number; runMs?: number; state?: { pz: number } }[];
    expect(told.map((e) => e.kind)).toEqual(['claim', 'crash', 'wreck', 'wreck', 'wreck']);
    expect(told[2]).toMatchObject({ id: -1, by: 0, runMs: at + 500, state: slid(12) });
    expect(events(h.join('late'))).toEqual([told[0], told[1], told[4], told[3]]);
  });

  it('nobody can move a wreck of somebody else, one that is not there, back in time, or too far', () => {
    const { h, socks: [a, b, c], at } = run(3);
    const note = (s: Sock, id: number, ms: number, dz = 5) => h.send(s, { t: 'wreck', id, runMs: ms, state: { ...body(), pz: Z + dz } });
    note(a, -1, at + 10); // still driving
    h.send(a, { t: 'claim', id: 77, runMs: at, state: body() });
    h.send(a, { t: 'crash', runMs: at, state: state() });
    h.advance(1000);
    note(b, 77, at + 300); note(b, -1, at + 300); note(a, 78, at + 300);
    note(a, 77, at); // not after the claim
    note(a, 77, at + 300, 90); // 90 m in 0.3 s
    note(a, 77, at + 9000); // in the future
    expect(events(c).filter((e) => e.kind === 'wreck')).toEqual([]);
    for (const bad of [{ id: -2 }, { id: 1.5 }, { runMs: 'x' }, { state: null }, { state: { ...body(), pz: Number.NaN } }]) h.send(b, { t: 'wreck', id: 77, runMs: at + 300, state: body(), ...bad });
    expect(b.all('error').length + (b.closed ? 1 : 0)).toBeGreaterThan(0);
    note(a, 77, at + 300);
    expect(events(c).filter((e) => e.kind === 'wreck')).toHaveLength(1);
    // At most so many for one wreck.
    for (let i = 0; i < 30; i++) { h.advance(400); note(a, 77, at + 400 + i * 300, 5 + i * 0.1); }
    expect(events(c).filter((e) => e.kind === 'wreck')).toHaveLength(MAX_WRECK_NOTES);
    expect(a.closed).toBeNull();
  });

  it('a wreck may fall from a high bridge, but not faster than things fall, and not up', () => {
    const { h, socks: [a, , c], at } = run(3);
    h.send(a, { t: 'crash', runMs: at, state: state() });
    h.advance(3000);
    const note = (ms: number, dy: number) => h.send(a, { t: 'wreck', id: -1, runMs: at + ms, state: { ...body(), py: body().py + dy } }), told = () => events(c).filter((e) => e.kind === 'wreck').length;
    note(1000, -30); expect(told()).toBe(1);
    note(1200, -60); expect(told()).toBe(1); // 30 m in 0.2 s
    note(1200, 0); expect(told()).toBe(1); // up again
    note(1500, -44); expect(told()).toBe(2);
  });

  it('the crash that ends the run: its wreck still moves on, until the next run', () => {
    const { h, socks: [a, b], at } = run(2);
    h.send(b, { t: 'crash', runMs: at, state: state() });
    h.send(a, { t: 'crash', runMs: at, state: state() });
    expect(h.room.snapshot()?.phase).toBe('lobby');
    h.advance(800);
    h.send(a, { t: 'wreck', id: -1, runMs: at + 600, state: { ...body(), pz: Z + 10 } });
    expect(events(b).at(-1)).toMatchObject({ kind: 'wreck', id: -1, by: 0 });
  });

  it('horns are not told again, nor anything of an earlier run', () => {
    const { h, socks: [a, b], at } = run(2);
    h.send(a, { t: 'horn' });
    h.send(a, { t: 'claim', id: 5, runMs: at, state: body() });
    h.toRestartable();
    h.send(a, { t: 'restart', press: true });
    h.send(b, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    expect(events(h.join('late'))).toEqual([]);
  });

  it('in the lobby after the run there is nothing to tell', () => {
    const { h, socks: [a], at } = run(1);
    h.send(a, { t: 'crash', runMs: at, state: state() });
    expect(h.room.snapshot()?.phase).toBe('lobby');
    expect(events(h.join('late'))).toEqual([]);
  });
});

describe('a room restarted right after a crash or "Leave car"', () => {
  for (const [name, msg] of [['crash', (at: number) => ({ t: 'crash', runMs: at, state: state() })], ['leaveCar', () => ({ t: 'leaveCar' })]] as const) {
    it(`${name}: the driver is still out, with the result, though every connection was lost`, () => {
      const { h, socks: [a, b], at } = run(2);
      h.send(a, msg(at));
      expect(h.player(0)?.status).toBe('out');
      void b;
      h.room = h.make(); // no attachment survives: only what was saved
      h.sync();
      const again = h.join('p0');
      expect(again.last('welcome')?.room.players[0].status).toBe('out');
      expect(h.stored?.outcomes[0]?.outcome).toBe(name === 'crash' ? 'crashed' : 'left');
    });
  }
});

describe('the speed after the impact', () => {
  const send = (over: object): unknown => {
    const { h, socks: [a, b], at } = run(2);
    h.send(a, { t: 'crash', runMs: at, state: state(), ...over });
    const e = b.last('event');
    if (!e) return a.last('error')?.code;
    return (e as { after?: BodyMotion }).after ?? 'none';
  };

  it('goes out with the crash; a crash without it is fine', () => {
    expect(send({ after: after() })).toEqual(after());
    expect(send({ after: { ...after(), extra: 1 } })).toEqual(after());
    expect(send({})).toBe('none');
  });

  it('is left out when it cannot be: far faster than the car or anything that could hit it', () => {
    expect(send({ after: after({ vz: 90 }) })).toBe('none');
    expect(send({ after: after({ vy: 60 }) })).toBe('none');
    expect(send({ after: after({ wy: 99 }) })).toBe('none');
    expect(send({ after: after({ wy: -8 }) })).toEqual(after({ wy: -8 }));
  });

  it('a malformed one rejects the message', () => {
    for (const bad of [null, 5, [], {}, after({ vz: Number.NaN }), after({ wy: 1e6 }), { ...after(), vx: '1' }]) {
      expect(send({ after: bad })).toBe('BAD_MESSAGE');
    }
  });
});
