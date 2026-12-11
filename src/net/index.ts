// Factories for the client network layer. The game and the bots import only from here and from
// ./contracts and ./protocol. (Phase 2 workstream B replaces these placeholders with implementations.)
import type {
  CarStateRecord, FaultOptions, RemoteCarTracker, RoomConnection, RoomConnectionOptions, SessionClock,
} from './contracts';

const notYet = (name: string): never => {
  throw new Error(`${name} is not implemented yet (Phase 2 workstream B)`);
};

/** Session clock over a monotonic local clock (performance.now in the browser). */
export function createSessionClock(_localNow: () => number): SessionClock {
  return notYet('createSessionClock');
}

/** Write a car state into a CAR_STATE_BYTES-long view (see protocol.ts for the layout). */
export function encodeCarState(_rec: CarStateRecord, _view: DataView): void {
  notYet('encodeCarState');
}

/** Read a car state from a CAR_STATE_BYTES-long view into `out`. Returns false if the frame is malformed. */
export function decodeCarState(_view: DataView, _out: CarStateRecord): boolean {
  return notYet('decodeCarState');
}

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

/** A blank record, for reuse. */
export function newCarStateRecord(): CarStateRecord {
  return {
    playerId: 0, flags: 0, tick: 0, runMs: 0, px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1,
    vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, steer: 0, throttle: 0, brake: 0,
  };
}
