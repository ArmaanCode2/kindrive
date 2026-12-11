import { describe, expect, it } from 'vitest';
import {
  DRIVER_SILENCE_MS, EMPTY_ROOM_TTL_MS, HELLO_TIMEOUT_MS, MAX_SOCKETS, RECONNECT_CLOSE_CODE, Room, sanitizeNickname,
  utf8Length,
  type RestoredSocket, type RoomState, type RoomStorage, type RoomTransport,
} from '../../server/room';
import {
  CAR_STATE_BYTES, CAR_STATE_HZ, CAR_STATE_TYPE, CLOSE_CODES, DRIVER_GRACE_MS, MAX_CAR_STATES_PER_SECOND,
  MAX_CONTROL_BYTES, MAX_CONTROLS_PER_SECOND, MAX_PLAYERS, PING_BURST, PING_BURST_SPACING_MS, PROTOCOL_VERSION,
  SEAT_HOLD_MS, START_DELAY_MS,
  type ClientMessage, type ErrorCode, type PlayerInfo, type ServerMessage,
} from '../../src/net/protocol';

// ------------------------------------------------------------------ fakes

const CODE = 'ABC234';
const START = 1_800_000_000_000;

type Hello = Extract<ClientMessage, { t: 'hello' }>;
type Msg<T extends ServerMessage['t']> = Extract<ServerMessage, { t: T }>;

class Sock {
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

class Harness {
  t = START;
  seed = 0x9e3779b9;
  stored: RoomState | undefined;
  writes = 0;
  clears = 0;
  room: Room<Sock>;
  private n = 0;

  readonly transport: RoomTransport<Sock> = {
    // Like a real socket: nothing goes out after a close, and the first close wins.
    send: (s, d) => { if (!s.closed) s.sent.push(d); },
    close: (s, code, reason) => { if (!s.closed) s.closed = { code, reason }; },
    setAttachment: (s, a) => { s.attachment = structuredClone(a); },
  };

  readonly storage: RoomStorage = {
    load: () => (this.stored === undefined ? undefined : structuredClone(this.stored)),
    save: (st) => { this.stored = structuredClone(st); this.writes++; },
    clear: () => { this.stored = undefined; this.clears++; },
  };

  constructor(create = true) {
    this.room = this.make();
    if (create) expect(this.room.create(CODE)).toBe(true);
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
    }
  }

  connect(name = `p${this.n++}`): Sock {
    const s = new Sock(name);
    this.room.open(s);
    return s;
  }

