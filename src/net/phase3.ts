// Phase 3 network pieces: head-direction codec (done), and the passenger/spectator playback timeline
// and interpolating car tracker (placeholders until Phase 3 workstream B replaces this module; keep
// the exported signatures).
import type { HeadStateRecord, InterpolatedCarTracker, PlaybackClock } from './contracts';
import { HEAD_STATE_BYTES, HEAD_STATE_TYPE } from './protocol';

/** Playback delay bounds for passengers and spectators (plan section 5.9). */
export const MIN_PLAYBACK_DELAY_MS = 80;
export const MAX_PLAYBACK_DELAY_MS = 250;
/** How far past its newest sample an interpolated car may be held before it is stale. */
export const EXTRAPOLATE_LIMIT_MS = 100;

const YAW_SCALE = 127 / Math.PI;
const PITCH_SCALE = 127 / (Math.PI / 2);

export function newHeadStateRecord(): HeadStateRecord {
  return { playerId: 0, yaw: 0, pitch: 0 };
}

function clampI8(v: number): number {
  return v > 127 ? 127 : v < -127 ? -127 : v;
}

/** Write a head state into a HEAD_STATE_BYTES-long view. */
export function encodeHeadState(rec: HeadStateRecord, view: DataView): void {
  view.setUint8(0, HEAD_STATE_TYPE);
  view.setUint8(1, rec.playerId & 0xff);
  const yaw = Number.isFinite(rec.yaw) ? rec.yaw : 0;
  const pitch = Number.isFinite(rec.pitch) ? rec.pitch : 0;
  view.setInt8(2, clampI8(Math.round(yaw * YAW_SCALE)));
  view.setInt8(3, clampI8(Math.round(pitch * PITCH_SCALE)));
}

/** Read a head state; false if the frame is malformed (wrong length or type). */
export function decodeHeadState(view: DataView, out: HeadStateRecord): boolean {
  if (view.byteLength !== HEAD_STATE_BYTES || view.getUint8(0) !== HEAD_STATE_TYPE) return false;
  out.playerId = view.getUint8(1);
  out.yaw = view.getInt8(2) / YAW_SCALE;
  out.pitch = view.getInt8(3) / PITCH_SCALE;
  return true;
}

export function createPlaybackClock(): PlaybackClock {
  throw new Error('createPlaybackClock: not implemented (Phase 3 workstream B)');
}

export function createInterpolatedCarTracker(): InterpolatedCarTracker {
  throw new Error('createInterpolatedCarTracker: not implemented (Phase 3 workstream B)');
}
