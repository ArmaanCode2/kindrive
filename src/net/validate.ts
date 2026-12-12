// Validation of server control messages: the server's text is untrusted input. Anything that does not
// match the protocol shapes exactly (types, ranges, lengths) is rejected, and what passes is rebuilt
// from the known fields only, so nothing unexpected reaches the game.
import {
  MAX_BUILD, MAX_NICKNAME, MAX_PLAYERS, PASSENGER_SEATS, ROOM_CODE_PATTERN,
  type DeniedReason, type ErrorCode, type PlayerInfo, type PlayerRole, type PlayerStatus, type RoomPhase,
  type RoomSnapshot, type RunInfo, type SeatRef, type ServerMessage,
} from './protocol';

/** Longest server text frame accepted (a full 8-player snapshot is about 1.5 KB). */
export const MAX_SERVER_TEXT = 16384;
/** Longest error message accepted. */
export const MAX_ERROR_MESSAGE = 500;

const STATUSES: readonly PlayerStatus[] = ['lobby', 'driving', 'paused', 'out', 'waiting', 'riding', 'spectating'];
const ROLES: readonly PlayerRole[] = ['driver', 'passenger', 'spectator'];
const DENIED: readonly DeniedReason[] = ['seat-taken', 'no-such-car', 'not-now'];
const PHASES: readonly RoomPhase[] = ['lobby', 'running'];
const ERROR_CODES: readonly ErrorCode[] = ['ROOM_FULL', 'VERSION_MISMATCH', 'BAD_MESSAGE', 'NOT_FOUND', 'RATE_LIMITED'];

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isInt(v: unknown, lo: number, hi: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
}

function isBool(v: unknown): v is boolean {
  return typeof v === 'boolean';
}

function oneOf<T extends string>(v: unknown, set: readonly T[]): v is T {
  return typeof v === 'string' && (set as readonly string[]).includes(v);
}

/** Length in code points (an emoji counts once), without allocating. */
function codePoints(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0xdc00 || c > 0xdfff) n++; // low surrogates belong to the code point before them
  }
  return n;
}

function parsePlayer(v: unknown): PlayerInfo | null {
  if (!isObj(v)) return null;
  const { id, nickname, connected, ready, restart, status, leader, away, role, seat, hazards } = v;
  if (!isInt(id, 0, MAX_PLAYERS - 1)) return null;
  if (typeof nickname !== 'string' || nickname.length > 2 * MAX_NICKNAME || codePoints(nickname) > MAX_NICKNAME) return null;
  if (!isBool(connected) || !isBool(ready) || !isBool(restart) || !isBool(leader) || !isBool(away)) return null;
  if (!oneOf(status, STATUSES) || !oneOf(role, ROLES) || !isBool(hazards)) return null;
  let seatRef: SeatRef | null = null;
  if (seat !== null) {
    if (!isObj(seat) || !isInt(seat.car, 0, MAX_PLAYERS - 1) || !isInt(seat.seat, 1, PASSENGER_SEATS)) return null;
    seatRef = { car: seat.car, seat: seat.seat };
  }
  if ((role === 'passenger') !== (seatRef !== null)) return null;
  return { id, nickname, connected, ready, restart, status, leader, away, role, seat: seatRef, hazards };
}

function parseRun(v: unknown): RunInfo | null {
  if (!isObj(v)) return null;
  const { runId, seed, t0 } = v;
  if (!isInt(runId, 0, Number.MAX_SAFE_INTEGER) || !isInt(seed, 0, 0xffffffff) || !isNum(t0)) return null;
  return { runId, seed, t0 };
}

function parseRoom(v: unknown): RoomSnapshot | null {
  if (!isObj(v)) return null;
  const { code, phase, players, run, build } = v;
  if (typeof code !== 'string' || !ROOM_CODE_PATTERN.test(code)) return null;
  if (!oneOf(phase, PHASES)) return null;
  if (typeof build !== 'string' || build.length > MAX_BUILD) return null;
  if (!Array.isArray(players) || players.length > MAX_PLAYERS) return null;
  const list: PlayerInfo[] = [];
  let seen = 0;
  for (const raw of players) {
    const p = parsePlayer(raw);
    if (!p || (seen & (1 << p.id)) !== 0) return null;
    seen |= 1 << p.id;
    list.push(p);
  }
  let runInfo: RunInfo | null = null;
  if (run !== null) {
    runInfo = parseRun(run);
    if (!runInfo) return null;
  }
  return { code, phase, players: list, run: runInfo, build };
}

/** Parse and validate one server text frame. Returns null for anything malformed. */
export function parseServerMessage(text: string): ServerMessage | null {
  if (typeof text !== 'string' || text.length > MAX_SERVER_TEXT) return null;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(v)) return null;
  switch (v.t) {
    case 'welcome': {
      const room = parseRoom(v.room);
      if (!room || !isInt(v.you, 0, MAX_PLAYERS - 1) || !isNum(v.now)) return null;
      return { t: 'welcome', you: v.you, room, now: v.now };
    }
    case 'room': {
      const room = parseRoom(v.room);
      return room ? { t: 'room', room } : null;
    }
    case 'pong':
      if (!isNum(v.t1) || !isNum(v.t2)) return null;
      return { t: 'pong', t1: v.t1, t2: v.t2 };
    case 'error':
      if (!oneOf(v.code, ERROR_CODES) || typeof v.message !== 'string' || v.message.length > MAX_ERROR_MESSAGE) return null;
      return { t: 'error', code: v.code, message: v.message };
    case 'denied':
      if (!oneOf(v.reason, DENIED)) return null;
      return { t: 'denied', reason: v.reason };
    case 'event':
      if (v.kind !== 'horn' || !isInt(v.car, 0, MAX_PLAYERS - 1) || !isInt(v.by, 0, MAX_PLAYERS - 1) || !isNum(v.at)) return null;
      return { t: 'event', kind: 'horn', car: v.car, by: v.by, at: v.at };
    default:
      return null;
  }
}
