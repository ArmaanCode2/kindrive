// The KinDrive network protocol (Phase 2): the contract between the room server (server/) and the
// game client (src/). Control messages are JSON text frames; car state is a fixed 38-byte binary frame.
// Changing anything here is a protocol change: bump PROTOCOL_VERSION.

export const PROTOCOL_VERSION = 1;

/** Build id: every player in a room must run the same build, because shared traffic must match. */
declare const __KINDRIVE_BUILD__: string | undefined;
export const BUILD_ID: string = typeof __KINDRIVE_BUILD__ === 'string' ? __KINDRIVE_BUILD__ : 'dev';

/** Seed of the shared road. Every client must build the same road (traffic seeds come per run). */
export const ROAD_SEED = 20261211;
export const MAX_PLAYERS = 8;
/** 32 symbols without 0, O, 1 or I. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

/** A run starts this long after the last player readies up (or the last restart press). */
export const START_DELAY_MS = 3000;
/** A driver whose connection drops or whose tab is hidden is out for the run after this long. */
export const DRIVER_GRACE_MS = 15000;
/** A disconnected player's slot (and identity) is held this long for a reconnect. */
export const SEAT_HOLD_MS = 60000;
/** After a paused driver resumes, their car stays a ghost (no traffic collisions) this long. */
export const RESUME_GHOST_MS = 3000;

export const CAR_STATE_HZ = 20;
export const PING_BURST = 8;
export const PING_BURST_SPACING_MS = 100;
export const PING_INTERVAL_MS = 10000;

export const MAX_NICKNAME = 16;
export const MAX_CLIENT_ID = 64;
export const MAX_BUILD = 32;
/** Server rejects (and may close on) control frames larger than this. */
export const MAX_CONTROL_BYTES = 1024;

// Shared validators: the server enforces them, the client uses the same ones so whatever it saves
// and sends is accepted (a saved nickname the server rejects could never be fixed by a reload).
/** Control, format (zero-width), surrogate, private-use and line/paragraph separator characters. */
const NICK_STRIP = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/gu;
const NICK_SPACES = /\s+/gu;
const CLIENT_ID_CHARS = /^[A-Za-z0-9-]+$/;
const BUILD_CHARS = /^[ -~]+$/;

/** Strip invisible characters, collapse whitespace and trim. No length limit applied. */
export function normalizeNickname(raw: string): string {
  return raw.replace(NICK_STRIP, '').replace(NICK_SPACES, ' ').trim();
}

/**
 * Server-side check: the normalized nickname if it has 1..MAX_NICKNAME code points, else null.
 * Code points, so a client limiting by code points (Array.from) is never rejected.
 */
export function sanitizeNickname(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > MAX_CONTROL_BYTES) return null;
  const clean = normalizeNickname(raw);
  let points = 0;
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i);
    if (c < 0xdc00 || c > 0xdfff) points++; // only paired low surrogates survive the strip
  }
  return points >= 1 && points <= MAX_NICKNAME ? clean : null;
}

/** Client-side: normalize and cut to MAX_NICKNAME code points ('' if nothing visible is left). */
export function clampNickname(raw: string): string {
  return Array.from(normalizeNickname(raw)).slice(0, MAX_NICKNAME).join('').trim();
}

export function isClientId(x: unknown): x is string {
  return typeof x === 'string' && x.length <= MAX_CLIENT_ID && CLIENT_ID_CHARS.test(x);
}

export function isBuild(x: unknown): x is string {
  return typeof x === 'string' && x.length <= MAX_BUILD && BUILD_CHARS.test(x);
}
/** Server drops car-state frames beyond this rate per socket. */
export const MAX_CAR_STATES_PER_SECOND = 30;
/** Server drops control messages beyond this rate per socket. */
export const MAX_CONTROLS_PER_SECOND = 10;

// ---------------------------------------------------------------- room state

/**
 * lobby: in the lobby, no run in progress or between runs;
 * driving: has a car in the current run;
 * paused: driving, but the tab is hidden or the connection dropped (inside DRIVER_GRACE_MS);
 * out: lost the car for this run (grace expired); waits for the next run;
 * waiting: joined while a run was in progress; waits for the next run.
 */
export type PlayerStatus = 'lobby' | 'driving' | 'paused' | 'out' | 'waiting';
export type RoomPhase = 'lobby' | 'running';

export interface PlayerInfo {
  /** Slot 0..MAX_PLAYERS-1; also the playerId in car-state frames and the spawn slot. */
  id: number;
  nickname: string;
  connected: boolean;
  ready: boolean;
  /** Pressed restart during the current run. */
  restart: boolean;
  status: PlayerStatus;
  leader: boolean;
  /**
   * Tab hidden, or out of the run, for more than AWAY_AFTER_MS: does not count toward "everyone ready"
   * or "everyone pressed restart" (so one AFK friend can't block the room). Clears on activity.
   */
  away: boolean;
}