  send(s: Sock, msg: unknown): void {
    this.room.message(s, typeof msg === 'string' ? msg : JSON.stringify(msg));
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

function frame(spoofId = 0, len = CAR_STATE_BYTES, type = CAR_STATE_TYPE): ArrayBuffer {
  const b = new Uint8Array(len);
  if (len > 0) b[0] = type;
  if (len > 5) b[5] = spoofId;
  for (let i = 6; i < len; i++) b[i] = i;
  return b.buffer;
}

function expectClosed(s: Sock, code: ErrorCode): void {
  expect(s.closed?.code).toBe(CLOSE_CODES[code]);
  expect(s.last('error')?.code).toBe(code);
}

// ------------------------------------------------------------------ abuse cases

describe('abuse: frames before hello', () => {
  it('closes a socket that sends a car-state frame before hello', () => {
    const h = new Harness();
    const other = h.startRun(1)[0];
    const s = h.connect();
    h.room.message(s, frame());
    expectClosed(s, 'BAD_MESSAGE');
    expect(other.binaries).toHaveLength(0);
  });

  it.each([
    { t: 'ready', ready: true },
    { t: 'restart', press: true },
    { t: 'ping', t1: 1 },
    { t: 'pause', paused: true },
  ])('closes a socket whose first message is %o', (msg) => {
    const h = new Harness();
    const s = h.connect();
    h.send(s, msg);
    expectClosed(s, 'BAD_MESSAGE');
    expect(s.all('pong')).toHaveLength(0);
    expect(h.room.snapshot()?.players ?? []).toHaveLength(0);
  });

  it('ignores anything from a socket it has already closed', () => {
    const h = new Harness();
    const a = h.join('a');
    const s = h.connect();
    h.send(s, { t: 'ready', ready: true });
    expect(s.closed).not.toBeNull();
    a.clear();
    s.clear();
    h.hello(s);
    h.room.message(s, frame());
    expect(s.sent).toHaveLength(0);
    expect(a.sent).toHaveLength(0);
    expect(h.room.snapshot()?.players).toHaveLength(1);
  });
});

describe('abuse: malformed control frames', () => {
  it('measures control frames in UTF-8 bytes', () => {
    expect(utf8Length('abc')).toBe(3);
    expect(utf8Length('é')).toBe(2);
    expect(utf8Length('€')).toBe(3);
    expect(utf8Length('😀')).toBe(4);
    expect(utf8Length('\ud800')).toBe(3); // lone surrogate encodes as U+FFFD
  });

  it('closes a socket that sends a frame over MAX_CONTROL_BYTES before hello', () => {
    const h = new Harness();
    const s = h.connect();
    h.hello(s, { nickname: 'x'.repeat(MAX_CONTROL_BYTES) });
    expectClosed(s, 'BAD_MESSAGE');
  });

  it('counts bytes, not characters: under 1024 characters but over 1024 bytes is too big', () => {
    const h = new Harness();
    const a = h.join('a');
    const text = JSON.stringify({ t: 'ping', t1: 1, pad: 'é'.repeat(600) });
    expect(text.length).toBeLessThan(MAX_CONTROL_BYTES);
    expect(utf8Length(text)).toBeGreaterThan(MAX_CONTROL_BYTES);
    h.send(a, text);
    expectClosed(a, 'BAD_MESSAGE');
    expect(a.all('pong')).toHaveLength(0);
  });

  it('accepts a frame of exactly MAX_CONTROL_BYTES', () => {
    const h = new Harness();
    const a = h.join('a');
    const base = JSON.stringify({ t: 'ping', t1: 7 });
    const text = base.slice(0, -1) + ' '.repeat(MAX_CONTROL_BYTES - base.length) + '}';
    expect(utf8Length(text)).toBe(MAX_CONTROL_BYTES);
    h.send(a, text);
    expect(a.closed).toBeNull();
    expect(a.last('pong')?.t1).toBe(7);
  });

  it('closes on invalid JSON before hello', () => {
    const h = new Harness();
    const s = h.connect();
    h.send(s, '{"t":"hello",');
    expectClosed(s, 'BAD_MESSAGE');
  });

  it('answers invalid JSON after hello with an error, keeping the socket and the state', () => {
    const h = new Harness();
    const a = h.join('a');
    const before = h.room.snapshot();
    a.clear();
    h.send(a, 'not json {');
    expect(a.last('error')?.code).toBe('BAD_MESSAGE');
    expect(a.closed).toBeNull();
    expect(h.room.snapshot()).toEqual(before);
  });

  it.each(['null', '[]', '[{"t":"ready","ready":true}]', '42', '"ready"', 'true'])(
    'rejects the non-object JSON %s', (text) => {
      const h = new Harness();
      const s = h.connect();
      h.send(s, text);
      expectClosed(s, 'BAD_MESSAGE');
      const a = h.join('a');
      a.clear();
      h.send(a, text);
      expect(a.last('error')?.code).toBe('BAD_MESSAGE');
      expect(a.closed).toBeNull();
    });

  it.each([
    '{"t":"nope"}',
    '{"t":5}',
    '{}',
    '{"t":"ready"}',
    '{"t":"ready","ready":"yes"}',
    '{"t":"ready","ready":1}',
    '{"t":"restart","press":null}',
    '{"t":"pause"}',
    '{"t":"pause","paused":"true"}',
    '{"t":"ping"}',
    '{"t":"ping","t1":"1"}',
    '{"t":"ping","t1":1e999}',
    '{"t":"ping","t1":-1e999}',
    '{"t":"welcome","you":0}',
  ])('rejects %s after hello without changing anything', (text) => {
    const h = new Harness();
    const a = h.join('a');
    const before = h.room.snapshot();
    a.clear();
    h.send(a, text);
    expect(a.messages).toEqual([expect.objectContaining({ t: 'error', code: 'BAD_MESSAGE' })]);
    expect(a.closed).toBeNull();
    expect(h.room.snapshot()).toEqual(before);
  });
});

describe('abuse: hello validation', () => {
  it.each<[string, Partial<Record<keyof Hello, unknown>>]>([
    ['an empty nickname', { nickname: '' }],
    ['a blank nickname', { nickname: '   \t ' }],
    ['a nickname of control characters only', { nickname: '\u0000\u0007\u001b\u007f\u0085' }],
    ['a nickname of format characters only', { nickname: '‮​﻿' }],
    ['a 17-character nickname', { nickname: 'x'.repeat(17) }],
    ['a numeric nickname', { nickname: 123 }],
    ['a null nickname', { nickname: null }],
    ['an object nickname', { nickname: { toString: 'x' } }],
    ['a missing nickname', { nickname: undefined }],
    ['an empty clientId', { clientId: '' }],
    ['a 65-character clientId', { clientId: 'a'.repeat(65) }],
    ['a clientId with a space', { clientId: 'abc def' }],
    ['a clientId with an underscore', { clientId: 'abc_def' }],
    ['a clientId with a non-ASCII letter', { clientId: 'abcü' }],
    ['a numeric clientId', { clientId: 42 }],
    ['an empty build', { build: '' }],
    ['a 33-character build', { build: 'b'.repeat(33) }],
    ['a build with a control character', { build: 'b\u0001' }],
    ['a numeric build', { build: 7 }],
    ['a string version', { v: String(PROTOCOL_VERSION) }],
    ['a missing version', { v: undefined }],
  ])('closes on a hello with %s', (_what, over) => {
    const h = new Harness();
    const s = h.connect();
    h.hello(s, over);
    expectClosed(s, 'BAD_MESSAGE');
    expect(h.room.snapshot()?.players).toHaveLength(0);
  });

  it('closes on a hello with an infinite version', () => {
    const h = new Harness();
    const s = h.connect();
    h.send(s, '{"t":"hello","v":1e999,"nickname":"a","clientId":"c","build":"b1"}');
    expectClosed(s, 'BAD_MESSAGE');
  });

  it('answers another protocol version with VERSION_MISMATCH', () => {
    const h = new Harness();
    const s = h.connect();
    h.hello(s, { v: PROTOCOL_VERSION + 1, nickname: 12 }); // a newer client may have other fields
    expectClosed(s, 'VERSION_MISMATCH');
  });

  it('accepts boundary lengths', () => {
    const h = new Harness();
    const s = h.join('a', { nickname: 'n'.repeat(16), clientId: 'A-z0'.repeat(16), build: '~'.repeat(32) });
    expect(s.closed).toBeNull();
    expect(s.last('welcome')?.room.players[0].nickname).toBe('n'.repeat(16));
  });

  it('strips control and format characters first, then trims and collapses spaces', () => {
    expect(sanitizeNickname('\u0000 Bob ‮')).toBe('Bob');
    expect(sanitizeNickname('  Ann\u0000a   Lee\n ')).toBe('Anna Lee');
    expect(sanitizeNickname('a b')).toBe('ab');
    expect(sanitizeNickname('x\ud800y')).toBe('xy'); // lone surrogate
    expect(sanitizeNickname('\u0000')).toBeNull();
    expect(sanitizeNickname(5)).toBeNull();
    const h = new Harness();
    const s = h.join('a', { nickname: '\u0000 Bob ‮' });
    expect(s.last('welcome')?.room.players[0].nickname).toBe('Bob');
  });

  it('counts the nickname length in code points', () => {
    expect(sanitizeNickname('😀'.repeat(16))).toBe('😀'.repeat(16));
    expect(sanitizeNickname('😀'.repeat(17))).toBeNull();
    expect(sanitizeNickname('é'.repeat(16))).toBe('é'.repeat(16));
  });

  it('rejects a second hello without changing identity', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    a.clear();
    h.hello(a, { nickname: 'evil', clientId: 'cid-b' });
    expect(a.last('error')?.code).toBe('BAD_MESSAGE');
    expect(a.all('welcome')).toHaveLength(0);
    expect(a.closed).toBeNull();
    expect(b.closed).toBeNull();
    expect(h.room.snapshot()?.players.map((p) => p.nickname)).toEqual(['a', 'b']);
  });
});

describe('abuse: car-state frames', () => {
  it('overwrites a spoofed playerId with the sender slot and never echoes to the sender', () => {
    const h = new Harness();
    const [a, b, c] = h.startRun(3);
    h.room.message(b, frame(0));
    expect(a.binaries).toHaveLength(1);
    expect(a.binaries[0][5]).toBe(1);
    expect(c.binaries[0][5]).toBe(1);
    expect(b.binaries).toHaveLength(0);
    // The rest of the frame is relayed untouched.
    const expected = new Uint8Array(frame(1));
    expect(Array.from(a.binaries[0])).toEqual(Array.from(expected));
    h.room.message(a, frame(255));
    expect(b.binaries[0][5]).toBe(0);
  });

  it.each([
    ['too short', frame(0, CAR_STATE_BYTES - 1)],
    ['too long', frame(0, CAR_STATE_BYTES + 1)],
    ['empty', frame(0, 0)],
    ['huge', frame(0, 65536)],
    ['of another type', frame(0, CAR_STATE_BYTES, 2)],
    ['of type 0', frame(0, CAR_STATE_BYTES, 0)],
  ])('drops a frame that is %s', (_what, buf) => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.room.message(a, buf);
    expect(b.binaries).toHaveLength(0);
    expect(a.closed).toBeNull();
  });

  it('drops frames from players in the lobby, waiting or out', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    h.room.message(a, frame());
    expect(b.binaries).toHaveLength(0); // lobby
    h.send(a, { t: 'ready', ready: true });
    h.send(b, { t: 'ready', ready: true });
    const w = h.join('w'); // joins mid-run: waiting
    h.room.message(w, frame());
    expect(a.binaries).toHaveLength(0);
    h.send(b, { t: 'pause', paused: true });
    h.room.message(b, frame()); // paused drivers still relay
    expect(a.binaries).toHaveLength(1);
    h.advance(DRIVER_GRACE_MS);
    h.room.message(b, frame()); // now out
    expect(h.player(1)?.status).toBe('out');
    expect(a.binaries).toHaveLength(1);
    // A waiting player still receives everyone else's frames.
    expect(w.binaries).toHaveLength(1);
  });
});

