// Pure room logic of the KinDrive room server (Phase 2). No Cloudflare types: the Durable Object
// adapter (worker.ts) injects the clock, randomness, storage and the sockets. Every client frame is
// untrusted until validated here.
//
// Expiries (driver grace, seat hold, hello timeout, empty-room TTL) are checked lazily at the start of
// every event; nextDeadline() tells the adapter when to set an alarm for a room where nobody talks.
import {
  CAR_STATE_BYTES, CAR_STATE_TYPE, CLOSE_CODES, DRIVER_GRACE_MS, MAX_CAR_STATES_PER_SECOND,
  MAX_CONTROL_BYTES, MAX_CONTROLS_PER_SECOND, MAX_PLAYERS, PROTOCOL_VERSION,
  ROOM_CODE_PATTERN, SEAT_HOLD_MS, START_DELAY_MS, AWAY_AFTER_MS, isBuild, isClientId, sanitizeNickname,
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
 * Gross abuse of control messages, which closes the socket with RATE_LIMITED: dropping more than
 * `rate` messages in each of this many consecutive one-second windows (sending over twice the limit,
 * sustained), or dropping more than ABUSE_FLOOD_FACTOR x rate within a single window. Car-state
 * frames are only ever dropped: the burst a long TCP stall releases must not end the session.
 */
export const ABUSE_STRIKES = 3;
export const ABUSE_FLOOD_FACTOR = 20;
/**
 * State-changing controls (ready, restart, pause) that would change something get their own tight
 * bucket per socket; no-ops are free. Excess is dropped; dropping more than STATE_ABUSE_DROPS in each of
 * ABUSE_STRIKES consecutive seconds closes the socket. A dropped toggle makes the next opposite toggle a
 * no-op, so a script toggling at 10/s drops about 3 a second (closed), a person mashing at 5/s under 1.
 */
export const STATE_CHANGES_PER_SECOND = 2;
export const STATE_CHANGE_BURST = 4;
const STATE_ABUSE_DROPS = 2;
/**
 * Storage budget: every save and every setAlarm is a billed SQLite row write (Workers Free: 100,000 a
 * day per account). Saved at once: room creation, run start and end, seat and connection changes, out,
 * away, emptiness. Coalesced into at most one save per SAVE_COALESCE_MS (flushed by a later event):
 * pauses and resumes from `pause` or driver silence, away cleared. A coalesced pause still survives a
 * hibernation: the socket attachment (free, kept with the socket) holds hidden + hiddenSince and the
 * last-heard time, and the wake rebuilds the pause and its grace from them. Ready, restart and hidden
 * live in the attachment too and never cause a save.
 */
export const SAVE_COALESCE_MS = 2000;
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
  /** When the tab was hidden (while hidden). */
  hiddenSince: number | null;
  /** Start of the driver grace while paused. Kept across a reconnect. */
  pausedSince: number | null;
  /** When the player went out (while out). */
  outSince: number | null;
  /** Last activity (visible again, a ready or restart press); restarts the away clock. */
  activeAt: number;
  /**
   * Hidden or out for AWAY_AFTER_MS with no activity: not counted for "everyone ready" or "everyone
   * pressed restart". Sticky until activity (pause:false, a ready or restart press, driving again).
   */
  away: boolean;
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
  /** Per-connection flags that change without a storage write; restored on wake. */
  ready?: boolean;
  restart?: boolean;
  hidden?: boolean;
  hiddenSince?: number | null;
  activeAt?: number;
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

export { sanitizeNickname };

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
  const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
  const bool = (x: unknown): boolean | undefined => (typeof x === 'boolean' ? x : undefined);
  return {
    slot, clientId: o.clientId, openedAt: o.openedAt, heardAt: num(o.heardAt),
    ready: bool(o.ready), restart: bool(o.restart), hidden: bool(o.hidden),
    hiddenSince: o.hiddenSince === null ? null : num(o.hiddenSince), activeAt: num(o.activeAt),
  };
}

/** Fills fields missing from a record saved by an older build. */
function upgradePlayer(p: PlayerRecord): PlayerRecord {
  p.hiddenSince ??= null;
  p.outSince ??= null;
  p.activeAt ??= 0;
  p.away ??= false;
  return p;
}

// ---------------------------------------------------------------- rate limiting

const TAKE_OK = 0;
const TAKE_DROP = 1;
const TAKE_ABUSE = 2;

/**
 * Token bucket (refill `rate` per second up to `burst`) plus gross-abuse detection on the drops: a
 * window with more than `strikeAt` drops is a strike. With `closes` false it only ever drops.
 */
