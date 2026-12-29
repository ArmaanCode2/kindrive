// Lobby logic as a pure reducer: connection events and server messages in, one state out, plus
// selectors that turn the state into what the lobby screens show. No DOM here; the screens in
// lobbyScreen.ts and runHud.ts only render a LobbyView. The reducer returns the same object when an
// action changes nothing, so the UI can skip re-rendering with a cheap identity check.
import type { ConnectionState } from '../net/contracts';
import {
  BUILD_ID, MAX_PLAYERS, PASSENGER_SEATS, type DeniedReason, type ErrorCode, type PlayerInfo, type PlayerRole,
  type RoomSnapshot, type RunInfo, type ServerMessage,
} from '../net/protocol';
import { hasTeams, modeOf, sameRace, type RaceChoice } from '../game/race';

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
  /** Why the last role request was refused (P3); cleared by the next request. */
  readonly denied: DeniedReason | null;
  /**
   * The role this player goes back to at every new run: their lobby choice, or "driver" asked for
   * mid-run ("drive next run"). Mid-run seats and spectating last for that run only. The room only
   * reports the current role, so this is tracked here; null when unknown (joined or reloaded mid-run).
   */
  readonly standingRole: PlayerRole | null;
}

export type LobbyAction =
  | { type: 'connection'; state: ConnectionState }
  | { type: 'message'; msg: ServerMessage }
  | { type: 'fatal'; code: ErrorCode; message: string }
  /** The session could not even start (e.g. the connection factory threw). */
  | { type: 'failed'; message: string }
  /** A role request went out: forget the previous refusal; mid-run, "driver" sets the standing role. */
  | { type: 'roleRequested'; role?: PlayerRole };

/**
 * Join-time refusals: always the end of the session, even when they arrive as an error message rather
 * than through onFatal. (BAD_MESSAGE and RATE_LIMITED can reject a single message; if the server closes
 * the socket over them, the connection reports that through onFatal.)
 */
const FATAL_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['ROOM_FULL', 'VERSION_MISMATCH', 'NOT_FOUND', 'REMOVED', 'DAY_FULL']);

export function initialLobbyState(code: string): LobbyState {
  return {
    code, connection: 'connecting', you: -1, room: null, failure: null, notice: null, wasOpen: false, denied: null, standingRole: null,
  };
}

/** In the lobby the current role is the standing one; during a run it is kept as it was. */
function standingFrom(s: LobbyState, room: RoomSnapshot, you: number): PlayerRole | null {
  if (room.phase !== 'lobby') return s.standingRole;
  return findPlayer(room, you)?.role ?? s.standingRole;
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
    case 'roleRequested': {
      const standingRole = a.role === 'driver' && s.room?.phase === 'running' ? 'driver' : s.standingRole;
      return s.denied === null && standingRole === s.standingRole ? s : { ...s, denied: null, standingRole };
    }
    case 'message': {
      const m = a.msg;
      if (m.t === 'welcome') {
        if (m.room.build !== BUILD_ID) {
          return { ...s, you: m.you, room: m.room, failure: { kind: 'VERSION_MISMATCH', message: 'Different build.' } };
        }
        return { ...s, you: m.you, room: m.room, notice: null, standingRole: standingFrom(s, m.room, m.you) };
      }
      if (m.t === 'room') {
        if (m.room === s.room) return s;
        // A refusal is about the phase it happened in: forget it when a run starts or ends.
        const denied = s.room && s.room.phase !== m.room.phase ? null : s.denied;
        return { ...s, room: m.room, standingRole: standingFrom(s, m.room, s.you), denied };
      }
      if (m.t === 'error') {
        if (FATAL_CODES.has(m.code)) return { ...s, failure: { kind: m.code, message: m.message } };
        return m.message === s.notice ? s : { ...s, notice: m.message };
      }
      if (m.t === 'denied') return m.reason === s.denied ? s : { ...s, denied: m.reason };
      return s; // pong: the connection feeds the clock; events: the session plays them
    }
  }
}

// ---------------------------------------------------------------- selectors

export type LobbyScreen = 'connecting' | 'lobby' | 'run' | 'waiting' | 'out' | 'error';

/**
 * During a run every player has the run screen (run HUD, Esc run menu), whatever their part: driving,
 * riding, spectating, out or waiting. The lobby panel shows only connecting, lobby and error.
 */
export function isRunScreen(screen: LobbyScreen): boolean {
  return screen === 'run' || screen === 'out' || screen === 'waiting';
}

export interface RestartProgress {
  pressed: number;
  /** Connected players (disconnected players don't count). */
  total: number;
  youPressed: boolean;
  /** Nicknames of connected players who haven't pressed. */
  waitingFor: string[];
  /**
   * Everyone counted has pressed and the run has not restarted yet: no one is set to drive the next run, or the room
   * waits a few seconds because the last start was only just before.
   */
  blocked: boolean;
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
  /** Why the last role request was refused, as a short sentence (null: nothing to say). */
  denied: string | null;
  /** What the player can switch to (role picker, run menu); null before the welcome or after a failure. */
  choices: RoleChoices | null;
  /** We lead the room and are in its lobby: we may remove others (an idle one would block the start). */
  canRemove: boolean;
  room: RoomSnapshot | null;
}

