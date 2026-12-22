import { describe, expect, it } from 'vitest';
import * as net from '../../src/net/index';
import type {
  CarStateRecord, FaultOptions, HeadStateRecord, InterpolatedCarTracker, PlaybackClock, RemoteCarTracker, RoomConnection,
  RoomConnectionOptions, SessionClock,
} from '../../src/net/contracts';
import { CAR_STATE_BYTES, HEAD_STATE_BYTES, PROTOCOL_VERSION } from '../../src/net/protocol';
import { FakeWebSocketImpl } from './fakeWebSocket';

// The factory signatures of the Phase 2 and Phase 3 contracts: this assignment fails to compile if one
// changes, or if one of them is no longer exported.
const signatures: {
  createSessionClock: (localNow: () => number) => SessionClock;
  encodeCarState: (rec: CarStateRecord, view: DataView) => void;
  decodeCarState: (view: DataView, out: CarStateRecord) => boolean;
  createRemoteCarTracker: () => RemoteCarTracker;
  createRoomConnection: (opts: RoomConnectionOptions) => RoomConnection;
  createMeshConnection: (opts: RoomConnectionOptions) => RoomConnection;
  withFaults: (Impl: typeof WebSocket, opts: FaultOptions) => typeof WebSocket;
  newCarStateRecord: () => CarStateRecord;
  encodeHeadState: (rec: HeadStateRecord, view: DataView) => void;
  decodeHeadState: (view: DataView, out: HeadStateRecord) => boolean;
  newHeadStateRecord: () => HeadStateRecord;
  createPlaybackClock: () => PlaybackClock;
  createInterpolatedCarTracker: () => InterpolatedCarTracker;
} = net;

const EXPECTED_EXPORTS = [
  'createInterpolatedCarTracker', 'createMeshConnection', 'createPlaybackClock', 'createRemoteCarTracker', 'createRoomConnection',
  'createSessionClock',
  'decodeCarState', 'decodeHeadState', 'encodeCarState', 'encodeHeadState', 'newCarStateRecord', 'newHeadStateRecord',
  'withFaults',
];

describe('src/net/index', () => {
  it('exports exactly the contract factories, all implemented', () => {
    expect(Object.keys(signatures).sort()).toEqual(EXPECTED_EXPORTS);
    const clock = net.createSessionClock(() => 0);
    expect(clock.synced).toBe(false);
    const rec = net.newCarStateRecord();
    const view = new DataView(new ArrayBuffer(CAR_STATE_BYTES));
    net.encodeCarState(rec, view);
    expect(net.decodeCarState(view, net.newCarStateRecord())).toBe(true);
    expect(net.createRemoteCarTracker().lastRunMs).toBe(-Infinity);
    const conn = net.createRoomConnection({
      url: 'ws://x/ws/ABC234',
      hello: { t: 'hello', v: PROTOCOL_VERSION, nickname: 'a', clientId: 'c', build: 'dev' },
      events: { onMessage: () => {}, onCarState: () => {}, onStateChange: () => {}, onFatal: () => {}, onHeadState: () => {} },
      localNow: () => 0,
      WebSocketImpl: FakeWebSocketImpl,
    });
    expect(conn.state).toBe('closed');
    expect(typeof net.withFaults(FakeWebSocketImpl, { delayMs: 0, jitterMs: 0, stallEveryMs: 0, stallMs: 0, seed: 0 })).toBe('function');
    const head = net.newHeadStateRecord();
    const headView = new DataView(new ArrayBuffer(HEAD_STATE_BYTES));
    net.encodeHeadState(head, headView);
    expect(net.decodeHeadState(headView, net.newHeadStateRecord())).toBe(true);
    const playback = net.createPlaybackClock();
    expect(playback.delayMs).toBeGreaterThan(0);
    expect(Number.isFinite(playback.advance(1000, 16))).toBe(true);
    const tracker = net.createInterpolatedCarTracker();
    expect(tracker.lastRunMs).toBe(-Infinity);
    tracker.push(rec);
    expect(tracker.lastRunMs).toBe(0);
  });
});
