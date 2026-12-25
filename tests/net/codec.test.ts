import { describe, expect, it, vi } from 'vitest';
import { decodeCarState, encodeCarState, newCarStateRecord } from '../../src/net/codec';
import { CAR_FLAG, CAR_STATE_BYTES, CAR_STATE_TYPE } from '../../src/net/protocol';
import type { CarStateRecord } from '../../src/net/contracts';
import { Rng } from '../../src/core/prng';
import { measureAllocations } from './alloc';

const view = () => new DataView(new ArrayBuffer(CAR_STATE_BYTES));

function sampleRecord(): CarStateRecord {
  const r = newCarStateRecord();
  r.playerId = 3;
  r.flags = CAR_FLAG.BRAKING | CAR_FLAG.GHOST;
  r.tick = 54321;
  r.runMs = 123456;
  r.px = 12.3456; r.py = -3.217; r.pz = 98765.4321;
  const s = Math.SQRT1_2;
  r.qx = 0; r.qy = s; r.qz = 0; r.qw = s;
  r.vx = -1.234; r.vy = 0.5; r.vz = 41.237;
  r.wx = 0.0123; r.wy = -0.4567; r.wz = 1.2345;
  r.steer = -0.5; r.throttle = 0.75; r.brake = 0.2;
  return r;
}

/** Rotation angle between two unit quaternions (q and -q are the same rotation). */
function angleBetween(a: CarStateRecord, b: CarStateRecord): number {
  const dot = Math.abs(a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw);
  return 2 * Math.acos(Math.min(1, dot));
}

function setQuat(r: CarStateRecord, x: number, y: number, z: number, w: number): void {
  const n = Math.hypot(x, y, z, w);
  r.qx = x / n; r.qy = y / n; r.qz = z / n; r.qw = w / n;
}