export class RateLimiter {
  private tokens: number;
  private last: number;
  private winStart = -Infinity;
  private winDrops = 0;
  private struck = false;
  private strikes = 0;

  constructor(
    private readonly rate: number,
    private readonly burst: number,
    now: number,
    private readonly closes = true,
    private readonly strikeAt = rate,
  ) {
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
    if (!this.closes) return TAKE_DROP;
    if (now - this.winStart >= 1000) {
      // A strike only carries over from the window just before.
      if (!(this.struck && now - this.winStart < 2000)) this.strikes = 0;
      this.winStart = now;
      this.winDrops = 0;
      this.struck = false;
    }
    this.winDrops++;
    if (!this.struck && this.winDrops > this.strikeAt) {
      this.struck = true;
      this.strikes++;
    }
    return this.strikes >= ABUSE_STRIKES || this.winDrops > ABUSE_FLOOD_FACTOR * this.rate ? TAKE_ABUSE : TAKE_DROP;
  }
}

// ---------------------------------------------------------------- alarm policy (used by the adapter)

/**
 * Keeps the Durable Object alarm at the room's next deadline without paying for it per event: every
 * setAlarm is a billed row write, and the deadline can move with every car-state frame (driver
 * silence). So the alarm only ever moves earlier (or is set when none is scheduled). A later or
 * vanished deadline leaves the scheduled alarm alone; when it fires early it finds nothing to do, and
 * the adapter re-arms once at the current deadline.
 */
export class AlarmPlan {
  private at: number | null;

  constructor(private readonly set: (at: number) => void, scheduled: number | null = null) {
    this.at = scheduled;
  }

  get scheduled(): number | null {
    return this.at;
  }

  /** The alarm found in storage after a wake. */
  restore(scheduled: number | null): void {
    this.at = scheduled;
  }

  /** After every event, with room.nextDeadline(). */
  sync(deadline: number | null): void {
    if (deadline === null || (this.at !== null && deadline >= this.at)) return;
    this.at = deadline;
    this.set(deadline);
  }

