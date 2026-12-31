// The KinDrive network protocol (Phase 2): the contract between the room server (server/) and the
// game client (src/). Control messages are JSON text frames; car state is a fixed 44-byte binary frame.
// Changing anything here is a protocol change: bump PROTOCOL_VERSION.
import type { BombState } from '../game/bomb';
import type { ChaseState } from '../game/chase';
import type { BlindCar, Tap, TeamCar } from '../game/copilot';
import type { RaceChoice } from '../game/race';
import type { LookId } from '../game/characters';
import type { TrafficLevel } from '../traffic/conveyor';
import type { CarId } from '../vehicle/cars';
import type { SkyChoice } from '../world/conditions';

/**
 * 2: Phase 3 (roles, seats, hazards in player records; head frames; denied and event messages).
 * 3: Phase 4 (crash and claim messages and events, run results).
 * 5: Phase 5 (link ids in the hello and the player list, `signal` messages between players).
 * 6: Phase 7 (weather and time of day of the room and its runs; which car every player drives).
 * 7: another road (bends, three lanes a side), another start grid, traffic that changes lanes.
 * 8: Phase 8 (several positions and a head in one message to the room, `deaf`, DAY_FULL, `thrift`).
 * 9: `wreck` (how a crashed car or a hit traffic car really moves on).
 * 10: Race mode (`race` of the room and its runs, `finish`, times at the gate, `raceEnds`, `raced`).
 * 11: another road (tunnels, mountains, tighter bends).
 * 12: Bumping (`bumping` of the room and its runs; between pages, the bump one of them may have missed: bumpMessage.ts).
 * 13: More modes (`mode` of a race choice, `play`, `wins`); another road (room for a gate at 3 km).
 * 14: other cars (four, with new names and sizes of their own); characters (`look` of a player).
 * 16: Co-pilot (`mode` copilot with `cloth` and `taps`, `play.blind`, `teams`, `peek`, `tap`). (15 was never used.)
 * 17: Police chase with spikes (`spikes`, `play.chase.spikes`).
 * 18: Party night (`party` of a race choice), awards (`pass`, `hits` of a result).
 * 19: another car (`m8`): an older page would refuse a room with somebody in it.
 * 20: another car (`scorpio`).
 * 21: How much traffic (`traffic` of the room and its runs); a car state is 6 bytes longer (finer place, orientation and time).
 *     Endless respawns (`endless` of the room and its runs, `far` of a car's new life, `gone`): the same version, it was not in use yet.
 * 22: other cars (`alto`, `wrangler`, `nano`, `ferrari`).
 * 23: Pass the Bomb (`mode` bomb, `play.bomb`, `hit`, `bombed`, `passes`, `held` and `by` of a result) and Two Drivers (`mode` duo,
 *     `play.duo`, the frames with the pedals: pedalFrames.ts, `did` of a crash).
 * 24: other cars (`m4`, `amg`).
 */
export const PROTOCOL_VERSION = 24;

/** Build id: every player in a room must run the same build, because shared traffic must match. */
declare const __KINDRIVE_BUILD__: string | undefined;
export const BUILD_ID: string = typeof __KINDRIVE_BUILD__ === 'string' ? __KINDRIVE_BUILD__ : 'dev';

/** Seed of the shared road. Every client must build the same road (traffic seeds come per run). */
export const ROAD_SEED = 20262201;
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
/** ...and at most this long while a faster car is close behind (Simulation.updateGhost). Inside another car it stays one for as long as it takes. */
export const RESUME_GHOST_MOST_MS = 8000;

export const CAR_STATE_HZ = 20;
export const PING_BURST = 8;
export const PING_BURST_SPACING_MS = 100;
export const PING_INTERVAL_MS = 10000;
/** Two Drivers: so often while it is played. The room misses whoever says nothing for 5 s. */
export const PING_DUO_MS = 2000;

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
/** Server drops head-direction frames beyond this rate per socket (clients send HEAD_STATE_HZ). */
export const MAX_HEAD_STATES_PER_SECOND = 15;

// ---------------------------------------------------------------- room state

/**
 * lobby: in the lobby, no run in progress or between runs;
 * driving: has a car in the current run;
 * paused: driving, but the tab is hidden or the connection dropped (inside DRIVER_GRACE_MS);
 * out: lost the car for this run (grace expired); waits for the next run;
 * waiting: joined while a run was in progress; waits for the next run.
 */