/** After this long hidden or out, a player stops counting toward the ready and restart tallies. */
export const AWAY_AFTER_MS = 60_000;

export interface RunInfo {
  /** Increments with every run in this room. */
  runId: number;
  /** Traffic seed (unsigned 32-bit). */
  seed: number;
  /** Server clock (ms since epoch) at which run time is 0. */
  t0: number;
}

export interface RoomSnapshot {
  code: string;
  phase: RoomPhase;
  players: PlayerInfo[];
  run: RunInfo | null;
  /** Build id of the room creator; joiners must match. */
  build: string;
}

// ---------------------------------------------------------------- control messages (JSON)

export type ClientMessage =
  | { t: 'hello'; v: number; nickname: string; clientId: string; build: string }
  | { t: 'ready'; ready: boolean }
  | { t: 'restart'; press: boolean }
  | { t: 'ping'; t1: number }
  | { t: 'pause'; paused: boolean };

export type ErrorCode = 'ROOM_FULL' | 'VERSION_MISMATCH' | 'BAD_MESSAGE' | 'NOT_FOUND' | 'RATE_LIMITED';

export type ServerMessage =
  /** Sent once after a valid hello. `now` is the server clock at send time. */
  | { t: 'welcome'; you: number; room: RoomSnapshot; now: number }
  /** Sent to everyone whenever roster, readiness, statuses, phase or run change. */
  | { t: 'room'; room: RoomSnapshot }
  /** t2: server clock when the ping was handled. */
  | { t: 'pong'; t1: number; t2: number }
  /** Sent before the server closes the socket (or for a rejected message). */
  | { t: 'error'; code: ErrorCode; message: string };

/** WebSocket close codes the server uses (4000-4999 are application codes). */
export const CLOSE_CODES: Record<ErrorCode, number> = {
  ROOM_FULL: 4001,
  VERSION_MISMATCH: 4002,
  BAD_MESSAGE: 4003,
  NOT_FOUND: 4004,
  RATE_LIMITED: 4005,
};

// ---------------------------------------------------------------- car state (binary, little-endian)

export const CAR_STATE_TYPE = 1;
export const CAR_STATE_BYTES = 38;

/**
 * Byte layout (offsets in bytes):
 *  0     u8   message type = CAR_STATE_TYPE
 *  1..4  u32  run time of the sample in ms (session time minus run t0), modulo 2^32
 *  5     u8   playerId (the server overwrites it with the sender's slot before relaying)
 *  6     u8   flags (CAR_FLAG bits)
 *  7..8  u16  tick (sender's physics step counter, wraps)
 *  9..12 i32  x, world centimetres
 * 13..16 i32  z, world centimetres (absolute world z: physics z + floating origin)
 * 17..18 i16  y, world centimetres
 * 19..22 u32  orientation, smallest-three: bits 30-31 index of the dropped largest component,
 *             then three 10-bit components (bits 20-29, 10-19, 0-9), each mapping [-1/sqrt2, 1/sqrt2]
 *             to [0, 1023]; the dropped component is reconstructed as positive
 * 23..28 3x i16 linear velocity, cm/s
 * 29..34 3x i16 angular velocity, mrad/s
 * 35     i8   steer x 127 (positive = left)
 * 36     u8   throttle x 255
 * 37     u8   brake x 255
 */
export const CAR_FLAG = {
  /** Tab hidden or connection lost: the car is braking and a ghost. */
  PAUSED: 1,
  BRAKING: 2,
  REVERSING: 4,
  HANDBRAKE: 8,
  AIRBORNE: 16,
  /** No traffic collisions (paused, or within RESUME_GHOST_MS of resuming). */
  GHOST: 32,
} as const;

// ---------------------------------------------------------------- HTTP API

/** POST: creates a room, returns { code }. */
export const API_CREATE_ROOM = '/api/rooms';
/** WebSocket endpoint for a room: `${WS_PATH_PREFIX}${code}`. */
export const WS_PATH_PREFIX = '/ws/';
/** Shareable link to a room: `${ROOM_LINK_PREFIX}${code}` (served by the single-page app). */
export const ROOM_LINK_PREFIX = '/r/';

/** Spawn layout for slot 0..7: lanes 1, 2, 0, 3, then a second row 14 m behind. */
export function spawnSlot(slot: number): { lane: number; zOffset: number } {
  const lanes = [1, 2, 0, 3];
  return { lane: lanes[slot % 4], zOffset: -14 * Math.floor(slot / 4) };
}