describe('abuse: rate limits', () => {
  it('drops car-state frames beyond MAX_CAR_STATES_PER_SECOND', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    for (let i = 0; i < 100; i++) h.room.message(a, frame());
    expect(b.binaries).toHaveLength(MAX_CAR_STATES_PER_SECOND);
    expect(a.closed).toBeNull();
  });

  it(`relays a steady ${CAR_STATE_HZ} Hz for a minute`, () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    const n = CAR_STATE_HZ * 60;
    for (let i = 0; i < n; i++) {
      h.room.message(a, frame());
      h.advance(1000 / CAR_STATE_HZ);
    }
    expect(b.binaries).toHaveLength(n);
  });

  it('survives the burst released after a network stall', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    for (let i = 0; i < 15 * CAR_STATE_HZ; i++) h.room.message(a, frame()); // 15 s of frames at once
    for (let i = 0; i < 10 * CAR_STATE_HZ; i++) {
      h.advance(1000 / CAR_STATE_HZ);
      h.room.message(a, frame());
    }
    expect(a.closed).toBeNull();
    expect(b.binaries.length).toBeGreaterThanOrEqual(MAX_CAR_STATES_PER_SECOND + 10 * CAR_STATE_HZ - 1);
  });

  it('closes a socket that floods car states for several seconds with RATE_LIMITED', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    for (let i = 0; i < 1000 && !a.closed; i++) {
      h.room.message(a, frame());
      h.advance(5); // 200 frames per second
    }
    expectClosed(a, 'RATE_LIMITED');
    expect(h.t - START).toBeLessThan(5000);
    expect(h.player(0)?.connected).toBe(false);
    expect(b.closed).toBeNull();
  });

  it('closes at once on a gross single-second flood', () => {
    const h = new Harness();
    const [a] = h.startRun(2);
    for (let i = 0; i < 5000 && !a.closed; i++) h.room.message(a, frame());
    expectClosed(a, 'RATE_LIMITED');
  });

  it('counts malformed frames against the car-state limit', () => {
    const h = new Harness();
    const [a] = h.startRun(2);
    for (let i = 0; i < 5000 && !a.closed; i++) h.room.message(a, frame(0, 3));
    expectClosed(a, 'RATE_LIMITED');
  });

  it('drops control messages beyond the limit', () => {
    const h = new Harness();
    const a = h.join('a');
    a.clear();
    for (let i = 0; i < 50; i++) h.send(a, { t: 'ping', t1: i });
    const pongs = a.all('pong').length;
    expect(pongs).toBeGreaterThanOrEqual(MAX_CONTROLS_PER_SECOND);
    expect(pongs).toBeLessThan(50);
    expect(a.closed).toBeNull();
  });

  it('lets the real (re)connect sequence through: hello, a ping burst, ready and pause', () => {
    const h = new Harness();
    const other = h.join('other');
    const a = h.connect('a');
    h.hello(a);
    for (let i = 0; i < PING_BURST; i++) {
      h.send(a, { t: 'ping', t1: i });
      if (i < PING_BURST - 1) h.advance(PING_BURST_SPACING_MS);
    }
    h.send(a, { t: 'pause', paused: true });
    h.send(a, { t: 'pause', paused: false });
    h.send(a, { t: 'ready', ready: true });
    h.send(a, { t: 'ready', ready: false });
    h.send(a, { t: 'ready', ready: true });
    expect(a.all('pong')).toHaveLength(PING_BURST);
    expect(a.all('error')).toHaveLength(0);
    expect(h.player(1)?.ready).toBe(true);
    expect(other.closed).toBeNull();
  });

  it('sustains the regular ping schedule plus play for a long time', () => {
    const h = new Harness();
    const [a] = h.startRun(2);
    for (let s = 0; s < 120; s++) {
      if (s % 10 === 0) h.send(a, { t: 'ping', t1: s });
      if (s % 7 === 0) h.send(a, { t: 'restart', press: s % 14 === 0 });
      h.advance(1000);
    }
    expect(a.all('pong')).toHaveLength(12);
    expect(a.all('error')).toHaveLength(0);
  });

  it('closes a socket that floods control messages', () => {
    const h = new Harness();
    const a = h.join('a');
    for (let i = 0; i < 2000 && !a.closed; i++) {
      h.send(a, { t: 'ping', t1: i });
      h.advance(10); // 100 per second
    }
    expectClosed(a, 'RATE_LIMITED');
  });

  it('limits each socket separately', () => {
    const h = new Harness();
    const [a, b, c] = h.startRun(3);
    for (let i = 0; i < 100; i++) h.room.message(a, frame());
    h.room.message(b, frame());
    expect(c.binaries.filter((f) => f[5] === 1)).toHaveLength(1);
  });
});

