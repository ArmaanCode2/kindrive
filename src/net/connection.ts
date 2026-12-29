// One room session over a WebSocket, in the browser or in Node 24 (global WebSocket).
//
// - Sends the hello on open. The session is 'open' once the server's welcome arrives (room and slot are
//   set before onMessage sees the welcome, so a handler may reply at once).
// - Ping schedule after every welcome: PING_BURST pings PING_BURST_SPACING_MS apart, then one every
//   PING_INTERVAL_MS. Pongs that answer our own pings feed the session clock.
// - Every server text frame is validated (validate.ts) before it is passed on; malformed ones are
//   dropped silently. Binary frames are decoded as car state.
// - After an unexpected close it reconnects, re-sending the same hello (same clientId) so the server
//   hands back the same slot: after 1 s, then every 2 s while the outage is younger than
//   DRIVER_GRACE_MS (back within the grace, the car carries on), then every 8 s up to SEAT_HOLD_MS.
//   In a browser, coming back online or the tab becoming visible retries at once. A socket that is
//   not welcomed within HANDSHAKE_TIMEOUT_MS (RETRY_HANDSHAKE_TIMEOUT_MS for reconnects), or goes
//   silent for LIVENESS_TIMEOUT_MS, counts as lost.
// - Fatal: any close code in CLOSE_CODES, or an error message with ROOM_FULL, VERSION_MISMATCH or
//   NOT_FOUND. onFatal is called once, then the state becomes 'closed' and nothing is retried.
//   Giving up after SEAT_HOLD_MS only changes the state to 'closed' (there is no error code for it).
import type {
  CarStateRecord, ConnectionState, RoomConnection, RoomConnectionOptions, SessionClock,
  HeadStateRecord,
} from './contracts';
import {
  CAR_STATE_BYTES, CLOSE_CODES, DRIVER_GRACE_MS, HEAD_STATE_BYTES, PING_BURST, PING_BURST_SPACING_MS, PING_INTERVAL_MS, SEAT_HOLD_MS,
  type ClientMessage, type ErrorCode, type RoomSnapshot,
} from './protocol';
import { createSessionClock } from './clock';
import { decodeCarState, encodeCarState, newCarStateRecord } from './codec';
import { decodePedals, newPedalFrame, PEDALS_BYTES } from './pedalFrames';
import { decodeHeadState, encodeHeadState, newHeadStateRecord } from './phase3';
import { parseServerMessage } from './validate';

/** A socket that has not been welcomed this long after it was created is abandoned. */
export const HANDSHAKE_TIMEOUT_MS = 10_000;
/** The same for a reconnect attempt: a hung attempt must not eat the driver grace. */
export const RETRY_HANDSHAKE_TIMEOUT_MS = 5_000;
/**
 * A welcomed socket that has received nothing at all since a ping sent this long ago is abandoned
 * (with pings every 10 s: about three unanswered pings). Measured from the oldest unanswered ping, not
 * from the last message, so pings delayed by timer throttling in a hidden tab do not trip it.
 */
export const LIVENESS_TIMEOUT_MS = 25_000;
/** Car states are dropped rather than queued once this much is waiting in the socket's buffer. */
export const MAX_BUFFERED_BYTES = 16 * 1024;
const RECONNECT_BASE_MS = 1000;
/** Longest wait between attempts while the driver grace is running, and after it. */
const RECONNECT_GRACE_CAP_MS = 2000;
const RECONNECT_CAP_MS = 8000;

/** Browser events that mean "worth retrying now" (absent in Node: nothing is registered). */
interface WakeSources {
  win: { addEventListener(t: string, f: () => void): void; removeEventListener(t: string, f: () => void): void } | null;
  doc: { addEventListener(t: string, f: () => void): void; removeEventListener(t: string, f: () => void): void;
    visibilityState?: string } | null;
}

function wakeSources(): WakeSources {
  const g = globalThis as unknown as Record<string, unknown>;
  const win = typeof g.addEventListener === 'function' ? (g as unknown as WakeSources['win']) : null;
  const d = g.document as WakeSources['doc'] | undefined;
  const doc = d && typeof d.addEventListener === 'function' ? d : null;
  return { win, doc };
}
/** Error codes that end the session (also as close codes, along with the rest of CLOSE_CODES). */
const FATAL_ERRORS: readonly ErrorCode[] = ['ROOM_FULL', 'VERSION_MISMATCH', 'NOT_FOUND', 'REMOVED', 'DAY_FULL'];
/** Pings remembered for matching pongs. */
const PING_MEMORY = 16;
const OPEN = 1;

