// Phase 3 network pieces, re-exported from their modules (import from here or from ./index):
//   headState.ts         head-direction codec (HEAD_STATE_BYTES frames)
//   playbackClock.ts     the passenger/spectator playback timeline
//   interpolatedCars.ts  interpolates one remote car on that timeline
export { decodeHeadState, encodeHeadState, newHeadStateRecord } from './headState';
export { createPlaybackClock, MAX_PLAYBACK_DELAY_MS, MIN_PLAYBACK_DELAY_MS } from './playbackClock';
export { createInterpolatedCarTracker, EXTRAPOLATE_LIMIT_MS } from './interpolatedCars';
