// Factories for the client network layer. The game and the bots import only from here and from
// ./contracts and ./protocol. (Phase 2 workstream B replaces these placeholders with implementations.)
import type {
  FaultOptions, RemoteCarTracker, RoomConnection, RoomConnectionOptions,
} from './contracts';

export { createSessionClock } from './clock';
export { decodeCarState, encodeCarState, newCarStateRecord } from './codec';

const notYet = (name: string): never => {
  throw new Error(`${name} is not implemented yet (Phase 2 workstream B)`);
};

export function createRemoteCarTracker(): RemoteCarTracker {
  return notYet('createRemoteCarTracker');
}

export function createRoomConnection(_opts: RoomConnectionOptions): RoomConnection {
  return notYet('createRoomConnection');
}

/** A WebSocket constructor that adds delay, jitter and stalls around the real one (tests and bots). */
export function withFaults(_Impl: typeof WebSocket, _opts: FaultOptions): typeof WebSocket {
  return notYet('withFaults');
}
