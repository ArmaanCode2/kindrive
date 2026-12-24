import { CRUISE, NO_CARS, RANDOM_SKY } from '../protocol6';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createRoomConnection, HANDSHAKE_TIMEOUT_MS, LIVENESS_TIMEOUT_MS, RETRY_HANDSHAKE_TIMEOUT_MS,
} from '../../src/net/connection';
import { decodeCarState, encodeCarState, newCarStateRecord } from '../../src/net/codec';
import { withFaults } from '../../src/net/faults';
import {
  BUILD_ID, CAR_STATE_BYTES, CLOSE_CODES, DRIVER_GRACE_MS, PING_BURST, PING_BURST_SPACING_MS, PING_INTERVAL_MS, PROTOCOL_VERSION,
  SEAT_HOLD_MS, SIGNAL_PREFIX, type ErrorCode, type RoomSnapshot, type ServerMessage,
} from '../../src/net/protocol';
import type { CarStateRecord, ConnectionState, RoomConnectionOptions } from '../../src/net/contracts';
import { FakeWebSocket, FakeWebSocketImpl } from './fakeWebSocket';

/** Hand-driven timers and local clock. */
class ManualTimers {
  now = 0;
  /** Extra lateness for every timer set from now on (a hidden tab's throttling). */
  lateness = 0;
  private seq = 0;
  private readonly pending = new Map<number, { at: number; fn: () => void }>();
  readonly set = (fn: () => void, ms: number): unknown => {
    const id = ++this.seq;
    this.pending.set(id, { at: this.now + Math.max(0, ms) + this.lateness, fn });
    return id;
  };
  readonly clear = (h: unknown): void => {
    this.pending.delete(h as number);
  };
  advance(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      let bestId = -1;
      let bestAt = Infinity;
      for (const [id, t] of this.pending) {
        if (t.at <= end && t.at < bestAt) { bestAt = t.at; bestId = id; }
      }
      if (bestId < 0) break;
      const t = this.pending.get(bestId)!;
      this.pending.delete(bestId);
      this.now = t.at;
      t.fn();
    }
    this.now = end;
  }
  get size(): number {
    return this.pending.size;
  }
}

const URL = 'ws://127.0.0.1:5173/ws/ABC234';
const HELLO = { t: 'hello', v: PROTOCOL_VERSION, nickname: 'Ana', clientId: 'client-1', build: BUILD_ID, sky: RANDOM_SKY } as const;
const SERVER_EPOCH = 1_700_000_000_000;

function snapshot(over: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    code: 'ABC234', phase: 'lobby', run: null, build: BUILD_ID, sky: RANDOM_SKY, race: CRUISE,
    players: [{ id: 2, nickname: 'Ana', connected: true, ready: false, restart: false, status: 'lobby', leader: true, away: false, role: 'driver', seat: null, hazards: false, car: 'fortuner' as const }],
    ...over,
  };
}

function setup(extra: Partial<RoomConnectionOptions> = {}) {
  const timers = new ManualTimers();
  const log = {
    messages: [] as ServerMessage[],
    cars: [] as CarStateRecord[],
    states: [] as ConnectionState[],
    fatals: [] as { code: ErrorCode; message: string }[],
  };
  const conn = createRoomConnection({
    url: URL,
    hello: { ...HELLO },
    localNow: () => timers.now,
    WebSocketImpl: FakeWebSocketImpl,
    timers: { set: timers.set, clear: timers.clear },
    events: {
      onMessage: (m) => log.messages.push(m),
      onCarState: (r) => log.cars.push({ ...r }),
      onStateChange: (s) => log.states.push(s),
      onFatal: (code, message) => log.fatals.push({ code, message }),
      onHeadState: () => {},
    },
    ...extra,
  });
  return { conn, timers, log };
}

/** Connect, open and welcome; returns the socket. */
function join(s: ReturnType<typeof setup>, you = 2): FakeWebSocket {
  s.conn.connect();
  const ws = FakeWebSocket.last();
  ws.serverOpen();
  ws.serverJson({ t: 'welcome', you, room: snapshot(), now: SERVER_EPOCH });
  return ws;
}