export type PlayerStatus = 'lobby' | 'driving' | 'paused' | 'out' | 'waiting' | 'riding' | 'spectating';

/**
 * What a player wants to be (P3). Chosen in the lobby; passenger and spectator can also be chosen
 * mid-run by anyone who is not driving (waiting, out, riding, spectating).
 * - driver: own car (spawn slot = player id). Only becomes a driver at run start.
 * - passenger: seat `seat` (1..PASSENGER_SEATS) in the car of driver `car` (a player id).
 * - spectator: no car; watches any driver (the target is chosen locally, not stored by the room).
 * Status during a run: driver -> driving/paused/out; passenger -> riding; spectator -> spectating.
 */
export type PlayerRole = 'driver' | 'passenger' | 'spectator';
/** Passenger seats per car (the driver's seat is seat 0 and is never assigned). */
export const PASSENGER_SEATS = 3;

export interface SeatRef {
  /** Player id of the driver whose car it is. */
  car: number;
  /** 1..PASSENGER_SEATS. */
  seat: number;
}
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
  role: PlayerRole;
  /** Set when role is 'passenger'; null otherwise. */
  seat: SeatRef | null;
  /** Hazard lights of this player's car (meaningful for drivers; anyone in the car can toggle them). */
  hazards: boolean;
  /**
   * P5: the link id of the page this player has open: a random u32 the page picks when it loads and sends in its
   * hello. A reload, or somebody else in this slot, has another one; a reconnect of the same page keeps it.
   * Absent: that page makes no direct connections.
   */
  link?: number;
  /** P7: the car this player chose, for the next run they drive in (what they drive now: RunInfo.cars). */
  car: CarId;
  /** Who this player is to look at, from now on. Absent: the driver. */
  look?: LookId;
  /** Runs won in this room since they came (winnersOf in game/race.ts). Absent: none. */
  wins?: number;
  /**
   * Race: their time at the gate in this run, ms: the one that counts (officialMs in game/race.ts). Absent: not there yet, or
   * no race. They keep their car and drive on (status stays driving); a crash after the gate does not change the result.
   */
  finish?: number;
  /** A car that comes back after a crash (endless respawns, co-pilot, police): its newest life. Absent: it has not crashed in this run. */
  back?: ComeBack;
}

/**
 * Life `life` (1, 2, ...) of a car begins at run time `ms`; until then it is not on the road. The one before ended near world z `z`.
 * `far`: not with a crash: a police car that was far behind goes back to the others; or, `with`, to the runner it was right behind as they crashed.
 */
export interface ComeBack {
  life: number;
  ms: number;
  z: number;
  far?: true;
  with?: number;
}

/** From a crash until the car is on the road again. Longer than viewers can lag behind (MAX_PLAYBACK_DELAY_MS): see game/lives.ts. */
export const COME_BACK_MS = 3500;
/** No car comes back more often in one run. */
export const MAX_LIFE = 100_000;
/** And at least this long after the room heard of the crash, so that everybody knows before the first new position. */
export const COME_BACK_LEAD_MS = 700;

/** After this long hidden or out, a player stops counting toward the ready and restart tallies. */
export const AWAY_AFTER_MS = 60_000;

export interface RunInfo {
  /** Increments with every run in this room. */
  runId: number;
  /** Traffic seed (unsigned 32-bit). */
  seed: number;
  /** Server clock (ms since epoch) at which run time is 0. */
  t0: number;
  /** P7: weather and time of day of this run, as the leader had chosen when it started (see world/conditions.ts). */
  sky: SkyChoice;
  /** P7: the car of each slot in this run, chosen when it started (null: nobody was in that slot). */
  cars: (CarId | null)[];
  /** Race or cruise, and how long, as the leader had chosen when it started. */
  race: RaceChoice;
  /** The players' cars can bump into each other in this run, as the leader had chosen when it started. Absent: no. */
  bumping?: boolean;
  /** How full the road is in this run, as the leader had chosen when it started. Absent: normal (always in Co-pilot). Read it with levelOf (game/race.ts). */
  traffic?: TrafficLevel;
  /** Whoever crashes comes back, as often as they like (endlessOf in game/race.ts, worked out when the run starts). Absent: no. */
  endless?: boolean;
}