describe('car state codec', () => {
  it('writes the header bytes of the protocol layout', () => {
    const v = view();
    encodeCarState(sampleRecord(), v);
    expect(v.getUint8(0)).toBe(CAR_STATE_TYPE);
    expect(v.getUint32(1, true)).toBe(123456);
    expect(v.getUint8(5)).toBe(3);
    expect(v.getUint8(6)).toBe(CAR_FLAG.BRAKING | CAR_FLAG.GHOST);
    expect(v.getUint16(7, true)).toBe(54321);
    // x, then z, then y (z comes before y in the layout).
    expect(v.getInt32(9, true)).toBe(1235);
    expect(v.getInt32(13, true)).toBe(9876543);
    expect(v.getInt16(17, true)).toBe(-322);
    expect(v.getInt16(23, true)).toBe(-123);
    expect(v.getInt16(29, true)).toBe(12);
    expect(v.getInt8(35)).toBe(-63);
    expect(v.getUint8(36)).toBe(191);
    expect(v.getUint8(37)).toBe(51);
  });

  it('round-trips within the error bounds', () => {
    const v = view();
    const out = newCarStateRecord();
    const rng = new Rng(7);
    let maxPos = 0, maxVel = 0, maxAng = 0, maxRot = 0;
    for (let i = 0; i < 20000; i++) {
      const r = newCarStateRecord();
      r.playerId = i & 7; r.flags = i & 63; r.tick = i * 7 & 0xffff; r.runMs = Math.floor(rng.range(-3000, 3e6));
      r.px = rng.range(-20000, 20000); r.py = rng.range(-300, 300); r.pz = rng.range(-1e6, 1e6);
      setQuat(r, rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1));
      r.vx = rng.range(-300, 300); r.vy = rng.range(-300, 300); r.vz = rng.range(-300, 300);
      r.wx = rng.range(-30, 30); r.wy = rng.range(-30, 30); r.wz = rng.range(-30, 30);
      r.steer = rng.range(-1, 1); r.throttle = rng.next(); r.brake = rng.next();
      encodeCarState(r, v);
      expect(decodeCarState(v, out)).toBe(true);
      expect(out.playerId).toBe(r.playerId);
      expect(out.flags).toBe(r.flags);
      expect(out.tick).toBe(r.tick);
      expect(out.runMs).toBe(r.runMs);
      maxPos = Math.max(maxPos, Math.abs(out.px - r.px), Math.abs(out.py - r.py), Math.abs(out.pz - r.pz));
      maxVel = Math.max(maxVel, Math.abs(out.vx - r.vx), Math.abs(out.vy - r.vy), Math.abs(out.vz - r.vz));
      maxAng = Math.max(maxAng, Math.abs(out.wx - r.wx), Math.abs(out.wy - r.wy), Math.abs(out.wz - r.wz));
      maxRot = Math.max(maxRot, angleBetween(out, r));
      expect(Math.abs(out.steer - r.steer)).toBeLessThanOrEqual(0.5 / 127 + 1e-9);
      expect(Math.abs(out.throttle - r.throttle)).toBeLessThanOrEqual(0.5 / 255 + 1e-9);
      expect(Math.abs(out.brake - r.brake)).toBeLessThanOrEqual(0.5 / 255 + 1e-9);
    }
    expect(maxPos).toBeLessThanOrEqual(0.005 + 1e-9);
    expect(maxVel).toBeLessThanOrEqual(0.005 + 1e-9);
    expect(maxAng).toBeLessThanOrEqual(0.0005 + 1e-9);
    expect(maxRot).toBeLessThan(0.005);
  });

  it('with its last six bytes it is so exact that whoever sits in the car sees no step: under a tenth of a millimetre, 0.02 degrees and a hundredth of a millisecond', () => {
    const v = view(), out = newCarStateRecord(), rng = new Rng(8), r = sampleRecord();
    let place = 0, turn = 0, time = 0;
    for (let i = 0; i < 20000; i++) {
      r.runMs = rng.range(-3000, 3e6);
      r.px = rng.range(-20000, 20000); r.py = rng.range(-300, 300); r.pz = rng.range(-1e6, 1e6);
      setQuat(r, rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1));
      encodeCarState(r, v);
      decodeCarState(v, out);
      place = Math.max(place, Math.abs(out.px - r.px), Math.abs(out.py - r.py), Math.abs(out.pz - r.pz));
      turn = Math.max(turn, angleBetween(out, r));
      time = Math.max(time, Math.abs(out.runMs - r.runMs));
    }
    expect(place).toBeLessThan(0.0001);
    expect(turn).toBeLessThan(0.0004);
    expect(time).toBeLessThan(0.01);
  });

  it('without them it reads as before, to the whole centimetre: the room only looks at those', () => {
    const v = view(), out = newCarStateRecord(), r = sampleRecord();
    r.runMs = 123456.4;
    encodeCarState(r, v);
    v.setUint16(38, 0x4210, true);
    for (let i = 40; i < 44; i++) v.setInt8(i, 0);
    decodeCarState(v, out);
    expect([out.px, out.py, out.pz, out.runMs]).toEqual([12.35, -3.22, 98765.43, 123456]);
    expect(angleBetween(out, r)).toBeLessThan(0.005);
  });

  it('keeps the rotation error under 0.005 rad for adversarial and random orientations', () => {
    const v = view();
    const r = newCarStateRecord();
    const out = newCarStateRecord();
    const s = Math.SQRT1_2;
    // Quantisation step of one smallest-three component (10 bits over [-1/sqrt2, 1/sqrt2]).
    const half = Math.SQRT2 / 1023 / 2;
    const cases: number[][] = [
      [0, 0, 0, 1], [0, 0, 0, -1], [1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0],
      [0.5, 0.5, 0.5, 0.5], [-0.5, 0.5, -0.5, 0.5], [0.5 + half, 0.5 - half, 0.5 + half, 0.5 - half],
      [s, s, 0, 0], [s, 0, 0, -s], [0, s, s, 0], [s - 1e-7, s + 1e-7, 0, 0],
      [s, 0.0001, 0.0001, s], [0.70, 0.70, 0.1, 0.05],
    ];
    let maxRot = 0;
    for (const c of cases) {
      setQuat(r, c[0], c[1], c[2], c[3]);
      encodeCarState(r, v);
      decodeCarState(v, out);
      maxRot = Math.max(maxRot, angleBetween(out, r));
    }
    const rng = new Rng(99);
    for (let i = 0; i < 100000; i++) {
      // Gaussian-ish components give a uniform-ish distribution of rotations.
      const g = () => rng.next() + rng.next() + rng.next() - 1.5;
      setQuat(r, g(), g(), g(), g());
      encodeCarState(r, v);
      decodeCarState(v, out);
      maxRot = Math.max(maxRot, angleBetween(out, r));
    }
    for (let i = 0; i < 20000; i++) {
      // Components near the four-equal worst case.
      setQuat(r, 0.5 + rng.range(-half, half), 0.5 + rng.range(-half, half),
        0.5 + rng.range(-half, half), 0.5 + rng.range(-half, half));
      encodeCarState(r, v);
      decodeCarState(v, out);
      maxRot = Math.max(maxRot, angleBetween(out, r));
    }
    expect(maxRot).toBeLessThan(0.005);
  });

  it('decodes a unit quaternion even from garbage orientation bits', () => {
    const v = view();
    encodeCarState(sampleRecord(), v);
    const out = newCarStateRecord();
    for (const bits of [0xffffffff, 0, 0x3fffffff, 0x80000000, 0xc00ffc00]) {
      v.setUint32(19, bits, true);
      expect(decodeCarState(v, out)).toBe(true);
      expect(Math.hypot(out.qx, out.qy, out.qz, out.qw)).toBeCloseTo(1, 9);
    }
  });

  it('decodes run times before t0 (countdown) as negative', () => {
    const v = view();
    const r = sampleRecord();
    const out = newCarStateRecord();
    r.runMs = -2500;
    encodeCarState(r, v);
    expect(v.getUint32(1, true)).toBe(2 ** 32 - 2500);
    decodeCarState(v, out);
    expect(out.runMs).toBe(-2500);
  });

  it('clamps out-of-range values instead of wrapping', () => {
    const v = view();
    const out = newCarStateRecord();
    const r = sampleRecord();
    r.px = 1e9; r.pz = -1e9; r.py = 1000;
    r.vx = 500; r.vy = -500; r.vz = 1e6;
    r.wx = 40; r.wy = -40; r.wz = Infinity;
    r.steer = 3; r.throttle = 2; r.brake = -1;
    r.playerId = 300; r.flags = 0x1ff; r.tick = 65536 + 5;
    encodeCarState(r, v);
    decodeCarState(v, out);
    expect(out.px).toBeCloseTo(2147483647 / 100, 6);
    expect(out.pz).toBeCloseTo(-2147483648 / 100, 6);
    expect(out.py).toBeCloseTo(327.67, 6);
    expect(out.vx).toBeCloseTo(327.67, 6);
    expect(out.vy).toBeCloseTo(-327.68, 6);
    expect(out.vz).toBeCloseTo(327.67, 6);
    expect(out.wx).toBeCloseTo(32.767, 6);
    expect(out.wy).toBeCloseTo(-32.768, 6);
    expect(out.wz).toBeCloseTo(32.767, 6);
    expect(out.steer).toBe(1);
    expect(out.throttle).toBe(1);
    expect(out.brake).toBe(0);
    expect(out.playerId).toBe(300 & 0xff);
    expect(out.flags).toBe(0xff);
    expect(out.tick).toBe(5);
    r.steer = -3;
    encodeCarState(r, v);
    decodeCarState(v, out);
    expect(out.steer).toBe(-1);
  });

  it('writes zeros for NaN fields and an identity rotation for a degenerate quaternion', () => {
    const v = view();
    const out = newCarStateRecord();
    const r = sampleRecord();
    r.px = NaN; r.vz = NaN; r.wx = NaN; r.steer = NaN; r.runMs = NaN;
    r.qx = 0; r.qy = 0; r.qz = 0; r.qw = 0;
    encodeCarState(r, v);
    decodeCarState(v, out);
    expect(out.px).toBe(0);
    expect(out.vz).toBe(0);
    expect(out.wx).toBe(0);
    expect(out.steer).toBe(0);
    expect(out.runMs).toBe(0);
    expect(angleBetween(out, newCarStateRecord())).toBeLessThan(0.005);
    r.qx = NaN; r.qw = 1;
    encodeCarState(r, v);
    decodeCarState(v, out);
    expect(angleBetween(out, newCarStateRecord())).toBeLessThan(0.005);
  });

  it('rejects frames of the wrong length or type without touching out', () => {
    const out = newCarStateRecord();
    out.px = 42;
    const good = view();
    encodeCarState(sampleRecord(), good);
    const short = new DataView(good.buffer, 0, CAR_STATE_BYTES - 1);
    expect(decodeCarState(short, out)).toBe(false);
    const long = new DataView(new ArrayBuffer(CAR_STATE_BYTES + 1));
    long.setUint8(0, CAR_STATE_TYPE);
    expect(decodeCarState(long, out)).toBe(false);
    expect(decodeCarState(new DataView(new ArrayBuffer(0)), out)).toBe(false);
    good.setUint8(0, 2);
    expect(decodeCarState(good, out)).toBe(false);
    good.setUint8(0, 0);
    expect(decodeCarState(good, out)).toBe(false);
    expect(out.px).toBe(42);
  });

  it('decodes from a view at a non-zero offset into a larger buffer', () => {
    const buf = new ArrayBuffer(CAR_STATE_BYTES + 10);
    const v = new DataView(buf, 7, CAR_STATE_BYTES);
    encodeCarState(sampleRecord(), v);
    const out = newCarStateRecord();
    expect(decodeCarState(v, out)).toBe(true);
    expect(out.pz).toBeCloseTo(98765.4321, 4);
  });

  it('does not allocate per encode or decode', async () => {
    const v = view();
    const r = sampleRecord();
    const out = newCarStateRecord();
    // Cycle through the cases where the packed u32 exceeds int32 (dropped index 2 or 3, the common
    // upright car) and a negative run time (the countdown), as well as a small dropped index.
    const quats = [
      [0.1, 0.7, -0.2, 0.68], // index 1
      [0, Math.sin(0.1), 0, Math.cos(0.1)], // 0.2 rad yaw: index 3
      [0.1, 0.2, 0.9, 0.37], // index 2
    ];
    let n = 0, result = { gcEvents: Infinity, heapDeltaBytes: Infinity };
    // What ran before decides how the engine compiles the small helpers: now and then (some 3 in 60 runs of the whole suite) it puts
    // the number that one of them returns on the heap, and it stays with that. A fresh copy of the code is compiled anew; code that
    // allocates by itself does so in every copy.
    for (let copy = 0; copy < 5 && result.gcEvents > 0; copy++) {
      vi.resetModules();
      const fresh = await import('../../src/net/codec');
      result = measureAllocations(() => {
        const q = quats[n % 3];
        r.px += 0.37; r.qx = q[0]; r.qy = q[1]; r.qz = q[2]; r.qw = q[3];
        r.runMs = (n & 1) === 0 ? -2500 : 123456;
        n++;
        fresh.encodeCarState(r, v);
        fresh.decodeCarState(v, out);
      });
    }
    expect(result.gcEvents).toBe(0);
    expect(result.heapDeltaBytes).toBeLessThan(256 * 1024);
  });
});
