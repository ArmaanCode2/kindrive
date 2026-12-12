// Phase 3 network pieces, re-exported from their modules (import from here or from ./index):
//   headState.ts         head-direction codec (HEAD_STATE_BYTES frames)
//   playbackClock.ts     the passenger/spectator playback timeline
//   interpolatedCars.ts  interpolates one remote car on that timeline
import type { InterpolatedCarTracker } from './contracts';

export { decodeHeadState, encodeHeadState, newHeadStateRecord } from './headState';
export { createPlaybackClock, MAX_PLAYBACK_DELAY_MS, MIN_PLAYBACK_DELAY_MS } from './playbackClock';

/** How far past its newest sample an interpolated car may be held before it is stale. */
export const EXTRAPOLATE_LIMIT_MS = 100;

export function createInterpolatedCarTracker(): InterpolatedCarTracker {
  throw new Error('createInterpolatedCarTracker: not implemented (Phase 3 workstream B)');
}