describe('abuse: identity and errors', () => {
  it('never sends any clientId to any client', () => {
    const h = new Harness();
    const socks = [0, 1, 2].map((i) => h.join(`n${i}`, { clientId: `SECRET-${i}-7f3a` }));
    for (const s of socks) h.send(s, { t: 'ready', ready: true });
    h.send(socks[1], { t: 'restart', press: true });
    h.room.closed(socks[2]);
    const again = h.join('again', { clientId: 'SECRET-2-7f3a' });
    h.join('late', { clientId: 'SECRET-late' });
    h.send(again, { t: 'pause', paused: true });
    for (const s of [...socks, again]) {
      for (const d of s.sent) if (typeof d === 'string') expect(d).not.toContain('SECRET');
    }
  });

  it('uses short generic error messages', () => {
    const h = new Harness();
    const victims: Sock[] = [];
    let s = h.connect(); h.send(s, '{'); victims.push(s);
    s = h.connect(); h.hello(s, { v: 99 }); victims.push(s);
    s = h.join('a'); h.send(s, '[]'); victims.push(s);
    for (let i = 1; i < MAX_PLAYERS; i++) h.join();
    s = h.join('ninth'); victims.push(s);
    s = h.connect(); h.hello(s, { build: 'other' }); victims.push(s);
    const errors = victims.flatMap((v) => v.all('error'));
    expect(errors.length).toBeGreaterThanOrEqual(5);
    for (const e of errors) {
      expect(e.message.length).toBeLessThan(80);
      expect(e.message).not.toMatch(/\bat\b|Error|\.ts|\n|undefined|\{/);
    }
  });

  it('closes sockets that never send a hello within HELLO_TIMEOUT_MS', () => {
    const h = new Harness();
    const a = h.join('a');
    const s = h.connect();
    expect(h.room.nextDeadline()).toBe(START + HELLO_TIMEOUT_MS);
    h.advance(HELLO_TIMEOUT_MS - 1);
    h.send(a, { t: 'ping', t1: 1 });
    expect(s.closed).toBeNull();
    h.advance(1);
    h.room.alarm();
    expectClosed(s, 'BAD_MESSAGE');
    expect(h.room.nextDeadline()).toBeNull();
  });

  it(`accepts at most ${MAX_SOCKETS} sockets`, () => {
    const h = new Harness();
    const socks: Sock[] = [];
    for (let i = 0; i < MAX_SOCKETS; i++) {
      expect(h.room.canAccept()).toBe(true);
      socks.push(h.connect());
    }
    expect(h.room.canAccept()).toBe(false);
    const extra = h.connect();
    expectClosed(extra, 'ROOM_FULL');
    expect(socks.every((s) => s.closed === null)).toBe(true);
  });

  it('answers NOT_FOUND in a room that was never created', () => {
    const h = new Harness(false);
    expect(h.room.exists).toBe(false);
    const s = h.join('a');
    expectClosed(s, 'NOT_FOUND');
    expect(h.writes).toBe(0);
    expect(h.room.nextDeadline()).toBeNull();
  });

  it('refuses to create a room twice or with a malformed code', () => {
    const h = new Harness();
    expect(h.room.create(CODE)).toBe(false);
    const fresh = new Harness(false);
    expect(fresh.room.create('abc234')).toBe(false);
    expect(fresh.room.create('ABC23')).toBe(false);
    expect(fresh.room.create('ABC2340')).toBe(false);
    expect(fresh.room.create('ABCO34')).toBe(false);
    expect(fresh.room.exists).toBe(false);
  });
});

// ------------------------------------------------------------------ room rules

describe('join, slots and leader', () => {
  it('welcomes the first player with slot 0, the snapshot and the server clock', () => {
    const h = new Harness();
    const a = h.join('Ann');
    expect(a.messages).toEqual([{
      t: 'welcome',
      you: 0,
      now: START,
      room: {
        code: CODE,
        phase: 'lobby',
        run: null,
        build: 'b1',
        players: [{ id: 0, nickname: 'Ann', connected: true, ready: false, restart: false, status: 'lobby', leader: true, away: false }],
      },
    }]);
    expect(a.attachment).toMatchObject({ slot: 0, clientId: 'cid-Ann' });
  });

  it('sends the newcomer a welcome and everyone else a room snapshot', () => {
    const h = new Harness();
    const a = h.join('a');
    a.clear();
    const b = h.join('b');
    expect(b.all('welcome')).toHaveLength(1);
    expect(b.all('room')).toHaveLength(0);
    expect(b.last('welcome')?.you).toBe(1);
    const snap = a.last('room')?.room;
    expect(snap?.players.map((p) => [p.id, p.nickname, p.leader])).toEqual([[0, 'a', true], [1, 'b', false]]);
    expect(b.last('welcome')?.room).toEqual(snap);
  });

  it('assigns the lowest free slot', () => {
    const h = new Harness();
    const [, b] = [h.join('a'), h.join('b'), h.join('c')];
    h.room.closed(b);
    h.advance(SEAT_HOLD_MS);
    const d = h.join('d');
    expect(d.last('welcome')?.you).toBe(1);
    expect(h.room.snapshot()?.players.map((p) => p.nickname)).toEqual(['a', 'd', 'c']);
  });

  it('rejects a ninth player with ROOM_FULL', () => {
    const h = new Harness();
    for (let i = 0; i < MAX_PLAYERS; i++) expect(h.join().closed).toBeNull();
    const ninth = h.join('ninth');
    expectClosed(ninth, 'ROOM_FULL');
    expect(h.room.snapshot()?.players).toHaveLength(MAX_PLAYERS);
  });

  it('counts a held seat toward the cap until its hold expires', () => {
    const h = new Harness();
    const socks: Sock[] = [];
    for (let i = 0; i < MAX_PLAYERS; i++) socks.push(h.join());
    h.room.closed(socks[3]);
    expectClosed(h.join('x'), 'ROOM_FULL');
    h.advance(SEAT_HOLD_MS);
    const y = h.join('y');
    expect(y.closed).toBeNull();
    expect(y.last('welcome')?.you).toBe(3);
  });

  it('rejects a joiner on a different build', () => {
    const h = new Harness();
    h.join('a', { build: 'b1' });
    const b = h.join('b', { build: 'b2' });
    expectClosed(b, 'VERSION_MISMATCH');
  });

  it('takes the build from the first player and forgets it when the room empties', () => {
    const h = new Harness();
    const a = h.join('a', { build: 'old' });
    expect(a.last('welcome')?.room.build).toBe('old');
    h.room.closed(a);
    h.advance(SEAT_HOLD_MS);
    h.room.alarm();
    expect(h.room.snapshot()?.players).toHaveLength(0);
    const b = h.join('b', { build: 'new' });
    expect(b.closed).toBeNull();
    expect(b.last('welcome')?.room.build).toBe('new');
  });

  it('makes the earliest joiner still connected the leader', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    h.join('c');
    const leader = () => h.room.snapshot()?.players.filter((p) => p.leader).map((p) => p.nickname);
    expect(leader()).toEqual(['a']);
    h.room.closed(a);
    expect(leader()).toEqual(['b']);
    expect(b.last('room')?.room.players.find((p) => p.leader)?.nickname).toBe('b');
    h.join('a2', { clientId: 'cid-a' });
    expect(leader()).toEqual(['a2']); // back on the same seat, with the same seniority
    h.room.closed(b);
    h.advance(SEAT_HOLD_MS);
    h.join('d'); // takes slot 1, but is the newest
    expect(leader()).toEqual(['a2']);
  });
});

