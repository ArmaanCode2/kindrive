// Lobby logic as a pure reducer: connection events and server messages in, one state out, plus
// selectors that turn the state into what the lobby screens show. No DOM here; the screens in
// lobbyScreen.ts and runHud.ts only render a LobbyView. The reducer returns the same object when an
// action changes nothing, so the UI can skip re-rendering with a cheap identity check.
import type { ConnectionState } from '../net/contracts';
import {
  BUILD_ID, MAX_PLAYERS, type ErrorCode, type PlayerInfo, type RoomSnapshot, type RunInfo, type ServerMessage,
} from '../net/protocol';

export type FailureKind = ErrorCode | 'CONNECTION_LOST' | 'UNREACHABLE';

export interface LobbyState {
  readonly code: string;
  readonly connection: ConnectionState;
  /** Own slot, -1 until the welcome. */
  readonly you: number;
  readonly room: RoomSnapshot | null;
  /** Set once the session cannot continue (fatal server error, connection gone for good). */
  readonly failure: { readonly kind: FailureKind; readonly message: string } | null;
  /** Last non-fatal server error (e.g. rate limited), shown as a note. */
  readonly notice: string | null;
  /** The socket was open at least once (decides "connection lost" vs "couldn't connect"). */
  readonly wasOpen: boolean;
}

export type LobbyAction =
  | { type: 'connection'; state: ConnectionState }
  | { type: 'message'; msg: ServerMessage }
  | { type: 'fatal'; code: ErrorCode; message: string }
  /** The session could not even start (e.g. the connection factory threw). */
  | { type: 'failed'; message: string };

/**
 * Join-time refusals: always the end of the session, even when they arrive as an error message rather
 * than through onFatal. (BAD_MESSAGE and RATE_LIMITED can reject a single message; if the server closes
 * the socket over them, the connection reports that through onFatal.)
 */
const FATAL_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['ROOM_FULL', 'VERSION_MISMATCH', 'NOT_FOUND']);

export function initialLobbyState(code: string): LobbyState {
  return { code, connection: 'connecting', you: -1, room: null, failure: null, notice: null, wasOpen: false };
}

export function lobbyReducer(s: LobbyState, a: LobbyAction): LobbyState {
  // A fatal server error is the most specific explanation: it may replace a "connection lost" that
  // arrived first (the close and the error can come in either order), but nothing replaces it.
  if (s.failure && !(a.type === 'fatal' && (s.failure.kind === 'CONNECTION_LOST' || s.failure.kind === 'UNREACHABLE'))) {
    return s;
  }
  switch (a.type) {
    case 'connection': {
      if (a.state === s.connection) return s;
      const wasOpen = s.wasOpen || a.state === 'open';
      if (a.state === 'closed') {
        return {
          ...s, connection: a.state, wasOpen,
          failure: wasOpen
            ? { kind: 'CONNECTION_LOST', message: 'The connection to the room was lost.' }
            : { kind: 'UNREACHABLE', message: 'The room server did not answer.' },
        };
      }
      return { ...s, connection: a.state, wasOpen };
    }
    case 'fatal':
      return { ...s, failure: { kind: a.code, message: a.message } };
    case 'failed':
      return { ...s, failure: { kind: 'UNREACHABLE', message: a.message } };
    case 'message': {
      const m = a.msg;
      if (m.t === 'welcome') {
        if (m.room.build !== BUILD_ID) {
          return { ...s, you: m.you, room: m.room, failure: { kind: 'VERSION_MISMATCH', message: 'Different build.' } };
        }
        return { ...s, you: m.you, room: m.room, notice: null };
      }
      if (m.t === 'room') return m.room === s.room ? s : { ...s, room: m.room };
      if (m.t === 'error') {
        if (FATAL_CODES.has(m.code)) return { ...s, failure: { kind: m.code, message: m.message } };
        return m.message === s.notice ? s : { ...s, notice: m.message };
      }
      return s; // pong: the connection feeds the clock
    }
  }
}

// ---------------------------------------------------------------- selectors

export type LobbyScreen = 'connecting' | 'lobby' | 'run' | 'waiting' | 'out' | 'error';

export interface RestartProgress {
  pressed: number;
  /** Connected players (disconnected players don't count). */
  total: number;
  youPressed: boolean;
  /** Nicknames of connected players who haven't pressed. */
  waitingFor: string[];
}

export interface LobbyError {
  title: string;
  detail: string;
  /** What the screen offers: reload the page, try the room again, or go back to the menu. */
  action: 'reload' | 'retry' | 'menu';
}

export interface LobbyView {
  screen: LobbyScreen;
  code: string;
  reconnecting: boolean;
  me: PlayerInfo | null;
  /** Sorted by slot. */
  players: PlayerInfo[];
  restart: RestartProgress | null;
  /** In the lobby (no run in progress). */
  ready: ReadyProgress | null;
  error: LobbyError | null;
  notice: string | null;
}

export function findPlayer(room: RoomSnapshot | null, id: number): PlayerInfo | null {
  if (!room) return null;
  for (const p of room.players) if (p.id === id) return p;
  return null;
}

/** Driving or paused: has a car in the current run. */
export function hasCar(p: PlayerInfo | null): boolean {
  return !!p && (p.status === 'driving' || p.status === 'paused');
}