/**
 * How a run of a mode with rules of its own stands: what changes while it goes on, all of it, so whoever comes in knows it at
 * once. Only the room changes it. Nothing that runs on by itself is in here (every change goes to everybody).
 */
export interface Play {
  /**
   * Last one out (game/lastOut.ts). `at`: the server clock at the next cut (null: there is none any more), `n`: cuts so far,
   * `out`: the slot that went at the last one, `won`: the slot of the last one left (-1: nobody yet).
   */
  cut?: { at: number | null; n: number; out: number; won: number };
  /** Police chase (game/chase.ts): who was police from the start, and who joined them since, when (run time) and by whom. */
  chase?: ChaseState;
  /** Co-pilot (game/copilot.ts): the teams of this run. */
  blind?: BlindCar[];
  /** Pass the Bomb (game/bomb.ts): who has it, since when, until when, and who had it before. */
  bomb?: BombState;
  /** Two Drivers: the teams of this run. (One mode, one field: never together with `blind`.) */
  duo?: TeamCar[];
  /** Two Drivers: player `id` is gone, and at run time `at`, ms, the game stops for everybody unless they are back. */
  stop?: { id: number; at: number };
}

export interface RoomSnapshot {
  code: string;
  phase: RoomPhase;
  players: PlayerInfo[];
  run: RunInfo | null;
  /** Build id of the room creator; joiners must match. */
  build: string;
  /**
   * P4: results of the run that just ended (set when the last driver goes out and the room returns to
   * the lobby; cleared when the next run starts). Absent or null when there are none.
   */
  results?: RunResult[] | null;
  /** P7: weather and time of day of the next run, chosen by the leader. */
  sky: SkyChoice;
  /** Race or cruise for the next run, chosen by the leader. */
  race: RaceChoice;
  /** In the next run the players' cars can bump into each other, chosen by the leader. Absent: no. */
  bumping?: boolean;
  /** How full the road is from the next run on, chosen by the leader. Absent: normal. */
  traffic?: TrafficLevel;
  /** Endless respawns from the next run on, chosen by the leader. Absent: no. Not every mode has them: endlessOf (game/race.ts). */
  endless?: boolean;
  /** What the run in `results` was (with `results`, and absent without). */
  raced?: RaceChoice;
  /** Race, once somebody is through the gate: the server clock at which the run ends at the latest. */
  raceEnds?: number;
  /** The run under way, in a mode with rules of its own. */
  play?: Play;
  /** P8: half of today's free requests are used: whoever sends through the room does it half as often. Absent: no. */
  thrift?: boolean;
}

/**
 * How a driver's run ended. `finished`: through the gate. `late`: still on the road when the race ended. `touched`: touched
 * the traffic in a strict race. Last one out: `cut`, in last place at a cut; `won`, the one who was left.
 * Police chase: `finished`, through the gate as a runner; `caught`, a runner who joined the police then (the time says when);
 * `crashed`, a runner in a chase without respawns; `late`, one still on the way when the time was up; `police`, police from the start.
 * Co-pilot: `alone`, nobody was left to guide. Two Drivers: `stopped`, somebody (`by`) was gone for too long, and with them the game was over for all.
 * Pass the Bomb: `bombed`, it went off in their car; `won` as above, or still in when the time was up.
 */
export type RunOutcome = 'crashed' | 'left' | 'lost' | 'finished' | 'late' | 'touched' | 'cut' | 'won' | 'caught' | 'police' | 'alone' | 'bombed' | 'stopped';

export interface RunResult {
  /** Player id (slot). */
  id: number;
  nickname: string;
  /**
   * Distance driven, metres (world z of the last car state minus the spawn's z; never negative). In a race: the share of
   * their own way (raceShare in game/race.ts) times the race's length, so that it ranks them.
   */
  distance: number;
  /** Time from run time 0 until the driver went out, ms. */
  timeMs: number;
  outcome: RunOutcome;
  /** Race, only with `finished`: the time that counts, ms. The room sends the results of a race in the order of places. */
  raceMs?: number;
  /** Police chase: runners this driver caught (absent: none). */
  catches?: number;
  /** Co-pilot: who else was in the team, the guide first. */
  with?: { id: number; nickname: string }[];
  /** Co-pilot: hearts lost (absent: none). */
  hits?: number;
  /** The closest pass of this driver, cm between the two cars (absent: none that counted). */
  pass?: number;
  /** Pass the Bomb: how often they passed it on (absent: never), the longest they had it, ms (absent: never), and with `bombed` who gave them that one (-1: nobody, they were drawn). */
  passes?: number;
  held?: number;
  by?: number;
}

