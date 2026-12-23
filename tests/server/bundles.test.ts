// Phase 8: several positions and a head in one message to the room. Everybody gets them one by one, a broken message does no
// harm, a flood of messages ends the connection, and a full day lets nobody new in.
import { beforeEach, describe, expect, it } from 'vitest';
import { CAR_STATE_BYTES, HEAD_STATE_BYTES, MAX_BINARY_PER_SECOND, MAX_BUNDLE_CARS } from '../../src/net/protocol';
import { Harness, expectClosed, frame, headFrame, type Sock } from './harness';

const join = (...parts: ArrayBuffer[]): ArrayBuffer => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0)); let at = 0;
  for (const p of parts) { out.set(new Uint8Array(p), at); at += p.byteLength; }
  return out.buffer;
};
/** A position at world z (m) and run time (ms). */
const at = (z: number, runMs: number): ArrayBuffer => { const f = frame(), v = new DataView(f); v.setInt32(1, runMs, true); v.setInt32(13, z * 100, true); return f; };

describe('bundles', () => {
  let h: Harness, a: Sock, b: Sock, c: Sock;
  beforeEach(() => { h = new Harness(); [a, b, c] = h.startRun(3); h.toT0(); h.advance(100); for (const s of [a, b, c]) s.clear(); });

  it('reach the others one by one, in order, with the sender\'s own slot, and not the sender', () => {
    h.frameFrom(b, join(at(20, 0), at(25, 200), at(30, 400), headFrame(7)));
    for (const s of [a, c]) {
      expect(s.binaries.map((x) => x.length)).toEqual([CAR_STATE_BYTES, CAR_STATE_BYTES, CAR_STATE_BYTES, HEAD_STATE_BYTES]);
      expect(s.binaries.map((x) => x[x.length === CAR_STATE_BYTES ? 5 : 1])).toEqual([1, 1, 1, 1]);
      expect(s.binaries.slice(0, 3).map((x) => new DataView(x.buffer).getInt32(13, true) / 100)).toEqual([20, 25, 30]);
    }
    expect(b.binaries).toEqual([]);
  });

  it('the newest position in one is what the room goes by: the distance, and who joins', () => {
    h.frameFrom(b, join(at(100, 0), at(220, 200)));
    const late = h.join('late');
    expect(late.binaries.map((x) => new DataView(x.buffer).getInt32(13, true) / 100)).toEqual([220]);
    h.send(b, { t: 'leaveCar' }); h.send(a, { t: 'leaveCar' }); h.send(c, { t: 'leaveCar' });
    const results = h.room.snapshot()!.results!;
    expect(results.find((r) => r.id === 1)!.distance).toBeGreaterThan(0);
  });

  it('what is broken in one is dropped, and what came before it counts', () => {
    h.frameFrom(b, join(at(20, 0), new Uint8Array([9, 9, 9, 9]).buffer));
    h.frameFrom(b, join(at(20, 0), at(21, 50).slice(0, 20)));
    expect(a.binaries).toHaveLength(2);
    a.clear();
    h.frameFrom(b, join(...Array.from({ length: MAX_BUNDLE_CARS + 1 }, () => at(20, 0)))); // too long
    h.frameFrom(b, new ArrayBuffer(0));
    h.frameFrom(b, new ArrayBuffer(100_000));
    expect(a.binaries).toEqual([]);
    expect(b.closed).toBeNull();
  });

  it('one message a second is enough for a driver to count as there', () => {
    for (let s = 0; s < 20; s++) { h.advance(1000); for (const x of [a, b, c]) h.frameFrom(x, join(at(20, s * 1000), at(24, s * 1000 + 200))); }
    expect([0, 1, 2].map((i) => h.player(i)?.status)).toEqual(['driving', 'driving', 'driving']);
  });

  it('a pile let go at once does no harm; a flood that goes on ends the connection, not the others\'', () => {
    for (let i = 0; i < 400; i++) h.frameFrom(b, at(20, i));
    expect(b.closed).toBeNull();
    for (let s = 0; s < 5 && !b.closed; s++) for (let i = 0; i < MAX_BINARY_PER_SECOND * 4; i++) { h.advance(1000 / (MAX_BINARY_PER_SECOND * 4)); h.frameFrom(b, at(20, i)); }
    expectClosed(b, 'RATE_LIMITED');
    expect(a.closed).toBeNull();
  });
});

describe('a full day', () => {
  it('lets nobody new in, keeps who is in, and lets them come back', () => {
    const h = new Harness(), [a, b] = h.startRun(2);
    h.room.setDay(true, true);
    expect(a.last('room')?.room.thrift).toBe(true);
    const late = h.join('late');
    expectClosed(late, 'DAY_FULL');
    h.drop(b);
    const back = h.join('p1');
    expect(back.closed).toBeNull();
    expect(back.last('welcome')?.you).toBe(1);
    h.room.setDay(false, false); // the next day
    expect(h.join('late2').closed).toBeNull();
    expect(a.last('room')?.room.thrift).toBeUndefined();
  });
});
