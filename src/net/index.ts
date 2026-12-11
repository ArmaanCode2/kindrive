// Factories for the client network layer. The game and the bots import only from here and from
// ./contracts and ./protocol. (Phase 2 workstream B replaces these placeholders with implementations.)
import type {
  RoomConnection, RoomConnectionOptions,
} from './contracts';

export { createSessionClock } from './clock';
export { decodeCarState, encodeCarState, newCarStateRecord } from './codec';
export { withFaults } from './faults';
export { createRemoteCarTracker } from './remoteCars';

const notYet = (name: string): never => {
  throw new Error(`${name} is not implemented yet (Phase 2 workstream B)`);
};

export function createRoomConnection(_opts: RoomConnectionOptions): RoomConnection {
  return notYet('createRoomConnection');
}