/** Two Drivers: the two pedals shortly before a crash, 0..100 per cent, and how far the front wheels were turned, -100..100 (left is positive). */
export interface Did { gas: number; brake: number; wheel: number }
export function pickDid(v: unknown): Did | null {
  if (typeof v !== 'object' || v === null) return null;
  const { gas, brake, wheel } = v as Record<string, unknown>;
  return isIntIn(gas, 0, 100) && isIntIn(brake, 0, 100) && isIntIn(wheel, -100, 100) ? { gas, brake, wheel } : null;
}

// ---------------------------------------------------------------- control messages (JSON)

export type ClientMessage =
  | { t: 'hello'; v: number; nickname: string; clientId: string; build: string; link?: number; car?: CarId }
  | { t: 'ready'; ready: boolean }
  | { t: 'restart'; press: boolean }
  /** Police chase: far behind everybody, back to the chase (a new life of the car, without a crash). Pass the Bomb: the bomb car, back behind the nearest of the others. */
  | { t: 'catchUp' }
  /** Police chase: the police lay a strip of spikes ahead of the runner in front, on this lane (0: the outer one). */
  | { t: 'spikes'; lane: number }
  /** Pass the Bomb: our car and that of player `car` touched at run time `runMs`, with a push of so many m/s (`Hit` in game/bomb.ts). `near`: without a direct link, they were on top of each other. */
  | { t: 'hit'; car: number; runMs: number; push: number; near?: true }
  /** Our closest pass in this run so far, cm between the two cars: for the awards. */
  | { t: 'pass'; cm: number }
  | { t: 'ping'; t1: number }
  | { t: 'pause'; paused: boolean }
  /**
   * Choose a role (P3). 'driver' only in the lobby. 'passenger' needs `seat`: a free seat in the car of
   * a player whose role is driver (mid-run: whose status is driving or paused). Refused requests get a
   * `denied` reply and change nothing.
   */
  | { t: 'role'; role: PlayerRole; seat?: SeatRef }
  /** A driver gives up the car mid-run: status becomes out; their passengers become spectators. `away`: the page does it by itself, since nobody is at the wheel. */
  | { t: 'leaveCar'; away?: true }
  /**
   * The leader removes player `id` from the lobby (an idle friend must not block the start for ever).
   * Ignored from anyone else, during a run, and for the leader's own id. They may join again.
   */
  | { t: 'remove'; id: number }
  /** P7: weather and time of day from the next run on. Only the leader's counts. */
  | { t: 'sky'; sky: SkyChoice }
  /** Race or cruise from the next run on. Only the leader's counts. */
  | { t: 'race'; race: RaceChoice }
  /** Whether the players' cars can bump into each other, from the next run on. Only the leader's counts. */
  | { t: 'bumping'; bumping: boolean }
  /** How full the road is, from the next run on. Only the leader's counts. */
  | { t: 'traffic'; traffic: TrafficLevel }
  /** Endless respawns, from the next run on. Only the leader's counts. */
  | { t: 'endless'; endless: boolean }
  /**
   * Race: the sender's car drove through the gate at run time `runMs`. Accepted once per run from a driver on the road
   * whose newest position in the room is at the gate (the page sends that position first).
   */
  | { t: 'finish'; runMs: number }
  /** Strict race: the sender's car touched the traffic. Said a moment after, if that was not a crash. The driver goes out. */
  | { t: 'touch' }
  /** P7: the car this player drives from the next run on. */
  | { t: 'car'; car: CarId }
  /** Who this player is to look at. */
  | { t: 'look'; look: LookId }
  /** Co-pilot, in the lobby: everybody into teams, nobody alone (teamsFor in game/copilot.ts). Anybody may ask for it. */
  | { t: 'teams' }
  /** Co-pilot: the sender, who drives blind, wipes the glass at run time `runMs`. Once in a run. */
  | { t: 'peek'; runMs: number }
  /** Co-pilot: the sender, who guides, taps the driver's shoulder (over the room where there is no direct link). */
  | { t: 'tap'; way: Tap }
  /** Sound the horn of the car you drive or ride in (one short honk; rate-limited by the server). */
  | { t: 'horn' }
  /** Hazard lights of the car you drive or ride in. */
  | { t: 'hazards'; on: boolean }
  /**
   * P4: the driver's own car crashed (hard crash: everyone in it is ejected). Accepted once per life of the car from a
   * driver whose status is driving or paused, at or after run time 0. The driver goes out and the car's
   * passengers become spectators, unless the car comes back (`back` of the player); everyone gets a `crash` event. `after`: how the car moved on right after the
   * impact (absent when not known), for the wreck on the other screens.
   */
  | { t: 'crash'; runMs: number; state: CrashReport; after?: BodyMotion; /** Which life of the car ended (absent: the first). */ life?: number; /** Two Drivers. */ did?: Did }
  /**
   * P4: the sender's car hit scheduled traffic car `id` (from the traffic schedule). The first claim the
   * room receives for an id in a run wins; later ones are ignored. Everyone gets a `claim` event: the
   * winner keeps simulating the wreck, everyone else removes that car from the schedule and shows it as a
   * ghost wreck coasting from `state`.
   */
  | { t: 'claim'; id: number; runMs: number; state: BodyState }
  /**
   * How a wreck the sender simulates really moves on: traffic car `id` it claimed, or its own crashed car (-1). At most
   * MAX_WRECK_NOTES for each, within WRECK_NOTES_FOR_MS of the crash; also after the run has ended with that crash.
   */
  | { t: 'wreck'; id: number; runMs: number; state: BodyState }
  /**
   * P5: an introduction (WebRTC signalling) for the page with link id `link` in slot `to`. The room passes it on
   * as `signal` with the sender's slot and link id, if that page is still the one connected there. It must be
   * written with `t` first (SIGNAL_PREFIX): the room gives these messages their own size and rate limits.
   */
  | { t: 'signal'; to: number; link: number; d: SignalData };