type Timers = NonNullable<RoomConnectionOptions['timers']>;

const defaultTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

function errorForClose(code: number): ErrorCode | null {
  for (const key of Object.keys(CLOSE_CODES) as ErrorCode[]) if (CLOSE_CODES[key] === code) return key;
  return null;
}

function binaryView(data: unknown): DataView | null {
  if (data instanceof ArrayBuffer) return new DataView(data);
  if (ArrayBuffer.isView(data)) return new DataView(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

class Connection implements RoomConnection {
  readonly clock: SessionClock;
  private stateValue: ConnectionState = 'closed';
  private roomValue: RoomSnapshot | null = null;
  private youValue = -1;

  private ws: WebSocket | null = null;
  private welcomed = false;
  private fatal = false;
  private attempt = 0;
  /** Local time of the first unexpected close of the current outage (-1: none). */
  private outageStart = -1;
  /** Send time of the oldest ping with nothing received since (NaN: none outstanding). */
  private silentSince = NaN;
  private pingsSent = 0;
  private pingWait = PING_INTERVAL_MS;
  private readonly pings = new Float64Array(PING_MEMORY).fill(NaN);
  private pingNext = 0;

  private reconnectTimer: unknown = null;
  private wake: WakeSources | null = null;
  private readonly onOnline = (): void => this.retryNow();
  private readonly onVisibility = (): void => {
    if (this.wake?.doc?.visibilityState !== 'hidden') this.retryNow();
  };
  private pingTimer: unknown = null;
  private handshakeTimer: unknown = null;

  private readonly timers: Timers;
  private readonly sendBuffer = new ArrayBuffer(CAR_STATE_BYTES);
  private readonly sendView = new DataView(this.sendBuffer);
  /** Decode target, reused for every frame: onCarState receivers must copy what they keep. */
  private readonly received = newCarStateRecord();
  private readonly receivedHead = newHeadStateRecord();
  private readonly receivedPedals = newPedalFrame();
  private readonly headBuffer = new ArrayBuffer(HEAD_STATE_BYTES);
  private readonly headView = new DataView(this.headBuffer);

  constructor(private readonly opts: RoomConnectionOptions) {
    this.clock = createSessionClock(opts.localNow);
    this.timers = opts.timers ?? defaultTimers;
  }

  get state(): ConnectionState { return this.stateValue; }
  get room(): RoomSnapshot | null { return this.roomValue; }
  get you(): number { return this.youValue; }

  connect(): void {
    if (this.stateValue !== 'closed') return;
    this.fatal = false;
    this.attempt = 0;
    this.outageStart = -1;
    this.roomValue = null;
    this.youValue = -1;
    this.openSocket(true);
    this.listen(true);
    this.setState('connecting');
  }

  close(): void {
    this.listen(false);
    this.stopTimers();
    this.dropSocket();
    if (this.stateValue !== 'closed') this.setState('closed');
  }

  sendControl(msg: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>): void {
    if (this.stateValue !== 'open') return;
    this.sendText(msg);
  }

  sendCarState(rec: CarStateRecord): void {
    const ws = this.ws;
    if (this.stateValue !== 'open' || !ws || ws.readyState !== OPEN) return;
    // Over TCP a backed-up buffer only delivers stale states late; drop instead.
    if ((ws.bufferedAmount ?? 0) > MAX_BUFFERED_BYTES) return;
    encodeCarState(rec, this.sendView);
    ws.send(this.sendBuffer);
  }

  sendHeadState(rec: HeadStateRecord): void {
    const ws = this.ws;
    if (this.stateValue !== 'open' || !ws || ws.readyState !== OPEN) return;
    if ((ws.bufferedAmount ?? 0) > MAX_BUFFERED_BYTES) return;
    encodeHeadState(rec, this.headView);
    ws.send(this.headBuffer);
  }

  sendFrames(frames: Uint8Array): void {
    const ws = this.ws;
    if (this.stateValue !== 'open' || !ws || ws.readyState !== OPEN) return;
    if ((ws.bufferedAmount ?? 0) > MAX_BUFFERED_BYTES) return;
    ws.send(frames as Uint8Array<ArrayBuffer>);
  }

  // ------------------------------------------------------------- socket lifecycle

  /** Create a socket. A constructor failure throws on the first connect and counts as a lost attempt later. */
  private openSocket(first: boolean): void {
    const Impl = this.opts.WebSocketImpl ?? globalThis.WebSocket;
    let ws: WebSocket;
    try {
      ws = new Impl(this.opts.url);
    } catch (err) {
      if (first) throw err;
      this.onLost();
      return;
    }
    this.ws = ws;
    this.welcomed = false;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.sendText(this.opts.hello);
    };
    ws.onmessage = (ev: MessageEvent) => {
      if (this.ws !== ws) return;
      this.silentSince = NaN;
      if (typeof ev.data === 'string') this.handleText(ev.data);
      else this.handleBinary(ev.data);
    };
    ws.onerror = () => {
      // A close event follows; nothing to do here.
    };
    ws.onclose = (ev: CloseEvent) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.handleClose(ev.code, ev.reason);
    };
    this.handshakeTimer = this.timers.set(() => {
      this.handshakeTimer = null;
      if (this.ws !== ws || this.welcomed) return;
      this.dropSocket();
      this.onLost();
    }, first ? HANDSHAKE_TIMEOUT_MS : RETRY_HANDSHAKE_TIMEOUT_MS);
  }

  private handleClose(code: number, reason: string): void {
    this.clearTimer('pingTimer');
    this.clearTimer('handshakeTimer');
    this.welcomed = false;
    if (this.fatal) return;
    const err = errorForClose(code);
    if (err) {
      this.fail(err, typeof reason === 'string' && reason ? reason : err);
      return;
    }
    this.onLost();
  }

  /** The socket is gone without a fatal reason: schedule the next attempt, or give up after the seat hold. */
  private onLost(): void {
    this.clearTimer('pingTimer');
    this.clearTimer('handshakeTimer');
    this.welcomed = false;
    const now = this.opts.localNow();
    if (this.outageStart < 0) this.outageStart = now;
    const remaining = this.outageStart + SEAT_HOLD_MS - now;
    if (remaining <= 0) {
      this.listen(false);
      this.stopTimers();
      this.setState('closed');
      return;
    }
    const cap = now - this.outageStart < DRIVER_GRACE_MS ? RECONNECT_GRACE_CAP_MS : RECONNECT_CAP_MS;
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** Math.min(this.attempt, 8), cap, remaining);
    this.attempt++;
    this.clearTimer('reconnectTimer');
    this.reconnectTimer = this.timers.set(() => {
      this.reconnectTimer = null;
      this.openSocket(false);
    }, delay);
    if (this.stateValue !== 'reconnecting') this.setState('reconnecting');
  }

  /** Waiting for the next attempt (no socket in flight): make it now. */
  private retryNow(): void {
    if (this.stateValue !== 'reconnecting' || this.ws || this.reconnectTimer === null) return;
    this.clearTimer('reconnectTimer');
    this.openSocket(false);
  }

  private listen(on: boolean): void {
    if (on) {
      if (this.wake) return;
      this.wake = wakeSources();
      this.wake.win?.addEventListener('online', this.onOnline);
      this.wake.doc?.addEventListener('visibilitychange', this.onVisibility);
    } else if (this.wake) {
      this.wake.win?.removeEventListener('online', this.onOnline);
      this.wake.doc?.removeEventListener('visibilitychange', this.onVisibility);
      this.wake = null;
    }
  }

  private fail(code: ErrorCode, message: string): void {
    if (this.fatal) return;
    this.fatal = true;
    this.listen(false);
    this.stopTimers();
    this.dropSocket();
    this.stateValue = 'closed';
    this.opts.events.onFatal(code, message);
    this.opts.events.onStateChange('closed');
  }

  /** Detach and close the current socket (its late events are ignored). */
  private dropSocket(): void {
    const ws = this.ws;
    this.ws = null;
    this.welcomed = false;
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    try {
      ws.close(1000, 'closed');
    } catch {
      // Closing a socket that never opened can throw in some implementations; it is gone either way.
    }
  }

  // ------------------------------------------------------------- incoming

  private handleText(text: string): void {
    const msg = parseServerMessage(text);
    if (!msg) return;
    switch (msg.t) {
      case 'welcome':
        this.youValue = msg.you;
        this.roomValue = msg.room;
        this.attempt = 0;
        this.outageStart = -1;
        this.clearTimer('handshakeTimer');
        if (!this.welcomed) {
          this.welcomed = true;
          this.startPings();
        }
        if (this.stateValue !== 'open') this.setState('open');
        this.opts.events.onMessage(msg);
        return;
      case 'room':
        if (!this.welcomed) return;
        this.roomValue = msg.room;
        this.opts.events.onMessage(msg);
        return;
      case 'pong': {
        const t1 = this.takePing(msg.t1);
        if (t1 === null) return;
        this.clock.addSample(t1, msg.t2, this.opts.localNow());
        this.opts.events.onMessage(msg);
        return;
      }
      case 'error':
        if (FATAL_ERRORS.includes(msg.code)) {
          this.fail(msg.code, msg.message);
          return;
        }
        this.opts.events.onMessage(msg);
        return;
      case 'denied':
      case 'event':
      case 'signal':
        if (this.welcomed) this.opts.events.onMessage(msg);
        return;
      default: {
        // A new server message type must get a case here, or it would be dropped silently.
        const unhandled: never = msg;
        return unhandled;
      }
    }
  }

  private handleBinary(data: unknown): void {
    if (!this.welcomed) return;
    const view = binaryView(data);
    if (!view) return;
    if (view.byteLength === CAR_STATE_BYTES) {
      if (decodeCarState(view, this.received)) this.opts.events.onCarState(this.received);
    } else if (view.byteLength === HEAD_STATE_BYTES) {
      if (decodeHeadState(view, this.receivedHead)) this.opts.events.onHeadState(this.receivedHead);
    } else if (view.byteLength === PEDALS_BYTES) {
      if (decodePedals(view, this.receivedPedals)) this.opts.events.onPedals?.(this.receivedPedals, false);
    }
  }

  // ------------------------------------------------------------- pings

  private startPings(): void {
    this.pingsSent = 0;
    this.silentSince = NaN;
    this.clearTimer('pingTimer');
    this.ping();
  }

  pingEvery(ms: number): void {
    if (ms === this.pingWait) return;
    this.pingWait = ms;
    if (this.pingTimer === null || this.pingsSent < PING_BURST) return; // (the next one plans with it)
    this.clearTimer('pingTimer');
    this.pingTimer = this.timers.set(() => this.ping(), ms);
  }

  private ping(): void {
    this.pingTimer = null;
    const ws = this.ws;
    if (!ws || !this.welcomed) return;
    const now = this.opts.localNow();
    if (now - this.silentSince > LIVENESS_TIMEOUT_MS) {
      this.dropSocket();
      this.onLost();
      return;
    }
    if (this.silentSince !== this.silentSince) this.silentSince = now;
    this.pings[this.pingNext] = now;
    this.pingNext = (this.pingNext + 1) % PING_MEMORY;
    this.pingsSent++;
    this.sendText({ t: 'ping', t1: now });
    const wait = this.pingsSent < PING_BURST ? PING_BURST_SPACING_MS : this.pingWait;
    this.pingTimer = this.timers.set(() => this.ping(), wait);
  }

  /** The send time of the ping a pong answers (each ping is used once), or null if we never sent it. */
  private takePing(t1: number): number | null {
    for (let i = 0; i < PING_MEMORY; i++) {
      const sent = this.pings[i];
      // Exact for a server that echoes t1; tolerant of one that rounds it.
      if (Math.abs(sent - t1) < 0.5) {
        this.pings[i] = NaN;
        return sent;
      }
    }
    return null;
  }

  // ------------------------------------------------------------- helpers

  private sendText(msg: ClientMessage): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== OPEN) return;
    ws.send(JSON.stringify(msg));
  }

  private setState(state: ConnectionState): void {
    this.stateValue = state;
    this.opts.events.onStateChange(state);
  }

  private clearTimer(name: 'reconnectTimer' | 'pingTimer' | 'handshakeTimer'): void {
    const h = this[name];
    if (h !== null) {
      this.timers.clear(h);
      this[name] = null;
    }
  }

  private stopTimers(): void {
    this.clearTimer('reconnectTimer');
    this.clearTimer('pingTimer');
    this.clearTimer('handshakeTimer');
  }
}

/**
 * One room session over a WebSocket (see RoomConnection in contracts.ts). The CarStateRecord passed to
 * onCarState is reused for every frame: copy it (RemoteCarTracker.push does) rather than keeping it.
 */
export function createRoomConnection(opts: RoomConnectionOptions): RoomConnection {
  return new Connection(opts);
}
