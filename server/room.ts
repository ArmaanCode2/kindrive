// Pure room logic of the KinDrive room server (Phase 2). No Cloudflare types: the Durable Object
// adapter (worker.ts) injects the clock, randomness, storage and the sockets. Every client frame is
// untrusted until validated here.
//
// Expiries (driver grace, seat hold, hello timeout, empty-room TTL) are checked lazily at the start of
// every event; nextDeadline() tells the adapter when to set an alarm for a room where nobody talks.
import {
  CAR_STATE_BYTES, CAR_STATE_TYPE, CLOSE_CODES, DRIVER_GRACE_MS, MAX_BUILD, MAX_CAR_STATES_PER_SECOND,
  MAX_CLIENT_ID, MAX_CONTROL_BYTES, MAX_CONTROLS_PER_SECOND, MAX_NICKNAME, MAX_PLAYERS, PROTOCOL_VERSION,
  ROOM_CODE_PATTERN, SEAT_HOLD_MS, START_DELAY_MS,
} from '../src/net/protocol';
import type {
  ClientMessage, ErrorCode, PlayerInfo, PlayerStatus, RoomPhase, RoomSnapshot, RunInfo,
} from '../src/net/protocol';

// ---------------------------------------------------------------- server-side policy (not in the protocol)

/** A socket that has not sent a valid hello by then is closed (BAD_MESSAGE). */
export const HELLO_TIMEOUT_MS = 10_000;
/** A room with no seats (held or live) and no sockets is deleted after this long. */
export const EMPTY_ROOM_TTL_MS = 15 * 60_000;
/** Open sockets per room, helloed or not (8 players plus reconnects in flight). */
export const MAX_SOCKETS = 2 * MAX_PLAYERS;
/** Token-bucket sizes. Controls allow 2x the rate so a reconnect (hello, 8 pings, ready, pause) fits. */
export const CONTROL_BURST = 2 * MAX_CONTROLS_PER_SECOND;
export const CAR_STATE_BURST = MAX_CAR_STATES_PER_SECOND;
/**
 * Gross abuse, which closes the socket with RATE_LIMITED: dropping more than `rate` messages in each of
 * this many consecutive one-second windows (sending over twice the limit, sustained), or dropping more
 * than ABUSE_FLOOD_FACTOR x rate within a single window. A one-off burst, such as the frames a TCP
 * stall releases at once, only gets dropped.
 */
export const ABUSE_STRIKES = 3;
export const ABUSE_FLOOD_FACTOR = 20;
/**
 * A driver whose car-state frames stop for this long while its socket stays open (half-open
 * connection, dead game loop) is treated as dropped: paused, with the grace counted from its last
 * frame. Pings do not count. Checked lazily: every live client pings at least every PING_INTERVAL_MS.
 */
export const DRIVER_SILENCE_MS = 5000;
/** Application close code meaning "please reconnect" (not an error: the client retries). */
export const RECONNECT_CLOSE_CODE = 4000;

const STATE_VERSION = 1;
/** How often a driver's last-heard time is copied into its socket attachment (survives a wake). */
const HEARD_ATTACH_EVERY_MS = 1000;

const ERROR_TEXT: Record<ErrorCode, string> = {
  ROOM_FULL: `This lobby is full (${MAX_PLAYERS}/${MAX_PLAYERS}).`,
  VERSION_MISMATCH: 'Your friend is on a different version; reload.',
  BAD_MESSAGE: 'Bad message.',
  NOT_FOUND: 'Room not found.',
  RATE_LIMITED: 'Too many messages.',
};
const REPLACED_TEXT = 'Replaced by a newer connection.';

// ---------------------------------------------------------------- persisted state

export interface PlayerRecord {
  /** Secret reconnect identity. Never sent to any client. */
  clientId: string;
  nickname: string;
  /** Join order; the connected player with the lowest is the leader. */
  joinSeq: number;
  connected: boolean;
  disconnectedAt: number | null;
  ready: boolean;
  restart: boolean;
  status: PlayerStatus;
  /** Last `pause` from the client (tab hidden). Cleared by a new hello. */
  hidden: boolean;
  /** Start of the driver grace while paused. */
  pausedSince: number | null;
}