/**
 * What two pages tell each other to connect. `n` numbers the attempt (the offering side counts up), so that what
 * is left of an earlier attempt is recognised.
 * - offer, answer: the session description; ice: network candidates (several per message);
 * - echo, back: the round trip through the room, for pairs that have no direct connection;
 * - deaf: your frames no longer reach me directly (said through the room, because the link is what broke).
 */
export type SignalData =
  | { k: 'offer' | 'answer'; n: number; sdp: string }
  | { k: 'ice'; n: number; c: SignalCandidate[] }
  | { k: 'echo' | 'back' | 'deaf'; n: number };

/** One ICE candidate: its line, and the media section it belongs to. */
export interface SignalCandidate { s: string; mid: string | null; line: number | null }

/** Every signal message starts with this (JSON.stringify keeps the order of `{ t: 'signal', ... }`). */
export const SIGNAL_PREFIX = '{"t":"signal"';
/** Longest signal message (UTF-8 bytes); longer ones are dropped. An offer with 3 candidates is about 930. */
export const MAX_SIGNAL_BYTES = 4096;
export const MAX_SIGNAL_CANDIDATES = 8;
const MAX_CANDIDATE_CHARS = 512;
const MAX_MID_CHARS = 32;
const MAX_LINK_ID = 0xffffffff;
const MAX_ATTEMPT = 1e9;
const SDP_CHARS = /^[ -~\r\n]+$/;
const PRINTABLE = /^[ -~]*$/;

const isIntIn = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/** A page's link id: an unsigned 32-bit integer. */
export function isLinkId(v: unknown): v is number {
  return isIntIn(v, 0, MAX_LINK_ID);
}

function pickCandidate(v: unknown): SignalCandidate | null {
  if (typeof v !== 'object' || v === null) return null;
  const { s, mid, line } = v as Record<string, unknown>;
  if (typeof s !== 'string' || s.length > MAX_CANDIDATE_CHARS || !PRINTABLE.test(s)) return null;
  if (mid !== null && (typeof mid !== 'string' || mid.length > MAX_MID_CHARS || !PRINTABLE.test(mid))) return null;
  if (line !== null && !isIntIn(line, 0, 255)) return null;
  return { s, mid, line };
}

