// Interfaces of the client-side network layer (src/net). The game (src/game, src/ui) and the test
// bots (tools/) program against these; src/net implements them behind the factories in ./index.ts.
import type { Tap } from '../game/copilot';
import type { Pedals } from '../game/pedals';
import type { BumpMessage } from './bumpMessage';
import type { PedalFrame } from './pedalFrames';
import type { BodyMotion, ClientMessage, CrashReport, Did, ErrorCode, RoomSnapshot, ServerMessage } from './protocol';

/** One car-state sample, decoded. Units: metres, m/s, rad/s. Positions are world coordinates. */
export interface CarStateRecord {
  playerId: number;
  flags: number;
  tick: number;
  /** Run time of the sample, ms. */
  runMs: number;
  px: number; py: number; pz: number;
  qx: number; qy: number; qz: number; qw: number;
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
  /** -1..1, positive = left. */
  steer: number;
  throttle: number;
  brake: number;
}

/**
 * Estimate of the server clock (NTP-style, RFC 5905): offset from the lowest-round-trip sample in a
 * 16-sample window; corrections under 50 ms are slewed (at most 1% rate), larger ones stepped.
 */
export interface SessionClock {
  /** Estimated server time, ms since epoch. */
  now(): number;
  /** t1: local send time, t2: server time in the pong, t4: local receive time (all ms). */
  addSample(t1: number, t2: number, t4: number): void;
  /** True once at least one sample has been taken. */
  readonly synced: boolean;
  /** Round trip of the sample currently in use, ms. */
  readonly rttMs: number;
}

/** A remote car's pose to draw this frame. */
export interface RemotePose {
  px: number; py: number; pz: number;
  qx: number; qy: number; qz: number; qw: number;
  vx: number; vy: number; vz: number;
  steer: number;
  flags: number;
  /**
   * True when the newest sample is older than 250 ms: the car is gliding to a stop on its last known
   * velocity and should be drawn faded ("connection lost"). vx..vz are the decayed glide velocity.
   */
  stale: boolean;
}

/**
 * Turns a remote player's samples into a smooth pose at the present run time: extrapolate from the
 * newest sample at full velocity for up to 250 ms, then glide (velocity decaying, ~400 ms time
 * constant) instead of stopping dead. A PAUSED sample glides from the start. Corrections are bounded
 * in speed (the drawn car moves at most ~15 m/s faster than the samples say), never snapped, except
 * after reset(), after more than 2 s without samples, or for a teleport over 50 m. Handles duplicate,
 * late and out-of-order samples (u16 tick wrap). Constants live in remoteCars.ts.
 */
export interface RemoteCarTracker {
  push(sample: CarStateRecord): void;
  /** Pose at run time nowRunMs, written into out. Returns false if there is no sample yet. */
  sample(nowRunMs: number, out: RemotePose): boolean;
  /** Run time of the newest sample, ms (-Infinity before the first). */
  readonly lastRunMs: number;
  /**
   * Since the last reset, the largest step beyond the car's own motion a frame asked for, m (NaN: never drawn).
   * What is drawn stays under the per-frame cap; snaps are not counted.
   */
  readonly largestCorrectionM?: number;
  /**
   * How old positions are that come the other way, ms (P5: through the room, while a direct link brings them sooner).
   * If the newest one is overdue, the next will come that way: until then the car keeps its speed (1 s at most).
   */
  fallbackAgeMs?: number;
  /**
   * The car at run time nowRunMs as its newest sample says, for physics (game/bumpCars.ts): the same extrapolation as
   * sample(), but the jump at a new sample is not smoothed. It leaves what sample() draws alone. How the car is driven
   * comes along, to carry it on better than at the same speed. False: no sample yet.
   */
  predict?(nowRunMs: number, out: PredictedCar): boolean;
  reset(): void;
}

/** Where a remote car is by its newest sample, not smoothed (RemoteCarTracker.predict). World coordinates. */
export interface PredictedCar {
  /** Run time of that sample, ms. */
  runMs: number;
  px: number; py: number; pz: number;
  qx: number; qy: number; qz: number; qw: number;
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
  /**
   * How its speed was changing, m/s2, as far as the last three samples agree: a bend or the brakes last longer than one
   * gap between two samples, a hit does not and must not be carried on.
   */
  ax: number; ay: number; az: number;
  /** The pedals and flags of that sample. */
  throttle: number;
  brake: number;
  flags: number;
}

export type ConnectionState = 'connecting' | 'open' | 'reconnecting' | 'closed';

/**
 * P5: a crash as the crashing player's own page tells it, before the room has judged it. The room may still change
 * or refuse it, so it is provisional until the room's `crash` event for that car comes.
 */