const DENIED_TEXT: Record<DeniedReason, string> = {
  'seat-taken': 'That seat was just taken. Pick another one.',
  'no-such-car': 'That car is not in the run any more.',
  'not-now': "That can't be changed during a run.",
};

/** Seat names, index = seat number (0 is the driver's; left-hand drive, so the driver sits on the left). */
export const SEAT_NAMES = ['Driver', 'Front', 'Rear left', 'Rear right'] as const;

export interface SeatChoice {
  /** 1..PASSENGER_SEATS. */
  seat: number;
  name: string;
  /** Nickname of whoever sits there, or null if free. */
  takenBy: string | null;
  /** Your own seat. */
  mine: boolean;
}

export interface CarChoice {
  /** Player id of the driver (whose car it is). */
  driver: number;
  nickname: string;
  seats: SeatChoice[];
}

export interface RoleChoices {
  /** Current role. */
  role: PlayerRole;
  /** "Drive my own car" is offered (lobby only: drivers join at the start of a run). */
  canDrive: boolean;
  /** Seats and spectating are offered (not to a driver who has a car in the run). */
  canRide: boolean;
  /** Mid-run driver: "Leave car" is offered. */
  canLeaveCar: boolean;
  /** Mid-run, without a car: "Drive next run" is offered. */
  canDriveNext: boolean;
  /** "Drive next run" has been chosen (or driving is the lobby choice): show it selected. */
  drivesNext: boolean;
  /** Cars with seats to offer, by driver id: lobby drivers, or cars on the road during a run. */
  cars: CarChoice[];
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
  return { pressed, total, youPressed, waitingFor, blocked: total > 0 && pressed === total };
}

export function restartText(p: RestartProgress): string {
  // (The room may only be waiting out the gap between two starts, and who drives next is not in the snapshot.)
  if (p.blocked) return 'Everyone pressed restart. If it does not start in a few seconds, someone has to drive next run (Esc: Drive next run)';
  return `${p.pressed} of ${p.total} pressed restart`;
}

/** The leader has picked something else for the next run than what is being played (null: more of the same). */
export function nextChoice(room: RoomSnapshot | null): Readonly<RaceChoice> | null {
  return room?.phase === 'running' && room.run && !sameRace(room.race, room.run.race) ? room.race : null;
}

export interface ReadyProgress {
  ready: number;
  /** Players who count (connected, not away). */
  total: number;
  /** Nicknames of counted players who aren't ready. */
  waitingFor: string[];
  /**
   * Everyone counted is ready, but nobody picked "Drive my own car": the run cannot start. (With a driver it starts by
   * itself, a few seconds later if the last run began only just before.)
   */
  blocked: boolean;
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
  const teams = hasTeams(modeOf(room.race)); // (the driver of a team is away: the start gives the wheel to somebody who is here)
  const driver = room.players.some((p) => counts(p) && (p.role === 'driver' || (teams && p.role === 'passenger')));
  return { ready, total, waitingFor, blocked: total > 0 && ready === total && !driver };
}

export function readyText(p: ReadyProgress): string {
  if (p.blocked) return 'Everyone is ready, but someone has to drive: pick "Drive my own car"';
  return `${p.ready} of ${p.total} ready`;
}

/**
 * What the lobby waits for, seen by `you`, in one line above its buttons; empty: for nothing that needs a word. `here`: how many
 * are connected.
 */
export function waitLine(p: ReadyProgress | null, me: PlayerInfo | null, here: number): string {
  if (!p || !me) return '';
  if (p.blocked) return readyText(p);
  if (here < 2) return me.ready ? '' : 'Nobody else is here yet. Send the link.';
  if (!me.ready) return counts(me) && p.ready > 0 && p.total - p.ready === 1 ? 'Everybody waits for you.' : ''; // (not while the others are only away)
  if (p.waitingFor.length === 0) return '';
  return p.waitingFor.length > 3 ? `Waiting for ${p.waitingFor.length} players.` : `Waiting for ${p.waitingFor.join(', ')}.`;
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

/** When the free server is there again: midnight UTC, in this player's time. */
export function opensAgain(now = Date.now()): string {
  const at = new Date((Math.floor(now / 86_400_000) + 1) * 86_400_000), left = Math.max(1, Math.round((at.getTime() - now) / 60_000));
  const time = at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), wait = left < 60 ? `${left} min` : `${Math.floor(left / 60)} h ${left % 60} min`;
  return `The free game server opens again at ${time}, in ${wait}.`;
}