export interface RoomState {
  v: 1;
  code: string;
  createdAt: number;
  /** Build of the first player in the (empty) room; joiners must match. Null while empty. */
  build: string | null;
  phase: RoomPhase;
  run: RunInfo | null;
  runCount: number;
  joinCount: number;
  /** Indexed by slot, always MAX_PLAYERS long. */
  players: (PlayerRecord | null)[];
  /** When the last seat was released (or the room was created); null while anyone holds a seat. */
  emptySince: number | null;
}

/** Per-socket identity, kept with the socket across hibernation. slot -1: no hello yet. */
export interface SocketAttachment {
  slot: number;
  clientId: string;
  openedAt: number;
  /** Time of the player's last car-state frame (refreshed about once a second; in memory otherwise). */
  heardAt?: number;
}

// ---------------------------------------------------------------- injected dependencies

export interface RoomTransport<S> {
  send(sock: S, data: string | ArrayBuffer): void;
  close(sock: S, code: number, reason: string): void;
  setAttachment(sock: S, attachment: SocketAttachment): void;
}

export interface RoomStorage {
  load(): RoomState | undefined;
  save(state: RoomState): void;
  clear(): void;
}

export interface RoomDeps<S> {
  /** Server clock, ms since epoch. */
  now(): number;
  /** Uniform unsigned 32-bit integer. */
  randomU32(): number;
  transport: RoomTransport<S>;
  storage: RoomStorage;
}

export interface RestoredSocket<S> {
  sock: S;
  attachment: unknown;
}

// ---------------------------------------------------------------- validation

/** UTF-8 byte length without allocating (a lone surrogate counts as U+FFFD, 3 bytes). */
export function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4;
        i++;
      } else n += 3;
    } else n += 3;
  }
  return n;
}

function tooBig(text: string): boolean {
  if (text.length > MAX_CONTROL_BYTES) return true; // UTF-8 never has fewer bytes than UTF-16 units
  return text.length * 3 > MAX_CONTROL_BYTES && utf8Length(text) > MAX_CONTROL_BYTES;
}

/** Control, format, surrogate, private-use and line/paragraph separator characters. */
const NICK_STRIP = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/gu;
const NICK_SPACES = /\s+/gu;
const CLIENT_ID = /^[A-Za-z0-9-]+$/;
const BUILD = /^[\x20-\x7e]+$/;

/**
 * Strips control and invisible formatting characters, then collapses whitespace and trims. Returns
 * null unless 1..MAX_NICKNAME code points remain (code points, so a client limiting by UTF-16 length
 * is never rejected).
 */
export function sanitizeNickname(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > MAX_CONTROL_BYTES) return null;
  const clean = raw.replace(NICK_STRIP, '').replace(NICK_SPACES, ' ').trim();
  let points = 0;
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i);
    if (c < 0xdc00 || c > 0xdfff) points++; // only paired low surrogates survive the strip
  }
  return points >= 1 && points <= MAX_NICKNAME ? clean : null;
}

function isClientId(x: unknown): x is string {
  return typeof x === 'string' && x.length <= MAX_CLIENT_ID && CLIENT_ID.test(x);
}

function isBuild(x: unknown): x is string {
  return typeof x === 'string' && x.length <= MAX_BUILD && BUILD.test(x);
}

export type ParseResult =
  | { ok: true; msg: ClientMessage }
  | { ok: false; code: 'BAD_MESSAGE' | 'VERSION_MISMATCH' };

const BAD: ParseResult = { ok: false, code: 'BAD_MESSAGE' };

