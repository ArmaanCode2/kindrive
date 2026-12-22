// Head direction codec (P3): HEAD_STATE_BYTES frames, see the layout in protocol.ts. Nothing here
// allocates; the decoder fills a reused record.
import type { HeadStateRecord } from './contracts';
import { HEAD_STATE_BYTES, HEAD_STATE_TYPE } from './protocol';

const YAW_SCALE = 127 / Math.PI;
const PITCH_SCALE = 127 / (Math.PI / 2);

export function newHeadStateRecord(): HeadStateRecord {
  return { playerId: 0, yaw: 0, pitch: 0 };
}

function clampI8(v: number): number {
  return v > 127 ? 127 : v < -127 ? -127 : v;
}

/** Write a head state into a HEAD_STATE_BYTES-long view. Out-of-range angles are clamped, NaN sent as 0. */
export function encodeHeadState(rec: HeadStateRecord, view: DataView): void {
  view.setUint8(0, HEAD_STATE_TYPE);
  view.setUint8(1, rec.playerId & 0xff);
  const yaw = Number.isFinite(rec.yaw) ? rec.yaw : 0;
  const pitch = Number.isFinite(rec.pitch) ? rec.pitch : 0;
  view.setInt8(2, clampI8(Math.round(yaw * YAW_SCALE)));
  view.setInt8(3, clampI8(Math.round(pitch * PITCH_SCALE)));
}

/**
 * Read a head state; false (and `out` untouched) if the frame is malformed (wrong length or type).
 * The server relays the angle bytes as they came, so -128 is clamped to -127 to stay in
 * [-PI, PI] and [-PI/2, PI/2].
 */
export function decodeHeadState(view: DataView, out: HeadStateRecord, at = 0): boolean {
  if (view.byteLength - at !== HEAD_STATE_BYTES || view.getUint8(at) !== HEAD_STATE_TYPE) return false;
  out.playerId = view.getUint8(at + 1);
  out.yaw = clampI8(view.getInt8(at + 2)) / YAW_SCALE;
  out.pitch = clampI8(view.getInt8(at + 3)) / PITCH_SCALE;
  return true;
}