/**
 * Counts toward "everyone ready" and "everyone pressed restart": connected and not away (hidden or
 * out for more than AWAY_AFTER_MS), the same rule as the room server's.
 */
export function counts(p: PlayerInfo): boolean {
  return p.connected && !p.away;
}

export function restartProgress(room: RoomSnapshot | null, you: number): RestartProgress | null {
  if (!room || room.phase !== 'running') return null;
  let pressed = 0, total = 0, youPressed = false;
  const waitingFor: string[] = [];
  for (const p of room.players) {
    if (p.id === you) youPressed = p.restart;
    if (!counts(p)) continue;
    total++;
    if (p.restart) pressed++;
    else waitingFor.push(p.nickname);
  }
  return { pressed, total, youPressed, waitingFor };
}

export function restartText(p: RestartProgress): string {
  return `${p.pressed} of ${p.total} pressed restart`;
}

export interface ReadyProgress {
  ready: number;
  /** Players who count (connected, not away). */
  total: number;
  /** Nicknames of counted players who aren't ready. */
  waitingFor: string[];
}

/** Lobby only (no run in progress). */
export function readyProgress(room: RoomSnapshot | null): ReadyProgress | null {
  if (!room || room.phase === 'running') return null;
  let ready = 0, total = 0;
  const waitingFor: string[] = [];
  for (const p of room.players) {
    if (!counts(p)) continue;
    total++;
    if (p.ready) ready++;
    else waitingFor.push(p.nickname);
  }
  return { ready, total, waitingFor };
}

export function readyText(p: ReadyProgress): string {
  return `${p.ready} of ${p.total} ready`;
}

const RUN_STATUS: Record<PlayerInfo['status'], string> = {
  lobby: 'in lobby', driving: 'driving', paused: 'paused', out: 'out', waiting: 'next run',
  riding: 'riding', spectating: 'watching',
};
const HUD_STATUS: Record<PlayerInfo['status'], string> = {
  lobby: '', driving: '', paused: 'paused', out: 'out', waiting: 'next run',
  riding: 'riding', spectating: 'watching',
};

/**
 * The short tag next to a player's name: 'lobby' list before a run, 'run' list during one (waiting and
 * out screens), 'hud' for the compact in-run roster. Offline beats away beats everything else.
 */
export function playerTag(p: PlayerInfo, where: 'lobby' | 'run' | 'hud'): string {
  if (!p.connected) return 'offline';
  if (p.away) return 'away';
  if (where === 'lobby') return p.ready ? 'ready' : 'not ready';
  if (where === 'run') return p.restart ? 'pressed restart' : RUN_STATUS[p.status];
  return p.restart ? 'restart' : HUD_STATUS[p.status];
}

function errorFor(kind: FailureKind, message: string, code: string): LobbyError {
  switch (kind) {
    case 'ROOM_FULL':
      return { title: `This lobby is full (${MAX_PLAYERS}/${MAX_PLAYERS})`, detail: 'Ask a friend to make room, or start your own lobby.', action: 'menu' };
    case 'VERSION_MISMATCH':
      return { title: 'Your friend is on a different version', detail: 'Reload to get the latest version, then join again.', action: 'reload' };
    case 'NOT_FOUND':
      return { title: `Room ${code} doesn't exist`, detail: 'Check the code or the link, or create a new room.', action: 'menu' };
    case 'BAD_MESSAGE':
      return { title: 'The room refused this game client', detail: 'Reload the page and try again.', action: 'reload' };
    case 'RATE_LIMITED':
      return { title: 'Too many messages', detail: 'The room disconnected this game. Try again in a moment.', action: 'retry' };
    case 'CONNECTION_LOST':
      return { title: 'Connection lost', detail: "Couldn't reach the room again. Check your connection and try again.", action: 'retry' };
    case 'UNREACHABLE':
      return { title: `Couldn't connect to room ${code}`, detail: message, action: 'retry' };
  }
}

export function lobbyView(s: LobbyState): LobbyView {
  const room = s.room;
  const players = room ? room.players.slice().sort((a, b) => a.id - b.id) : [];
  const me = findPlayer(room, s.you);
  let screen: LobbyScreen;
  if (s.failure) screen = 'error';
  else if (!room || !me) screen = 'connecting';
  else if (room.phase !== 'running') screen = 'lobby';
  else if (hasCar(me)) screen = 'run';
  else if (me.status === 'out') screen = 'out';
  else screen = 'waiting';
  return {
    screen,
    code: s.code,
    reconnecting: !s.failure && s.connection === 'reconnecting',
    me,
    players,
    restart: restartProgress(room, s.you),
    ready: readyProgress(room),
    error: s.failure ? errorFor(s.failure.kind, s.failure.message, s.code) : null,
    notice: s.notice,
  };
}

/** The run to put on the simulation, if the player has a car in a run that isn't applied yet. */
export function runToStart(s: LobbyState, appliedRunId: number): RunInfo | null {
  const room = s.room;
  if (s.failure || !room || room.phase !== 'running' || !room.run) return null;
  if (!hasCar(findPlayer(room, s.you))) return null;
  return room.run.runId === appliedRunId ? null : room.run;
}
