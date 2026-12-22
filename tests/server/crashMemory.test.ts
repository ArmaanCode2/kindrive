// What the room keeps of a run's crashes: whoever joins or reloads in the middle hears of every crash and
// claimed traffic car so far, a restarted room does not undo a crash, and the speed after the impact goes
// out with the crash when it is believable.
import { describe, expect, it } from 'vitest';
import type { BodyMotion, CrashReport } from '../../src/net/protocol';
import { CAR_STATE_BYTES, CAR_STATE_TYPE } from '../../src/net/protocol';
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