function errorFor(kind: FailureKind, message: string, code: string): LobbyError {
  switch (kind) {
    case 'ROOM_FULL':
      return { title: `This lobby is full (${MAX_PLAYERS}/${MAX_PLAYERS})`, detail: 'Ask a friend to make room, or start your own lobby.', action: 'menu' };
    case 'VERSION_MISMATCH':
      // The page itself cannot tell which side is the old one: the text covers both.
      return { title: 'This room is on a different version', detail: 'Reload this page. If you still see this, your friends have the older version open: ask them to reload their page too.', action: 'reload' };
    case 'NOT_FOUND':
      return { title: `Room ${code} doesn't exist`, detail: 'Check the code or the link, or create a new room.', action: 'menu' };
    case 'BAD_MESSAGE':
      return { title: 'The room refused this game client', detail: 'Reload the page and try again.', action: 'reload' };
    case 'RATE_LIMITED':
      return { title: 'Too many messages', detail: 'The room disconnected this game. Try again in a moment.', action: 'retry' };
    case 'REMOVED':
      return { title: 'You were removed from the room', detail: 'The room leader removed you. You can join again with the link, or start your own room.', action: 'menu' };
    case 'DAY_FULL':
      return { title: 'KinDrive is full for today', detail: `${opensAgain()} Until then you can drive alone from the menu.`, action: 'menu' };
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
  else if (hasCar(me) || me.status === 'riding' || me.status === 'spectating') screen = 'run';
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
    denied: s.denied ? DENIED_TEXT[s.denied] : null,
    choices: s.failure ? null : roleChoices(room, s.you, s.standingRole),
    canRemove: screen === 'lobby' && !!me?.leader,
    room,
  };
}

/** A car that can take passengers: lobby, a connected player whose role is driver; mid-run, a car on the road. */
function offersSeats(room: RoomSnapshot, p: PlayerInfo): boolean {
  return room.phase === 'running' ? hasCar(p) : p.role === 'driver' && p.connected;
}

/** Who sits in seat `seat` of driver `car`'s car (role passenger), or null. */
export function seatTaker(room: RoomSnapshot, car: number, seat: number): PlayerInfo | null {
  for (const p of room.players) {
    if (p.role === 'passenger' && p.seat && p.seat.car === car && p.seat.seat === seat) return p;
  }
  return null;
}

/** What the player can switch to: drive (lobby), a free seat in another driver's car, spectate, leave car. */
export function roleChoices(room: RoomSnapshot | null, you: number, standingRole: PlayerRole | null = null): RoleChoices | null {
  const me = findPlayer(room, you);
  if (!room || !me) return null;
  const running = room.phase === 'running';
  const driving = running && hasCar(me);
  const cars: CarChoice[] = [];
  if (!driving) {
    const sorted = room.players.slice().sort((a, b) => a.id - b.id);
    for (const p of sorted) {
      if (p.id === you || !offersSeats(room, p)) continue;
      const seats: SeatChoice[] = [];
      for (let n = 1; n <= PASSENGER_SEATS; n++) {
        const taker = seatTaker(room, p.id, n);
        seats.push({ seat: n, name: SEAT_NAMES[n], takenBy: taker ? taker.nickname : null, mine: taker?.id === you });
      }
      cars.push({ driver: p.id, nickname: p.nickname, seats });
    }
  }
  return {
    role: me.role, canDrive: !running, canRide: !driving, canLeaveCar: driving, canDriveNext: running && !driving,
    // (Who came in the middle of a run and has chosen nothing gets a car in the next one.)
    drivesNext: standingRole === 'driver' || (standingRole === null && running && me.status === 'waiting'), cars,
  };
}

/** "drives", "rides with Ann", "watches": a player's chosen role for the rosters. */
export function roleText(room: RoomSnapshot | null, p: PlayerInfo): string {
  if (p.role === 'spectator') return 'watches';
  if (p.role === 'passenger') {
    const driver = p.seat ? findPlayer(room, p.seat.car) : null;
    return driver ? `rides with ${driver.nickname}` : 'rides';
  }
  return 'drives';
}

/**
 * How this client takes part in the current run (P3):
 * - drive: has a car (driving or paused); the own simulation runs at the present time;
 * - ride: a passenger in a car on the road; the world is drawn on the delayed playback timeline;
 * - spectate: watching any driver on the playback timeline (spectators, out, waiting for a seat);
 * - none: no run (lobby), not welcomed yet, or the session failed.
 */
export type ViewMode = 'none' | 'drive' | 'ride' | 'spectate';

export function viewModeOf(s: LobbyState): ViewMode {
  const room = s.room;
  if (s.failure || !room || room.phase !== 'running' || !room.run) return 'none';
  const me = findPlayer(room, s.you);
  if (!me) return 'none';
  if (hasCar(me)) return 'drive';
  if (me.status === 'riding' && me.seat && hasCar(findPlayer(room, me.seat.car))) return 'ride';
  return me.status === 'lobby' ? 'none' : 'spectate';
}

/** The run to put on the simulation, if the player has a car in a run that isn't applied yet. */
export function runToStart(s: LobbyState, appliedRunId: number): RunInfo | null {
  const room = s.room;
  if (s.failure || !room || room.phase !== 'running' || !room.run) return null;
  if (!hasCar(findPlayer(room, s.you))) return null;
  return room.run.runId === appliedRunId ? null : room.run;
}
