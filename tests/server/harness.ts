// Test harness for the room server: fake sockets, an in-memory storage that counts billed writes,
// the adapter's alarm policy, and a controllable clock. Every text frame the room sends is checked
// with the client's own validator (src/net/validate.ts), so a shape the game would reject fails the
// test that produced it.
import { expect } from 'vitest';
import {
  AlarmPlan, RUN_GAP_MS, Room, type RestoredSocket, type RoomState, type RoomStorage, type RoomTransport,
} from '../../server/room';
import {
  CAR_STATE_BYTES, CAR_STATE_HZ, CAR_STATE_TYPE, CLOSE_CODES, HEAD_STATE_BYTES, HEAD_STATE_TYPE, PROTOCOL_VERSION,
  START_DELAY_MS, type ClientMessage, type ErrorCode, type PlayerInfo, type ServerMessage,
} from '../../src/net/protocol';
import { parseServerMessage } from '../../src/net/validate';

export const CODE = 'ABC234';
export const START = 1_800_000_000_000;

export type Hello = Extract<ClientMessage, { t: 'hello' }>;
export type Msg<T extends ServerMessage['t']> = Extract<ServerMessage, { t: T }>;

export class Sock {
  readonly sent: (string | ArrayBuffer)[] = [];
  closed: { code: number; reason: string } | null = null;
  attachment: unknown = null;
  constructor(readonly name: string) {}

  get messages(): ServerMessage[] {
    return this.sent.filter((d): d is string => typeof d === 'string').map((d) => JSON.parse(d) as ServerMessage);
  }

  get binaries(): Uint8Array[] {
    return this.sent.filter((d): d is ArrayBuffer => typeof d !== 'string').map((b) => new Uint8Array(b.slice(0)));
  }

  all<T extends ServerMessage['t']>(t: T): Msg<T>[] {
    return this.messages.filter((m): m is Msg<T> => m.t === t);
  }

  last<T extends ServerMessage['t']>(t: T): Msg<T> | undefined {
    const list = this.all(t);
    return list[list.length - 1];
  }

  clear(): void {
    this.sent.length = 0;
  }
}

export class Harness {
  t = START;
  seed = 0x9e3779b9;
  stored: RoomState | undefined;
  /** storage.save calls (each is a billed SQLite row write). */
  writes = 0;
  clears = 0;
  /** setAlarm calls made by the adapter's alarm policy (each is a billed row write too). */
  setAlarms = 0;
  /** serializeAttachment calls (free: kept with the socket, not storage). */
  attachments = 0;
  room: Room<Sock>;
  /** The same alarm policy worker.ts uses; synced after every event, as the adapter does. */
  readonly alarms = new AlarmPlan(() => { this.setAlarms++; });
  private n = 0;

  readonly transport: RoomTransport<Sock> = {
    // Like a real socket: nothing goes out after a close, and the first close wins.
    send: (s, d) => {
      if (typeof d === 'string' && parseServerMessage(d) === null) {
        throw new Error(`the client would reject this server message: ${d}`);
      }
      if (!s.closed) s.sent.push(d);
    },
    close: (s, code, reason) => { if (!s.closed) s.closed = { code, reason }; },
    setAttachment: (s, a) => { s.attachment = structuredClone(a); this.attachments++; },
  };

  readonly storage: RoomStorage = {
    load: () => (this.stored === undefined ? undefined : structuredClone(this.stored)),
    save: (st) => { this.stored = structuredClone(st); this.writes++; },
    clear: () => { this.stored = undefined; this.clears++; },
  };

  constructor(create = true) {
    this.room = this.make();
    if (create) expect(this.room.create(CODE)).toBe(true);
    this.sync();
  }

  /** What worker.ts does after every event: keep the alarm at nextDeadline(), moving it only earlier. */
  sync(): void {
    this.alarms.sync(this.room.nextDeadline());
    // A due alarm runs, as the Durable Object runtime would run it.
    for (let guard = 0; guard < 10; guard++) {
      const at = this.alarms.scheduled;
      if (at === null || at > this.t) break;
      this.alarms.fired();
      this.room.alarm();
      this.alarms.sync(this.room.nextDeadline());
    }
  }