  /** The alarm fired (call before handling it): nothing is scheduled any more. */
  fired(): void {
    this.at = null;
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
  /** State-changing controls (ready, restart, pause). */
  act: RateLimiter;
}

const SAVE_NONE = 0;
const SAVE_SOON = 1;
const SAVE_NOW = 2;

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
  /** Something visible may have changed: compare the snapshot and broadcast at the end of the event. */
  private changed = false;
  private saveNow = false;
  private savePending = false;
  private lastSaveAt = -Infinity;
  private readonly welcome: Conn<S>[] = [];
  private lastRoomJson: string | null = null;
  /** Cached deadlines; undefined when stale. `lazy` includes hello timeouts, `alarm` does not. */
  private lazyDeadline: number | null | undefined = undefined;
  private alarmDeadline: number | null | undefined = undefined;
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
    if (this.state !== null) for (const p of this.state.players) if (p !== null) upgradePlayer(p);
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
      this.touch(SAVE_NOW);
      ok = true;
    }
    this.end();
    return ok;
  }

  /**
   * False when the room already has MAX_SOCKETS open sockets (the adapter refuses the upgrade). Applies
   * expiries first, so sockets that never said hello cannot lock a room where nobody else talks.
   */
  canAccept(): boolean {
    this.begin();
    const ok = this.conns.length < MAX_SOCKETS;
    this.end();
    return ok;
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

  /**
   * When the adapter should have an alarm (ms since epoch), or null: driver grace, seat hold, away,
   * empty-room expiry, and driver silence while at most one socket is in the room (with more, the
   * others' traffic runs the lazy check). Hello timeouts are lazy only, so a join costs no alarm. The
   * silence part is a lower bound that moves with car-state frames; see AlarmPlan.
   */
  nextDeadline(): number | null {
    this.computeDeadlines();
    let d = this.alarmDeadline ?? Infinity;
    if (this.helloedCount() <= 1) {
      const s = this.silenceAt > 0 ? this.silenceAt : this.silenceDue();
      if (s < d) d = s;
    }
    return d === Infinity ? null : d;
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
    if (st !== null && (this.changed || this.welcome.length > 0)) {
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
    this.changed = false;
    this.welcome.length = 0;
    if (st === null) {
      this.saveNow = false;
      this.savePending = false;
    } else if (this.saveNow || (this.savePending && this.now - this.lastSaveAt >= SAVE_COALESCE_MS)) {
      this.saveNow = false;
      this.savePending = false;
      this.lastSaveAt = this.now;
      this.deps.storage.save(st);
    }
  }

  /** Records a change: `save` says how soon storage must hear of it. */
  private touch(save: number): void {
    this.changed = true;
    this.lazyDeadline = undefined;
    this.alarmDeadline = undefined;
    this.silenceAt = 0;
    if (save === SAVE_NOW) this.saveNow = true;
    else if (save === SAVE_SOON) this.savePending = true;
  }

  /** Moves a slot's silence window forward (never back) to `t`. */
  private heard(slot: number, t: number): void {
    if (t > this.heardAt[slot]) this.heardAt[slot] = t;
  }

  private helloedCount(): number {
    let n = 0;
    for (let i = 0; i < this.conns.length; i++) if (this.conns[i].slot >= 0) n++;
    return n;
  }

  /** When the player turns away, if nothing happens before (Infinity: not on an away clock). */
  private awayDue(p: PlayerRecord): number {
    if (p.away) return Infinity;
    let d = Infinity;
    if (p.hidden && p.hiddenSince !== null) d = Math.max(p.hiddenSince, p.activeAt) + AWAY_AFTER_MS;
    if (p.status === 'out' && p.outSince !== null) d = Math.min(d, Math.max(p.outSince, p.activeAt) + AWAY_AFTER_MS);
    return d;
  }

  /** Activity (visible again, a ready or restart press): no longer away, and the away clock restarts. */
  private active(c: Conn<S>, p: PlayerRecord): void {
    p.activeAt = this.now;
    if (p.away) {
      p.away = false;
      this.touch(SAVE_SOON);
    } else {
      this.touch(SAVE_NONE);
    }
    this.attach(c, p);
  }

  /** After a transition that resets per-connection flags (run start, back to the lobby). */
  private attachAll(st: RoomState): void {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const c = this.slotConn[i];
      const p = st.players[i];
      if (c !== null && p !== null) this.attach(c, p);
    }
  }

  /** Writes the socket's identity and per-connection flags into its attachment (free, not storage). */
  private attach(c: Conn<S>, p: PlayerRecord): void {
    this.heardAttached[c.slot] = this.heardAt[c.slot];
    this.deps.transport.setAttachment(c.sock, {
      slot: c.slot, clientId: p.clientId, openedAt: c.openedAt, heardAt: this.heardAt[c.slot],
      ready: p.ready, restart: p.restart, hidden: p.hidden, hiddenSince: p.hiddenSince, activeAt: p.activeAt,
    });
  }

  // -------------------------------------------------------------- sockets

  private addConn(sock: S, slot: number, openedAt: number): Conn<S> {
    const c: Conn<S> = {
      sock, slot, openedAt,
      ctl: new RateLimiter(MAX_CONTROLS_PER_SECOND, CONTROL_BURST, this.now),
      car: new RateLimiter(MAX_CAR_STATES_PER_SECOND, CAR_STATE_BURST, this.now, false),
      act: new RateLimiter(STATE_CHANGES_PER_SECOND, STATE_CHANGE_BURST, this.now, true, STATE_ABUSE_DROPS),
    };
    this.conns.push(c);
    this.bySock.set(sock, c);
    this.lazyDeadline = undefined;
    this.alarmDeadline = undefined;
    return c;
  }

  private removeConn(c: Conn<S>): void {
    const i = this.conns.indexOf(c);
    if (i >= 0) this.conns.splice(i, 1);
    this.bySock.delete(c.sock);
    if (c.slot >= 0 && this.slotConn[c.slot] === c) this.slotConn[c.slot] = null;
    this.lazyDeadline = undefined;
    this.alarmDeadline = undefined;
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
    // Per-connection flags changed since the last save live in the attachment.
    if (a.ready !== undefined) p.ready = a.ready;
    if (a.restart !== undefined) p.restart = a.restart;
    if (a.hidden !== undefined) p.hidden = a.hidden;
    if (a.hiddenSince !== undefined) p.hiddenSince = a.hiddenSince;
    if (a.activeAt !== undefined && a.activeAt > p.activeAt) p.activeAt = a.activeAt;
    // A hide not yet saved: the driver is paused, its grace counted from the hide.
    if (p.hidden && p.status === 'driving' && this.state?.phase === 'running') {
      p.status = 'paused';
      p.pausedSince = p.hiddenSince ?? this.deps.now();
    }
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
    this.touch(SAVE_NOW);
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
    if (msg.t === 'ping') {
      this.deps.transport.send(c.sock, JSON.stringify({ t: 'pong', t1: msg.t1, t2: this.now }));
      return;
    }
    // State-changing controls. A no-op costs nothing; anything else draws on the tight bucket.
    const running = st.phase === 'running';
    const counting = running && st.run !== null && this.now >= st.run.t0; // no restarts in the countdown
    let effective: boolean;
    if (msg.t === 'ready') effective = (!running && p.ready !== msg.ready) || p.away;
    else if (msg.t === 'restart') effective = counting && (p.restart !== msg.press || p.away);
    else if (msg.t === 'pause') effective = p.hidden !== msg.paused || (!msg.paused && p.away);
    else return; // P3 messages (role, leaveCar, horn, hazards): workstream A
    if (!effective) return;
    const s = c.act.take(this.now);
    if (s === TAKE_ABUSE) return this.reject(c, 'RATE_LIMITED');
    if (s === TAKE_DROP) return;
    switch (msg.t) {
      case 'ready':
        if (!running) p.ready = msg.ready;
        this.active(c, p);
        this.settle();
        return;
      case 'restart':
        p.restart = msg.press;
        this.active(c, p);
        this.settle();
        return;
      case 'pause':
        if (msg.paused) {
          if (!p.hidden) {
            p.hidden = true;
            p.hiddenSince = this.now;
          }
          if (p.status === 'driving') {
            // Starts the grace. Coalesced, not saved at once (8 seats toggling would cost 8 saves a
            // second): the attachment's hidden + hiddenSince rebuild the pause after a wake.
            p.status = 'paused';
            p.pausedSince = this.now;
            this.touch(SAVE_SOON);
          } else {
            this.touch(SAVE_NONE); // the away clock lives in the attachment
          }
          this.attach(c, p);
        } else {
          p.hidden = false;
          p.hiddenSince = null;
          if (p.status === 'paused') {
            p.status = 'driving';
            p.pausedSince = null;
            this.heard(c.slot, this.now); // a fresh silence window after the tab comes back
            this.touch(SAVE_SOON);
          }
          this.active(c, p);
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
        hidden: false, hiddenSince: null, pausedSince: null, outSince: null, activeAt: this.now, away: false,
      };
    }
    if (st.build === null) st.build = msg.build;
    const p = st.players[slot] as PlayerRecord;
    p.nickname = msg.nickname;
    p.connected = true;
    p.disconnectedAt = null;
    // A new connection says nothing about the tab yet: a hidden client re-sends pause. A paused driver
    // stays paused, with its original grace, until its car-state frames flow again.
    p.hidden = false;
    p.hiddenSince = null;
    c.slot = slot;
    this.slotConn[slot] = c;
    this.heard(slot, this.now);
    this.attach(c, p);
    this.welcome.push(c);
    this.touch(SAVE_NOW);
    this.settle();
  }

  private carState(c: Conn<S>, buf: ArrayBuffer): void {
    if (c.slot < 0) return this.reject(c, 'BAD_MESSAGE');
    if (c.car.take(this.now) !== TAKE_OK || buf.byteLength !== CAR_STATE_BYTES) return; // only ever dropped
    const p = this.state?.players[c.slot] ?? null;
    if (p === null || (p.status !== 'driving' && p.status !== 'paused')) return;
    // The only per-frame allocation: a view over the frame the runtime already allocated.
    const bytes = new Uint8Array(buf);
    if (bytes[0] !== CAR_STATE_TYPE) return;
    this.heard(c.slot, this.now);
    if (p.status === 'paused' && !p.hidden) {
      // Paused by silence or a dropped connection: frames are flowing again.
      p.status = 'driving';
      p.pausedSince = null;
      this.touch(SAVE_SOON);
    }
    // The silence clock reaches the attachment at most once a second, never per frame.
    if (this.now - this.heardAttached[c.slot] >= HEARD_ATTACH_EVERY_MS) this.attach(c, p);
    bytes[5] = c.slot; // never trust the sender's playerId
    for (let i = 0; i < this.conns.length; i++) {
      const o = this.conns[i];
      if (o !== c && o.slot >= 0) this.deps.transport.send(o.sock, buf);
    }
  }

  // -------------------------------------------------------------- rules

  /** Earliest connected driver silence (heardAt + DRIVER_SILENCE_MS), Infinity if none. */
  private silenceDue(): number {
    let next = Infinity;
    const st = this.state;
    if (st === null || st.phase !== 'running') return next;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p === null || p.status !== 'driving' || !p.connected) continue;
      const due = this.heardAt[i] + DRIVER_SILENCE_MS;
      if (due < next) next = due;
    }
    return next;
  }

  /**
   * A connected driver with no car-state frame for DRIVER_SILENCE_MS counts as dropped: paused, the
   * grace counted from its last frame. Runs only when `silenceAt` (a lower bound) has passed.
   */
  private checkSilence(): void {
    const st = this.state;
    if (st !== null && st.phase === 'running') {
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const p = st.players[i];
        if (p === null || p.status !== 'driving' || !p.connected) continue;
        if (this.now >= this.heardAt[i] + DRIVER_SILENCE_MS) {
          // Coalesced: after a wake the attachment's heardAt makes the same check pause it again.
          p.status = 'paused';
          p.pausedSince = this.heardAt[i];
          this.touch(SAVE_SOON);
        }
      }
    }
    this.silenceAt = this.silenceDue();
  }

  private computeDeadlines(): void {
    if (this.lazyDeadline !== undefined && this.alarmDeadline !== undefined) return;
    let d = Infinity;
    const st = this.state;
    if (st !== null) {
      let seats = 0;
      for (const p of st.players) {
        if (p === null) continue;
        seats++;
        if (p.status === 'paused' && p.pausedSince !== null) d = Math.min(d, p.pausedSince + DRIVER_GRACE_MS);
        if (!p.connected && p.disconnectedAt !== null) d = Math.min(d, p.disconnectedAt + SEAT_HOLD_MS);
        d = Math.min(d, this.awayDue(p));
      }
      if (seats === 0 && this.conns.length === 0 && st.emptySince !== null) {
        d = Math.min(d, st.emptySince + EMPTY_ROOM_TTL_MS);
      }
    }
    let lazy = d;
    for (let i = 0; i < this.conns.length; i++) {
      const c = this.conns[i];
      if (c.slot < 0) lazy = Math.min(lazy, c.openedAt + HELLO_TIMEOUT_MS);
    }
    this.alarmDeadline = d === Infinity ? null : d;
    this.lazyDeadline = lazy === Infinity ? null : lazy;
  }

  private expire(): void {
    this.computeDeadlines();
    const d = this.lazyDeadline ?? null;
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
        p.outSince = now;
        this.touch(SAVE_NOW);
      }
      if (now >= this.awayDue(p)) {
        p.away = true;
        this.touch(SAVE_NOW);
      }
      if (!p.connected && p.disconnectedAt !== null && now >= p.disconnectedAt + SEAT_HOLD_MS) {
        st.players[i] = null;
        this.touch(SAVE_NOW);
      }
    }
    this.settle();
    if (st.emptySince !== null && this.conns.length === 0 && now >= st.emptySince + EMPTY_ROOM_TTL_MS
        && st.players.every((p) => p === null)) {
      this.state = null;
      this.saveNow = false;
      this.savePending = false;
      this.lastRoomJson = null;
      this.lazyDeadline = undefined;
      this.alarmDeadline = undefined;
      this.deps.storage.clear();
    }
  }

  /** Re-evaluates the room after any roster or status change: emptiness, start, restart, run over. */
  private settle(): void {
    const st = this.state;
    if (st === null) return;
    let seats = 0;
    let counted = 0;
    let allReady = true;
    let allPressed = true;
    let anyDriver = false;
    for (const p of st.players) {
      if (p === null) continue;
      seats++;
      // Away players do not count, but someone present must still ready or press.
      if (p.connected && !p.away) {
        counted++;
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
        this.touch(SAVE_NOW);
      }
      return;
    }
    if (st.emptySince !== null) {
      st.emptySince = null;
      this.touch(SAVE_NOW);
    }
    if (st.phase === 'lobby') {
      if (counted > 0 && allReady) this.startRun(st);
    } else if (counted > 0 && allPressed && st.run !== null && this.now >= st.run.t0) {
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
      p.outSince = null;
      if (!p.connected || p.away) {
        // Like a player who did not ready: sits this run out (an away player stays away).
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
    this.attachAll(st);
    this.touch(SAVE_NOW);
  }

  /** Nobody is left driving: the run is over. Away stays until the player is active again. */
  private toLobby(st: RoomState): void {
    st.phase = 'lobby';
    st.run = null;
    for (const p of st.players) {
      if (p === null) continue;
      p.status = 'lobby';
      p.ready = false;
      p.restart = false;
      p.pausedSince = null;
      p.outSince = null;
    }
    this.attachAll(st);
    this.touch(SAVE_NOW);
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
        status: p.status, leader: i === leader, away: p.away,
        role: 'driver', seat: null, hazards: false, // P3 roles: workstream A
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