describe('ready and start', () => {
  it('starts a run when every connected player is ready', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    h.send(a, { t: 'ready', ready: true });
    expect(h.room.snapshot()?.phase).toBe('lobby');
    expect(b.last('room')?.room.players[0].ready).toBe(true);
    h.advance(1234);
    a.clear();
    b.clear();
    h.send(b, { t: 'ready', ready: true });
    const snap = h.room.snapshot();
    expect(snap?.phase).toBe('running');
    expect(snap?.run?.runId).toBe(1);
    expect(snap?.run?.t0).toBe(h.t + START_DELAY_MS);
    const seed = snap?.run?.seed ?? -1;
    expect(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32).toBe(true);
    expect(snap?.players.map((p) => [p.status, p.ready])).toEqual([['driving', false], ['driving', false]]);
    expect(a.last('room')?.room).toEqual(snap);
    expect(b.last('room')?.room).toEqual(snap);
  });

  it('does not start while someone is not ready, and readiness can be taken back', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    h.join('c');
    h.send(a, { t: 'ready', ready: true });
    h.send(b, { t: 'ready', ready: true });
    h.send(b, { t: 'ready', ready: false });
    expect(h.room.snapshot()?.phase).toBe('lobby');
    expect(h.player(1)?.ready).toBe(false);
  });

  it('starts when the only unready player leaves', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    h.send(a, { t: 'ready', ready: true });
    h.room.closed(b);
    expect(h.room.snapshot()?.phase).toBe('running');
    expect(h.player(1)?.status).toBe('waiting');
    // b comes back during the run: still waiting, same seat.
    const b2 = h.join('b', { clientId: 'cid-b' });
    expect(b2.last('welcome')?.you).toBe(1);
    expect(h.player(1)?.status).toBe('waiting');
  });

  it('a solo player can start a run', () => {
    const h = new Harness();
    const a = h.join('a');
    h.send(a, { t: 'ready', ready: true });
    expect(h.room.snapshot()?.phase).toBe('running');
  });

  it('ignores ready during a run and restart in the lobby', () => {
    const h = new Harness();
    const a = h.join('a');
    h.join('b');
    a.clear();
    h.send(a, { t: 'restart', press: true });
    expect(h.player(0)?.restart).toBe(false);
    expect(a.sent).toHaveLength(0);
    const h2 = new Harness();
    const [x] = h2.startRun(2);
    h2.send(x, { t: 'ready', ready: true });
    expect(h2.player(0)?.ready).toBe(false);
    expect(x.sent).toHaveLength(0);
  });

  it('broadcasts only when something visible changed', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    h.send(a, { t: 'ready', ready: true });
    a.clear();
    b.clear();
    const writes = h.writes;
    h.send(a, { t: 'ready', ready: true });
    h.send(a, { t: 'ready', ready: true });
    h.send(a, { t: 'pause', paused: false });
    expect(a.sent).toHaveLength(0);
    expect(b.sent).toHaveLength(0);
    expect(h.writes).toBe(writes);
    // Hiding in the lobby is stored (it matters at the start) but shows nothing.
    h.send(a, { t: 'pause', paused: true });
    expect(h.writes).toBe(writes + 1);
    expect(a.sent).toHaveLength(0);
    expect(b.sent).toHaveLength(0);
  });
});

describe('joining mid-run', () => {
  it('gives a mid-run joiner status waiting and the current run in the welcome', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    const run = h.room.snapshot()?.run;
    h.drive(10_000, [a, b]);
    const w = h.join('w');
    const welcome = w.last('welcome');
    expect(welcome?.room.phase).toBe('running');
    expect(welcome?.room.run).toEqual(run);
    expect(welcome?.now).toBe(h.t);
    expect(welcome?.room.players.find((p) => p.id === welcome.you)?.status).toBe('waiting');
    expect(a.last('room')?.room.players.map((p) => p.status)).toEqual(['driving', 'driving', 'waiting']);
  });

  it('a waiting player must press restart too, and drives in the next run', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    const w = h.join('w');
    h.send(a, { t: 'restart', press: true });
    h.send(b, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(1); // w has not pressed
    h.send(w, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    expect(h.player(2)?.status).toBe('driving');
  });
});

describe('restart', () => {
  it('restarts only once every connected player has pressed', () => {
    const h = new Harness();
    const [a, b, c] = h.startRun(3);
    const first = h.room.snapshot()?.run;
    h.send(a, { t: 'restart', press: true });
    h.send(b, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run).toEqual(first);
    expect(c.last('room')?.room.players.map((p) => p.restart)).toEqual([true, true, false]);
    h.advance(5000);
    h.send(c, { t: 'restart', press: true });
    const second = h.room.snapshot()?.run;
    expect(second?.runId).toBe(2);
    expect(second?.seed).not.toBe(first?.seed);
    expect(second?.t0).toBe(h.t + START_DELAY_MS);
    expect(h.room.snapshot()?.players.map((p) => [p.status, p.restart])).toEqual(
      [['driving', false], ['driving', false], ['driving', false]]);
    for (const s of [a, b, c]) expect(s.last('room')?.room.run).toEqual(second);
  });

  it('lets a press be taken back', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.send(a, { t: 'restart', press: true });
    h.send(a, { t: 'restart', press: false });
    h.send(b, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(1);
    expect(h.player(0)?.restart).toBe(false);
  });

  it('does not count disconnected players', () => {
    const h = new Harness();
    const [a, b, c] = h.startRun(3);
    h.send(a, { t: 'restart', press: true });
    h.send(b, { t: 'restart', press: true });
    h.room.closed(c);
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    expect(h.player(2)?.status).toBe('waiting');
  });

  it('out players count and drive again in the new run', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.send(b, { t: 'pause', paused: true });
    h.advance(DRIVER_GRACE_MS);
    h.send(b, { t: 'pause', paused: false });
    expect(h.player(1)?.status).toBe('out');
    h.send(a, { t: 'restart', press: true });
    h.send(b, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    expect(h.player(1)?.status).toBe('driving');
  });

  it('never reuses the previous seed', () => {
    const h = new Harness(false);
    const room = new Room<Sock>({ now: () => h.t, randomU32: () => 42, transport: h.transport, storage: h.storage });
    expect(room.create(CODE)).toBe(true);
    h.room = room;
    const a = h.join('a');
    h.send(a, { t: 'ready', ready: true });
    const s1 = room.snapshot()?.run?.seed;
    h.send(a, { t: 'restart', press: true });
    const s2 = room.snapshot()?.run?.seed;
    expect(s1).toBe(42);
    expect(s2).not.toBe(s1);
  });
});