/** A fresh copy of a well-formed SignalData (only the known fields), or null (used by the room and the client). */
export function pickSignalData(v: unknown): SignalData | null {
  if (typeof v !== 'object' || v === null) return null;
  const { k, n, sdp, c } = v as Record<string, unknown>;
  if (!isIntIn(n, 0, MAX_ATTEMPT)) return null;
  switch (k) {
    case 'offer':
    case 'answer':
      return typeof sdp === 'string' && sdp.length <= MAX_SIGNAL_BYTES && SDP_CHARS.test(sdp) ? { k, n, sdp } : null;
    case 'ice': {
      if (!Array.isArray(c) || c.length < 1 || c.length > MAX_SIGNAL_CANDIDATES) return null;
      const list: SignalCandidate[] = [];
      for (const raw of c) {
        const one = pickCandidate(raw);
        if (!one) return null;
        list.push(one);
      }
      return { k, n, c: list };
    }
    case 'echo':
    case 'back':
    case 'deaf':
      return { k, n };
    default:
      return null;
  }
}

/** DAY_FULL: the free plan's requests for today are nearly used up; nobody new is let in until midnight UTC. */
export type ErrorCode = 'ROOM_FULL' | 'VERSION_MISMATCH' | 'BAD_MESSAGE' | 'NOT_FOUND' | 'RATE_LIMITED' | 'REMOVED' | 'DAY_FULL';

/** Why a role request was refused. */
export type DeniedReason = 'seat-taken' | 'no-such-car' | 'not-now';

export type ServerMessage =
  /** Sent once after a valid hello. `now` is the server clock at send time. */
  | { t: 'welcome'; you: number; room: RoomSnapshot; now: number }
  /** Sent to everyone whenever roster, readiness, statuses, phase or run change. */
  | { t: 'room'; room: RoomSnapshot }
  /** t2: server clock when the ping was handled. */
  | { t: 'pong'; t1: number; t2: number }
  /** Sent before the server closes the socket (or for a rejected message). */
  | { t: 'error'; code: ErrorCode; message: string }
  /** A role request was refused (sent only to the requester). */
  | { t: 'denied'; reason: DeniedReason }
  /**
   * A one-off event for everyone in the room. `at` is the server clock (ms since epoch) when it
   * happened, so passengers and spectators, who watch the world slightly in the past, can play it at
   * the matching moment. horn: the car of driver `car` honked (`by` = who pressed it).
   */
  | { t: 'event'; kind: 'horn'; car: number; by: number; at: number }
  /** Co-pilot: the guide of car `car` taps the driver's shoulder. Only the driver gets it. */
  | { t: 'event'; kind: 'tap'; car: number; way: Tap; at: number }
  /**
   * P4: driver `car` crashed at run time `runMs`. `seed` (u32, from the room) seeds every occupant's launch
   * (see src/game/eject.ts) so all clients start the ragdolls identically. `occupants`: player ids in the
   * car at the crash, driver first, then passengers in seat order (`seats[i]` is occupant i's seat).
   * `after`: the reporter's, left out by the room when it cannot be. Whoever joins or reloads during a run
   * gets this run's crash and claim events again, right after the welcome.
   */
  | { t: 'event'; kind: 'crash'; car: number; at: number; runMs: number; state: CrashReport; after?: BodyMotion; seed: number;
      occupants: number[]; seats: number[]; life?: number; did?: Did }
  /** P4: traffic car `id` was claimed by player `by` (the first claim for it this run). */
  | { t: 'event'; kind: 'claim'; id: number; by: number; at: number; runMs: number; state: BodyState }
  /**
   * Traffic cars that were hit in this run and whose wrecks are gone: after a welcome all of them (their players are back on the road
   * since), and at any time those that make room for newer ones. They have left the schedule for good. At most MAX_GONE_IDS a message.
   */
  | { t: 'event'; kind: 'gone'; ids: number[]; at: number }
  /** Traffic car `id`, or (-1) the crashed car of player `by`, is here and moves like this at `runMs`. */
  | { t: 'event'; kind: 'wreck'; id: number; by: number; at: number; runMs: number; state: BodyState }
  /** P5: an introduction from the page with link id `link` in slot `from` (both written by the room). */
  | { t: 'signal'; from: number; link: number; d: SignalData };

