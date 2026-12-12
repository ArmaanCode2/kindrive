import { describe, expect, it } from 'vitest';
import { decodeHeadState, encodeHeadState, newHeadStateRecord } from '../../src/net/phase3';
import { CAR_STATE_BYTES, HEAD_STATE_BYTES, HEAD_STATE_TYPE } from '../../src/net/protocol';
import type { HeadStateRecord } from '../../src/net/contracts';
import { measureAllocations } from './alloc';

const YAW_STEP = Math.PI / 127;
const PITCH_STEP = Math.PI / 2 / 127;

const view = (bytes = HEAD_STATE_BYTES) => new DataView(new ArrayBuffer(bytes));

function head(playerId: number, yaw: number, pitch: number): HeadStateRecord {
  return { playerId, yaw, pitch };
}

describe('head state codec', () => {
  it('writes the protocol layout', () => {
    const v = view();
    encodeHeadState(head(5, Math.PI / 4, -Math.PI / 8), v);
    expect(v.getUint8(0)).toBe(HEAD_STATE_TYPE);
    expect(v.getUint8(1)).toBe(5);
    expect(v.getInt8(2)).toBe(32); // 31.75 rounded
    expect(v.getInt8(3)).toBe(-32); // -31.75 rounded
  });

  it('round-trips within one quantization step over the whole range', () => {
    const v = view();
    const out = newHeadStateRecord();
    let maxYaw = 0, maxPitch = 0;
    for (let i = 0; i <= 400; i++) {
      const yaw = -Math.PI + (2 * Math.PI * i) / 400;
      const pitch = -Math.PI / 2 + (Math.PI * ((i * 37) % 401)) / 400;
      encodeHeadState(head(i & 7, yaw, pitch), v);
      expect(decodeHeadState(v, out)).toBe(true);
      expect(out.playerId).toBe(i & 7);
      maxYaw = Math.max(maxYaw, Math.abs(out.yaw - yaw));
      maxPitch = Math.max(maxPitch, Math.abs(out.pitch - pitch));
    }
    // Rounding to the nearest step: at most half a step off.
    expect(maxYaw).toBeLessThanOrEqual(YAW_STEP / 2 + 1e-12);
    expect(maxPitch).toBeLessThanOrEqual(PITCH_STEP / 2 + 1e-12);
  });

  it('decodes zero to exactly zero and the extremes to exactly +-PI and +-PI/2', () => {
    const v = view();
    const out = newHeadStateRecord();
    encodeHeadState(head(0, 0, 0), v);
    decodeHeadState(v, out);
    expect(out.yaw).toBe(0);
    expect(out.pitch).toBe(0);
    encodeHeadState(head(0, Math.PI, Math.PI / 2), v);
    decodeHeadState(v, out);
    expect(out.yaw).toBeCloseTo(Math.PI, 12);
    expect(out.pitch).toBeCloseTo(Math.PI / 2, 12);
    encodeHeadState(head(0, -Math.PI, -Math.PI / 2), v);
    decodeHeadState(v, out);
    expect(out.yaw).toBeCloseTo(-Math.PI, 12);
    expect(out.pitch).toBeCloseTo(-Math.PI / 2, 12);
  });

  it('clamps out-of-range angles on encode', () => {
    const v = view();
    const out = newHeadStateRecord();
    encodeHeadState(head(1, 10, 3), v);
    expect(v.getInt8(2)).toBe(127);
    expect(v.getInt8(3)).toBe(127);
    decodeHeadState(v, out);
    expect(out.yaw).toBeCloseTo(Math.PI, 12);
    expect(out.pitch).toBeCloseTo(Math.PI / 2, 12);
    encodeHeadState(head(1, -10, -3), v);
    expect(v.getInt8(2)).toBe(-127);
    expect(v.getInt8(3)).toBe(-127);
  });

  it('encodes NaN and infinite angles as zero', () => {
    const v = view();
    for (const bad of [NaN, Infinity, -Infinity]) {
      encodeHeadState(head(2, bad, bad), v);
      expect(v.getInt8(2)).toBe(0);
      expect(v.getInt8(3)).toBe(0);
    }
  });

  it('keeps only the low byte of the player id', () => {
    const v = view();
    encodeHeadState(head(0x1ff, 0, 0), v);
    expect(v.getUint8(1)).toBe(0xff);
  });

  it('clamps a relayed -128 byte to the contract range on decode', () => {
    // The server relays bytes 2-3 untouched, so a hand-made frame may carry -128 (0x80).
    const v = view();
    v.setUint8(0, HEAD_STATE_TYPE);
    v.setUint8(1, 3);
    v.setInt8(2, -128);
    v.setInt8(3, -128);
    const out = newHeadStateRecord();
    expect(decodeHeadState(v, out)).toBe(true);
    expect(out.yaw).toBeGreaterThanOrEqual(-Math.PI);
    expect(out.yaw).toBeCloseTo(-Math.PI, 12);
    expect(out.pitch).toBeGreaterThanOrEqual(-Math.PI / 2);
    expect(out.pitch).toBeCloseTo(-Math.PI / 2, 12);
  });

  it('rejects malformed frames and leaves the record untouched', () => {
    const out = head(7, 0.5, 0.25);
    for (const bytes of [0, 1, 3, 5, 8, CAR_STATE_BYTES]) {
      const v = view(bytes);
      if (bytes > 0) v.setUint8(0, HEAD_STATE_TYPE);
      expect(decodeHeadState(v, out)).toBe(false);
    }
    for (const type of [0, 1, 3, 255]) {
      const v = view();
      v.setUint8(0, type);
      expect(decodeHeadState(v, out)).toBe(false);
    }
    expect(out).toEqual(head(7, 0.5, 0.25));
  });

  it('reads a frame at an offset inside a larger buffer', () => {
    const buf = new ArrayBuffer(16);
    const v = new DataView(buf, 6, HEAD_STATE_BYTES);
    encodeHeadState(head(4, 1, -0.5), v);
    const out = newHeadStateRecord();
    expect(decodeHeadState(v, out)).toBe(true);
    expect(out.playerId).toBe(4);
    expect(Math.abs(out.yaw - 1)).toBeLessThanOrEqual(YAW_STEP / 2);
    expect(Math.abs(out.pitch + 0.5)).toBeLessThanOrEqual(PITCH_STEP / 2);
  });

  it('does not allocate in encode or decode', () => {
    const v = view();
    const rec = head(1, 0.3, -0.2);
    const out = newHeadStateRecord();
    let i = 0;
    const result = measureAllocations(() => {
      i = (i + 1) & 1023;
      rec.yaw = -3 + i * 0.006;
      encodeHeadState(rec, v);
      decodeHeadState(v, out);
    });
    expect(result.gcEvents).toBe(0);
  });
});