function carRecord(): CarStateRecord {
  const r = newCarStateRecord();
  r.playerId = 5; r.tick = 77; r.runMs = 4321; r.px = 1.5; r.pz = 1234.56; r.vz = 38.2; r.steer = -0.3;
  return r;
}

function carFrame(rec = carRecord()): ArrayBuffer {
  const buf = new ArrayBuffer(CAR_STATE_BYTES);
  encodeCarState(rec, new DataView(buf));
  return buf;
}

describe('RoomConnection', () => {
  beforeEach(() => FakeWebSocket.reset());

  it('passes introductions on once welcomed, and sends them with `t` first (the room tells them by that)', () => {
    const s = setup();
    s.conn.connect();
    const ws = FakeWebSocket.last();
    ws.serverOpen();
    const msg = { t: 'signal', from: 0, link: 9, d: { k: 'echo', n: 1 } };
    ws.serverJson(msg);
    expect(s.log.messages).toEqual([]);
    ws.serverJson({ t: 'welcome', you: 2, room: snapshot(), now: SERVER_EPOCH });
    ws.serverJson(msg);
    expect(s.log.messages.filter((m) => m.t === 'signal')).toEqual([msg]);
    s.conn.sendControl({ t: 'signal', to: 0, link: 9, d: { k: 'echo', n: 1 } });
    expect(ws.sent.some((d) => typeof d === 'string' && d.startsWith(SIGNAL_PREFIX))).toBe(true);
  });

  it('starts closed with no room and connects to the url with binary frames as ArrayBuffers', () => {
    const s = setup();
    expect(s.conn.state).toBe('closed');
    expect(s.conn.room).toBeNull();
    expect(s.conn.you).toBe(-1);
    expect(s.conn.clock.synced).toBe(false);
    s.conn.connect();
    const ws = FakeWebSocket.last();
    expect(ws.url).toBe(URL);
    expect(ws.binaryType).toBe('arraybuffer');
    expect(s.conn.state).toBe('connecting');
    expect(s.log.states).toEqual(['connecting']);
    s.conn.connect(); // already connecting: no second socket
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('sends the hello on open and nothing else before the welcome', () => {
    const s = setup();
    s.conn.connect();
    const ws = FakeWebSocket.last();
    ws.serverOpen();
    expect(ws.sentJson()).toEqual([HELLO]);
    s.timers.advance(2000);
    expect(ws.sentJson()).toEqual([HELLO]);
    expect(s.conn.state).toBe('connecting');
  });

  it('becomes open on the welcome, with room and slot set before onMessage runs', () => {
    const s = setup();
    let seenInHandler: { state: string; you: number; room: RoomSnapshot | null } | null = null;
    const conn = createRoomConnection({
      url: URL, hello: { ...HELLO }, localNow: () => s.timers.now, WebSocketImpl: FakeWebSocketImpl,
      timers: { set: s.timers.set, clear: s.timers.clear },
      events: {
        onMessage: (m) => {
          if (m.t !== 'welcome') return;
          seenInHandler = { state: conn.state, you: conn.you, room: conn.room };
          conn.sendControl({ t: 'ready', ready: true });
        },
        onCarState: () => {}, onStateChange: () => {}, onFatal: () => {}, onHeadState: () => {},
      },
    });
    conn.connect();
    const ws = FakeWebSocket.last();
    ws.serverOpen();
    ws.serverJson({ t: 'welcome', you: 2, room: snapshot(), now: SERVER_EPOCH });
    expect(seenInHandler).toEqual({ state: 'open', you: 2, room: snapshot() });
    expect(ws.sentJson()).toContainEqual({ t: 'ready', ready: true });
  });

  it('runs the ping schedule: a burst after the welcome, then one every interval', () => {
    const s = setup();
    const ws = join(s);
    const pingTimes = () => ws.sentJson().filter((m) => m.t === 'ping').map((m) => m.t1);
    expect(pingTimes()).toEqual([0]);
    s.timers.advance(PING_BURST_SPACING_MS * (PING_BURST - 1));
    expect(pingTimes()).toEqual(Array.from({ length: PING_BURST }, (_, i) => i * PING_BURST_SPACING_MS));
    // Keep the connection alive with pongs while waiting for the interval pings.
    const burstEnd = PING_BURST_SPACING_MS * (PING_BURST - 1);
    s.timers.advance(PING_INTERVAL_MS - 1);
    expect(pingTimes()).toHaveLength(PING_BURST);
    s.timers.advance(1);
    ws.serverJson({ t: 'pong', t1: burstEnd + PING_INTERVAL_MS, t2: SERVER_EPOCH });
    s.timers.advance(PING_INTERVAL_MS);
    expect(pingTimes().slice(PING_BURST)).toEqual([burstEnd + PING_INTERVAL_MS, burstEnd + 2 * PING_INTERVAL_MS]);
  });

  it('feeds pongs that answer its own pings into the clock, and ignores others', () => {
    const s = setup();
    const ws = join(s);
    // A pong for a ping that was never sent.
    ws.serverJson({ t: 'pong', t1: 12345, t2: SERVER_EPOCH });
    expect(s.conn.clock.synced).toBe(false);
    s.timers.advance(40);
    ws.serverJson({ t: 'pong', t1: 0, t2: SERVER_EPOCH + 20 });
    expect(s.conn.clock.synced).toBe(true);
    expect(s.conn.clock.rttMs).toBe(40);
    expect(s.conn.clock.now()).toBe(SERVER_EPOCH + 40);
    expect(s.log.messages.filter((m) => m.t === 'pong')).toHaveLength(1);
    // The same pong again (already answered) is ignored.
    ws.serverJson({ t: 'pong', t1: 0, t2: SERVER_EPOCH + 999 });
    expect(s.log.messages.filter((m) => m.t === 'pong')).toHaveLength(1);
  });

  it('passes role refusals and room events on after the welcome, and drops them before it', () => {
    const s = setup();
    s.conn.connect();
    const ws = FakeWebSocket.last();
    ws.serverOpen();
    ws.serverJson({ t: 'denied', reason: 'seat-taken' }); // before the welcome: ignored
    ws.serverJson({ t: 'welcome', you: 2, room: snapshot(), now: SERVER_EPOCH });
    ws.serverJson({ t: 'denied', reason: 'seat-taken' });
    ws.serverJson({ t: 'event', kind: 'horn', car: 1, by: 3, at: SERVER_EPOCH + 500 });
    expect(s.log.messages.map((m) => m.t)).toEqual(['welcome', 'denied', 'event']);
    expect(s.log.messages[2]).toEqual({ t: 'event', kind: 'horn', car: 1, by: 3, at: SERVER_EPOCH + 500 });
  });

  it('passes room updates on and keeps the latest snapshot', () => {
    const s = setup();
    const ws = join(s);
    const next = snapshot({ phase: 'running', run: { runId: 1, seed: 99, t0: SERVER_EPOCH + 3000, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE } });
    ws.serverJson({ t: 'room', room: next });
    expect(s.conn.room).toEqual(next);
    expect(s.log.messages.map((m) => m.t)).toEqual(['welcome', 'room']);
  });

  it('drops malformed server text silently', () => {
    const s = setup();
    s.conn.connect();
    const ws = FakeWebSocket.last();
    ws.serverOpen();
    ws.serverJson({ t: 'room', room: snapshot() }); // before the welcome
    ws.serverJson({ t: 'welcome', you: 2, room: snapshot(), now: SERVER_EPOCH });
    ws.serverText('{"t":"room"');
    ws.serverText('null');
    ws.serverJson({ t: 'room', room: { ...snapshot(), code: 'nope' } });
    ws.serverJson({ t: 'welcome', you: 99, room: snapshot(), now: 1 });
    ws.serverJson({ t: 'error', code: 'ROOM_FULL', message: 'x'.repeat(5000) });
    expect(s.log.messages.map((m) => m.t)).toEqual(['welcome']);
    expect(s.conn.you).toBe(2);
    expect(s.conn.state).toBe('open');
    expect(s.log.fatals).toEqual([]);
  });

  it('decodes binary car-state frames and drops malformed ones', () => {
    const s = setup();
    s.conn.connect();
    const ws = FakeWebSocket.last();
    ws.serverOpen();
    ws.serverBinary(carFrame()); // before the welcome: dropped
    ws.serverJson({ t: 'welcome', you: 2, room: snapshot(), now: SERVER_EPOCH });
    ws.serverBinary(carFrame());
    ws.serverBinary(new ArrayBuffer(CAR_STATE_BYTES - 1));
    ws.serverBinary(new ArrayBuffer(CAR_STATE_BYTES + 5));
    const wrongType = carFrame();
    new DataView(wrongType).setUint8(0, 9);
    ws.serverBinary(wrongType);
    expect(s.log.cars).toHaveLength(1);
    const rec = s.log.cars[0];
    expect(rec.playerId).toBe(5);
    expect(rec.tick).toBe(77);
    expect(rec.runMs).toBe(4321);
    expect(rec.pz).toBeCloseTo(1234.56, 6);
    expect(rec.steer).toBeCloseTo(-0.3, 2);
  });

  it('accepts car-state frames delivered as typed-array views', () => {
    const s = setup();
    const ws = join(s);
    const backing = new Uint8Array(CAR_STATE_BYTES + 4);
    backing.set(new Uint8Array(carFrame()), 4);
    (ws as any).fire('message', { type: 'message', data: backing.subarray(4) });
    expect(s.log.cars).toHaveLength(1);
    expect(s.log.cars[0].tick).toBe(77);
  });

  it('encodes and sends its own car state only while open', () => {
    const s = setup();
    s.conn.sendCarState(carRecord()); // not connected: dropped
    s.conn.connect();
    const ws = FakeWebSocket.last();
    ws.serverOpen();
    s.conn.sendCarState(carRecord()); // no welcome yet: dropped
    expect(ws.sentBinary()).toHaveLength(0);
    ws.serverJson({ t: 'welcome', you: 2, room: snapshot(), now: SERVER_EPOCH });
    s.conn.sendCarState(carRecord());
    const frames = ws.sentBinary();
    expect(frames).toHaveLength(1);
    expect(frames[0].byteLength).toBe(CAR_STATE_BYTES);
    const out = newCarStateRecord();
    expect(decodeCarState(new DataView(frames[0]), out)).toBe(true);
    expect(out.pz).toBeCloseTo(1234.56, 6);
    // A backed-up socket drops car states instead of queueing stale ones.
    ws.bufferedAmount = 1 << 20;
    s.conn.sendCarState(carRecord());
    expect(ws.sentBinary()).toHaveLength(1);
  });

  it('drops control messages while not open', () => {
    const s = setup();
    s.conn.sendControl({ t: 'ready', ready: true });
    s.conn.connect();
    const ws = FakeWebSocket.last();
    ws.serverOpen();
    s.conn.sendControl({ t: 'pause', paused: true });
    expect(ws.sentJson()).toEqual([HELLO]);
  });

  it('retries every 2 s within the driver grace, then every 8 s for up to the seat hold, re-sending the same hello', () => {
    const s = setup();
    const first = join(s);
    s.timers.advance(500);
    const lostAt = s.timers.now;
    first.serverClose(1006);
    expect(s.conn.state).toBe('reconnecting');
    expect(s.log.states).toEqual(['connecting', 'open', 'reconnecting']);
    const attempts: number[] = [];
    let seen = FakeWebSocket.instances.length;
    for (let t = 0; t <= SEAT_HOLD_MS + 5000 && s.conn.state !== 'closed'; t++) {
      s.timers.advance(1);
      if (FakeWebSocket.instances.length === seen) continue;
      seen = FakeWebSocket.instances.length;
      attempts.push(s.timers.now - lostAt);
      const ws = FakeWebSocket.last();
      ws.serverOpen();
      expect(ws.sentJson()[0]).toEqual(HELLO); // same clientId: the server gives the slot back
      ws.serverClose(1006); // fails before the welcome
    }
    // Back within the 15 s driver grace means the car carries on, so retry often while that is possible.
    expect(attempts).toEqual([1000, 3000, 5000, 7000, 9000, 11000, 13000, 15000, 23000, 31000, 39000, 47000, 55000, SEAT_HOLD_MS]);
    expect(attempts.filter((a) => a <= DRIVER_GRACE_MS).length).toBe(8);
    expect(s.conn.state).toBe('closed');
    expect(s.log.fatals).toEqual([]);
    s.timers.advance(5 * SEAT_HOLD_MS);
    expect(FakeWebSocket.instances).toHaveLength(1 + attempts.length);
  });

  it(`gives a reconnect attempt only ${RETRY_HANDSHAKE_TIMEOUT_MS} ms to be welcomed`, () => {
    const s = setup();
    join(s).serverClose(1006);
    s.timers.advance(1000);
    const hung = FakeWebSocket.last(); // never opens (dropped SYNs)
    const count = FakeWebSocket.instances.length;
    s.timers.advance(RETRY_HANDSHAKE_TIMEOUT_MS - 1);
    expect(FakeWebSocket.instances).toHaveLength(count);
    s.timers.advance(1);
    expect(hung.closeCalls).toHaveLength(1);
    s.timers.advance(2000);
    expect(FakeWebSocket.instances).toHaveLength(count + 1);
  });

  describe('retries at once when the network or the tab comes back', () => {
    let win: EventTarget;
    let doc: EventTarget & { visibilityState: string };
    beforeEach(() => {
      win = new EventTarget();
      doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
      vi.stubGlobal('addEventListener', win.addEventListener.bind(win));
      vi.stubGlobal('removeEventListener', win.removeEventListener.bind(win));
      vi.stubGlobal('document', doc);
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('on the online event, while waiting to reconnect', () => {
      const s = setup();
      join(s).serverClose(1006);
      s.timers.advance(1000);
      FakeWebSocket.last().serverClose(1006); // next attempt is 2 s away
      const count = FakeWebSocket.instances.length;
      s.timers.advance(300);
      win.dispatchEvent(new Event('online'));
      expect(FakeWebSocket.instances).toHaveLength(count + 1);
      s.timers.advance(5000); // the cancelled timer does not open a second socket
      expect(FakeWebSocket.instances).toHaveLength(count + 1);
    });

    it('when the tab becomes visible, but not when it is hidden or while a socket is connecting', () => {
      const s = setup();
      join(s).serverClose(1006);
      const count = FakeWebSocket.instances.length;
      doc.visibilityState = 'hidden';
      doc.dispatchEvent(new Event('visibilitychange'));
      expect(FakeWebSocket.instances).toHaveLength(count);
      doc.visibilityState = 'visible';
      doc.dispatchEvent(new Event('visibilitychange'));
      expect(FakeWebSocket.instances).toHaveLength(count + 1);
      doc.dispatchEvent(new Event('visibilitychange')); // one attempt in flight already
      win.dispatchEvent(new Event('online'));
      expect(FakeWebSocket.instances).toHaveLength(count + 1);
    });

    it('stops listening after close()', () => {
      const s = setup();
      join(s).serverClose(1006);
      s.conn.close();
      const count = FakeWebSocket.instances.length;
      win.dispatchEvent(new Event('online'));
      doc.dispatchEvent(new Event('visibilitychange'));
      expect(FakeWebSocket.instances).toHaveLength(count);
    });
  });

  it('resets the backoff once a reconnect is welcomed, and restarts the ping burst', () => {
    const s = setup();
    const first = join(s);
    first.serverClose(1006);
    s.timers.advance(1000);
    const second = FakeWebSocket.last();
    expect(second).not.toBe(first);
    second.serverClose(1006);
    s.timers.advance(2000);
    const third = FakeWebSocket.last();
    third.serverOpen();
    third.serverJson({ t: 'welcome', you: 2, room: snapshot(), now: SERVER_EPOCH });
    expect(s.conn.state).toBe('open');
    expect(third.sentJson().filter((m) => m.t === 'ping')).toHaveLength(1);
    s.timers.advance(PING_BURST_SPACING_MS * (PING_BURST - 1));
    expect(third.sentJson().filter((m) => m.t === 'ping')).toHaveLength(PING_BURST);
    // A new outage starts again at 1 s.
    third.serverClose(1001);
    const count = FakeWebSocket.instances.length;
    s.timers.advance(999);
    expect(FakeWebSocket.instances).toHaveLength(count);
    s.timers.advance(1);
    expect(FakeWebSocket.instances).toHaveLength(count + 1);
  });

  it('keeps backing off when sockets open but are closed before the welcome', () => {
    const s = setup();
    join(s).serverClose(1006);
    s.timers.advance(1000);
    FakeWebSocket.last().serverOpen();
    FakeWebSocket.last().serverClose(1011);
    const count = FakeWebSocket.instances.length;
    s.timers.advance(1999);
    expect(FakeWebSocket.instances).toHaveLength(count);
    s.timers.advance(1);
    expect(FakeWebSocket.instances).toHaveLength(count + 1);
  });

  for (const [code, closeCode] of Object.entries(CLOSE_CODES) as [ErrorCode, number][]) {
    it(`does not retry after close code ${closeCode} (${code})`, () => {
      const s = setup();
      const ws = join(s);
      ws.serverClose(closeCode, 'go away');
      expect(s.conn.state).toBe('closed');
      expect(s.log.fatals).toEqual([{ code, message: 'go away' }]);
      s.timers.advance(2 * SEAT_HOLD_MS);
      expect(FakeWebSocket.instances).toHaveLength(1);
    });
  }

  for (const code of ['ROOM_FULL', 'VERSION_MISMATCH', 'NOT_FOUND'] as const) {
    it(`treats an error message with ${code} as fatal, reporting it once`, () => {
      const s = setup();
      s.conn.connect();
      const ws = FakeWebSocket.last();
      ws.serverOpen();
      ws.serverJson({ t: 'error', code, message: 'nope' });
      expect(s.conn.state).toBe('closed');
      expect(s.log.fatals).toEqual([{ code, message: 'nope' }]);
      expect(ws.closeCalls).toHaveLength(1);
      // The server's own close that follows changes nothing.
      ws.serverClose(CLOSE_CODES[code], 'nope');
      expect(s.log.fatals).toHaveLength(1);
      expect(s.log.states).toEqual(['connecting', 'closed']);
      s.timers.advance(2 * SEAT_HOLD_MS);
      expect(FakeWebSocket.instances).toHaveLength(1);
    });
  }

  it('reports onFatal before the state changes to closed', () => {
    const order: string[] = [];
    const s = setup({
      events: {
        onMessage: () => {}, onCarState: () => {},
        onStateChange: (st) => order.push(`state:${st}`),
        onFatal: (code) => order.push(`fatal:${code}`),
        onHeadState: () => {},
      },
    });
    s.conn.connect();
    FakeWebSocket.last().serverOpen();
    FakeWebSocket.last().serverJson({ t: 'error', code: 'VERSION_MISMATCH', message: 'reload' });
    expect(order).toEqual(['state:connecting', 'fatal:VERSION_MISMATCH', 'state:closed']);
  });

  it('passes non-fatal error messages on and stays open', () => {
    const s = setup();
    join(s);
    FakeWebSocket.last().serverJson({ t: 'error', code: 'RATE_LIMITED', message: 'slow down' });
    FakeWebSocket.last().serverJson({ t: 'error', code: 'BAD_MESSAGE', message: 'what' });
    expect(s.conn.state).toBe('open');
    expect(s.log.fatals).toEqual([]);
    expect(s.log.messages.map((m) => m.t)).toEqual(['welcome', 'error', 'error']);
  });

  it('close() stops everything: no reconnect, no pings, old socket events ignored', () => {
    const s = setup();
    const ws = join(s);
    s.conn.close();
    expect(s.conn.state).toBe('closed');
    expect(ws.closeCalls).toHaveLength(1);
    expect(ws.closeCalls[0].code).toBe(1000);
    const sent = ws.sent.length;
    s.timers.advance(2 * SEAT_HOLD_MS);
    expect(ws.sent).toHaveLength(sent);
    ws.serverJson({ t: 'room', room: snapshot() });
    ws.serverClose(1006);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(s.log.messages.map((m) => m.t)).toEqual(['welcome']);
    expect(s.log.states).toEqual(['connecting', 'open', 'closed']);
    s.conn.close(); // idempotent
    expect(s.log.states).toEqual(['connecting', 'open', 'closed']);
  });

  it('close() while waiting to reconnect cancels the reconnect', () => {
    const s = setup();
    join(s).serverClose(1006);
    s.conn.close();
    s.timers.advance(SEAT_HOLD_MS);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(s.conn.state).toBe('closed');
  });

  it('connect() after close() starts a fresh session', () => {
    const s = setup();
    join(s);
    s.conn.close();
    s.conn.connect();
    expect(s.conn.room).toBeNull();
    expect(s.conn.you).toBe(-1);
    expect(s.conn.state).toBe('connecting');
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('ignores events from a replaced socket', () => {
    const s = setup();
    const first = join(s);
    first.serverClose(1006);
    s.timers.advance(1000);
    const second = FakeWebSocket.last();
    second.serverOpen();
    second.serverJson({ t: 'welcome', you: 2, room: snapshot(), now: SERVER_EPOCH });
    first.serverJson({ t: 'room', room: snapshot({ phase: 'running' }) });
    first.serverBinary(carFrame());
    first.serverClose(4001);
    expect(s.conn.room?.phase).toBe('lobby');
    expect(s.log.cars).toHaveLength(0);
    expect(s.log.fatals).toHaveLength(0);
    expect(s.conn.state).toBe('open');
  });

  it(`gives up on a socket that is not welcomed within ${HANDSHAKE_TIMEOUT_MS} ms and reconnects`, () => {
    const s = setup();
    s.conn.connect();
    const ws = FakeWebSocket.last();
    ws.serverOpen();
    s.timers.advance(HANDSHAKE_TIMEOUT_MS - 1);
    expect(ws.closeCalls).toHaveLength(0);
    s.timers.advance(1);
    expect(ws.closeCalls).toHaveLength(1);
    expect(s.conn.state).toBe('reconnecting');
    s.timers.advance(1000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('treats a silent connection as lost and reconnects', () => {
    const s = setup();
    const ws = join(s);
    // Nothing at all comes back: no pongs, no room updates.
    s.timers.advance(LIVENESS_TIMEOUT_MS + PING_INTERVAL_MS + 1000);
    expect(ws.closeCalls).toHaveLength(1);
    expect(s.conn.state).toBe('reconnecting');
  });

  it('does not count a connection that answers pings as silent', () => {
    const s = setup();
    const ws = join(s);
    for (let i = 0; i < 10; i++) {
      s.timers.advance(PING_INTERVAL_MS);
      const last = ws.sentJson().filter((m) => m.t === 'ping').pop();
      ws.serverJson({ t: 'pong', t1: last.t1, t2: SERVER_EPOCH });
    }
    expect(ws.closeCalls).toHaveLength(0);
    expect(s.conn.state).toBe('open');
  });

  it('does not mistake pings delayed by a throttled background tab for a dead connection', () => {
    const s = setup();
    const ws = join(s);
    s.timers.advance(PING_BURST_SPACING_MS * (PING_BURST - 1));
    s.timers.lateness = 50_000; // timers now fire a minute apart
    // Pongs come straight back; only the gaps between pings are long (and nothing else is received).
    let answered = 0;
    for (let i = 0; i < 360; i++) {
      s.timers.advance(1000);
      const pings = ws.sentJson().filter((m) => m.t === 'ping');
      for (; answered < pings.length; answered++) ws.serverJson({ t: 'pong', t1: pings[answered].t1, t2: SERVER_EPOCH });
    }
    expect(answered).toBeGreaterThan(PING_BURST + 3);
    expect(ws.closeCalls).toHaveLength(0);
    expect(s.conn.state).toBe('open');
  });

  it('throws from connect() if the WebSocket cannot even be constructed, and stays closed', () => {
    const s = setup();
    FakeWebSocket.throwOnConstruct = true;
    expect(() => s.conn.connect()).toThrow();
    expect(s.conn.state).toBe('closed');
  });

  it('counts a constructor failure during a reconnect as a failed attempt', () => {
    const s = setup();
    join(s).serverClose(1006);
    FakeWebSocket.throwOnConstruct = true;
    s.timers.advance(1000);
    expect(s.conn.state).toBe('reconnecting');
    s.timers.advance(2000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('uses the global WebSocket and setTimeout by default', () => {
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const conn = createRoomConnection({
        url: URL, hello: { ...HELLO }, localNow: () => Date.now(),
        events: { onMessage: () => {}, onCarState: () => {}, onStateChange: () => {}, onFatal: () => {}, onHeadState: () => {} },
      });
      conn.connect();
      const ws = FakeWebSocket.last();
      ws.serverOpen();
      ws.serverJson({ t: 'welcome', you: 2, room: snapshot(), now: SERVER_EPOCH });
      vi.advanceTimersByTime(PING_BURST_SPACING_MS * (PING_BURST - 1));
      expect(ws.sentJson().filter((m) => m.t === 'ping')).toHaveLength(PING_BURST);
      conn.close();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe('RoomConnection through withFaults', () => {
  beforeEach(() => {
    FakeWebSocket.reset();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  });
  afterEach(() => vi.useRealTimers());

  it('joins, syncs its clock and exchanges car state over a delayed, jittery link', () => {
    const Faulty = withFaults(FakeWebSocketImpl, { delayMs: 60, jitterMs: 20, stallEveryMs: 0, stallMs: 0, seed: 9 });
    const cars: CarStateRecord[] = [];
    const states: ConnectionState[] = [];
    const conn = createRoomConnection({
      url: URL, hello: { ...HELLO }, localNow: () => performance.now(), WebSocketImpl: Faulty,
      events: { onMessage: () => {}, onCarState: (r) => cars.push({ ...r }), onStateChange: (st) => states.push(st), onFatal: () => {}, onHeadState: () => {} },
    });
    conn.connect();
    const server = FakeWebSocket.last();
    // The "server" answers hello with a welcome and every ping with a pong (server clock = local + 5 s).
    server.serverOpen();
    let answered = 0;
    const serve = () => {
      const msgs = server.sentJson();
      for (; answered < msgs.length; answered++) {
        const m = msgs[answered];
        if (m.t === 'hello') server.serverJson({ t: 'welcome', you: 2, room: snapshot(), now: performance.now() + 5000 });
        if (m.t === 'ping') server.serverJson({ t: 'pong', t1: m.t1, t2: performance.now() + 5000 });
      }
    };
    for (let i = 0; i < 300; i++) {
      vi.advanceTimersByTime(5);
      serve();
    }
    expect(states).toEqual(['connecting', 'open']);
    expect(conn.clock.synced).toBe(true);
    // One-way delays are symmetric on average, so the estimate is within the jitter.
    expect(Math.abs(conn.clock.now() - (performance.now() + 5000))).toBeLessThan(20);
    conn.sendCarState(carRecord());
    server.serverBinary(carFrame());
    vi.advanceTimersByTime(200);
    expect(server.sentBinary()).toHaveLength(1);
    expect(cars).toHaveLength(1);
    expect(cars[0].tick).toBe(77);
  });
});