/** WebSocket close codes the server uses (4000-4999 are application codes). */
export const CLOSE_CODES: Record<ErrorCode, number> = {
  ROOM_FULL: 4001,
  VERSION_MISMATCH: 4002,
  BAD_MESSAGE: 4003,
  NOT_FOUND: 4004,
  RATE_LIMITED: 4005,
  REMOVED: 4006,
  DAY_FULL: 4007,
};

// ---------------------------------------------------------------- car state (binary, little-endian)

export const CAR_STATE_TYPE = 1;
export const CAR_STATE_BYTES = 44;

/**
 * Byte layout (offsets in bytes):
 *  0     u8   message type = CAR_STATE_TYPE
 *  1..4  i32  run time of the sample in ms (session time minus run t0)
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
 * What the rounding above left (whoever watches a car sits in it or right behind it: there a centimetre of height or a
 * sixth of a degree is a jolt of some pixels, and a millisecond at 110 km/h is 3 cm):
 * 38..39 u16  orientation: the same three components, 5 bits each (bits 10-14, 5-9, 0-4), 32nds of a step, 16 = none
 * 40..42 3x i8 x, z, y in 256ths of a centimetre
 * 43     i8   run time in 256ths of a millisecond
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

// ---------------------------------------------------------------- head direction (binary, P3)

export const HEAD_STATE_TYPE = 2;
export const HEAD_STATE_BYTES = 4;
/** Clients send their head direction this often while in a run (any role except spectator). */
export const HEAD_STATE_HZ = 10;

/**
 * Byte layout:
 *  0  u8  message type = HEAD_STATE_TYPE
 *  1  u8  playerId (the server overwrites it with the sender's slot before relaying)
 *  2  i8  yaw relative to the car's forward axis, radians * 127 / PI (positive = left)
 *  3  i8  pitch, radians * 127 / (PI / 2) (positive = up)
 * The server relays it to everyone else in the room, like car state. Malformed frames are dropped.
 */

// ---------------------------------------------------------------- bundles (binary, client to server, P8)

/**
 * A binary message to the room is one or more of the frames above, one after the other: every message is billed the
 * same, however long. At most this many positions, and a head. The room takes them apart and relays them one by one.
 */
export const MAX_BUNDLE_CARS = 5;
export const MAX_BUNDLE_BYTES = MAX_BUNDLE_CARS * CAR_STATE_BYTES + HEAD_STATE_BYTES;
/** Server closes a socket that keeps sending more binary messages than this a second (a client sends at most 10 to 20). */
export const MAX_BINARY_PER_SECOND = 40;

// ---------------------------------------------------------------- crashes, claims, results (P4)

/** World z where spawn slots start (spawnSlot zOffsets are relative to it), metres. */
export const RUN_START_Z = 20;
/** A traffic id is an unsigned 32-bit integer from the schedule. */
export const MAX_TRAFFIC_ID = 0xffffffff;
/** At most so many `wreck` messages about one wreck, and only for so long after its crash or claim. */
export const MAX_WRECK_NOTES = 24;
export const WRECK_NOTES_FOR_MS = 60_000;
/** The room keeps at most this many claims whose wrecks still lie there (later ones are ignored). */
export const MAX_CLAIMS_PER_RUN = 256;
/** And so many of one driver in one life of their car. When they hit another one the room lets the oldest go and says so (Room.claim); the car stays off the schedule. */
export const MAX_CLAIMS_PER_DRIVER = 32;
/** And of all others only which cars they were, the newest ones: nobody is near the older ones any more. */
export const MAX_GONE_IDS = 1000;
/** Crash detection is off this long after run time 0 (spawn settling, countdown bumps). */
export const CRASH_DETECT_GRACE_MS = 2000;
/** The crash menu (ride with / spectate) opens this long after your crash, after the ragdoll camera. */
export const CRASH_MENU_DELAY_MS = 3000;
/** After the last driver goes out, clients keep watching this long before showing the results. */
export const RESULTS_DELAY_MS = 3000;
/** Validation bounds for reported states. */
export const MAX_REPORTED_SPEED = 150; // m/s
export const MAX_REPORTED_SPIN = 100; // rad/s
export const MAX_REPORTED_COORD = 1e7; // m