export interface DirectCrash {
  /** The driver (and so the car): known from the link it came over. */
  car: number;
  runMs: number;
  state: CrashReport;
  after?: BodyMotion;
  /** Which life of that car it ended (absent: the first). */
  life?: number;
  /** Two Drivers: what the car was told to do shortly before it. */
  did?: Did;
}

export interface RoomConnectionEvents {
  /** Valid server control message (already validated against the protocol shapes). */
  onMessage(msg: ServerMessage): void;
  /**
   * Decoded car state of a player. Usually another player's; right after a welcome the server also
   * sends the last known state of every driver, including your own (playerId === you) if you are a
   * driver rejoining mid-run: restore your car from it. The record is reused: copy what you keep.
   */
  onCarState(rec: CarStateRecord): void;
  /** Decoded head direction of another player (P3). The record is reused: copy what you keep. */
  onHeadState(rec: HeadStateRecord): void;
  onStateChange(state: ConnectionState): void;
  /** Fatal server error (room full, version mismatch...): the connection is closed and will not retry. */
  onFatal(code: ErrorCode, message: string): void;
  /**
   * P5, for the console line about a run that is over (asked before the message about its end is passed on): the
   * largest step, m, a frame had to move the car of `slot` beyond its own motion; NaN if it was not drawn.
   */
  correctionM?(slot: number): number;
  /** P5: a crash straight from the crashing player's page, at most one per car and run (checked for shape and place). */
  onDirectCrash?(crash: DirectCrash): void;
  /** Bumping: the player in `from` says that their car touched ours (checked for shape, run and time; so many a second). */
  onBump?(from: number, bump: BumpMessage): void;
  /** Co-pilot: the player in `from`, who rides in our car, taps our shoulder, straight from their page (checked for shape and rate). */
  onTap?(from: number, way: Tap): void;
  /**
   * Two Drivers: the pedals of whoever sits in the front seat of our car, for the run under way: straight from their page
   * (`direct`), or through the room. (createRoomConnection hands on every one the room sends, of any run.) The frame is reused: copy what you keep.
   */
  onPedals?(pedals: Readonly<PedalFrame>, direct: boolean): void;
}

export interface RoomConnectionOptions {
  /** Full WebSocket URL, e.g. ws://127.0.0.1:5173/ws/ABC234. */
  url: string;
  hello: Extract<ClientMessage, { t: 'hello' }>;
  events: RoomConnectionEvents;
  /** Monotonic local clock in ms (performance.now in the browser). */
  localNow: () => number;
  /** WebSocket constructor (the global one by default; tests pass a fake). */
  WebSocketImpl?: typeof WebSocket;
  /** setTimeout/clearTimeout (injectable for tests). */
  timers?: { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void };
  /**
   * P5: makes the connections to other players' pages (createMeshConnection only). Default: the browser's
   * RTCPeerConnection, or none where there isn't one (then everything goes through the room). null: none.
   */
  createPeer?: (() => RTCPeerConnection) | null;
}

/**
 * One room session over a WebSocket. Sends the hello on open, runs the ping schedule (PING_BURST
 * pings PING_BURST_SPACING_MS apart after each (re)connect, then one every PING_INTERVAL_MS) and
 * feeds pongs into `clock`. Reconnects with backoff (1, 2, 4, 8... s) for up to SEAT_HOLD_MS after an
 * unexpected close, re-sending the same hello (same clientId) so the server returns the same slot.
 */
export interface RoomConnection {
  readonly state: ConnectionState;
  readonly clock: SessionClock;
  /** Latest room snapshot (null until the welcome) and own slot (-1 until the welcome). */
  readonly room: RoomSnapshot | null;
  readonly you: number;
  connect(): void;
  close(): void;
  sendControl(msg: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>): void;
  /** Two Drivers: pings so far apart from now on, ms (else PING_INTERVAL_MS). */
  pingEvery?(ms: number): void;
  /**
   * Encode and send own car state (CAR_STATE_BYTES). Dropped while not open. With direct links (P5) it goes to
   * every linked page each time, and to the room less often while nobody depends on the room's copies.
   */
  sendCarState(rec: CarStateRecord): void;
  /** P8 (createMeshConnection): the place sent last goes to the room now, not when its turn comes. */
  flush?(): void;
  /** Encode and send own head direction (HEAD_STATE_BYTES). Dropped while not open. */
  sendHeadState(rec: HeadStateRecord): void;
  /** P8 (createRoomConnection): frames already encoded, one after the other, as one message to the room. Dropped while not open. */
  sendFrames?(frames: Uint8Array): void;
  /** P5 (createMeshConnection): how the player in `slot` is reached; null for yourself and an empty slot. */
  linkInfo?(slot: number): LinkInfo | null;
  /** P5: how old the room's copies of `slot`'s position get before newer ones come, ms (0: not known). */
  relayAgeMs?(slot: number): number;
  /** Bumping (createMeshConnection): positions go both ways over the direct link with `slot` right now. No allocation. */
  bothDirect?(slot: number): boolean;
  /** Co-pilot: tap the shoulder of the driver in `car` over the direct link. False: there is none, or it did not go out. */
  sendTap?(car: number, way: Tap): boolean;
  /**
   * Two Drivers (createMeshConnection): our pedals to whoever steers `car`. Call it in every picture: it goes out over the direct link
   * when something has changed and else 20 times a second, and through the room 10 times a second while they do not hear us directly.
   * `now`: whatever the time since the last one. No allocation.
   */
  sendPedals?(car: number, pedals: Readonly<Pedals>, now?: boolean): void;
  /** Bumping: tell the player whose car ours touched (`bump.car`), over the direct link. Lost without one. */
  sendBump?(bump: Readonly<BumpMessage>): void;
}