describe('pause, grace and out', () => {
  it('pauses and resumes a driver', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.send(a, { t: 'pause', paused: true });
    expect(b.last('room')?.room.players[0].status).toBe('paused');
    expect(h.room.nextDeadline()).toBe(h.t + DRIVER_GRACE_MS);
    h.drive(DRIVER_GRACE_MS - 50, [b]);
    h.advance(49);
    h.send(a, { t: 'pause', paused: false });
    expect(h.player(0)?.status).toBe('driving');
    expect(h.room.nextDeadline()).toBeNull();
  });

  it('puts a paused driver out after DRIVER_GRACE_MS, checked lazily on any event', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.send(a, { t: 'pause', paused: true });
    h.advance(DRIVER_GRACE_MS - 1);
    h.room.message(b, frame());
    expect(h.player(0)?.status).toBe('paused');
    h.advance(1);
    b.clear();
    h.room.message(b, frame()); // someone else's car-state frame is enough
    expect(b.last('room')?.room.players[0].status).toBe('out');
    h.send(a, { t: 'pause', paused: false });
    expect(h.player(0)?.status).toBe('out');
  });

  it('pauses a driver whose connection drops; a reconnect within the grace resumes on the same seat', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.room.closed(a);
    expect(b.last('room')?.room.players[0]).toMatchObject({ connected: false, status: 'paused' });
    h.advance(DRIVER_GRACE_MS - 1);
    const a2 = h.join('a', { clientId: 'cid-p0' });
    expect(a2.last('welcome')?.you).toBe(0);
    expect(h.player(0)).toMatchObject({ connected: true, status: 'driving' });
    h.room.message(a2, frame(9));
    expect(b.binaries.at(-1)?.[5]).toBe(0);
  });

  it('a driver back after the grace is out but keeps the seat', () => {
    const h = new Harness();
    const [a] = h.startRun(2);
    h.room.closed(a);
    h.advance(DRIVER_GRACE_MS);
    const a2 = h.join('a', { clientId: 'cid-p0' });
    expect(a2.last('welcome')?.you).toBe(0);
    expect(h.player(0)?.status).toBe('out');
  });

  it('hiding and then disconnecting keeps the earlier grace start', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.send(a, { t: 'pause', paused: true });
    h.advance(10_000);
    h.room.closed(a);
    h.advance(DRIVER_GRACE_MS - 10_000);
    h.room.message(b, frame());
    expect(h.player(0)?.status).toBe('out');
  });

  it('a player hidden when the run starts begins paused', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    h.send(a, { t: 'ready', ready: true });
    h.send(a, { t: 'pause', paused: true }); // tabbed away in the lobby
    h.send(b, { t: 'ready', ready: true });
    expect(h.player(0)?.status).toBe('paused');
    expect(h.player(1)?.status).toBe('driving');
    h.send(a, { t: 'pause', paused: false });
    expect(h.player(0)?.status).toBe('driving');
  });

  it('a new hello clears the hidden flag', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.send(a, { t: 'pause', paused: true });
    h.room.closed(a);
    const a2 = h.join('a', { clientId: 'cid-p0' });
    expect(h.player(0)?.status).toBe('driving');
    // Not remembered as hidden: the next run starts it driving, not paused.
    h.send(a2, { t: 'restart', press: true });
    h.send(b, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    expect(h.player(0)?.status).toBe('driving');
  });

  it('returns the room to the lobby when nobody is left driving', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    const w = h.join('w');
    h.send(a, { t: 'pause', paused: true });
    h.room.closed(b);
    h.advance(DRIVER_GRACE_MS);
    w.clear();
    h.room.alarm();
    const snap = w.last('room')?.room;
    expect(snap?.phase).toBe('lobby');
    expect(snap?.run).toBeNull();
    expect(snap?.players.map((p) => [p.status, p.ready, p.restart])).toEqual(
      [['lobby', false, false], ['lobby', false, false], ['lobby', false, false]]);
  });

  it('pause in the lobby changes no status', () => {
    const h = new Harness();
    const a = h.join('a');
    h.join('b');
    h.send(a, { t: 'pause', paused: true });
    expect(h.player(0)?.status).toBe('lobby');
    expect(h.room.nextDeadline()).toBeNull();
  });
});

