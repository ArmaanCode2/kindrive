// Phase 3 network pieces: head-direction codec, and the passenger/spectator playback timeline
// and interpolating car tracker (placeholders until Phase 3 workstream B replaces this module; keep
// the exported signatures).
import type { InterpolatedCarTracker, PlaybackClock } from './contracts';

export { decodeHeadState, encodeHeadState, newHeadStateRecord } from './headState';

/** Playback delay bounds for passengers and spectators (plan section 5.9). */
export const MIN_PLAYBACK_DELAY_MS = 80;
export const MAX_PLAYBACK_DELAY_MS = 250;
/** How far past its newest sample an interpolated car may be held before it is stale. */
export const EXTRAPOLATE_LIMIT_MS = 100;

export function createPlaybackClock(): PlaybackClock {
  throw new Error('createPlaybackClock: not implemented (Phase 3 workstream B)');
}

export function createInterpolatedCarTracker(): InterpolatedCarTracker {
  throw new Error('createInterpolatedCarTracker: not implemented (Phase 3 workstream B)');
}