/** Parses and validates one control frame. Returns fresh objects holding only validated fields. */
export function parseClientMessage(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return BAD;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return BAD;
  const o = raw as Record<string, unknown>;
  switch (o.t) {
    case 'hello': {
      // Version first: a newer client may send a hello of another shape.
      if (typeof o.v !== 'number' || !Number.isFinite(o.v)) return BAD;
      if (o.v !== PROTOCOL_VERSION) return { ok: false, code: 'VERSION_MISMATCH' };
      const nickname = sanitizeNickname(o.nickname);
      const clientId = o.clientId;
      const build = o.build;
      if (nickname === null || !isClientId(clientId) || !isBuild(build)) return BAD;
      return { ok: true, msg: { t: 'hello', v: PROTOCOL_VERSION, nickname, clientId, build } };
    }
    case 'ready':
      return typeof o.ready === 'boolean' ? { ok: true, msg: { t: 'ready', ready: o.ready } } : BAD;
    case 'restart':
      return typeof o.press === 'boolean' ? { ok: true, msg: { t: 'restart', press: o.press } } : BAD;
    case 'pause':
      return typeof o.paused === 'boolean' ? { ok: true, msg: { t: 'pause', paused: o.paused } } : BAD;
    case 'ping':
      return typeof o.t1 === 'number' && Number.isFinite(o.t1) ? { ok: true, msg: { t: 'ping', t1: o.t1 } } : BAD;
    default:
      return BAD;
  }
}

function readAttachment(a: unknown): SocketAttachment | null {
  if (typeof a !== 'object' || a === null) return null;
  const o = a as Record<string, unknown>;
  const slot = o.slot;
  if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < -1 || slot >= MAX_PLAYERS) return null;
  if (typeof o.clientId !== 'string' || typeof o.openedAt !== 'number' || !Number.isFinite(o.openedAt)) return null;
  if (slot >= 0 && !isClientId(o.clientId)) return null;
  const heardAt = typeof o.heardAt === 'number' && Number.isFinite(o.heardAt) ? o.heardAt : undefined;
  return { slot, clientId: o.clientId, openedAt: o.openedAt, heardAt };
}

// ---------------------------------------------------------------- rate limiting

const TAKE_OK = 0;
const TAKE_DROP = 1;
const TAKE_ABUSE = 2;

/** Token bucket (refill `rate` per second up to `burst`) plus gross-abuse detection on the drops. */
export class RateLimiter {
  private tokens: number;
  private last: number;
  private winStart = -Infinity;
  private winDrops = 0;
  private struck = false;
  private strikes = 0;

  constructor(private readonly rate: number, private readonly burst: number, now: number) {
    this.tokens = burst;
    this.last = now;
  }

  /** 0: allowed, 1: drop, 2: gross abuse (close the socket). */
  take(now: number): number {
    if (now > this.last) {
      this.tokens = Math.min(this.burst, this.tokens + ((now - this.last) * this.rate) / 1000);
      this.last = now;
    }
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return TAKE_OK;
    }
    if (now - this.winStart >= 1000) {
      // A strike only carries over from the window just before.
      if (!(this.struck && now - this.winStart < 2000)) this.strikes = 0;
      this.winStart = now;
      this.winDrops = 0;
      this.struck = false;
    }
    this.winDrops++;
    if (!this.struck && this.winDrops > this.rate) {
      this.struck = true;
      this.strikes++;
    }
    return this.strikes >= ABUSE_STRIKES || this.winDrops > ABUSE_FLOOD_FACTOR * this.rate ? TAKE_ABUSE : TAKE_DROP;
  }
}

// ---------------------------------------------------------------- the room

interface Conn<S> {
  sock: S;
  /** -1 until a valid hello. */
  slot: number;
  openedAt: number;
  ctl: RateLimiter;
  car: RateLimiter;
}

