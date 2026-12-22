// Factories for the client network layer. The game and the bots import only from here and from
// ./contracts and ./protocol.
//
//   createSessionClock(localNow)       SessionClock over a monotonic local clock (performance.now)
//   encodeCarState(rec, view)          write a car state into a CAR_STATE_BYTES-long view
//   decodeCarState(view, out)          read one into `out`; false if the frame is malformed
//   newCarStateRecord()                a blank record, for reuse
//   createRemoteCarTracker()           smooth present-time pose of one remote car
//   createRoomConnection(opts)         one room session over a WebSocket (browser or Node 24)
//   createMeshConnection(opts)         the same plus direct links to the other players (P5): what the game uses
//   withFaults(Impl, opts)             a WebSocket constructor adding delay, jitter and stalls
//   encodeHeadState / decodeHeadState  head direction (HEAD_STATE_BYTES), P3
//   newHeadStateRecord()               a blank head record, for reuse
//   createPlaybackClock()              the passenger/spectator delayed timeline (P3)
//   createInterpolatedCarTracker()     interpolates one remote car on that timeline (P3)
//
// Note: the CarStateRecord passed to RoomConnectionEvents.onCarState is reused for every frame; copy it
// (RemoteCarTracker.push does) rather than keeping a reference.
export { createSessionClock } from './clock';
export { decodeCarState, encodeCarState, newCarStateRecord } from './codec';
export { createRoomConnection } from './connection';
export { createMeshConnection } from './meshConnection';
export { withFaults } from './faults';
export { createRemoteCarTracker } from './remoteCars';
export { createInterpolatedCarTracker, createPlaybackClock, decodeHeadState, encodeHeadState, newHeadStateRecord } from './phase3';