  /** Lets time pass with no client traffic at all, firing the scheduled alarms on the way. */
  idle(until: number): void {
    for (let guard = 0; guard < 1000; guard++) {
      const at = this.alarms.scheduled;
      if (at === null || at > until) break;
      this.t = Math.max(this.t, at);
      this.alarms.fired();
      this.room.alarm();
      this.sync();
    }
    this.t = Math.max(this.t, until);
  }

  /** Advances to run time 0 of the current run (restart presses and leaveCar count only from then on). */
  toT0(): void {
    const t0 = this.room.snapshot()?.run?.t0 ?? this.t;
    if (t0 > this.t) this.t = t0;
  }

  /**
   * Advances to when the next run may start without waiting: run time 0, and RUN_GAP_MS after the
   * current run's start (after a single short run; longer chains of short runs wait longer).
   */
  toRestartable(): void {
    const t0 = this.room.snapshot()?.run?.t0;
    if (t0 === undefined) return;
    this.t = Math.max(this.t, t0, t0 - START_DELAY_MS + RUN_GAP_MS);
  }

  frameFrom(s: Sock, buf: ArrayBuffer = frame()): void {
    this.room.message(s, buf);
    this.sync();
  }

  drop(s: Sock): void {
    this.room.closed(s);
    this.sync();
  }

  make(restored?: Iterable<RestoredSocket<Sock>>): Room<Sock> {
    return new Room<Sock>({
      now: () => this.t,
      randomU32: () => (this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0),
      transport: this.transport,
      storage: this.storage,
    }, restored);
  }

  advance(ms: number): void {
    this.t += ms;
  }

  /** Advances time in CAR_STATE_HZ steps; every talker sends a car-state frame each step. */
  drive(ms: number, talkers: Sock[]): void {
    const step = 1000 / CAR_STATE_HZ;
    for (let done = 0; done + step <= ms; done += step) {
      this.advance(step);
      for (const s of talkers) this.room.message(s, frame());
      this.sync();
    }
  }

  connect(name = `p${this.n++}`): Sock {
    const s = new Sock(name);
    this.room.open(s);
    this.sync();
    return s;
  }

  send(s: Sock, msg: unknown): void {
    this.room.message(s, typeof msg === 'string' ? msg : JSON.stringify(msg));
    this.sync();
  }

  hello(s: Sock, over: Partial<Record<keyof Hello, unknown>> = {}): void {
    this.send(s, {
      t: 'hello', v: PROTOCOL_VERSION, nickname: s.name, clientId: `cid-${s.name}`, build: 'b1', ...over,
    });
  }

  join(name?: string, over: Partial<Record<keyof Hello, unknown>> = {}): Sock {
    const s = this.connect(name);
    this.hello(s, over);
    return s;
  }

  /** Several players, all ready: the run starts. */
  startRun(n: number): Sock[] {
    const socks: Sock[] = [];
    for (let i = 0; i < n; i++) socks.push(this.join());
    for (const s of socks) this.send(s, { t: 'ready', ready: true });
    expect(this.room.snapshot()?.phase).toBe('running');
    for (const s of socks) s.clear();
    return socks;
  }

  /** Simulates hibernation: a fresh Room built from storage and the open sockets' attachments. */
  hibernate(socks: Sock[]): void {
    this.room = this.make(socks.filter((s) => !s.closed).map((s) => ({ sock: s, attachment: s.attachment })));
  }

  player(slot: number): PlayerInfo | undefined {
    return this.room.snapshot()?.players.find((p) => p.id === slot);
  }
}

export function frame(spoofId = 0, len = CAR_STATE_BYTES, type = CAR_STATE_TYPE): ArrayBuffer {
  const b = new Uint8Array(len);
  if (len > 0) b[0] = type;
  if (len > 5) b[5] = spoofId;
  for (let i = 6; i < len; i++) b[i] = i;
  return b.buffer;
}

/** A head-direction frame (HEAD_STATE_BYTES) claiming playerId `spoofId`. */
export function headFrame(spoofId = 0, len = HEAD_STATE_BYTES, type = HEAD_STATE_TYPE): ArrayBuffer {
  const b = new Uint8Array(len);
  if (len > 0) b[0] = type;
  if (len > 1) b[1] = spoofId;
  if (len > 2) b[2] = 40;
  if (len > 3) b[3] = 0xf6; // -10 as i8
  return b.buffer;
}

export function expectClosed(s: Sock, code: ErrorCode): void {
  expect(s.closed?.code).toBe(CLOSE_CODES[code]);
  expect(s.last('error')?.code).toBe(code);
}