export class Room<S> {
  private readonly deps: RoomDeps<S>;
  private state: RoomState | null;
  private readonly conns: Conn<S>[] = [];
  private readonly bySock = new Map<S, Conn<S>>();
  private readonly slotConn: (Conn<S> | null)[] = new Array<Conn<S> | null>(MAX_PLAYERS).fill(null);
  /** Restored sockets that failed validation; closed (asking for a reconnect) on the first event. */
  private readonly invalidRestored: S[] = [];
  private restorePending = true;
  private now = 0;
  private dirty = false;
  private readonly welcome: Conn<S>[] = [];
  private lastRoomJson: string | null = null;
  /** Cached nextDeadline(); undefined when stale. */
  private deadline: number | null | undefined = undefined;
  /** Per slot, in memory only: last car-state frame (or start of the silence window). */
  private readonly heardAt = new Float64Array(MAX_PLAYERS);
  /** Per slot: the heardAt last copied into the socket attachment. */
  private readonly heardAttached = new Float64Array(MAX_PLAYERS);
  /** Lower bound of the next time a driver can fall silent (0: check on the next event). */
  private silenceAt = 0;

  /**
   * Loads the room from storage. After a hibernation wake, pass the open sockets with their
   * attachments; players marked connected whose socket is gone are disconnected on the first event.
   */
  constructor(deps: RoomDeps<S>, restored?: Iterable<RestoredSocket<S>>) {
    this.deps = deps;
    const loaded = deps.storage.load();
    this.state = loaded !== undefined && loaded.v === STATE_VERSION ? loaded : null;
    if (restored) for (const r of restored) this.restoreSocket(r.sock, r.attachment);
  }

  get exists(): boolean {
    return this.state !== null;
  }

  /** Creates the room (from POST /api/rooms). False if it exists already or the code is malformed. */
  create(code: string): boolean {
    this.begin();
    let ok = false;
    if (this.state === null && ROOM_CODE_PATTERN.test(code)) {
      this.state = {
        v: STATE_VERSION, code, createdAt: this.now, build: null, phase: 'lobby', run: null,
        runCount: 0, joinCount: 0, players: new Array<PlayerRecord | null>(MAX_PLAYERS).fill(null),
        emptySince: this.now,
      };
      this.touch();
      ok = true;
    }
    this.end();
    return ok;
  }

  /** False when the room already has MAX_SOCKETS open sockets (the adapter refuses the upgrade). */
  canAccept(): boolean {
    return this.conns.length < MAX_SOCKETS;
  }

  open(sock: S): void {
    this.begin();
    if (!this.bySock.has(sock)) {
      if (this.state === null) this.refuse(sock, 'NOT_FOUND');
      else if (this.conns.length >= MAX_SOCKETS) this.refuse(sock, 'ROOM_FULL');
      else {
        this.addConn(sock, -1, this.now);
        this.deps.transport.setAttachment(sock, { slot: -1, clientId: '', openedAt: this.now });
      }
    }
    this.end();
  }

  message(sock: S, data: string | ArrayBuffer): void {
    this.begin();
    const c = this.bySock.get(sock);
    if (c !== undefined) {
      if (typeof data === 'string') this.control(c, data);
      else this.carState(c, data);
    } else {
      // Closed by the room already (a repeat close is harmless), or lost across a wake: reconnect.
      this.deps.transport.close(sock, RECONNECT_CLOSE_CODE, 'reconnect');
    }
    this.end();
  }

  /** The socket closed or errored. Unknown sockets (already closed by the room) are ignored. */
  closed(sock: S): void {
    this.begin();
    const c = this.bySock.get(sock);
    if (c !== undefined) this.gone(c);
    this.end();
  }

  /** The adapter's alarm fired: apply expiries. */
  alarm(): void {
    this.begin();
    this.end();
  }

  /** Earliest time something expires (ms since epoch), or null if nothing is pending. */
  nextDeadline(): number | null {
    if (this.deadline !== undefined) return this.deadline;
    let d = Infinity;
    for (let i = 0; i < this.conns.length; i++) {
      const c = this.conns[i];
      if (c.slot < 0) d = Math.min(d, c.openedAt + HELLO_TIMEOUT_MS);
    }
    const st = this.state;
    if (st !== null) {
      let seats = 0;
      for (const p of st.players) {
        if (p === null) continue;
        seats++;
        if (p.status === 'paused' && p.pausedSince !== null) d = Math.min(d, p.pausedSince + DRIVER_GRACE_MS);
        if (!p.connected && p.disconnectedAt !== null) d = Math.min(d, p.disconnectedAt + SEAT_HOLD_MS);
      }
      if (seats === 0 && this.conns.length === 0 && st.emptySince !== null) {
        d = Math.min(d, st.emptySince + EMPTY_ROOM_TTL_MS);
      }
    }
    this.deadline = d === Infinity ? null : d;
    return this.deadline;
  }

