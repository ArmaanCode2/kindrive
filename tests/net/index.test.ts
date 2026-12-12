import { describe, expect, it } from 'vitest';
import * as net from '../../src/net/index';
import type {
  CarStateRecord, FaultOptions, RemoteCarTracker, RoomConnection, RoomConnectionOptions, SessionClock,
} from '../../src/net/contracts';
import { CAR_STATE_BYTES } from '../../src/net/protocol';
import { FakeWebSocketImpl } from './fakeWebSocket';

// The factory signatures of the Phase 2 contract: these assignments fail to compile if one changes.
const signatures: {
  createSessionClock: (localNow: () => number) => SessionClock;
  encodeCarState: (rec: CarStateRecord, view: DataView) => void;
  decodeCarState: (view: DataView, out: CarStateRecord) => boolean;
  createRemoteCarTracker: () => RemoteCarTracker;
  createRoomConnection: (opts: RoomConnectionOptions) => RoomConnection;
  withFaults: (Impl: typeof WebSocket, opts: FaultOptions) => typeof WebSocket;
  newCarStateRecord: () => CarStateRecord;
} = net;

describe('src/net/index', () => {
  it('exports exactly the contract factories, all implemented', () => {
    expect(Object.keys(net).sort()).toEqual(Object.keys(signatures).sort());
    const clock = net.createSessionClock(() => 0);
    expect(clock.synced).toBe(false);
    const rec = net.newCarStateRecord();
    const view = new DataView(new ArrayBuffer(CAR_STATE_BYTES));
    net.encodeCarState(rec, view);
    expect(net.decodeCarState(view, net.newCarStateRecord())).toBe(true);
    expect(net.createRemoteCarTracker().lastRunMs).toBe(-Infinity);
    const conn = net.createRoomConnection({
      url: 'ws://x/ws/ABC234',
      hello: { t: 'hello', v: 1, nickname: 'a', clientId: 'c', build: 'dev' },
      events: { onMessage: () => {}, onCarState: () => {}, onStateChange: () => {}, onFatal: () => {}, onHeadState: () => {} },
      localNow: () => 0,
      WebSocketImpl: FakeWebSocketImpl,
    });
    expect(conn.state).toBe('closed');
    expect(typeof net.withFaults(FakeWebSocketImpl, { delayMs: 0, jitterMs: 0, stallEveryMs: 0, stallMs: 0, seed: 0 })).toBe('function');
  });
});