describe('silent drivers', () => {
  it('pauses a connected driver whose frames stop, and puts it out a grace after its last frame', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.drive(4000, [a, b]);
    const lastA = h.t;
    h.drive(DRIVER_SILENCE_MS - 100, [b]);
    expect(h.player(0)?.status).toBe('driving');
    h.drive(200, [b]);
    expect(h.player(0)?.status).toBe('paused');
    expect(b.last('room')?.room.players[0].status).toBe('paused');
    h.drive(lastA + DRIVER_GRACE_MS - h.t - 100, [b]);
    expect(h.player(0)?.status).toBe('paused');
    h.drive(200, [b]);
    expect(h.player(0)?.status).toBe('out');
    expect(h.player(1)?.status).toBe('driving');
    expect(a.closed).toBeNull();
  });

  it('resumes a silence-paused driver on its next frame', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.drive(4000, [a, b]);
    h.drive(DRIVER_SILENCE_MS + 1000, [b]);
    expect(h.player(0)?.status).toBe('paused');
    const relayed = b.binaries.length;
    h.room.message(a, frame(3));
    expect(h.player(0)?.status).toBe('driving');
    expect(b.last('room')?.room.players[0].status).toBe('driving');
    expect(b.binaries).toHaveLength(relayed + 1);
    expect(b.binaries.at(-1)?.[5]).toBe(0);
  });

  it('never pauses a driver for 200 ms stalls, and frames write nothing', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    const writes = h.writes;
    for (let s = 0; s < 30; s++) {
      h.drive(800, [a, b]);
      h.advance(200);
    }
    expect(h.room.snapshot()?.players.map((p) => p.status)).toEqual(['driving', 'driving']);
    expect(a.all('room')).toHaveLength(0);
    expect(h.writes).toBe(writes);
  });

  it('gives drivers the countdown plus DRIVER_SILENCE_MS before the first frame is due', () => {
    const h = new Harness();
    const [a] = h.startRun(2);
    const t0 = h.room.snapshot()?.run?.t0 ?? 0;
    h.advance(t0 + DRIVER_SILENCE_MS - 1 - h.t);
    h.send(a, { t: 'ping', t1: 1 });
    expect(h.player(0)?.status).toBe('driving');
    h.advance(1);
    h.send(a, { t: 'ping', t1: 2 });
    expect(h.player(0)?.status).toBe('paused');
  });

  it('counts only car-state frames, not pings; the grace deadline then drives the alarm', () => {
    const h = new Harness();
    const [a] = h.startRun(1);
    const t0 = h.room.snapshot()?.run?.t0 ?? 0;
    for (let i = 0; i < 9; i++) {
      h.advance(1000);
      h.send(a, { t: 'ping', t1: i });
    }
    expect(h.t).toBeGreaterThanOrEqual(t0 + DRIVER_SILENCE_MS);
    expect(h.player(0)?.status).toBe('paused');
    expect(h.room.nextDeadline()).toBe(t0 + DRIVER_GRACE_MS);
    h.advance(t0 + DRIVER_GRACE_MS - h.t);
    h.room.alarm();
    // Nobody is left driving: the run is over.
    expect(h.room.snapshot()?.phase).toBe('lobby');
  });

  it('leaves waiting, out and hidden players alone', () => {
    const h = new Harness();
    const [a, b, c] = h.startRun(3);
    const w = h.join('w');
    h.send(c, { t: 'pause', paused: true });
    h.drive(DRIVER_GRACE_MS + 10_000, [a]);
    expect(h.room.snapshot()?.players.map((p) => p.status)).toEqual(['driving', 'out', 'out', 'waiting']);
    expect([b, c, w].every((s) => s.closed === null)).toBe(true);
  });

  it('a hidden driver that comes back gets a fresh silence window', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.drive(4000, [a, b]);
    h.send(a, { t: 'pause', paused: true });
    h.drive(DRIVER_GRACE_MS - 1000, [b]);
    h.send(a, { t: 'pause', paused: false });
    expect(h.player(0)?.status).toBe('driving');
    h.drive(DRIVER_SILENCE_MS - 100, [b]);
    expect(h.player(0)?.status).toBe('driving');
  });

  it('keeps the silence clock across hibernation', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.drive(4000, [a, b]);
    const lastA = h.t;
    h.drive(2000, [b]);
    h.hibernate([a, b]);
    h.advance(lastA + DRIVER_SILENCE_MS + 100 - h.t);
    h.send(b, { t: 'ping', t1: 1 });
    expect(h.player(0)?.status).toBe('paused');
    expect(h.player(1)?.status).toBe('driving');
  });
});

describe('seat hold and reconnect', () => {
  it('holds a disconnected seat for SEAT_HOLD_MS, then frees it and tells everyone', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    h.send(b, { t: 'ready', ready: true });
    h.room.closed(b);
    expect(a.last('room')?.room.players[1]).toMatchObject({ connected: false, ready: false });
    expect(h.room.nextDeadline()).toBe(h.t + SEAT_HOLD_MS);
    h.advance(SEAT_HOLD_MS - 1);
    h.room.alarm();
    expect(h.room.snapshot()?.players).toHaveLength(2);
    h.advance(1);
    a.clear();
    h.room.alarm();
    expect(a.last('room')?.room.players.map((p) => p.nickname)).toEqual(['a']);
    expect(h.room.nextDeadline()).toBeNull();
  });

  it('gives a reconnecting client its seat back and takes its new nickname', () => {
    const h = new Harness();
    h.join('a');
    const b = h.join('b');
    h.room.closed(b);
    h.advance(SEAT_HOLD_MS - 1);
    const b2 = h.join('bee', { clientId: 'cid-b' });
    expect(b2.last('welcome')?.you).toBe(1);
    expect(h.player(1)).toMatchObject({ nickname: 'bee', connected: true });
    expect(h.room.snapshot()?.players).toHaveLength(2);
  });

  it('a reconnect replaces a still-open socket of the same client', () => {
    const h = new Harness();
    const a = h.join('a');
    const [, b] = [a, h.join('b')];
    const b2 = h.join('b', { clientId: 'cid-b' });
    expect(b.closed?.code).toBe(CLOSE_CODES.BAD_MESSAGE);
    expect(b2.last('welcome')?.you).toBe(1);
    expect(b2.attachment).toMatchObject({ slot: 1 });
    // The old socket's late close event must not disconnect the seat.
    h.room.closed(b);
    expect(h.player(1)?.connected).toBe(true);
    expect(h.room.snapshot()?.players).toHaveLength(2);
  });

  it('after the hold a returning client is a new player', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.room.closed(a);
    h.drive(SEAT_HOLD_MS, [b]);
    const a2 = h.join('a', { clientId: 'cid-p0' });
    expect(a2.last('welcome')?.you).toBe(0);
    expect(h.player(0)?.status).toBe('waiting');
  });
});

describe('ping', () => {
  it('answers a ping with the server clock', () => {
    const h = new Harness();
    const a = h.join('a');
    h.advance(777);
    h.send(a, { t: 'ping', t1: 123.456 });
    expect(a.last('pong')).toEqual({ t: 'pong', t1: 123.456, t2: START + 777 });
  });
});