  snapshot(): RoomSnapshot | null {
    return this.state === null ? null : this.buildSnapshot(this.state);
  }

  // -------------------------------------------------------------- event frame

  private begin(): void {
    this.now = this.deps.now();
    if (this.restorePending) {
      this.restorePending = false;
      this.finishRestore();
    }
    if (this.now >= this.silenceAt) this.checkSilence();
    this.expire();
  }

  private end(): void {
    const st = this.state;
    if (st !== null && (this.dirty || this.welcome.length > 0)) {
      const snap = this.buildSnapshot(st);
      const json = JSON.stringify(snap);
      for (const w of this.welcome) {
        if (this.bySock.get(w.sock) === w) {
          this.deps.transport.send(w.sock, JSON.stringify({ t: 'welcome', you: w.slot, room: snap, now: this.now }));
        }
      }
      if (json !== this.lastRoomJson) {
        this.lastRoomJson = json;
        const msg = `{"t":"room","room":${json}}`;
        for (let i = 0; i < this.conns.length; i++) {
          const c = this.conns[i];
          if (c.slot >= 0 && !this.welcome.includes(c)) this.deps.transport.send(c.sock, msg);
        }
      }
    }
    if (this.dirty) {
      this.dirty = false;
      if (st !== null) this.deps.storage.save(st);
    }
    this.welcome.length = 0;
  }

  private touch(): void {
    this.dirty = true;
    this.deadline = undefined;
    this.silenceAt = 0;
  }

  /** Moves a slot's silence window forward (never back) to `t`. */
  private heard(slot: number, t: number): void {
    if (t > this.heardAt[slot]) this.heardAt[slot] = t;
  }

  // -------------------------------------------------------------- sockets

  private addConn(sock: S, slot: number, openedAt: number): Conn<S> {
    const c: Conn<S> = {
      sock, slot, openedAt,
      ctl: new RateLimiter(MAX_CONTROLS_PER_SECOND, CONTROL_BURST, this.now),
      car: new RateLimiter(MAX_CAR_STATES_PER_SECOND, CAR_STATE_BURST, this.now),
    };
    this.conns.push(c);
    this.bySock.set(sock, c);
    this.deadline = undefined;
    return c;
  }

  private removeConn(c: Conn<S>): void {
    const i = this.conns.indexOf(c);
    if (i >= 0) this.conns.splice(i, 1);
    this.bySock.delete(c.sock);
    if (c.slot >= 0 && this.slotConn[c.slot] === c) this.slotConn[c.slot] = null;
    this.deadline = undefined;
  }

  private restoreSocket(sock: S, attachment: unknown): void {
    const a = readAttachment(attachment);
    if (a === null || this.bySock.has(sock)) {
      this.invalidRestored.push(sock);
      return;
    }
    if (a.slot < 0) {
      this.addConn(sock, -1, a.openedAt);
      return;
    }
    const p = this.state?.players[a.slot] ?? null;
    if (p === null || p.clientId !== a.clientId || !p.connected || this.slotConn[a.slot] !== null) {
      this.invalidRestored.push(sock);
      return;
    }
    this.slotConn[a.slot] = this.addConn(sock, a.slot, a.openedAt);
    // The silence clock survives the wake (to within HEARD_ATTACH_EVERY_MS), and never starts before t0.
    const heardAt = Math.max(a.heardAt ?? this.deps.now(), this.state?.run?.t0 ?? 0);
    this.heardAt[a.slot] = heardAt;
    this.heardAttached[a.slot] = heardAt;
  }