/** A body at an instant: world position (m), rotation (unit quaternion), velocity (m/s), spin (rad/s). */
export interface BodyState {
  px: number; py: number; pz: number;
  qx: number; qy: number; qz: number; qw: number;
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
}

/** A crash: the car's state just before the impact, and the unit impact direction (car toward obstacle). */
export interface CrashReport extends BodyState {
  dx: number; dy: number; dz: number;
}

/** How a car moves right after an impact: velocity (m/s) and yaw rate (rad/s). */
export interface BodyMotion {
  vx: number; vy: number; vz: number;
  wy: number;
}

export function isBodyMotion(v: unknown): v is BodyMotion {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  const n = (k: string, lim: number) => typeof o[k] === 'number' && Number.isFinite(o[k]) && Math.abs(o[k] as number) <= lim;
  return n('vx', MAX_REPORTED_SPEED) && n('vy', MAX_REPORTED_SPEED) && n('vz', MAX_REPORTED_SPEED) && n('wy', MAX_REPORTED_SPIN);
}

export function pickBodyMotion(v: BodyMotion): BodyMotion {
  return { vx: v.vx, vy: v.vy, vz: v.vz, wy: v.wy };
}

/** Whether a value is a well-formed BodyState within the protocol's bounds (used by server and client). */
export function isBodyState(v: unknown): v is BodyState {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  const n = (k: string, lim: number) => typeof o[k] === 'number' && Number.isFinite(o[k]) && Math.abs(o[k] as number) <= lim;
  if (!n('px', MAX_REPORTED_COORD) || !n('py', MAX_REPORTED_COORD) || !n('pz', MAX_REPORTED_COORD)) return false;
  if (!n('qx', 1.5) || !n('qy', 1.5) || !n('qz', 1.5) || !n('qw', 1.5)) return false;
  const q = Math.hypot(o.qx as number, o.qy as number, o.qz as number, o.qw as number);
  if (q < 0.5 || q > 1.5) return false;
  if (!n('vx', MAX_REPORTED_SPEED) || !n('vy', MAX_REPORTED_SPEED) || !n('vz', MAX_REPORTED_SPEED)) return false;
  return n('wx', MAX_REPORTED_SPIN) && n('wy', MAX_REPORTED_SPIN) && n('wz', MAX_REPORTED_SPIN);
}

export function isCrashReport(v: unknown): v is CrashReport {
  if (!isBodyState(v)) return false;
  const o = v as unknown as Record<string, unknown>;
  const n = (k: string) => typeof o[k] === 'number' && Number.isFinite(o[k]) && Math.abs(o[k] as number) <= 1.5;
  if (!n('dx') || !n('dy') || !n('dz')) return false;
  const d = Math.hypot(o.dx as number, o.dy as number, o.dz as number);
  return d >= 0.5 && d <= 1.5;
}

/** Copy only the BodyState fields (drops anything else an untrusted object carried). */
export function pickBodyState(v: BodyState): BodyState {
  return { px: v.px, py: v.py, pz: v.pz, qx: v.qx, qy: v.qy, qz: v.qz, qw: v.qw, vx: v.vx, vy: v.vy, vz: v.vz, wx: v.wx, wy: v.wy, wz: v.wz };
}

export function pickCrashReport(v: CrashReport): CrashReport {
  return { ...pickBodyState(v), dx: v.dx, dy: v.dy, dz: v.dz };
}

// ---------------------------------------------------------------- HTTP API

/** GET: { open, rooms }: whether players and new rooms are let in right now (kept for half a minute). */
export const API_STATUS = '/api/status';
/** POST: creates a room, returns { code }. */
export const API_CREATE_ROOM = '/api/rooms';
/** WebSocket endpoint for a room: `${WS_PATH_PREFIX}${code}`. */
export const WS_PATH_PREFIX = '/ws/';
/** Shareable link to a room: `${ROOM_LINK_PREFIX}${code}` (served by the single-page app). */
export const ROOM_LINK_PREFIX = '/r/';

/** Spawn layout for slot 0..7: lanes 1, 2, 0, then the next rows, 12 m behind each other. */
export function spawnSlot(slot: number): { lane: number; zOffset: number } {
  const lanes = [1, 2, 0];
  return { lane: lanes[slot % 3], zOffset: -12 * Math.floor(slot / 3) };
}