describe('deadlines and alarm', () => {
  it('reports the earliest pending deadline', () => {
    const h = new Harness();
    expect(h.room.nextDeadline()).toBe(START + EMPTY_ROOM_TTL_MS); // created, nobody joined
    const [a, b, c] = h.startRun(3);
    expect(h.room.nextDeadline()).toBeNull();
    h.room.closed(c); // grace (15 s) and seat hold (60 s)
    expect(h.room.nextDeadline()).toBe(h.t + DRIVER_GRACE_MS);
    h.drive(DRIVER_GRACE_MS, [a, b]); // silence is checked lazily, never by deadline
    h.room.alarm();
    expect(h.player(2)?.status).toBe('out');
    expect(h.room.nextDeadline()).toBe(START + SEAT_HOLD_MS);
    h.advance(1000);
    h.connect();
    expect(h.room.nextDeadline()).toBe(h.t + HELLO_TIMEOUT_MS);
    expect([a, b].every((s) => s.closed === null)).toBe(true);
  });

  it('applies expiries with nobody talking when the alarm fires', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.room.closed(b);
    h.advance(DRIVER_GRACE_MS);
    a.clear();
    h.room.alarm();
    expect(a.last('room')?.room.players[1].status).toBe('out');
  });

  it('expires an empty room after EMPTY_ROOM_TTL_MS and clears its storage', () => {
    const h = new Harness();
    const a = h.join('a');
    h.room.closed(a);
    h.advance(SEAT_HOLD_MS);
    h.room.alarm();
    expect(h.room.exists).toBe(true);
    expect(h.room.nextDeadline()).toBe(h.t + EMPTY_ROOM_TTL_MS);
    h.advance(EMPTY_ROOM_TTL_MS);
    h.room.alarm();
    expect(h.room.exists).toBe(false);
    expect(h.stored).toBeUndefined();
    expect(h.clears).toBe(1);
    expect(h.room.nextDeadline()).toBeNull();
    expectClosed(h.join('late'), 'NOT_FOUND');
  });

  it('does not expire a room while a socket is open', () => {
    const h = new Harness();
    h.advance(EMPTY_ROOM_TTL_MS - 1);
    const s = h.connect();
    h.advance(1);
    h.room.alarm();
    expect(h.room.exists).toBe(true);
    h.hello(s);
    expect(s.last('welcome')?.you).toBe(0);
  });
});

describe('persistence and hibernation', () => {
  it('saves on every change and never for car-state frames', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    expect(h.stored?.phase).toBe('running');
    const writes = h.writes;
    for (let i = 0; i < 100; i++) {
      h.room.message(a, frame());
      h.room.message(b, frame());
      h.advance(50);
    }
    h.send(a, { t: 'ping', t1: 1 });
    expect(h.writes).toBe(writes);
    h.send(a, { t: 'restart', press: true });
    expect(h.writes).toBe(writes + 1);
    expect(h.stored?.players[0]?.restart).toBe(true);
  });

  it('a woken room keeps roster, run and socket identities', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    const w = h.connect('w'); // not yet said hello
    h.send(a, { t: 'ready', ready: true });
    const before = h.room.snapshot();
    h.hibernate([a, b, w]);
    expect(h.room.snapshot()).toEqual(before);
    h.send(b, { t: 'ready', ready: true });
    const snap = h.room.snapshot();
    expect(snap?.phase).toBe('running');
    a.clear();
    h.room.message(b, frame(0));
    expect(a.binaries[0][5]).toBe(1);
    h.hibernate([a, b, w]);
    h.send(a, { t: 'restart', press: true });
    expect(h.player(0)?.restart).toBe(true);
    expect(h.room.snapshot()?.run).toEqual(snap?.run);
    // The un-helloed socket keeps its hello deadline and can still join.
    h.hello(w);
    expect(w.last('welcome')?.you).toBe(2);
    expect(w.last('welcome')?.room.players[2].status).toBe('waiting');
  });

  it('keeps the hello deadline of an un-helloed socket across hibernation', () => {
    const h = new Harness();
    const a = h.join('a');
    const s = h.connect();
    h.hibernate([a, s]);
    expect(h.room.nextDeadline()).toBe(START + HELLO_TIMEOUT_MS);
  });

  it('a woken room marks players whose sockets vanished as disconnected', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.hibernate([a]); // b's socket is gone (e.g. the object restarted)
    h.room.message(a, frame());
    expect(h.player(1)).toMatchObject({ connected: false, status: 'paused' });
    expect(a.last('room')?.room.players[1].connected).toBe(false);
    expect(h.stored?.players[1]?.connected).toBe(false);
    expect(b.closed).toBeNull();
  });

  it('asks a live socket it does not know to reconnect, and relays nothing from it', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.hibernate([a]); // b's socket was lost on the way, but is still open
    h.room.message(b, frame());
    expect(b.closed?.code).toBe(RECONNECT_CLOSE_CODE);
    expect(a.binaries).toHaveLength(0);
    // Its reconnect gets the seat back.
    const b2 = h.join('b', { clientId: 'cid-p1' });
    expect(b2.last('welcome')?.you).toBe(1);
    expect(h.player(1)).toMatchObject({ connected: true, status: 'driving' });
  });

  it('closes restored sockets whose identity does not match the roster', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    // a's socket vanished; a forged one claims a's free slot with another clientId.
    const forged = new Sock('forged');
    forged.attachment = { slot: 0, clientId: 'cid-someone-else', openedAt: START };
    const twin = new Sock('twin');
    twin.attachment = b.attachment; // a second socket claiming b's slot
    const junk = new Sock('junk');
    junk.attachment = 'garbage';
    h.room = h.make([
      { sock: b, attachment: b.attachment },
      { sock: forged, attachment: forged.attachment },
      { sock: twin, attachment: twin.attachment },
      { sock: junk, attachment: junk.attachment },
    ]);
    h.send(b, { t: 'ping', t1: 1 });
    for (const s of [forged, twin, junk]) expect(s.closed?.code).toBe(RECONNECT_CLOSE_CODE);
    expect(b.closed).toBeNull();
    expect(h.player(0)?.connected).toBe(false);
    expect(h.player(1)?.connected).toBe(true);
    h.room.message(forged, JSON.stringify({ t: 'ready', ready: true }));
    expect(h.player(0)?.ready).toBe(false);
    expect(a.closed).toBeNull();
  });

  it('a closed socket stays closed for the room after waking', () => {
    const h = new Harness();
    const [a, b] = h.startRun(2);
    h.room.closed(b);
    h.hibernate([a]);
    h.send(a, { t: 'ping', t1: 1 });
    expect(h.player(1)).toMatchObject({ connected: false, status: 'paused' });
    h.advance(DRIVER_GRACE_MS);
    h.room.alarm();
    expect(h.player(1)?.status).toBe('out');
  });
});