/** How another player is reached (P5). */
export interface LinkInfo {
  /**
   * direct: an open link between the two pages; relayed: through the room; connecting: the first try for a link is
   * under way (until then: through the room); offline: that player has lost the room.
   */
  path: 'direct' | 'relayed' | 'connecting' | 'offline';
  /** Estimated one-way delay (half the round trip), ms; NaN while it is not known. */
  delayMs: number;
}

/** Head direction (P3), relative to the car's forward axis. */
export interface HeadStateRecord {
  playerId: number;
  /** Radians, positive = left, clamped to [-PI, PI]. */
  yaw: number;
  /** Radians, positive = up, clamped to [-PI/2, PI/2]. */
  pitch: number;
}

/**
 * The passenger and spectator timeline (P3, plan section 5.9). Passengers and spectators have no
 * controls, so they watch the whole world (remote cars, traffic, events) slightly in the past, which
 * lets remote cars be interpolated between real samples instead of predicted.
 *
 * The playback delay adapts to how late and how unevenly samples arrive: between MIN_PLAYBACK_DELAY_MS
 * (80 ms) and MAX_PLAYBACK_DELAY_MS (3000 ms), aiming to keep about 3 samples of every watched car ahead
 * of playback. Good links stay near 100-150 ms; the high cap only serves bad links (the free Cloudflare
 * relay from India runs 300 ms to over 1 s until P5's direct connections). Playback time runs 2% faster
 * or slower while the delay moves (30% faster when far behind, 50% when seconds behind), and never jumps backwards. A single standstill of the line
 * lengthens it only until places come evenly again. One delay serves the whole world, so the
 * latest car sets it.
 */
export interface PlaybackClock {
  /** Report one received car-state sample: its run time and the local present run time on arrival. */
  observe(sampleRunMs: number, presentRunMs: number): void;
  /**
   * Advance by one frame and return the playback run time (ms). Call once per frame. `limitRunMs`: do not
   * pass this run time yet (the watched car has no newer data), short of the longest delay.
   */
  advance(presentRunMs: number, frameMs: number, limitRunMs?: number): number;
  /** Current target delay (ms). */
  readonly delayMs: number;
  /** Jump forward to the target delay on the next frame: there is nothing to show in between. */
  resync(): void;
  reset(): void;
}

/**
 * Interpolates one remote car on the playback timeline: Hermite interpolation (positions and
 * velocities) between the two samples around the requested time, slerp for rotation. When playback runs
 * past the newest sample the car continues for EXTRAPOLATE_LIMIT_MS (100 ms) and then coasts to rest;
 * `stale` is set from that point (100 ms past the newest sample, not 250 ms as on RemoteCarTracker). Same duplicate, out-of-order and tick-wrap rules as RemoteCarTracker. No allocation in
 * sample().
 */
export interface InterpolatedCarTracker {
  push(sample: CarStateRecord): void;
  sample(playbackRunMs: number, out: RemotePose): boolean;
  readonly lastRunMs: number;
  /**
   * The car is somewhere else from run time `runMs` on (back after a crash, or a leap): nothing leads there from the samples
   * before it, which stay for whoever has not got that far.
   */
  newLife(runMs: number): void;
  reset(): void;
}

/**
 * Optional wrapper used by tests and bots to emulate bad networks on top of a WebSocket:
 * fixed delay, random jitter, and periodic stalls (all frames held, then released together, as TCP
 * head-of-line blocking does). Applies to both directions.
 */
export interface FaultOptions {
  delayMs: number;
  jitterMs: number;
  /** Every stallEveryMs, hold frames for stallMs. 0 disables stalls. */
  stallEveryMs: number;
  stallMs: number;
  /** Seed for the jitter generator, so runs are repeatable. */
  seed: number;
}