  private finishRestore(): void {
    for (const sock of this.invalidRestored) this.deps.transport.close(sock, RECONNECT_CLOSE_CODE, 'reconnect');
    this.invalidRestored.length = 0;
    const st = this.state;
    if (st === null) return;
    let changed = false;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p !== null && p.connected && this.slotConn[i] === null) {
        this.disconnectPlayer(p);
        changed = true;
      }
    }
    if (changed) this.settle();
  }

  private sendError(sock: S, code: ErrorCode, message = ERROR_TEXT[code]): void {
    this.deps.transport.send(sock, JSON.stringify({ t: 'error', code, message }));
  }

  /** Error + close for a socket the room never registered. */
  private refuse(sock: S, code: ErrorCode): void {
    this.sendError(sock, code);
    this.deps.transport.close(sock, CLOSE_CODES[code], code);
  }

  /** Error + close, then treat the socket as gone. */
  private reject(c: Conn<S>, code: ErrorCode): void {
    this.refuse(c.sock, code);
    this.gone(c);
  }

  private gone(c: Conn<S>): void {
    const bound = c.slot >= 0 && this.slotConn[c.slot] === c;
    this.removeConn(c);
    if (!bound || this.state === null) return;
    const p = this.state.players[c.slot];
    if (p !== null) {
      this.disconnectPlayer(p);
      this.settle();
    }
  }

  private disconnectPlayer(p: PlayerRecord): void {
    p.connected = false;
    p.disconnectedAt = this.now;
    p.ready = false;
    p.restart = false;
    if (p.status === 'driving') {
      p.status = 'paused';
      p.pausedSince = this.now;
    }
    this.touch();
  }

  // -------------------------------------------------------------- frames

  private control(c: Conn<S>, text: string): void {
    const r = c.ctl.take(this.now);
    if (r === TAKE_ABUSE) return this.reject(c, 'RATE_LIMITED');
    if (r === TAKE_DROP) return;
    if (tooBig(text)) return this.reject(c, 'BAD_MESSAGE');
    const parsed = parseClientMessage(text);
    if (c.slot < 0) {
      // Before the hello, anything but a valid hello closes the socket.
      if (!parsed.ok) return this.reject(c, parsed.code);
      if (parsed.msg.t !== 'hello') return this.reject(c, 'BAD_MESSAGE');
      return this.hello(c, parsed.msg);
    }
    if (!parsed.ok || parsed.msg.t === 'hello') return this.sendError(c.sock, 'BAD_MESSAGE');
    const st = this.state;
    const p = st?.players[c.slot] ?? null;
    if (st === null || p === null) return;
    const msg = parsed.msg;
    switch (msg.t) {
      case 'ping':
        this.deps.transport.send(c.sock, JSON.stringify({ t: 'pong', t1: msg.t1, t2: this.now }));
        return;
      case 'ready':
        if (st.phase === 'lobby' && p.ready !== msg.ready) {
          p.ready = msg.ready;
          this.touch();
          this.settle();
        }
        return;
      case 'restart':
        if (st.phase === 'running' && p.restart !== msg.press) {
          p.restart = msg.press;
          this.touch();
          this.settle();
        }
        return;
      case 'pause':
        if (p.hidden === msg.paused) return;
        p.hidden = msg.paused;
        this.touch();
        if (msg.paused && p.status === 'driving') {
          p.status = 'paused';
          p.pausedSince = this.now;
        } else if (!msg.paused && p.status === 'paused' && p.connected) {
          p.status = 'driving';
          p.pausedSince = null;
          this.heard(c.slot, this.now); // a fresh silence window after the tab comes back
        }
        return;
    }
  }

  private hello(c: Conn<S>, msg: Extract<ClientMessage, { t: 'hello' }>): void {
    const st = this.state;
    if (st === null) return this.reject(c, 'NOT_FOUND');
    if (st.build !== null && msg.build !== st.build) return this.reject(c, 'VERSION_MISMATCH');
    let slot = st.players.findIndex((p) => p !== null && p.clientId === msg.clientId);
    if (slot >= 0) {
      // Reconnect by clientId. A still-open older socket of the same client is replaced.
      const old = this.slotConn[slot];
      if (old !== null) {
        this.removeConn(old);
        this.sendError(old.sock, 'BAD_MESSAGE', REPLACED_TEXT);
        this.deps.transport.close(old.sock, CLOSE_CODES.BAD_MESSAGE, 'replaced');
      }
    } else {
      slot = st.players.indexOf(null);
      if (slot < 0) return this.reject(c, 'ROOM_FULL');
      st.joinCount++;
      st.players[slot] = {
        clientId: msg.clientId, nickname: msg.nickname, joinSeq: st.joinCount, connected: false,
        disconnectedAt: null, ready: false, restart: false, status: st.phase === 'running' ? 'waiting' : 'lobby',
        hidden: false, pausedSince: null,
      };
    }
    if (st.build === null) st.build = msg.build;
    const p = st.players[slot] as PlayerRecord;
    p.nickname = msg.nickname;
    p.connected = true;
    p.disconnectedAt = null;
    p.hidden = false;
    if (p.status === 'paused') {
      p.status = 'driving';
      p.pausedSince = null;
    }
    c.slot = slot;
    this.slotConn[slot] = c;
    this.heard(slot, this.now);
    const heardAt = this.heardAt[slot];
    this.heardAttached[slot] = heardAt;
    this.deps.transport.setAttachment(c.sock, { slot, clientId: msg.clientId, openedAt: c.openedAt, heardAt });
    this.welcome.push(c);
    this.touch();
    this.settle();
  }

  private carState(c: Conn<S>, buf: ArrayBuffer): void {
    if (c.slot < 0) return this.reject(c, 'BAD_MESSAGE');
    const r = c.car.take(this.now);
    if (r === TAKE_ABUSE) return this.reject(c, 'RATE_LIMITED');
    if (r === TAKE_DROP || buf.byteLength !== CAR_STATE_BYTES) return;
    const p = this.state?.players[c.slot] ?? null;
    if (p === null || (p.status !== 'driving' && p.status !== 'paused')) return;
    // The only per-frame allocation: a view over the frame the runtime already allocated.
    const bytes = new Uint8Array(buf);
    if (bytes[0] !== CAR_STATE_TYPE) return;
    this.heard(c.slot, this.now);
    if (this.now - this.heardAttached[c.slot] >= HEARD_ATTACH_EVERY_MS) {
      this.heardAttached[c.slot] = this.now;
      this.deps.transport.setAttachment(c.sock, {
        slot: c.slot, clientId: p.clientId, openedAt: c.openedAt, heardAt: this.now,
      });
    }
    if (p.status === 'paused' && !p.hidden) {
      // Paused by silence: frames are flowing again.
      p.status = 'driving';
      p.pausedSince = null;
      this.touch();
    }
    bytes[5] = c.slot; // never trust the sender's playerId
    for (let i = 0; i < this.conns.length; i++) {
      const o = this.conns[i];
      if (o !== c && o.slot >= 0) this.deps.transport.send(o.sock, buf);
    }
  }

  // -------------------------------------------------------------- rules

  /**
   * A connected driver with no car-state frame for DRIVER_SILENCE_MS counts as dropped: paused, the
   * grace counted from its last frame. Runs only when `silenceAt` (a lower bound) has passed.
   */
  private checkSilence(): void {
    let next = Infinity;
    const st = this.state;
    if (st !== null && st.phase === 'running') {
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const p = st.players[i];
        if (p === null || p.status !== 'driving' || !p.connected) continue;
        const due = this.heardAt[i] + DRIVER_SILENCE_MS;
        if (this.now >= due) {
          p.status = 'paused';
          p.pausedSince = this.heardAt[i];
          this.touch();
        } else if (due < next) next = due;
      }
    }
    this.silenceAt = next;
  }

  private expire(): void {
    const d = this.nextDeadline();
    if (d === null || this.now < d) return;
    const now = this.now;
    for (let i = this.conns.length - 1; i >= 0; i--) {
      const c = this.conns[i];
      if (c.slot < 0 && now >= c.openedAt + HELLO_TIMEOUT_MS) this.reject(c, 'BAD_MESSAGE');
    }
    const st = this.state;
    if (st === null) return;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p === null) continue;
      if (p.status === 'paused' && p.pausedSince !== null && now >= p.pausedSince + DRIVER_GRACE_MS) {
        p.status = 'out';
        p.pausedSince = null;
        this.touch();
      }
      if (!p.connected && p.disconnectedAt !== null && now >= p.disconnectedAt + SEAT_HOLD_MS) {
        st.players[i] = null;
        this.touch();
      }
    }
    this.settle();
    if (st.emptySince !== null && this.conns.length === 0 && now >= st.emptySince + EMPTY_ROOM_TTL_MS
        && st.players.every((p) => p === null)) {
      this.state = null;
      this.dirty = false;
      this.lastRoomJson = null;
      this.deadline = undefined;
      this.deps.storage.clear();
    }
  }

  /** Re-evaluates the room after any roster or status change: emptiness, start, restart, run over. */
  private settle(): void {
    const st = this.state;
    if (st === null) return;
    let seats = 0;
    let connected = 0;
    let allReady = true;
    let allPressed = true;
    let anyDriver = false;
    for (const p of st.players) {
      if (p === null) continue;
      seats++;
      if (p.connected) {
        connected++;
        if (!p.ready) allReady = false;
        if (!p.restart) allPressed = false;
      }
      if (p.status === 'driving' || p.status === 'paused') anyDriver = true;
    }
    if (seats === 0) {
      if (st.emptySince === null) {
        // Empty: forget the build and any run, so the next first joiner sets them afresh.
        st.emptySince = this.now;
        st.build = null;
        st.phase = 'lobby';
        st.run = null;
        this.touch();
      }
      return;
    }
    if (st.emptySince !== null) {
      st.emptySince = null;
      this.touch();
    }
    if (st.phase === 'lobby') {
      if (connected > 0 && allReady) this.startRun(st);
    } else if (connected > 0 && allPressed) {
      this.startRun(st);
    } else if (!anyDriver) {
      this.toLobby(st);
    }
  }

  private startRun(st: RoomState): void {
    let seed = this.deps.randomU32() >>> 0;
    if (st.run !== null && seed === st.run.seed) seed = (seed + 1) >>> 0;
    st.runCount++;
    st.run = { runId: st.runCount, seed, t0: this.now + START_DELAY_MS };
    st.phase = 'running';
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p === null) continue;
      this.heard(i, st.run.t0); // the first frame is due DRIVER_SILENCE_MS after run time 0
      p.ready = false;
      p.restart = false;
      if (!p.connected) {
        p.status = 'waiting';
        p.pausedSince = null;
      } else if (p.hidden) {
        p.status = 'paused';
        p.pausedSince = this.now;
      } else {
        p.status = 'driving';
        p.pausedSince = null;
      }
    }
    this.touch();
  }

  /** Nobody is left driving: the run is over. */
  private toLobby(st: RoomState): void {
    st.phase = 'lobby';
    st.run = null;
    for (const p of st.players) {
      if (p === null) continue;
      p.status = 'lobby';
      p.ready = false;
      p.restart = false;
      p.pausedSince = null;
    }
    this.touch();
  }

  private buildSnapshot(st: RoomState): RoomSnapshot {
    let leader = -1;
    let best = Infinity;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p !== null && p.connected && p.joinSeq < best) {
        best = p.joinSeq;
        leader = i;
      }
    }
    const players: PlayerInfo[] = [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p === null) continue;
      players.push({
        id: i, nickname: p.nickname, connected: p.connected, ready: p.ready, restart: p.restart,
        status: p.status, leader: i === leader,
      });
    }
    return {
      code: st.code,
      phase: st.phase,
      players,
      run: st.run === null ? null : { runId: st.run.runId, seed: st.run.seed, t0: st.run.t0 },
      build: st.build ?? '',
    };
  }
}
