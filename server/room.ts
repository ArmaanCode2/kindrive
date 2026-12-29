// Pure room logic of the KinDrive room server (Phases 2 to 4). No Cloudflare types: the Durable
// Object adapter (worker.ts) injects the clock, randomness, storage and the sockets. Every client frame
// is untrusted until validated here.
//
// Expiries (driver grace, seat hold, hello timeout, empty-room TTL) are checked lazily at the start of
// every event; nextDeadline() tells the adapter when to set an alarm for a room where nobody talks.
//
// Phase 3: roles (driver, passenger in a seat of a driver's car, spectator), leaving the car, horn
// events, hazard lights, head-direction relay, and each slot's last car-state frame, sent to a player
// right after a welcome during a run (a driver who reloads gets the car back where it was).
//
// Phase 4: crashes (an event with the room's ejection seed and the car's occupants; the driver goes
// out, the passengers spectate), traffic claims (the first claim per traffic id per run wins), and
// run results (distance, time and outcome of every driver of the run, in the snapshot after it ends).
//
// Phase 5: introductions. Pages pass WebRTC offers, answers and candidates to one another through the room
// (`signal`), addressed by slot and link id. They have their own size and rate limits, and what they say
// (network addresses among it) is never stored, logged or shown to anybody else.
//
// Race mode (rules shared with the pages: src/game/race.ts): the leader's choice, written into a run when it starts; the
// moment a driver goes through the gate (that result stands, they drive on); touches in a strict race; and the end of the
// race, a deadline of its own, because the last ones on the road may take for ever.
// Co-pilot (src/game/copilot.ts): who sits where, how many hearts a team has left, its one peek, taps on the driver's shoulder
// passed on, and what becomes of a team whose guide has gone.
// Bumping (the players' cars can touch) is only a choice here: the leader's, written into a run when it starts. What a
// bump does is worked out by the pages, each for its own car. How much traffic there is, is the same kind of choice.
// Endless respawns are one, too (endlessOf in src/game/race.ts): whoever crashes keeps their car and is on the road again a
// moment later (`down`), in the next life of the car.
// Pass the Bomb (src/game/bomb.ts; what stands by itself: bombRules.ts): who has the bomb, what a hit makes of it, and when it goes off.
import {
  AWAY_AFTER_MS, CAR_STATE_BYTES, CAR_STATE_HZ, CAR_STATE_TYPE, CLOSE_CODES, DRIVER_GRACE_MS, HEAD_STATE_BYTES, HEAD_STATE_TYPE,
  MAX_CAR_STATES_PER_SECOND, MAX_CLAIMS_PER_DRIVER, MAX_CLAIMS_PER_RUN, MAX_CONTROL_BYTES, MAX_SIGNAL_BYTES, SIGNAL_PREFIX, isLinkId, pickSignalData, MAX_CONTROLS_PER_SECOND, MAX_HEAD_STATES_PER_SECOND,
  MAX_BINARY_PER_SECOND, MAX_BUNDLE_BYTES, MAX_PLAYERS, MAX_REPORTED_COORD, MAX_REPORTED_SPEED, MAX_TRAFFIC_ID, MAX_WRECK_NOTES, PASSENGER_SEATS, PROTOCOL_VERSION, ROOM_CODE_PATTERN, RUN_START_Z,
  SEAT_HOLD_MS, START_DELAY_MS, isBodyMotion, isBodyState, isBuild, isClientId, isCrashReport, pickBodyMotion, pickBodyState, pickCrashReport,
  pickDid, sanitizeNickname, spawnSlot, WRECK_NOTES_FOR_MS, COME_BACK_LEAD_MS, COME_BACK_MS, MAX_GONE_IDS, MAX_LIFE,
} from '../src/net/protocol';
import type {
  BodyMotion, BodyState, ClientMessage, ComeBack, CrashReport, DeniedReason, Did, ErrorCode, PlayerInfo, PlayerRole, PlayerStatus, RoomPhase,
  Play, RoomSnapshot, RunInfo, RunOutcome, RunResult, SeatRef, SignalData,
} from '../src/net/protocol';
import { PEDALS_BYTES, PEDALS_TYPE } from '../src/net/pedalFrames';
import { ejectSeed } from '../src/game/eject';
import {
  bumpsIn, compareResults, CRUISE, endlessOf, gateZ, hasTeams, levelOf, modeOf, officialMs, pickRace, picksBumping, picksEndless, RACE_LAST_CALL_MS, RACE_ROLL_OUT_MS, raceShare, sameRace, startZ, winnersOf,
  type Mode, type RaceChoice,
} from '../src/game/race';
import { CHASE_MS_PER_KM, ChaseTrack, everPolice, HEAD_START_MS, isPolice, policeFor, reachOf, TOOK_OVER, WITH_M, type ChaseState } from '../src/game/chase';
import { nextRound } from '../src/game/party';
import { SPIKES, spikesIn } from '../src/game/spikes';
import { ROAD } from '../src/world/road';
import {
  BLIND_BACK_MS, BLIND_LAST_CALL_MS, blindCar, GUIDE_AWAY_MS, GUIDE_SEAT, HEARTS, MOST_HITS, moveOn, TAPS, TAPS_A_SECOND, teamCars, teamMs, teamsFor, type BlindCar, type TeamCar, type Sitter, type Tap,
} from '../src/game/copilot';
import { CUT_WAIT_MS, cutEvery, CutPlaces, FIRST_CUT_MS } from '../src/game/lastOut';
import { BLOWN_MS, DRAW_LEAD_MS, holdNow, newBomb, timeUp, type BombState, type Hold } from '../src/game/bomb';
import { blast, blownUp, BombRules, bombResult, HIT_ABUSE_DROPS, HIT_BURST, HIT_PREFIX, HITS_PER_SECOND, inRound, lastedLongest, left } from './bombRules';
import { DEFAULT_LOOK, lookNamed, type LookId } from '../src/game/characters';
import { carNamed, DEFAULT_CAR, type CarId } from '../src/vehicle/cars';
import { pickRunSky, pickSky, RANDOM_SKY, type SkyChoice } from '../src/world/conditions';
import { DEFAULT_TRAFFIC, isTrafficLevel, type TrafficLevel } from '../src/traffic/conveyor';

// ---------------------------------------------------------------- server-side policy (not in the protocol)

/** A socket that has not sent a valid hello by then is closed (BAD_MESSAGE). A client says hello on open. */
export const HELLO_TIMEOUT_MS = 5_000;
/** A room with no seats (held or live) and no sockets is deleted after this long. */
export const EMPTY_ROOM_TTL_MS = 15 * 60_000;
/** Open sockets per room, helloed or not (8 players plus reconnects in flight). */
export const MAX_SOCKETS = 2 * MAX_PLAYERS;
/**
 * Sockets without a hello yet, per room. A new socket over the cap evicts the oldest of them (closed
 * with RECONNECT_CLOSE_CODE: an honest client retries), so silent sockets can never fill MAX_SOCKETS
 * and lock out a seated player's reconnect or a newcomer (helloed sockets are at most one per slot).
 */
export const MAX_PENDING_SOCKETS = 4;
/** Token-bucket sizes. Controls allow 2x the rate so a reconnect (hello, 8 pings, ready, pause) fits. */
export const CONTROL_BURST = 2 * MAX_CONTROLS_PER_SECOND;
export const CAR_STATE_BURST = MAX_CAR_STATES_PER_SECOND;
export const HEAD_STATE_BURST = MAX_HEAD_STATES_PER_SECOND;
/**
 * P5 introductions, per socket: their own bucket, so that connecting to 7 others (an offer or an answer and a few
 * candidate messages each, all at once when a full room comes back) neither closes the socket nor uses up what a
 * crash or a ping needs. Dropped beyond it; a sustained flood closes the socket.
 */
export const SIGNALS_PER_SECOND = 10;
export const SIGNAL_BURST = 80;
/** Two Drivers: pedals through the room, a socket's allowance (a page sends ten a second at most: PEDALS_ROOM_MS). */
export const PEDALS_PER_SECOND = 12;
export const PEDALS_BURST = 6;
/** At most one horn honk per socket this often; extra honks are dropped. */
export const HORN_MIN_INTERVAL_MS = 300;
/**
 * Gross abuse of control messages, which closes the socket with RATE_LIMITED: dropping more than
 * `rate` messages in each of this many consecutive one-second windows (sending over twice the limit,
 * sustained), or dropping more than ABUSE_FLOOD_FACTOR x rate within a single window. Car-state
 * frames are only ever dropped: the burst a long TCP stall releases must not end the session.
 */
export const ABUSE_STRIKES = 3;
export const ABUSE_FLOOD_FACTOR = 20;
/**
 * State-changing controls (ready, restart, pause; P3: role, leaveCar, hazards) that would change
 * something get their own tight bucket per socket; no-ops and refused role requests are free. Excess
 * is dropped; dropping more than STATE_ABUSE_DROPS in each of ABUSE_STRIKES consecutive seconds closes
 * the socket. A dropped toggle makes the next opposite toggle a no-op, so a script toggling at 10/s
 * drops about 3 a second (closed), a person mashing at 5/s under 1.
 */
export const STATE_CHANGES_PER_SECOND = 2;
export const STATE_CHANGE_BURST = 4;
const STATE_ABUSE_DROPS = 2;
/**
 * Storage budget: every save and every setAlarm is a billed SQLite row write (Workers Free: 100,000 a
 * day per account). Saved at once: room creation, run start, seat and connection changes, a driver going
 * out (crash, leaving the car, grace: once per driver and run, so that a restarted room cannot give the car
 * back), a driver through the gate of a race (once per driver and run, and no race takes less than 50 s),
 * away, emptiness, and (P4) a run end with results (players read them; at most one per RUN_GAP_MS). A script looping start -> everyone out costs 24 writes a minute with 2 drivers, 60 with 8
 * (friends crash far less often: a run of a few minutes costs about one per driver plus 2). Coalesced into at most one
 * save per SAVE_COALESCE_MS (flushed by a later event; held while a run start is scheduled, whose save
 * carries them): the leader's choices (weather, race, bumping, traffic, respawns), crashes that are not the end in a run with endless
 * respawns (the attachment has the new life, and a page that is further than the room is believed: LOST_LIVES), pauses and resumes from `pause` or driver silence,
 * away cleared, role and seat changes, a run end without results. Each coalesced change survives a
 * hibernation through the socket attachments (free, kept with the sockets): hidden + hiddenSince, the
 * last-heard time, away, role and seat, and the id of the last run that ended (a wake that finds that
 * run still running in storage returns the room to the lobby). Ready, restart and hidden live in the
 * attachment too and never cause a save. A change to a disconnected player (a passenger freed by their
 * driver) has no attachment and is saved at once. A driver's outcome, and the car's last z when its
 * frames stop (disconnect, hidden tab), ride along with the save of that change (no save of their
 * own). Hazards, horns, head frames, the last car frames, crash events and claims are never saved.
 */
export const SAVE_COALESCE_MS = 20_000;
/**
 * Run starts (from the lobby or a restart): at most one per RUN_GAP_MS after the previous start; a
 * start due earlier waits for it (a deadline: the alarm starts it with nobody talking). A fixed gap,
 * no backoff: crashing early and everyone restarting is normal play. (What a script looping this costs:
 * see the storage budget above.)
 */
export const RUN_GAP_MS = 10_000;
/** Roster and connection saves: the first in this window saves at once, the rest are coalesced. */
export const CONNECTION_SAVE_WINDOW_MS = SAVE_COALESCE_MS;
/**
 * A driver whose car-state frames stop for this long while its socket stays open (half-open
 * connection, dead game loop) is treated as dropped: paused, with the grace counted from its last
 * frame. Pings do not count. Checked lazily only: every live client pings at least every
 * PING_INTERVAL_MS, and others' traffic runs the check too. (No alarm for it: a lone driver's silence
 * alarm cost a write every few seconds of solo play; a half-open lone socket concerns nobody else.)
 */
export const DRIVER_SILENCE_MS = 5000;
/** Head frames: a window with more drops than this is a strike (sending over 3x the rate). */
export const HEAD_ABUSE_DROPS = 2 * MAX_HEAD_STATES_PER_SECOND;
/** Application close code meaning "please reconnect" (not an error: the client retries). */
export const RECONNECT_CLOSE_CODE = 4000;
/**
 * P4: a crash or claim may report a run time up to this far ahead of the server's (the client's
 * estimate of the server clock is off by a little; a crash right after a frame burst too).
 */
export const RUN_TIME_LEAD_MS = 2000;
/** Largest run time in an event (the client's validator rejects more), ms. */
export const MAX_EVENT_RUN_MS = 1e9;
/**
 * P4 claims, per socket: a token bucket of CLAIMS_PER_SECOND (burst CLAIM_BURST); extra claims are
 * dropped. A window with more than CLAIM_ABUSE_DROPS drops is a strike, ABUSE_STRIKES in a row close
 * the socket: claiming at twice the rate (the control bucket lets at most 10 a second through),
 * sustained. A pile-up's one-off burst is only throttled.
 */
export const CLAIMS_PER_SECOND = 5;
export const CLAIM_BURST = 5;
const CLAIM_ABUSE_DROPS = 4;
/** `wreck` messages, per socket (more are dropped); a wreck is never said to be further on than this speed would take it, m/s. */
export const WRECK_NOTES_PER_SECOND = 6;
export const WRECK_NOTE_BURST = 12;
const WRECK_TOP_SPEED = 110;
/** And how fast it can come down, falling from a high bridge, m/s. */
const WRECK_FALL_SPEED = 35;
/** A page may be so many lives further than the room: a room that was started again knows what it saved last, SAVE_COALESCE_MS ago at the most. */
const LOST_LIVES = 8;
/** A claimed car's state must be this close (m, horizontally) to the claimer's last relayed frame. */
export const CLAIM_MAX_OFFSET_M = 60;
/** Result bounds (the client's validator rejects a snapshot with anything outside them). */
export const MAX_RESULT_DISTANCE = MAX_REPORTED_COORD;
export const MAX_RESULT_TIME_MS = 1e9;
/** A result's distance is at most its time x this (m/s): a spoofed frame z cannot post 10,000 km. */
export const MAX_RESULT_SPEED = 100;
/**
 * P4 crash plausibility, against the car's last relayed frame (sent at most a frame period before the
 * report; the client stops relaying once out): a reported position further than this (m) from the
 * frame's, horizontally or vertically, is replaced by the frame's.
 */
export const CRASH_MAX_OFFSET_M = 30;
/** Race: at the gate is a car whose newest frame is no further from it than this, m (between two frames it goes a few). */
export const GATE_SLACK_M = 8;
/** Race: a `finish` may say it was up to this long ago (the way here, a message sent again). Earlier than that is not believed. */
export const FINISH_LATE_MS = 16_000; // (longer than DRIVER_GRACE_MS: who comes back in time loses nothing)
/**
 * Race: how fast a car can really go, m/s (the fastest reaches 75, a little more in a slipstream downhill), and how far it may
 * be ahead of the last place the room believed after frames were lost. A frame further on is not believed: who stands
 * still and then claims to be at the gate is not there.
 */
export const RACE_TOP_SPEED = 90;
export const RACE_BLIND_M = 1200;
/** Race: nobody through the gate, and no car further than this many metres for so long: the race ends, with this much notice. */
export const RACE_STILL_M = 10;
export const RACE_STILL_MS = 60_000;
export const RACE_STILL_CALL_MS = 30_000;
/**
 * A reported speed (the car just before the impact) more than this (m/s) outside the range of the
 * car's frame speeds over the last CRASH_SPEED_FRAMES frames is replaced by the newest frame's
 * velocity: no 150 m/s launch from a car the others saw at 30.
 */
export const CRASH_SPEED_MARGIN = 25;
/** Fastest believable spin right after an impact, rad/s (simulated crashes: up to 4). */
const CRASH_SPIN_MAX = 15;
/** No scheduled traffic is faster, m/s (what a car hit from behind can be pushed up to). */
const TRAFFIC_TOP_SPEED = 40;
/**
 * Frames whose speeds bound a crash report (~0.5 s at CAR_STATE_HZ). Not just the newest: the
 * detector reports the state from before the first contact but decides up to 100 ms later, so frames
 * sent in between already carry the slowed (or, hit from behind, the sped-up) car.
 */
export const CRASH_SPEED_FRAMES = Math.round(0.5 * CAR_STATE_HZ);
/**
 * ...but only frames whose run times lie within this of the newest one's: a driver who needs no relay sends 5 a
 * second (P5), and 10 of those would reach back 2 s. By the frames' own run times: arrivals bunch up after a stall.
 */
export const CRASH_SPEED_WINDOW_MS = 500;
/** Byte offsets in a car-state frame (little-endian; layout in protocol.ts): x and z i32 cm, y i16 cm, velocity 3x i16 cm/s. */
const CAR_X_AT = 9;
const CAR_Z_AT = 13;
const CAR_Y_AT = 17;
const CAR_V_AT = 23;

const STATE_VERSION = 1;
/** How often a driver's last-heard time is copied into its socket attachment (survives a wake). */
const HEARD_ATTACH_EVERY_MS = 1000;
/** Whoever is out watches the others without touching anything. If their last sign of life is no older than this when the run ends, they are here again. */
const WATCHES_FOR_MS = 10 * 60_000;

const ERROR_TEXT: Record<ErrorCode, string> = {
  ROOM_FULL: `This lobby is full (${MAX_PLAYERS}/${MAX_PLAYERS}).`,
  VERSION_MISMATCH: 'The room is on a different version; reload.',
  BAD_MESSAGE: 'Bad message.',
  NOT_FOUND: 'Room not found.',
  RATE_LIMITED: 'Too many messages.',
  REMOVED: 'The room leader removed you.',
  DAY_FULL: 'KinDrive is full for today.',
};
const REPLACED_TEXT = 'Replaced by a newer connection.';

// ---------------------------------------------------------------- persisted state

export interface PlayerRecord {
  /** Secret reconnect identity. Never sent to any client. */
  clientId: string;
  nickname: string;
  /** Join order; the leader is the first who is here (see Room.leaderOf). */
  joinSeq: number;
  connected: boolean;
  disconnectedAt: number | null;
  ready: boolean;
  /** When they pressed ready (absent in a room saved by an older version). */
  readyAt?: number | null;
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
  /**
   * The current role (P3), shown in snapshots: during a run a passenger rides and a spectator
   * spectates; in the lobby it equals the standing role.
   */
  role: PlayerRole;
  /** The current passenger seat; set exactly when role is 'passenger' (the client rejects anything else). */
  seat: SeatRef | null;
  /**
   * The standing role: the player's lobby choice, applied again at every run start (restarts too).
   * `role` in the lobby sets it; during a run only `role: 'driver'` changes it (drive from the next
   * run on). Riding or spectating chosen mid-run, or being freed when your driver goes out, last only
   * for that run.
   */
  standRole: PlayerRole;
  /** Seat of the standing role (standRole 'passenger' only). */
  standSeat: SeatRef | null;
  /**
   * P4: world z (cm) of the car's last relayed frame, kept when a driver's frames stop (disconnect or
   * hidden tab) and, for everybody on the road, when somebody finishes a race, so the result's distance
   * survives a wake (the frames themselves live in memory only). Null when none of these happened this run.
   */
  lastZ: number | null;
  /** P5: link id of the page connected now (or last); absent: it makes no direct connections. */
  link?: number;
  /** P7: the car chosen for the next run. */
  car: CarId;
  /** Who they are to look at. */
  look: LookId;
  /** Modes in which a crashed car comes back: the newest life of this car in this run (absent: the first one). Saved with the crash. */
  back?: ComeBack;
  /** Police chase: how often they began as police (absent: never). Whoever did least often is next. */
  policed?: number;
  /** With teams: how often they were at the wheel, blind or without pedals (absent: never). Whoever did least often is next when teams are made. */
  blinded?: number;
  /** Co-pilot: what they had chosen themselves before the game or a seat for that mode changed it (absent: nothing did). */
  before?: { role: PlayerRole; seat: SeatRef | null };
  /** Co-pilot: who guided them at the gate. */
  led?: number;
  /** Their closest pass in this run, cm. */
  pass?: number;
  /** Their car fell silent in this run and went out for that: nobody was there. (In a chase their result says something else.) */
  silent?: boolean;
  /** Runs won since they took this slot (absent: none). Changed and saved with the end of a run. */
  wins?: number;
  /** Pass the Bomb: how often they passed it on in this run, and the longest they had it, ms (absent: never). Saved with the pass. */
  passes?: number;
  held?: number;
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
  /** When the last run started (null: none yet). Saved with the start. */
  lastStartAt: number | null;
  /**
   * P4: per slot (MAX_PLAYERS long), how the current run ended for a driver who went out (null: still
   * on the road, or did not drive this run). Race: also of a driver who is through the gate (`finished`, for
   * good) and may still be on the road. Recorded as the driver goes out and saved with whatever
   * save that out makes (no save of its own); cleared at every run start and end.
   */
  outcomes: (RunResult | null)[];
  /** P4: results of the run that ended last, shown in the snapshot; cleared when the next run starts. */
  results: RunResult[] | null;
  /** P7: weather and time of day from the next run on (the leader's choice; kept until changed). */
  sky: SkyChoice;
  /** Race or cruise from the next run on (the same). */
  race: RaceChoice;
  /** Whether the players' cars can bump into each other from the next run on (the same). */
  bumping: boolean;
  /** Police chase picked: whether bumping was on before. */
  bumpedBefore?: boolean;
  /** How full the road is from the next run on (the leader's choice too). Kept during Co-pilot, whose runs do not have it. */
  traffic: TrafficLevel;
  /** Endless respawns from the next run on (the same; not every mode has them: endlessOf), and before a police chase was picked. */
  endless: boolean;
  endlessBefore?: boolean;
  /** What the run in `results` was (null exactly when `results` is). */
  raced: RaceChoice | null;
  /** Race, once somebody is through the gate: when the run ends at the latest (null otherwise). */
  raceEndsAt: number | null;
  /** The run under way, in a mode with rules of its own (null in a cruise, a race and the lobby). */
  play: Play | null;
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
  readyAt?: number | null;
  restart?: boolean;
  hidden?: boolean;
  hiddenSince?: number | null;
  activeAt?: number;
  /** Role and seat (P3): a change is coalesced in storage, so the attachment carries it over a wake. */
  role?: PlayerRole;
  seat?: SeatRef | null;
  standRole?: PlayerRole;
  standSeat?: SeatRef | null;
  /** Co-pilot: `before` of the player (null: there is none). */
  before?: { role: PlayerRole; seat: SeatRef | null } | null;
  /** Away (cleared by activity with a coalesced save). */
  away?: boolean;
  /** P5: the page's link id (a reconnect's save may be coalesced). */
  link?: number;
  /** The newest life of their car, while a run goes on (null: the first one). */
  back?: ComeBack | null;
  /** P7: the chosen car, and (room-level) the sky, the race, the bumping, the traffic and the respawns of the next run: all are coalesced saves. */
  car?: CarId;
  look?: LookId;
  sky?: SkyChoice;
  race?: RaceChoice;
  bumping?: boolean;
  bumpedBefore?: boolean;
  traffic?: TrafficLevel;
  endless?: boolean;
  endlessBefore?: boolean;
  /** Room-level: the build the room is on (a new one is a coalesced save). */
  build?: string;
  /** Room-level: the id of the last run that ended (its return to the lobby is a coalesced save). */
  ended?: number;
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

function tooBig(text: string, limit = MAX_CONTROL_BYTES): boolean {
  if (text.length > limit) return true; // UTF-8 never has fewer bytes than UTF-16 units
  return text.length * 3 > limit && utf8Length(text) > limit;
}

export { sanitizeNickname };

export type ParseResult =
  | { ok: true; msg: ClientMessage }
  | { ok: false; code: 'BAD_MESSAGE' | 'VERSION_MISMATCH' };

const BAD: ParseResult = { ok: false, code: 'BAD_MESSAGE' };

function isRole(x: unknown): x is PlayerRole {
  return x === 'driver' || x === 'passenger' || x === 'spectator';
}

function isFiniteNumber(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}

function isIntIn(x: unknown, lo: number, hi: number): x is number {
  return typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;
}

/** A fresh SeatRef if `x` is { car: 0..MAX_PLAYERS-1, seat: 1..PASSENGER_SEATS } (integers), else null. */
export function parseSeat(x: unknown): SeatRef | null {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (!isIntIn(o.car, 0, MAX_PLAYERS - 1) || !isIntIn(o.seat, 1, PASSENGER_SEATS)) return null;
  return { car: o.car | 0, seat: o.seat | 0 };
}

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
      if (o.link !== undefined && !isLinkId(o.link)) return BAD;
      const msg: ClientMessage = { t: 'hello', v: PROTOCOL_VERSION, nickname, clientId, build };
      if (o.link !== undefined) msg.link = o.link;
      if (o.car !== undefined) {
        const car = pickCar(o.car);
        if (car === undefined) return BAD;
        msg.car = car;
      }
      return { ok: true, msg };
    }
    case 'ready':
      return typeof o.ready === 'boolean' ? { ok: true, msg: { t: 'ready', ready: o.ready } } : BAD;
    case 'restart':
      return typeof o.press === 'boolean' ? { ok: true, msg: { t: 'restart', press: o.press } } : BAD;
    case 'pause':
      return typeof o.paused === 'boolean' ? { ok: true, msg: { t: 'pause', paused: o.paused } } : BAD;
    case 'ping':
      return typeof o.t1 === 'number' && Number.isFinite(o.t1) ? { ok: true, msg: { t: 'ping', t1: o.t1 } } : BAD;
    case 'role': {
      if (!isRole(o.role)) return BAD;
      if (o.role !== 'passenger') {
        // A driver or spectator has no seat: absent or null only.
        return o.seat === undefined || o.seat === null ? { ok: true, msg: { t: 'role', role: o.role } } : BAD;
      }
      const seat = parseSeat(o.seat);
      return seat === null ? BAD : { ok: true, msg: { t: 'role', role: 'passenger', seat } };
    }
    case 'leaveCar':
      if (o.away !== undefined && o.away !== true) return BAD;
      return { ok: true, msg: { t: 'leaveCar', ...(o.away ? { away: true } : {}) } };
    case 'remove':
      return isIntIn(o.id, 0, MAX_PLAYERS - 1) ? { ok: true, msg: { t: 'remove', id: o.id } } : BAD;
    case 'sky': {
      const sky = pickSky(o.sky);
      return sky === null ? BAD : { ok: true, msg: { t: 'sky', sky } };
    }
    case 'race': {
      const race = pickRace(o.race);
      return race === null ? BAD : { ok: true, msg: { t: 'race', race } };
    }
    case 'bumping':
      return typeof o.bumping === 'boolean' ? { ok: true, msg: { t: 'bumping', bumping: o.bumping } } : BAD;
    case 'traffic':
      return isTrafficLevel(o.traffic) ? { ok: true, msg: { t: 'traffic', traffic: o.traffic } } : BAD;
    case 'endless':
      return typeof o.endless === 'boolean' ? { ok: true, msg: { t: 'endless', endless: o.endless } } : BAD;
    case 'finish': // (its range is held to the run by the rule, as a crash's)
      return isFiniteNumber(o.runMs) ? { ok: true, msg: { t: 'finish', runMs: o.runMs } } : BAD;
    case 'touch':
      return { ok: true, msg: { t: 'touch' } };
    case 'car': {
      const car = pickCar(o.car);
      return car === undefined ? BAD : { ok: true, msg: { t: 'car', car } };
    }
    case 'look': {
      const look = lookNamed(o.look);
      return look === undefined ? BAD : { ok: true, msg: { t: 'look', look } };
    }
    case 'teams':
      return { ok: true, msg: { t: 'teams' } };
    case 'peek': // (its range is held to the run by the rule)
      return isFiniteNumber(o.runMs) ? { ok: true, msg: { t: 'peek', runMs: o.runMs } } : BAD;
    case 'tap': {
      const way = TAPS.find((x) => x === o.way);
      return way === undefined ? BAD : { ok: true, msg: { t: 'tap', way } };
    }
    case 'horn':
      return { ok: true, msg: { t: 'horn' } };
    case 'hazards':
      return typeof o.on === 'boolean' ? { ok: true, msg: { t: 'hazards', on: o.on } } : BAD;
    case 'catchUp':
      return { ok: true, msg: { t: 'catchUp' } };
    case 'hit': // (its run time is held to the run by the rule)
      if (!isIntIn(o.car, 0, MAX_PLAYERS - 1) || !isFiniteNumber(o.runMs) || !isFiniteNumber(o.push) || o.push < 0 || (o.near !== undefined && o.near !== true)) return BAD;
      return { ok: true, msg: { t: 'hit', car: o.car, runMs: o.runMs, push: o.push, ...(o.near ? { near: true } : {}) } };
    case 'pass':
      return Number.isInteger(o.cm) && (o.cm as number) >= 0 && (o.cm as number) <= 100 ? { ok: true, msg: { t: 'pass', cm: o.cm as number } } : BAD;
    case 'spikes':
      return Number.isInteger(o.lane) && (o.lane as number) >= 0 && (o.lane as number) < ROAD.lanes ? { ok: true, msg: { t: 'spikes', lane: o.lane as number } } : BAD;
    case 'crash': {
      // P4. The run time's range is checked against the run by the rule (an out-of-range one is ignored).
      if (!isFiniteNumber(o.runMs) || !isCrashReport(o.state)) return BAD;
      if (o.after !== undefined && !isBodyMotion(o.after)) return BAD;
      if (o.life !== undefined && !(Number.isInteger(o.life) && (o.life as number) >= 0)) return BAD;
      const msg: ClientMessage = { t: 'crash', runMs: o.runMs, state: pickCrashReport(o.state) };
      if (o.life !== undefined) msg.life = o.life as number;
      if (o.after !== undefined) msg.after = pickBodyMotion(o.after);
      if (o.did !== undefined) {
        const did = pickDid(o.did);
        if (did === null) return BAD;
        msg.did = did;
      }
      return { ok: true, msg };
    }
    case 'claim': {
      // P4. Number.isInteger, never `| 0`: traffic ids are unsigned 32-bit.
      if (!isIntIn(o.id, 0, MAX_TRAFFIC_ID) || !isFiniteNumber(o.runMs) || !isBodyState(o.state)) return BAD;
      return { ok: true, msg: { t: 'claim', id: o.id, runMs: o.runMs, state: pickBodyState(o.state) } };
    }
    case 'wreck': {
      if (!isIntIn(o.id, -1, MAX_TRAFFIC_ID) || !isFiniteNumber(o.runMs) || !isBodyState(o.state)) return BAD;
      return { ok: true, msg: { t: 'wreck', id: o.id, runMs: o.runMs, state: pickBodyState(o.state) } };
    }
    case 'signal': {
      const d = pickSignalData(o.d);
      if (d === null || !isIntIn(o.to, 0, MAX_PLAYERS - 1) || !isLinkId(o.link)) return BAD;
      return { ok: true, msg: { t: 'signal', to: o.to, link: o.link, d } };
    }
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
  const cur = readRolePair(o.role, o.seat, slot);
  const stand = readRolePair(o.standRole, o.standSeat, slot);
  return {
    slot, clientId: o.clientId, openedAt: o.openedAt, heardAt: num(o.heardAt),
    ready: bool(o.ready), readyAt: o.readyAt === null ? null : num(o.readyAt), restart: bool(o.restart), hidden: bool(o.hidden),
    hiddenSince: o.hiddenSince === null ? null : num(o.hiddenSince), activeAt: num(o.activeAt),
    role: cur?.role, seat: cur?.seat, standRole: stand?.role, standSeat: stand?.seat, before: readBefore(o.before, slot),
    away: bool(o.away), link: isLinkId(o.link) ? o.link : undefined, car: pickCar(o.car), look: lookNamed(o.look), sky: pickSky(o.sky) ?? undefined, race: pickRace(o.race) ?? undefined, bumping: bool(o.bumping), bumpedBefore: bool(o.bumpedBefore), traffic: isTrafficLevel(o.traffic) ? o.traffic : undefined, endless: bool(o.endless), endlessBefore: bool(o.endlessBefore), back: readBack(o.back), build: isBuild(o.build) ? o.build : undefined, ended: isIntIn(o.ended, 0, Number.MAX_SAFE_INTEGER) ? o.ended : undefined,
  };
}

/** Undefined: the attachment does not say. */
function readBack(v: unknown): ComeBack | null | undefined {
  if (v === null) return null;
  if (typeof v !== 'object') return undefined;
  const { life, ms, z, far, with: beside } = v as Record<string, unknown>;
  return isIntIn(life, 1, MAX_LIFE) && isFiniteNumber(ms) && isFiniteNumber(z) ? { life, ms, z, ...(far === true ? { far } : {}), ...(isIntIn(beside, 0, MAX_PLAYERS - 1) ? { with: beside } : {}) } : undefined;
}

/** What a player had chosen before Co-pilot; null: nothing. Undefined: the attachment does not say. */
function readBefore(v: unknown, slot: number): { role: PlayerRole; seat: SeatRef | null } | null | undefined {
  if (v === null) return null;
  if (typeof v !== 'object') return undefined;
  const { role, seat } = v as Record<string, unknown>;
  return readRolePair(role, seat, slot) ?? undefined;
}

/** A role and seat as a consistent pair (a seat exactly for a passenger, never in their own car), else null. */
function readRolePair(role: unknown, seat: unknown, slot: number): { role: PlayerRole; seat: SeatRef | null } | null {
  if (!isRole(role)) return null;
  if (role !== 'passenger') return seat === null || seat === undefined ? { role, seat: null } : null;
  const s = parseSeat(seat);
  return s !== null && s.car !== slot ? { role, seat: s } : null;
}

/** `v` limited to -lim..lim. */
function clampAbs(v: number, lim: number): number {
  return v > lim ? lim : v < -lim ? -lim : v;
}

/** A result that stands while the car is still on the road: through the gate, or the last one left. */
const isIn = (r: Readonly<RunResult> | null): boolean => r !== null && (r.outcome === 'finished' || r.outcome === 'won' || r.outcome === 'alone');
/** Race: somebody is through the gate. */
/** Police chase: a police car can ask to come back to the others so often, and is there so long after it asked. The room and
    the page do not see the others at the very same place: so much nearer is near enough. */
const CATCH_UP_EVERY_MS = 10_000;
const CATCH_UP_MS = 1500;
const CATCH_UP_SLACK_M = 60;
/** Police who come back with a runner are there so long after them: their page has to know where. */
const WITH_LATER_MS = 300;
/** A runner who has crashed less than this from the police, m, may be one they were right behind. */
const JUST_BEHIND_M = 120;
/** So long a runner is taken to have driven on as fast as their last place says. */
const PLACE_KEEPS_MS = 1500;
/** So long after a crash the room has heard from everybody what was before it. */
const HELD_MS = 2000;

/** A driver's result in a police chase: police from the start, or how long they lasted as a runner, and how many they caught. */
function chaseResult(chase: Readonly<ChaseState>, r: RunResult): RunResult {
  const joined = chase.joined.find((j) => j.slot === r.id), catches = chase.joined.filter((j) => j.by === r.id).length;
  if (((chase.first >> r.id) & 1) === 1 || joined?.by === TOOK_OVER) r.outcome = 'police';
  else if (joined !== undefined) {
    r.outcome = 'caught';
    r.timeMs = Math.round(joined.ms);
  }
  if (catches > 0) r.catches = catches;
  return r;
}

/** Last one out: a room that has just woken up waits so long with a cut that is due. */
const WAKE_CUT_MS = 4000;
/** Last one out, the last two: a car whose driver is not connected counts as so far behind. */
const AWAY_BEHIND_M = 1e6;
/** Somebody has reached what this run is about. (Not a team that lost its guide: it drives on, but nothing is decided by that.) */
const someoneIn = (st: RoomState): boolean => { for (const r of st.outcomes) if (r?.outcome === 'finished' || r?.outcome === 'won') return true; return false; };
/** Has a car in the current run. */
const onRoad = (p: PlayerRecord): boolean => p.status === 'driving' || p.status === 'paused';

function emptyOutcomes(): (RunResult | null)[] {
  return new Array<RunResult | null>(MAX_PLAYERS).fill(null);
}

function copySeat(s: SeatRef | null): SeatRef | null {
  return s === null ? null : { car: s.car, seat: s.seat };
}

function sameSeat(a: SeatRef | null, b: SeatRef | null): boolean {
  return a === null || b === null ? a === b : a.car === b.car && a.seat === b.seat;
}

/** Fills fields missing from a record saved by an older build. */
/** The car every slot has chosen (null: an empty slot). */
function carsOf(st: RoomState): (CarId | null)[] {
  return st.players.map((p) => (p === null ? null : p.car));
}

const pickCar = (v: unknown): CarId | undefined => (typeof v === 'string' ? carNamed(v) : undefined);

function upgradePlayer(p: PlayerRecord): PlayerRecord {
  p.hiddenSince ??= null;
  p.outSince ??= null;
  p.activeAt ??= 0;
  p.away ??= false;
  if (!isRole(p.role)) p.role = 'driver'; // P2 records have no role: everyone drove
  p.seat ??= null;
  if (!isRole(p.standRole)) {
    p.standRole = p.role;
    p.standSeat = copySeat(p.seat);
  }
  p.standSeat ??= null;
  if (typeof p.lastZ !== 'number' || !Number.isInteger(p.lastZ)) p.lastZ = null;
  p.car = pickCar(p.car) ?? DEFAULT_CAR;
  p.look = lookNamed(p.look) ?? DEFAULT_LOOK;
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
    /** Drops above this many times the rate in one window close at once (Infinity: only strikes). */
    private readonly floodFactor = ABUSE_FLOOD_FACTOR,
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
    return this.strikes >= ABUSE_STRIKES || this.winDrops > this.floodFactor * this.rate ? TAKE_ABUSE : TAKE_DROP;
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

  /** Storage did not take the alarm for `at`: the next event asks again. */
  failed(at: number): void {
    if (this.at === at) this.at = null;
  }

  /** The alarm fired (call before handling it): nothing is scheduled any more. */
  fired(): void {
    this.at = null;
  }
}

// ---------------------------------------------------------------- the room

/** A wreck somebody simulates: whose, since when (room's clock and run time), what was last said of it, and where that stands in `told`. */
/** `t0`: of its run, which may be over when the last notes come. */
interface WreckTrack { slot: number; t0: number; firstMs: number; lastMs: number; notes: number; x: number; y: number; z: number }

interface Conn<S> {
  sock: S;
  /** -1 until a valid hello. */
  slot: number;
  openedAt: number;
  ctl: RateLimiter;
  /** Binary messages, whatever is in them (P8). */
  binary: RateLimiter;
  car: RateLimiter;
  /** Head-direction frames (P3): dropped beyond the rate; a sustained flood closes the socket. */
  head: RateLimiter;
  /** State-changing controls (ready, restart, pause; role, leaveCar, hazards). */
  act: RateLimiter;
  /** Traffic claims (P4): dropped beyond CLAIMS_PER_SECOND; a sustained flood closes the socket. */
  claim: RateLimiter;
  /** How wrecks move on: dropped beyond WRECK_NOTES_PER_SECOND. */
  wreck: RateLimiter;
  /** Introductions (P5): dropped beyond SIGNALS_PER_SECOND; a sustained flood closes the socket. */
  sig: RateLimiter;
  /** Pedals (Two Drivers): dropped beyond PEDALS_PER_SECOND. */
  pedals: RateLimiter;
  /** Hits (Pass the Bomb): dropped beyond HITS_PER_SECOND; a sustained flood closes the socket. */
  hit: RateLimiter;
  /** Time of the last horn honk relayed from this socket, and of the last tap on a shoulder. */
  hornAt: number;
  tapAt: number;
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
  /** Per slot: when anything at all came from there (Two Drivers: a passenger's page sends nothing but pings). */
  private readonly saidAt = new Float64Array(MAX_PLAYERS);
  /** Per slot: the heardAt last copied into the socket attachment. */
  private readonly heardAttached = new Float64Array(MAX_PLAYERS);
  /** Lower bound of the next time a driver can fall silent (0: check on the next event). */
  private silenceAt = 0;
  /** A run start waiting for the gap (ms since epoch), or null. Recomputed by settle(). */
  private startDue: number | null = null;
  /** The id of the last run that ended; written into every attachment. */
  private endedRun = 0;
  /** P8, in memory only: see setDay. */
  private thrift = false;
  private closedToNew = false;
  /** The wake found a run end that storage did not have yet. */
  private wokeToLobby = false;
  /** The last roster or connection change that saved at once (see connSave). */
  private lastConnSaveAt = -Infinity;
  /** The last disconnect that saved at once because of what it took along (see connSave). */
  private lastLeaveSaveAt = Number.NEGATIVE_INFINITY;
  /** 1: this player chose a role or a car that is not saved yet. */
  private readonly chosen = new Uint8Array(MAX_PLAYERS);
  /** Per slot, in memory only (never saved; a wake forgets them): the car's hazard lights. */
  private readonly hazards: boolean[] = new Array<boolean>(MAX_PLAYERS).fill(false);
  /** Per slot, in memory only: the last relayed car-state frame (CAR_STATE_BYTES each), preallocated. */
  private readonly lastCar = new Uint8Array(MAX_PLAYERS * CAR_STATE_BYTES);
  /** Per slot: 1 when lastCar holds a frame of the current run for a car still on the road. */
  private readonly hasLastCar = new Uint8Array(MAX_PLAYERS);
  /** Race: how far each car is as far as the room believes it, metres (NaN: not known, after a wake); when that was; the way it may have come since; the run time in its last frame before the gate; the furthest it has been; and when any car last got further. */
  private readonly raceZ = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  private readonly raceAt = new Float64Array(MAX_PLAYERS);
  private readonly raceWay = new Float64Array(MAX_PLAYERS);
  private readonly raceLost = new Uint8Array(MAX_PLAYERS);
  private readonly raceNearMs = new Float64Array(MAX_PLAYERS);
  private readonly raceBest = new Float64Array(MAX_PLAYERS);
  private raceMovedAt = Number.NaN;
  /** Last one out: where every car was at the cut. */
  private readonly places = new CutPlaces();
  /** Last one out: when each driver went out (run time, ms; of a crash, when it happened), and until when the last one is not named yet. */
  /** Police chase: where the cars were and since when one is behind another; when each car last crashed, and when it last asked to catch up. */
  private readonly track = new ChaseTrack();
  private readonly crashedMs = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  /** Police chase without respawns: a runner's crash, run time, until it is known whether they were caught before it (NaN: none). */
  private readonly held = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  private readonly caughtUpAt = new Float64Array(MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);
  private readonly lasted = new Float64Array(MAX_PLAYERS);
  private duelUntil = 0;
  /** Pass the Bomb: where the cars were, and what is thought about. */
  private readonly bombs = new BombRules(() => this.state, this.crashedMs);
  /**
   * P4, per slot, in memory only: the speeds (m/s) of the car's last CRASH_SPEED_FRAMES relayed frames
   * (a ring, preallocated), for the crash plausibility check; reset with hasLastCar.
   */
  private readonly frameSpeeds = new Float64Array(MAX_PLAYERS * CRASH_SPEED_FRAMES);
  /** The run times (ms) those frames carry, in the same ring. */
  private readonly frameRuns = new Float64Array(MAX_PLAYERS * CRASH_SPEED_FRAMES);
  private readonly speedNext = new Uint8Array(MAX_PLAYERS);
  private readonly speedCount = new Uint8Array(MAX_PLAYERS);
  /**
   * P4: traffic ids claimed this run (at most MAX_CLAIMS_PER_RUN). In memory only, never saved: a wake
   * forgets them, and a later claim for a forgotten id is relayed again.
   */
  private readonly claimed = new Set<number>();
  /**
   * Wrecks of this run and who simulates them, by traffic id, or -1 - slot for a player's own car. Kept past the run's
   * end (the last crash ends it) until the next one starts. In memory only.
   */
  private readonly wrecks = new Map<number, WreckTrack>();
  /** P4, per slot: how many wrecks of that driver's lie there (at most MAX_CLAIMS_PER_DRIVER). */
  private readonly claimsBy = new Uint8Array(MAX_PLAYERS);
  /**
   * This run's crash and claim events as they were sent, for whoever joins or reloads later in it: `crash` and the slot,
   * `claim` and the traffic car, `wreck` and either of them (as in `wrecks`) for the newest place. Gone when they are no
   * news any more, so an endless run keeps few. In memory only, like the claims: a run sends frames all the time, so the
   * room does not hibernate in the middle.
   */
  private readonly told = new Map<string, string>();
  /** Claimed traffic cars whose wrecks are gone, since whoever hit them is back on the road: told to whoever comes later as a list. */
  private readonly cleared: number[] = [];

  /**
   * Loads the room from storage. After a hibernation wake, pass the open sockets with their
   * attachments; players marked connected whose socket is gone are disconnected on the first event.
   */
  constructor(deps: RoomDeps<S>, restored?: Iterable<RestoredSocket<S>>) {
    this.deps = deps;
    const loaded = deps.storage.load();
    this.state = loaded !== undefined && loaded.v === STATE_VERSION ? loaded : null;
    const st = this.state;
    if (st !== null) {
      for (const p of st.players) if (p !== null) upgradePlayer(p);
      // Saved by an older build.
      st.lastStartAt ??= null;
      if (!Array.isArray(st.outcomes) || st.outcomes.length !== MAX_PLAYERS) st.outcomes = emptyOutcomes();
      st.results ??= null;
      st.sky = pickSky(st.sky) ?? { ...RANDOM_SKY };
      st.race = pickRace(st.race) ?? { ...CRUISE };
      st.bumping = st.bumping === true;
      if (!isTrafficLevel(st.traffic)) st.traffic = DEFAULT_TRAFFIC;
      st.endless = st.endless === true;
      st.raced = st.results === null ? null : pickRace(st.raced) ?? { ...CRUISE };
      st.raceEndsAt = st.run !== null && isFiniteNumber(st.raceEndsAt) ? st.raceEndsAt : null;
      st.play = st.run !== null ? (st.play ?? null) : null;
      if (st.play?.chase && !isIntIn(st.play.chase.runners, 0, MAX_PLAYERS)) { // (saved before chases knew it: as many as there are now)
        const { chase } = st.play;
        chase.runners = st.players.filter((p, i) => p !== null && p.role === 'driver' && p.status !== 'waiting' && p.status !== 'lobby' && ((chase.first >> i) & 1) === 0).length;
      }
      if (st.run !== null && st.play?.cut?.at != null) this.places.await(st.play.cut.at - st.run.t0);
      if (st.run !== null) {
        st.run.sky = pickRunSky(st.run.sky) ?? { ...RANDOM_SKY };
        st.run.race = pickRace(st.run.race) ?? { ...CRUISE };
        if (!isTrafficLevel(st.run.traffic)) delete st.run.traffic;
        if (!Array.isArray(st.run.cars) || st.run.cars.length !== MAX_PLAYERS) st.run.cars = carsOf(st);
        else st.run.cars = st.run.cars.map((c) => (c === null ? null : pickCar(c) ?? DEFAULT_CAR)); // (its names may be older than this version)
        if (st.play?.bomb !== undefined) this.bombs.begin(st.run); // (it knows no places any more, but how big the cars are)
      }
    }
    if (restored) {
      const list = Array.from(restored);
      // A run end not saved yet: the live sockets' attachments know the run ended. Back to the lobby
      // first, so the per-connection flags set since (ready presses) are restored on top of it.
      for (const r of list) {
        const ended = readAttachment(r.attachment)?.ended;
        if (ended !== undefined && ended > this.endedRun) this.endedRun = ended;
      }
      if (st !== null && st.phase === 'running' && st.run !== null && st.run.runId <= this.endedRun) {
        this.resetToLobby(st);
        this.wokeToLobby = true;
      }
      for (const r of list) this.restoreSocket(r.sock, r.attachment);
    }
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
        emptySince: this.now, lastStartAt: null, outcomes: emptyOutcomes(), results: null, sky: { ...RANDOM_SKY },
        race: { ...CRUISE }, bumping: false, traffic: DEFAULT_TRAFFIC, endless: false, raced: null, raceEndsAt: null, play: null,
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
      if (this.state !== null) this.evictPending(MAX_PENDING_SOCKETS - 1); // room for this one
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
      const was = this.silent(c.slot);
      this.said(c.slot); // (first of all: what they say may be that they are back)
      if (typeof data === 'string') this.control(c, data);
      else this.binary(c, data);
      if (was && this.state?.play?.duo !== undefined) { this.settle(); this.silenceAt = 0; } // (nobody waits for them any more)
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
   * empty-room expiry, the end of a race, and a run start waiting for the gap. Hello timeouts and driver
   * silence are lazy only (checked at every event; every live client pings), so neither a join nor a frame
   * costs an alarm. See AlarmPlan.
   */
  nextDeadline(): number | null {
    this.computeDeadlines();
    return this.alarmDeadline ?? null;
  }

  /**
   * P8: what the gate says about today (gate.ts). `thrift`: players who send through the room do it half as often.
   * `closed`: nobody new gets in; whoever is in the room stays, and may come back.
   */
  setDay(thrift: boolean, closed: boolean): void {
    this.closedToNew = closed;
    if (thrift === this.thrift) return;
    this.thrift = thrift;
    this.begin();
    this.touch(SAVE_NONE);
    this.end();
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
          // After the welcome (the client ignores binary frames before it): every car on the road,
          // the joiner's own included, so a driver who reloads gets the car back where it was.
          if (st.phase === 'running') {
            this.sendLastCars(w);
            for (const event of this.told.values()) this.deps.transport.send(w.sock, event);
            if (this.cleared.length > 0) this.deps.transport.send(w.sock, this.goneEvent(this.cleared));
          }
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
    } else if (this.saveNow || (this.savePending && this.startDue === null && this.now - this.lastSaveAt >= SAVE_COALESCE_MS)) {
      this.saveNow = false;
      this.savePending = false;
      this.lastSaveAt = this.now;
      this.chosen.fill(0);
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

  /** Two Drivers: nothing has come from this page for DRIVER_SILENCE_MS, whatever its connection says. */
  private silent(slot: number): boolean { return this.now >= this.saidAt[slot] + DRIVER_SILENCE_MS; }

  /** (Never back: before the start it stands at the start.) */
  private said(slot: number): void { if (this.now > this.saidAt[slot]) this.saidAt[slot] = this.now; }

  /** Moves a slot's silence window forward (never back) to `t`. */
  private heard(slot: number, t: number): void {
    if (t > this.heardAt[slot]) this.heardAt[slot] = t;
  }

  /** When the player turns away, if nothing happens before (Infinity: not on an away clock). */
  private awayDue(p: PlayerRecord): number {
    if (p.away) return Infinity;
    let d = Infinity;
    if (p.hidden && p.hiddenSince !== null) d = Math.max(p.hiddenSince, p.activeAt) + AWAY_AFTER_MS;
    // Out, but on screen with a restart vote in: waiting for the others, not away.
    if (p.status === 'out' && p.outSince !== null && !(p.restart && !p.hidden)) d = Math.min(d, Math.max(p.outSince, p.activeAt) + AWAY_AFTER_MS);
    return d;
  }

  /**
   * When player `p` stops being fit to lead the lobby: somebody else is ready, but they are not, and gave no sign
   * of life for AWAY_AFTER_MS. They still count for the start (friends may just be talking), but an idle leader
   * must not be the only one who can remove an idle player (themself), so the next player leads. Never worth an
   * alarm (a billed write per ready press): the ready player's page pings the room every PING_INTERVAL_MS.
   */
  private idleDue(st: RoomState, p: PlayerRecord): number {
    if (st.phase !== 'lobby' || p.away || !p.connected || p.ready) return Infinity;
    let since = Infinity;
    for (const q of st.players) if (q !== null && q.connected && q.ready && !q.away) since = Math.min(since, q.readyAt ?? q.activeAt);
    return Math.max(since, p.activeAt) + AWAY_AFTER_MS;
  }

  /** Slot of the leader: the connected player who joined first; away and idle ones only if nobody else is here; -1 none. */
  private leaderOf(st: RoomState): number {
    let leader = -1;
    let best = Infinity;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p === null || !p.connected) continue;
      const rank = p.away || this.now >= this.idleDue(st, p) ? p.joinSeq + 1e12 : p.joinSeq;
      if (rank < best) {
        best = rank;
        leader = i;
      }
    }
    return leader;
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
      ready: p.ready, readyAt: p.readyAt ?? null, restart: p.restart, hidden: p.hidden, hiddenSince: p.hiddenSince, activeAt: p.activeAt,
      role: p.role, seat: copySeat(p.seat), standRole: p.standRole, standSeat: copySeat(p.standSeat), before: p.before === undefined ? null : { role: p.before.role, seat: copySeat(p.before.seat) },
      away: p.away, link: p.link, car: p.car, look: p.look, sky: this.state?.sky, race: this.state?.race, bumping: this.state?.bumping, bumpedBefore: this.state?.bumpedBefore, traffic: this.state?.traffic, endless: this.state?.endless, endlessBefore: this.state?.endlessBefore, back: p.back ?? null, build: this.state?.build ?? undefined, ended: this.endedRun,
    });
  }

  /** Sends a welcomed socket each stored car frame (a copy: exactly CAR_STATE_BYTES, never the store). */
  private sendLastCars(w: Conn<S>): void {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (this.hasLastCar[i] === 0) continue;
      const at = i * CAR_STATE_BYTES;
      this.deps.transport.send(w.sock, this.lastCar.slice(at, at + CAR_STATE_BYTES).buffer);
    }
  }

  // -------------------------------------------------------------- sockets

  private addConn(sock: S, slot: number, openedAt: number): Conn<S> {
    const c: Conn<S> = {
      sock, slot, openedAt,
      ctl: new RateLimiter(MAX_CONTROLS_PER_SECOND, CONTROL_BURST, this.now),
      car: new RateLimiter(MAX_CAR_STATES_PER_SECOND, CAR_STATE_BURST, this.now, false),
      // A connection that was stuck lets go of a pile once; a flood goes on.
      binary: new RateLimiter(MAX_BINARY_PER_SECOND, 2 * MAX_BINARY_PER_SECOND, this.now, true, MAX_BINARY_PER_SECOND, Infinity),
      // Closes only on sustained abuse (over 3x the rate in ABUSE_STRIKES windows in a row), never on
      // the one-window burst a stalled connection releases.
      head: new RateLimiter(MAX_HEAD_STATES_PER_SECOND, HEAD_STATE_BURST, this.now, true, HEAD_ABUSE_DROPS, Infinity),
      act: new RateLimiter(STATE_CHANGES_PER_SECOND, STATE_CHANGE_BURST, this.now, true, STATE_ABUSE_DROPS),
      claim: new RateLimiter(CLAIMS_PER_SECOND, CLAIM_BURST, this.now, true, CLAIM_ABUSE_DROPS),
      wreck: new RateLimiter(WRECK_NOTES_PER_SECOND, WRECK_NOTE_BURST, this.now, false),
      sig: new RateLimiter(SIGNALS_PER_SECOND, SIGNAL_BURST, this.now),
      pedals: new RateLimiter(PEDALS_PER_SECOND, PEDALS_BURST, this.now, false),
      hit: new RateLimiter(HITS_PER_SECOND, HIT_BURST, this.now, true, HIT_ABUSE_DROPS, Infinity),
      hornAt: -Infinity,
      tapAt: -Infinity,
    };
    this.conns.push(c);
    this.bySock.set(sock, c);
    this.lazyDeadline = undefined;
    this.alarmDeadline = undefined;
    return c;
  }

  /**
   * Closes the oldest sockets without a hello until at most `keep` remain (RECONNECT_CLOSE_CODE: an
   * honest client that was too slow retries). Helloed sockets are never touched.
   */
  private evictPending(keep: number): void {
    for (let guard = 0; guard < MAX_SOCKETS; guard++) {
      let pending = 0;
      let oldest: Conn<S> | null = null;
      for (let i = 0; i < this.conns.length; i++) {
        const c = this.conns[i];
        if (c.slot >= 0) continue;
        pending++;
        if (oldest === null || c.openedAt < oldest.openedAt) oldest = c;
      }
      if (pending <= keep || oldest === null) return;
      this.removeConn(oldest);
      this.deps.transport.close(oldest.sock, RECONNECT_CLOSE_CODE, 'reconnect');
    }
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
    if (p === null || p.clientId !== a.clientId || this.slotConn[a.slot] !== null) {
      this.invalidRestored.push(sock);
      return;
    }
    if (!p.connected) {
      // A reconnect whose save was coalesced: the live socket's attachment proves it.
      p.connected = true;
      p.disconnectedAt = null;
    }
    if (a.build !== undefined && this.state !== null) this.state.build = a.build; // (every live socket has the same)
    this.slotConn[a.slot] = this.addConn(sock, a.slot, a.openedAt);
    // The silence clock survives the wake (to within HEARD_ATTACH_EVERY_MS), and never starts before t0.
    const heardAt = Math.max(a.heardAt ?? this.deps.now(), this.state?.run?.t0 ?? 0);
    this.heardAt[a.slot] = heardAt;
    this.heardAttached[a.slot] = heardAt;
    const stop = this.state?.play?.stop; // (whoever was waited for before the room slept still is)
    this.saidAt[a.slot] = stop?.id === a.slot && this.state?.run ? this.state.run.t0 + stop.at - GUIDE_AWAY_MS : Math.max(this.deps.now(), heardAt);
    // Per-connection flags changed since the last save live in the attachment.
    if (a.ready !== undefined) p.ready = a.ready;
    if (a.readyAt !== undefined) p.readyAt = a.readyAt;
    if (a.restart !== undefined) p.restart = a.restart;
    if (a.hidden !== undefined) p.hidden = a.hidden;
    if (a.hiddenSince !== undefined) p.hiddenSince = a.hiddenSince;
    if (a.activeAt !== undefined && a.activeAt > p.activeAt) p.activeAt = a.activeAt;
    if (a.away !== undefined) p.away = a.away;
    p.link = a.link;
    if (a.car !== undefined) p.car = a.car;
    if (a.look !== undefined) p.look = a.look;
    if (a.sky !== undefined && this.state !== null) this.state.sky = a.sky; // every live socket has the newest
    if (a.race !== undefined && this.state !== null) this.state.race = a.race; // (so has it of this)
    if (a.bumping !== undefined && this.state !== null) this.state.bumping = a.bumping; // (and of this)
    if (a.bumpedBefore !== undefined && this.state !== null) this.state.bumpedBefore = a.bumpedBefore;
    if (a.traffic !== undefined && this.state !== null) this.state.traffic = a.traffic;
    if (a.endless !== undefined && this.state !== null) this.state.endless = a.endless;
    if (a.endlessBefore !== undefined && this.state !== null) this.state.endlessBefore = a.endlessBefore;
    if (a.back && this.state?.phase === 'running' && a.back.life > (p.back?.life ?? 0)) p.back = a.back; // (written anew at every start)
    // A role change not yet saved (P3). Seats are checked against the others in finishRestore().
    if (a.role !== undefined) {
      p.role = a.role;
      p.seat = a.role === 'passenger' ? (a.seat ?? null) : null;
      if (p.role === 'passenger' && p.seat === null) p.role = 'spectator';
      if (this.state?.phase === 'running' && p.role !== 'driver') p.status = p.role === 'passenger' ? 'riding' : 'spectating';
    }
    if (a.standRole !== undefined) {
      p.standRole = a.standRole;
      p.standSeat = a.standRole === 'passenger' ? (a.standSeat ?? null) : null;
      if (p.standRole === 'passenger' && p.standSeat === null) p.standRole = 'spectator';
    }
    if (a.before === null) delete p.before; else if (a.before !== undefined) p.before = a.before;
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
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p !== null && p.connected && this.slotConn[i] === null) this.disconnectPlayer(i, p);
    }
    if (this.wokeToLobby) {
      this.wokeToLobby = false;
      this.attachAll(st);
      this.touch(SAVE_SOON);
    }
    this.checkSeats(st);
    // It knows no places any more: a cut waits until the cars have been heard of again.
    const cut = st.play?.cut?.at ?? null;
    if (cut !== null && cut < this.now + WAKE_CUT_MS) this.nextCut(st, this.now + WAKE_CUT_MS);
    // Always: a run start that was waiting for the gap is in memory only, and is found again here.
    this.settle();
  }

  /**
   * After a wake, roles come from storage and (newer) from the socket attachments. A standing seat
   * that no longer fits (own car, a car whose player does not stand as a driver, a seat someone else
   * holds) turns the standing role into spectator; in the lobby the current role is the standing one.
   * During a run a current seat must be in a car on the road, else that player spectates this run,
   * and every non-driver's status follows the current role. Live attachments win a seat over stored
   * records. True if anything changed.
   */
  private checkSeats(st: RoomState): boolean {
    const running = st.phase === 'running';
    let changed = false;
    let standTaken = 0; // bit car * PASSENGER_SEATS + (seat - 1)
    let taken = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const p = st.players[i];
        if (p === null || (this.slotConn[i] !== null) !== (pass === 0)) continue;
        // The standing choice.
        let standFits = false;
        if (p.standRole === 'passenger' && p.standSeat !== null) {
          const s = p.standSeat;
          const d = s.car === i ? null : (st.players[s.car] ?? null);
          const bit = 1 << (s.car * PASSENGER_SEATS + s.seat - 1);
          standFits = d !== null && d.standRole === 'driver' && (standTaken & bit) === 0;
          if (standFits) standTaken |= bit;
        }
        if (p.standRole === 'passenger' && !standFits) {
          p.standRole = hasTeams(modeOf(st.race)) ? 'driver' : 'spectator'; // (as freePassengers)
          p.standSeat = null;
          changed = true;
        } else if (p.standRole !== 'passenger' && p.standSeat !== null) {
          p.standSeat = null;
          changed = true;
        }
        if (!running) {
          if (p.role !== p.standRole || !sameSeat(p.seat, p.standSeat)) {
            p.role = p.standRole;
            p.seat = copySeat(p.standSeat);
            changed = true;
          }
          continue;
        }
        // The current role, during a run.
        let fits = false;
        if (p.role === 'passenger' && p.seat !== null) {
          const s = p.seat;
          const d = s.car === i ? null : (st.players[s.car] ?? null);
          const bit = 1 << (s.car * PASSENGER_SEATS + s.seat - 1);
          fits = d !== null && d.role === 'driver' && (taken & bit) === 0
            && (d.status === 'driving' || d.status === 'paused');
          if (fits) taken |= bit;
        }
        if (p.role === 'passenger' && !fits) {
          p.role = 'spectator';
          p.seat = null;
          changed = true;
        } else if (p.role !== 'passenger' && p.seat !== null) {
          p.seat = null;
          changed = true;
        }
        const want: PlayerStatus = p.role === 'passenger' ? 'riding' : p.role === 'spectator' ? 'spectating'
          : p.status === 'riding' || p.status === 'spectating' ? 'waiting' : p.status;
        if (p.status !== want) {
          p.status = want;
          changed = true;
        }
      }
    }
    if (changed) {
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const c = this.slotConn[i];
        const p = st.players[i];
        if (c !== null && p !== null) this.attach(c, p);
      }
      this.touch(SAVE_SOON);
    }
    return changed;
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
      this.disconnectPlayer(c.slot, p);
      this.settle();
    }
  }

  private disconnectPlayer(slot: number, p: PlayerRecord): void {
    p.connected = false;
    p.disconnectedAt = this.now;
    if (p.restart) p.activeAt = this.now; // the vote kept them from turning away: the clock starts only now
    p.ready = false;
    p.restart = false;
    if (p.status === 'driving') {
      p.status = 'paused';
      p.pausedSince = this.now;
    }
    if (p.status === 'paused') this.keepZ(slot, p);
    // The last socket leaving saves at once (no later event would flush it). A role or car chosen since the last save, and
    // how far a car came, were kept by this socket only.
    const unsaved = this.chosen[slot] === 1 || p.status === 'paused';
    this.touch(this.conns.length === 0 ? SAVE_NOW : this.connSave(unsaved));
  }

  /**
   * Roster and connection changes (join, reconnect, disconnect, seat-hold expiry): the first in a
   * CONNECTION_SAVE_WINDOW_MS window saves at once, later ones in the window are coalesced, so a
   * script reconnecting in a loop costs about two saves a window. A wake rebuilds what a lost save
   * held: a live socket's reconnect is accepted from its attachment, a disconnect is found again (its
   * seat hold then restarts from the wake), a lost new record makes that socket reconnect. `unsaved`: somebody leaves
   * whose changes a wake could not rebuild: one more save a window.
   */
  private connSave(unsaved = false): number {
    if (this.now - this.lastConnSaveAt >= CONNECTION_SAVE_WINDOW_MS) {
      this.lastConnSaveAt = this.now;
      return SAVE_NOW;
    }
    if (unsaved && this.now - this.lastLeaveSaveAt >= CONNECTION_SAVE_WINDOW_MS) {
      this.lastLeaveSaveAt = this.now;
      return SAVE_NOW;
    }
    return SAVE_SOON;
  }

  // -------------------------------------------------------------- frames

  /**
   * P5: an introduction for one other page, passed on with the sender's own slot and link id. Anything that does
   * not fit (too long, malformed, nobody or somebody else there by now) is dropped without a word, and nothing
   * about it is kept: no touch(), no attachment, no log.
   */
  private signal(c: Conn<S>, text: string): void {
    const r = c.sig.take(this.now);
    if (r === TAKE_ABUSE) return this.reject(c, 'RATE_LIMITED');
    if (r !== TAKE_OK || tooBig(text, MAX_SIGNAL_BYTES)) return;
    const parsed = parseClientMessage(text);
    if (!parsed.ok || parsed.msg.t !== 'signal') return;
    const { to, link, d } = parsed.msg;
    const st = this.state;
    const from = st?.players[c.slot]?.link;
    const target = this.slotConn[to];
    if (st === null || from === undefined || target === null || target === c || st.players[to]?.link !== link) return;
    this.deps.transport.send(target.sock, JSON.stringify({ t: 'signal', from: c.slot, link: from, d } satisfies { t: 'signal'; from: number; link: number; d: SignalData }));
  }

  private control(c: Conn<S>, text: string): void {
    // Introductions have limits of their own, and never take from what the other controls need.
    if (c.slot >= 0 && text.startsWith(SIGNAL_PREFIX)) return this.signal(c, text);
    if (c.slot >= 0 && text.startsWith(HIT_PREFIX)) return this.hitNews(c, text);
    const r = c.ctl.take(this.now);
    if (r === TAKE_ABUSE) return this.reject(c, 'RATE_LIMITED');
    // Beyond the rate a control is dropped, except a well-formed crash (P4): a lost one would leave the
    // car on the road for everyone else, the driver never out, maybe the run never over. Nor may the end of
    // somebody's race get lost. Both still count as drops toward the abuse close, and are taken once per run.
    if (r === TAKE_DROP && !this.isCrashOrFinish(c, text)) return;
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
    if (msg.t === 'signal') return; // (not written with `t` first: no client of ours sends that)
    if (msg.t === 'ping') {
      this.deps.transport.send(c.sock, JSON.stringify({ t: 'pong', t1: msg.t1, t2: this.now }));
      return;
    }
    if (msg.t === 'role') return this.roleRequest(c, st, p, msg.role, msg.seat ?? null);
    if (msg.t === 'leaveCar') return this.leaveCar(c, st, p, msg.away === true);
    if (msg.t === 'remove') return this.removePlayer(c, st, p, msg.id);
    if (msg.t === 'sky') return this.setSky(c, st, p, msg.sky);
    if (msg.t === 'race') return this.setRace(c, st, p, msg.race);
    if (msg.t === 'bumping') return this.setBumping(c, st, p, msg.bumping);
    if (msg.t === 'traffic') return this.setTraffic(c, st, p, msg.traffic);
    if (msg.t === 'endless') return this.setEndless(c, st, p, msg.endless);
    if (msg.t === 'finish') return this.finish(c, st, p, msg.runMs);
    if (msg.t === 'touch') return this.touched(c, st, p);
    if (msg.t === 'car') return this.setCar(c, p, msg.car);
    if (msg.t === 'look') return this.setLook(c, p, msg.look);
    if (msg.t === 'teams') return this.makeTeams(c, st, p);
    if (msg.t === 'peek') return this.peek(c, st, p, msg.runMs);
    if (msg.t === 'tap') return this.tap(c, st, p, msg.way);
    if (msg.t === 'horn') return this.horn(c, st, p);
    if (msg.t === 'hazards') return this.setHazards(c, st, p, msg.on);
    if (msg.t === 'catchUp') return this.catchUp(c, st, p);
    if (msg.t === 'pass') {
      // (Kept for the results. Nobody needs it before, so nothing is sent or saved for it.)
      if (st.phase === 'running' && (onRoad(p) || p.status === 'out') && msg.cm < (p.pass ?? Infinity)) p.pass = msg.cm;
      return;
    }
    if (msg.t === 'spikes') return this.laySpikes(c, st, p, msg.lane);
    if (msg.t === 'hit') return; // (not written with `t` first, as our pages do: it would get round the limit for hits)
    if (msg.t === 'crash') return this.crash(c, st, p, msg.runMs, msg.state, msg.after, msg.life, msg.did);
    if (msg.t === 'claim') return this.claim(c, st, p, msg.id, msg.runMs, msg.state);
    if (msg.t === 'wreck') return this.wreck(c, st, msg.id, msg.runMs, msg.state);
    // State-changing controls. A no-op costs nothing; anything else draws on the tight bucket.
    const running = st.phase === 'running';
    const counting = running && st.run !== null && this.now >= st.run.t0; // no restarts in the countdown
    let effective: boolean;
    if (msg.t === 'ready') effective = (!running && p.ready !== msg.ready) || p.away;
    else if (msg.t === 'restart') effective = counting && (p.restart !== msg.press || p.away);
    // "Visible" is also a sign of life for whoever an away clock may run for: out, or not ready in the lobby.
    else effective = p.hidden !== msg.paused || (!msg.paused && (p.away || p.status === 'out' || (!running && !p.ready)));
    // ("I am here again" is never dropped: a passenger's page says it once, and would count as hidden from then on. There are no more of them than of the hiding before.)
    const again = msg.t === 'pause' && !msg.paused && p.hidden;
    if (!effective || (!again && !this.spend(c))) return;
    switch (msg.t) {
      case 'ready':
        if (!running) {
          p.ready = msg.ready;
          p.readyAt = msg.ready ? this.now : null;
        }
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
            p.activeAt = this.now; // they were here until now
          }
          if (p.status === 'driving') {
            // Starts the grace. Coalesced, not saved at once (8 seats toggling would cost 8 saves a
            // second): the attachment's hidden + hiddenSince rebuild the pause after a wake.
            p.status = 'paused';
            p.pausedSince = this.now;
            this.keepZ(c.slot, p); // rides on that save
            this.touch(SAVE_SOON);
            if (st.run !== null && st.play?.bomb !== undefined) this.bombs.hid(st, st.play.bomb, c.slot, this.now - st.run.t0);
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
        if (st.play?.duo !== undefined) this.settle(); // (somebody is waited for, or no more)
        return;
    }
  }

  /**
   * A control frame over the rate that is a well-formed crash or finish from a helloed socket (not oversized).
   * The substring test keeps a flood of other dropped frames from being parsed.
   */
  private isCrashOrFinish(c: Conn<S>, text: string): boolean {
    if (c.slot < 0 || tooBig(text) || !(text.includes('"crash"') || text.includes('"finish"'))) return false;
    const parsed = parseClientMessage(text);
    return parsed.ok && (parsed.msg.t === 'crash' || parsed.msg.t === 'finish');
  }

  /** Takes a token from the tight state-change bucket. False if dropped (or the socket was closed). */
  private spend(c: Conn<S>): boolean {
    const s = c.act.take(this.now);
    if (s === TAKE_ABUSE) {
      this.reject(c, 'RATE_LIMITED');
      return false;
    }
    return s === TAKE_OK;
  }

  /** A refused role request: only the requester hears of it. Costs no state-change token. */
  private deny(c: Conn<S>, reason: DeniedReason): void {
    this.deps.transport.send(c.sock, JSON.stringify({ t: 'denied', reason }));
  }

  /**
   * Lobby: driver; passenger in a free seat of a driver's car; spectator. Sets the current and the
   * standing role. During a run: 'driver' only sets the standing role (drive from the next run on;
   * nobody gets a car now); a driver on the road keeps the car (not-now); anyone else may ride in a
   * free seat of a car on the road, or spectate, for this run only. A driver who stops being one frees
   * their passengers.
   */
  private roleRequest(c: Conn<S>, st: RoomState, p: PlayerRecord, role: PlayerRole, seat: SeatRef | null): void {
    const running = st.phase === 'running';
    if (running && role === 'driver') return this.standAsDriver(c, p);
    if (running && (p.status === 'driving' || p.status === 'paused')) return this.deny(c, 'not-now');
    const want: PlayerStatus = role === 'passenger' ? 'riding' : 'spectating';
    if (role === p.role && (!running || p.status === want) && (role !== 'passenger' || sameSeat(p.seat, seat))) {
      if (!running && role !== 'passenger') this.ownNow(c, p);
      return; // already so: free
    }
    if (role === 'passenger') {
      if (seat === null) return; // the parser guarantees a seat
      // Lobby: the car of a standing driver, a seat no standing passenger holds (in the lobby the
      // current roles equal the standing ones). Run: a car on the road, a seat nobody rides in.
      const d = seat.car === c.slot ? null : st.players[seat.car];
      const ok = d !== null && (running ? d.role === 'driver' && (d.status === 'driving' || d.status === 'paused')
        : d.standRole === 'driver');
      if (!ok) return this.deny(c, 'no-such-car');
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const q = st.players[i];
        if (i === c.slot || q === null) continue;
        if (running ? q.role === 'passenger' && sameSeat(q.seat, seat) : q.standRole === 'passenger' && sameSeat(q.standSeat, seat)) {
          return this.deny(c, 'seat-taken');
        }
      }
    }
    if (!this.spend(c)) return;
    // Co-pilot: a seat is taken for that mode, whatever else is chosen holds for the modes after it, too.
    if (!running && hasTeams(modeOf(st.race))) { if (role === 'passenger') p.before ??= { role: p.standRole, seat: copySeat(p.standSeat) }; else delete p.before; }
    const wasDriver = p.role === 'driver';
    p.role = role;
    p.seat = role === 'passenger' ? copySeat(seat) : null;
    if (running) {
      p.status = want;
      p.pausedSince = null;
      p.outSince = null;
    } else {
      p.standRole = role;
      p.standSeat = copySeat(p.seat);
    }
    if (wasDriver && role !== 'driver') this.freePassengers(st, c.slot, !running);
    this.chosen[c.slot] = 1;
    this.touch(SAVE_SOON); // coalesced: the attachment written by active() carries it over a wake
    this.active(c, p);
    this.settle();
  }

  /** They stand like this by their own choice now, not that of a team. */
  private ownNow(c: Conn<S>, p: PlayerRecord): void {
    if (p.before === undefined) return;
    delete p.before;
    this.chosen[c.slot] = 1;
    this.touch(SAVE_SOON);
    this.attach(c, p);
  }

  /** Mid-run `role: 'driver'`: stand as a driver from the next run on. Nothing changes now. */
  private standAsDriver(c: Conn<S>, p: PlayerRecord): void {
    if (p.standRole === 'driver') return this.ownNow(c, p); // already: free
    if (!this.spend(c)) return;
    delete p.before; // (their own choice now, not that of a team)
    p.standRole = 'driver';
    p.standSeat = null;
    this.chosen[c.slot] = 1;
    this.touch(SAVE_SOON); // not in the snapshot: no broadcast; the attachment carries it over a wake
    this.active(c, p);
    this.settle(); // everyone may have pressed restart already, waiting for a driver
  }

  /**
   * A driver on the road gives up the car: out for this run, passengers become spectators. Not during
   * the countdown (like restart): a free no-op before run time 0.
   */
  private leaveCar(c: Conn<S>, st: RoomState, p: PlayerRecord, nobody: boolean): void {
    if (st.phase !== 'running' || st.run === null || this.now < st.run.t0) return; // free
    if (p.status !== 'driving' && p.status !== 'paused') return; // free
    if (!this.spend(c)) return;
    this.cutFirst(st);
    if (!onRoad(p)) return; // (that was their cut)
    this.goOut(st, c.slot, p, 'left', this.now);
    this.active(c, p);
    // (Their page left the car, not they: nobody waits for them until they touch something, not even once the run is over.)
    if (nobody) { p.away = true; p.activeAt = p.outSince = 0; this.attach(c, p); }
    this.settle();
  }

  /** P7: the leader chooses weather and time of day. Any time: a run under way keeps its own, the next one has this. */
  private setSky(c: Conn<S>, st: RoomState, p: PlayerRecord, sky: SkyChoice): void {
    if (this.leaderOf(st) !== c.slot || (st.sky.weather === sky.weather && st.sky.time === sky.time)) return; // free
    if (!this.spend(c)) return;
    st.sky = sky;
    this.touch(SAVE_SOON); // coalesced: the attachments carry it over a wake
    this.active(c, p);
    this.attachAll(st);
  }

  /** Race or cruise, chosen by the leader like the weather: a run under way keeps its own. */
  private setRace(c: Conn<S>, st: RoomState, p: PlayerRecord, race: RaceChoice): void {
    if (this.leaderOf(st) !== c.slot || sameRace(st.race, race)) return; // free
    if (!this.spend(c)) return;
    this.takeRace(st, race);
    this.touch(SAVE_SOON); // coalesced: the attachments carry it over a wake
    this.active(c, p);
    this.attachAll(st);
  }

  private takeRace(st: RoomState, race: RaceChoice): void {
    // Police chase: bumping and endless respawns are on to begin with (the leader can switch them off), and afterwards as they were before.
    const was = modeOf(st.race), is = modeOf(race);
    if (is === 'chase' && was !== 'chase') {
      st.bumpedBefore = st.bumping;
      st.endlessBefore = st.endless;
      st.bumping = st.endless = true;
    } else if (was === 'chase' && is !== 'chase') {
      st.bumping = st.bumpedBefore === true;
      st.endless = st.endlessBefore === true;
    }
    st.race = race;
    if (hasTeams(was) && !hasTeams(is)) this.ownChoices(st);
  }

  /** Co-pilot is over, and the seats belonged to it: everybody drives, rides or watches again as they had chosen before it. */
  private ownChoices(st: RoomState): void {
    const now = st.phase === 'lobby';
    for (const rides of [false, true]) for (let i = 0; i < MAX_PLAYERS; i++) { // (a seat needs its driver first)
      const p = st.players[i], own = p?.before;
      if (p === null || own === undefined || (own.role === 'passenger') !== rides) continue;
      delete p.before;
      // (Somebody may be on that seat for good. Whoever still has a `before` is only about to leave it.)
      const taken = own.role === 'passenger' && st.players.some((q, k) => k !== i && q !== null && q.before === undefined && q.standRole === 'passenger' && sameSeat(q.standSeat, own.seat));
      if (taken) this.stand(i, p, 'driver', null, now); else this.stand(i, p, own.role, own.seat, now);
      const c = this.slotConn[i];
      this.chosen[i] = 1;
      if (c !== null) this.attach(c, p); else this.touch(SAVE_NOW); // (also when nothing but `before` has changed)
    }
    this.lostSeats(st, now, false);
  }

  /** Party night: the round is played, the next mode comes. */
  private nextMode(st: RoomState): void {
    // (Whoever went out early and has touched nothing since is still here for the next round.)
    this.takeRace(st, nextRound(st.race, st.players.filter((p) => p !== null && p.connected && (p.before?.role ?? p.standRole) === 'driver').length)); // (whom the game put into a seat for a round in teams would drive)
  }

  /** Whether the players' cars can bump into each other, chosen by the leader the same way. */
  private setBumping(c: Conn<S>, st: RoomState, p: PlayerRecord, bumping: boolean): void {
    if (this.leaderOf(st) !== c.slot || st.bumping === bumping || !picksBumping(st.race)) return; // free
    if (!this.spend(c)) return;
    st.bumping = bumping;
    this.touch(SAVE_SOON); // coalesced: the attachments carry it over a wake
    this.active(c, p);
    this.attachAll(st);
  }

  /** How full the road is, chosen by the leader the same way. */
  private setTraffic(c: Conn<S>, st: RoomState, p: PlayerRecord, traffic: TrafficLevel): void {
    if (this.leaderOf(st) !== c.slot || st.traffic === traffic) return; // free
    if (!this.spend(c)) return;
    st.traffic = traffic;
    this.touch(SAVE_SOON); // coalesced: the attachments carry it over a wake
    this.active(c, p);
    this.attachAll(st);
  }

  /** Endless respawns, chosen by the leader the same way. */
  private setEndless(c: Conn<S>, st: RoomState, p: PlayerRecord, endless: boolean): void {
    if (this.leaderOf(st) !== c.slot || st.endless === endless || !picksEndless(st.race)) return; // free
    if (!this.spend(c)) return;
    st.endless = endless;
    this.touch(SAVE_SOON); // coalesced: the attachments carry it over a wake
    this.active(c, p);
    this.attachAll(st);
  }

  /** Race: a car's new frame. How far it is, as far as that can be true, and whether the race still moves. No allocation. */
  private believe(slot: number): boolean {
    const z = this.frameZ(slot) / 100, was = this.raceZ[slot];
    if (was === was) {
      const way = this.raceWay[slot] + (RACE_TOP_SPEED * (this.now - this.raceAt[slot])) / 1000;
      // (Once not believed, there is no limit: in time every car can have come to where it says it is.)
      this.raceWay[slot] = this.raceLost[slot] === 1 ? way : Math.min(RACE_BLIND_M, way);
      this.raceAt[slot] = this.now;
      this.raceLost[slot] = z - was > this.raceWay[slot] ? 1 : 0;
      if (this.raceLost[slot] === 1) return false;
      if (z > was) this.raceWay[slot] -= z - was;
    } else {
      this.raceAt[slot] = this.now;
      this.raceBest[slot] = z;
    }
    this.raceZ[slot] = z;
    return true;
  }

  /** Race: a car's newest place, if it is believed; and nobody moving any more ends it. */
  private followRace(st: RoomState, run: RunInfo, slot: number): void {
    if (!this.believe(slot)) return;
    const z = this.raceZ[slot];
    if (z < gateZ(run.race.km)) this.raceNearMs[slot] = Math.min(this.frameRunMs(slot), this.runTimeMax(run));
    if (this.now < run.t0) return;
    if (!(this.raceMovedAt === this.raceMovedAt) || z > this.raceBest[slot] + RACE_STILL_M) {
      this.raceMovedAt = this.now;
      this.raceBest[slot] = Math.max(this.raceBest[slot], z);
      // On the way again: the notice is taken back.
      if (st.raceEndsAt !== null && !someoneIn(st)) { st.raceEndsAt = null; this.touch(SAVE_NOW); }
    } else if (st.raceEndsAt === null && this.now - this.raceMovedAt > RACE_STILL_MS && !someoneIn(st)) {
      st.raceEndsAt = this.now + RACE_STILL_CALL_MS;
      this.touch(SAVE_NOW);
    }
  }

  /** Last one out: where a car is, and the cut itself once every car's place from after it is here. */
  private followCut(st: RoomState, run: RunInfo, slot: number): void {
    // (From the run before, still on its way.)
    if (this.frameRunMs(slot) > this.runTimeMax(run) || !this.believe(slot)) return;
    this.places.note(slot, this.frameRunMs(slot), this.raceZ[slot], Math.max(-RACE_TOP_SPEED, Math.min(RACE_TOP_SPEED, this.frameSpeedZ(slot))));
    const at = st.play?.cut?.at ?? null;
    if (at === null || this.now < at || this.frameRunMs(slot) < at - run.t0) return;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p !== null && p.status === 'driving' && p.connected && !this.places.knows(i)) return;
    }
    this.cut(st);
  }

  /**
   * Last one out: the car that was last at the moment of the cut goes out, however long after it this is worked out. Two cars
   * at the very same place: the higher slot. Then the clock for the next one, and settle() sees whether one is left.
   */
  private cut(st: RoomState): void {
    const cut = st.play?.cut, run = st.run;
    if (cut === undefined || cut.at === null || run === null) return;
    const at = cut.at;
    let last = -1, least = Infinity, left = 0;
    /** The last two: whoever is not here does not win. */
    const two = this.driversLeft(st) === 2;
    for (let i = MAX_PLAYERS - 1; i >= 0; i--) {
      const p = st.players[i];
      if (p === null || !onRoad(p)) continue;
      left++;
      const place = this.places.at(i, p.status === 'paused');
      // (Never heard of since the room woke up: where it was when it was lost.)
      let z = !Number.isNaN(place) ? place : p.lastZ !== null ? p.lastZ / 100 : startZ(i);
      if (two && !p.connected) z -= AWAY_BEHIND_M;
      if (z < least) { least = z; last = i; }
    }
    if (last < 0) return;
    cut.n++;
    cut.out = last;
    left--;
    // (Asleep for a while, a room does not make up for the cuts it missed.)
    this.nextCut(st, Math.max(at, this.now - CUT_WAIT_MS) + cutEvery(left));
    this.goOut(st, last, st.players[last]!, 'cut', at);
    this.settle();
  }

  private nextCut(st: RoomState, at: number | null): void {
    const cut = st.play?.cut;
    if (cut === undefined || st.run === null) return;
    cut.at = at;
    this.places.await(at === null ? Infinity : at - st.run.t0);
    this.touch(SAVE_NOW);
  }

  /** Last one out: what happens now comes after a cut that is not worked out yet, so that one is first. `runMs`: when it happened. */
  private cutFirst(st: RoomState, runMs = Infinity): void {
    const at = st.play?.cut?.at ?? null;
    if (at !== null && st.run !== null && this.now >= at && runMs >= at - st.run.t0) this.cut(st);
  }

  /** Police chase: a car's newest place, and whoever is caught by now joins the police. */
  private followChase(st: RoomState, run: RunInfo, chase: ChaseState, slot: number): void {
    const now = this.now - run.t0, b = this.lastCar, o = slot * CAR_STATE_BYTES, reach = reachOf(levelOf(run.race, run.traffic));
    this.track.on = reach;
    // Back from far behind: that far behind the last runner, and not right behind one.
    const back = st.players[slot]?.back;
    if (back?.far && this.raceZ[slot] !== this.raceZ[slot]) {
      const last = this.lastRunner(st, chase, now);
      const to = back.with === undefined ? null : st.players[back.with];
      const z = back.with === undefined ? last - reach.near : to !== null && onRoad(to) ? this.placeNow(back.with, now) - WITH_M : Infinity;
      this.raceZ[slot] = Number.isFinite(z) ? z : back.z; // (nobody left to come back to: where it was)
      this.raceAt[slot] = this.now; this.raceWay[slot] = reach.near / 2; this.raceLost[slot] = 0;
    }
    if (this.frameRunMs(slot) > this.runTimeMax(run) || !this.believe(slot)) return;
    const x = (b[o + CAR_X_AT] | (b[o + CAR_X_AT + 1] << 8) | (b[o + CAR_X_AT + 2] << 16) | (b[o + CAR_X_AT + 3] << 24)) / 100;
    const vx = (((b[o + CAR_V_AT] | (b[o + CAR_V_AT + 1] << 8)) << 16) >> 16) / 100;
    this.track.note(slot, this.frameRunMs(slot), x, this.raceZ[slot], vx, this.frameSpeedZ(slot));
    if (this.raceZ[slot] < gateZ(run.race.km)) this.raceNearMs[slot] = this.frameRunMs(slot);
    this.judge(st, run, chase);
  }

  /** Police chase: whoever is caught by now joins the police, and what becomes of whoever crashed right in front of them (letGo). */
  private judge(st: RoomState, run: RunInfo, chase: ChaseState): void {
    const now = this.now - run.t0;
    let here = 0;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p !== null && p.status === 'driving' && p.connected && !this.isHeld(i) && !(p.back !== undefined && now < p.back.ms + 500)) here |= 1 << i;
    }
    if (this.takeCatches(st, run, chase, here)) this.settle();
    for (let i = 0; i < MAX_PLAYERS; i++) if (this.isHeld(i)) this.letGo(st, run, chase, i, now);
  }

  private isHeld(slot: number): boolean { return this.held[slot] === this.held[slot]; }

  /** When the room has waited long enough for what the police say of a crash (Infinity: it waits for nothing). They may all have gone silent, so it has an alarm. */
  private heldDue(run: RunInfo): number {
    let due = Infinity;
    for (let i = 0; i < MAX_PLAYERS; i++) if (this.isHeld(i)) due = Math.min(due, run.t0 + this.held[i] + HELD_MS);
    return due;
  }

  /** Police chase without respawns: whether a runner who crashed with police behind them was caught before that. Then they are police, who always come back; otherwise they went out as they crashed. */
  private letGo(st: RoomState, run: RunInfo, chase: ChaseState, slot: number, now: number): void {
    const ms = this.held[slot], p = st.players[slot], caught = everPolice(chase, slot);
    if (p === null || !(caught || this.track.past(ms) || now >= ms + HELD_MS)) return;
    this.held[slot] = Number.NaN;
    if (caught) {
      this.down(run, slot, p, ms, COME_BACK_MS);
      this.track.leave(slot, ms, p.back!.ms);
      const c = this.slotConn[slot];
      if (c !== null) this.attach(c, p);
    } else {
      this.goOut(st, slot, p, 'crashed', run.t0 + ms);
      this.settle();
    }
  }

  /** Whoever is caught by now joins the police. `here`: the cars whose places are waited for, a bit per slot (0: the run is over, what is known has to do). */
  private takeCatches(st: RoomState, run: RunInfo, chase: ChaseState, here: number): boolean {
    let any = false;
    while (this.track.look(chase, here, this.now - run.t0, this.chased) > 0) {
      for (const c of this.track.caught) {
        const p = st.players[c.slot], out = st.outcomes[c.slot];
        if (p === null || everPolice(chase, c.slot)) continue;
        this.join(st, c.slot, c.ms, c.by);
        // (Through the gate since, or out of the car, but it was too late by then.)
        st.outcomes[c.slot] = out === null || onRoad(p) ? null
          : chaseResult(chase, { id: c.slot, nickname: out.nickname, distance: Math.min(out.distance, run.race.km * 1000 - 10), timeMs: out.timeMs, outcome: 'caught' });
        const by = c.by < 0 ? null : st.outcomes[c.by];
        if (by !== null) chaseResult(chase, by); // (who caught them has left the car since: one more for them)
        any = true;
      }
    }
    return any;
  }

  /** Whether the car of `slot` took part in the chase at run time `t`: on the road, not crashed, not through the gate. */
  private readonly chased = (slot: number, t: number): boolean => {
    const st = this.state!, p = st.players[slot], out = st.outcomes[slot];
    if (p === null || t >= this.held[slot] || (out?.outcome === 'finished' && t >= out.timeMs)) return false;
    if (!onRoad(p) && !(p.status === 'out' && t < this.lasted[slot])) return false; // (they left the car a moment ago)
    return p.back === undefined || t >= p.back.ms || t < this.crashedMs[slot];
  };

  /** Police chase: nobody is left to catch. */
  private chaseOver(st: RoomState, chase: ChaseState): boolean {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p !== null && onRoad(p) && st.outcomes[i] === null && !everPolice(chase, i) && !this.isHeld(i)) return false;
    }
    return true;
  }

  /** Police chase: all police have left the run, and there are still two runners or more: the one furthest back takes over. */
  private newPolice(st: RoomState, run: RunInfo, chase: ChaseState): void {
    const now = this.now - run.t0;
    let runners = 0, last = -1, least = Infinity, lastHere = false;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p === null || !onRoad(p)) continue;
      if (everPolice(chase, i)) return;
      if (st.outcomes[i] !== null || this.isHeld(i)) continue; // (whoever lies there is out, or police already)
      runners++;
      const z = this.raceZ[i] === this.raceZ[i] ? this.raceZ[i] : p.back?.z ?? startZ(i);
      // (Whoever is away right now, or has their tab hidden, is asked last: nobody would be chased.)
      const isHere = p.connected && p.status === 'driving';
      if (last < 0 || (isHere === lastHere ? z < least : isHere)) { least = z; last = i; lastHere = isHere; }
    }
    // (Unless they caught somebody just before they left.)
    if (runners >= 2 && !this.takeCatches(st, run, chase, 0)) this.join(st, last, Math.max(0, Math.round(now)), TOOK_OVER);
  }

  /** Police chase: how far the last runner on the road is by now, m (Infinity: there is none). The pages see each other directly, the room hears of them once a second. */
  private lastRunner(st: RoomState, chase: ChaseState, now: number): number {
    let last = Infinity;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (st.players[i] === null || !this.chased(i, now) || isPolice(chase, i, now)) continue;
      last = Math.min(last, this.placeNow(i, now));
    }
    return last;
  }

  private placeNow(slot: number, now: number): number {
    const since = this.hasLastCar[slot] === 1 ? Math.max(0, Math.min(PLACE_KEEPS_MS, now - this.frameRunMs(slot))) : 0;
    return this.raceZ[slot] + (this.frameSpeedZ(slot) * since) / 1000;
  }

  /** Police chase: a runner is police from run time `ms` on, caught by `by` or in place of police who have left (TOOK_OVER). Never by a crash. */
  private join(st: RoomState, slot: number, ms: number, by: number): void {
    const { joined } = st.play!.chase!;
    if (joined.some((j) => j.slot === slot)) return;
    joined.push({ slot, ms, by });
    this.touch(SAVE_NOW);
  }

  /**
   * Police chase: a police car that everybody has left behind asks for another go, nearer to them; or one that was right behind a runner as
   * they crashed, by the clock of the room, wants to come back with them: once for each crash, however often it asks.
   */
  private catchUp(c: Conn<S>, st: RoomState, p: PlayerRecord): void {
    const run = st.run, chase = st.play?.chase;
    if (st.play?.bomb !== undefined) return this.bombLeap(c, st, p, st.play.bomb);
    if (st.phase !== 'running' || run === null || chase === undefined || !onRoad(p) || this.hasLastCar[c.slot] === 0) return;
    const now = this.now - run.t0;
    if (now < HEAD_START_MS || !isPolice(chase, c.slot, now)) return;
    const lost = this.track.lost(c.slot, this.comesToo);
    if (lost >= 0) {
      this.goBack(c, run, p, now, st.players[lost]!.back!.ms + WITH_LATER_MS - now);
      p.back!.with = lost;
      this.track.takes(lost, c.slot, p.back!.ms);
      this.active(c, p);
      return;
    }
    // (A runner near them has just crashed, and the room has not looked that far: it will know in a moment whether they come back together. The page asks again.)
    for (let i = 0; i < MAX_PLAYERS; i++) if (st.players[i] !== null && !everPolice(chase, i) && this.track.unseen(i) && Math.abs(this.raceZ[i] - this.raceZ[c.slot]) < JUST_BEHIND_M) return;
    if (this.now - this.caughtUpAt[c.slot] < CATCH_UP_EVERY_MS) return;
    const last = this.lastRunner(st, chase, now);
    if (last === Infinity || !(this.raceZ[c.slot] < last - reachOf(levelOf(run.race, run.traffic)).far + CATCH_UP_SLACK_M)) return;
    this.caughtUpAt[c.slot] = this.now;
    this.goBack(c, run, p, now, CATCH_UP_MS);
    this.active(c, p);
  }

  /** Police may come back with the runner in `slot`: they have crashed, the room has looked as far as that (the newest time, if there were several), and they are here and still in the chase. */
  private readonly comesToo = (slot: number): boolean => {
    const st = this.state!, p = st.players[slot];
    return p !== null && onRoad(p) && p.connected && p.back !== undefined && st.outcomes[slot] === null && !everPolice(st.play!.chase!, slot) && !this.track.unseen(slot);
  };

  private goBack(c: Conn<S>, run: RunInfo, p: PlayerRecord, now: number, away: number): void {
    this.crashedMs[c.slot] = now;
    this.down(run, c.slot, p, now, away, true);
    this.track.leave(c.slot, now, p.back!.ms);
  }

  /** Police chase: the police lay a strip of spikes ahead of the runner in front, on the lane they ask for. One clock for all of them. */
  private laySpikes(c: Conn<S>, st: RoomState, p: PlayerRecord, lane: number): void {
    const run = st.run, chase = st.play?.chase;
    if (st.phase !== 'running' || run === null || chase === undefined || p.status !== 'driving') return;
    const now = this.now - run.t0;
    if (!isPolice(chase, c.slot, now) || spikesIn(chase.spikes, now) > 0) return;
    let first = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < MAX_PLAYERS; i++) if (this.chased(i, now) && !isPolice(chase, i, now) && this.raceZ[i] > first) first = this.raceZ[i];
    if (!Number.isFinite(first) || gateZ(run.race.km) - first < SPIKES.gate) return;
    chase.spikes = { ms: Math.round(now), z: Math.round(first + SPIKES.ahead), lane, by: c.slot };
    this.touch(SAVE_NOW);
    this.active(c, p);
  }

  /** The speed along z in a car's newest frame, m/s. */
  private frameSpeedZ(slot: number): number {
    const b = this.lastCar, o = slot * CAR_STATE_BYTES + CAR_V_AT + 4;
    return (((b[o] | (b[o + 1] << 8)) << 16) >> 16) / 100;
  }

  private forgetRace(): void {
    this.track.clear();
    this.crashedMs.fill(Number.NaN);
    this.held.fill(Number.NaN);
    this.caughtUpAt.fill(Number.NEGATIVE_INFINITY);
    this.duelUntil = 0;
    this.places.clear();
    this.raceMovedAt = Number.NaN;
    this.raceNearMs.fill(0);
    this.raceLost.fill(0);
    this.raceWay.fill(100);
    this.raceAt.fill(this.now);
    for (let i = 0; i < MAX_PLAYERS; i++) this.raceZ[i] = this.raceBest[i] = startZ(i);
  }

  /**
   * Race: the sender's car drove through the gate. Taken once per run, from run time 0 on, from a driver on the road
   * who is believed to be there (followRace); anything else is a free no-op. The run time is held to what the room's clock
   * allows (FINISH_LATE_MS back, as far ahead as a crash's), is not before the car's last frame ahead of the gate, and
   * nobody drives their way faster than MAX_RESULT_SPEED. In a strict race, who hit traffic on the way (a claim) is out. The
   * result stands from here on, whatever happens to the car: they roll on, the others get RACE_LAST_CALL_MS after the
   * first of them, and settle() ends the race sooner when nobody is left to wait for.
   */
  private finish(c: Conn<S>, st: RoomState, p: PlayerRecord, reported: number): void {
    const run = st.run;
    if (st.phase !== 'running' || run === null || run.race.km === 0 || this.now < run.t0) return;
    if (p.role !== 'driver' || !onRoad(p) || st.outcomes[c.slot] !== null) return;
    if (st.play?.chase !== undefined && isPolice(st.play.chase, c.slot, this.now - run.t0)) return; // (the police go nowhere)
    const km = run.race.km, gate = gateZ(km);
    if (this.hasLastCar[c.slot] === 0 || !(this.raceZ[c.slot] >= gate - GATE_SLACK_M)) return;
    if (run.race.strict && this.hitTraffic(c.slot)) {
      this.goOut(st, c.slot, p, 'touched', this.now);
      this.active(c, p);
      this.settle();
      return;
    }
    const timeMs = Math.round(Math.min(Math.max(reported, this.now - run.t0 - FINISH_LATE_MS, this.raceNearMs[c.slot] - 50, 0), this.runTimeMax(run)));
    if (gate - startZ(c.slot) > (timeMs / 1000) * MAX_RESULT_SPEED) return;
    st.outcomes[c.slot] = {
      id: c.slot, nickname: p.nickname, distance: km * 1000, timeMs, outcome: 'finished', raceMs: Math.round(teamMs(officialMs(timeMs, c.slot, km), blindCar(teamCars(st.play), c.slot))),
    };
    if (teamCars(st.play) !== null) { const { guide } = this.guides(st, c.slot); if (guide >= 0) p.led = guide; }
    st.raceEndsAt ??= this.now + (teamCars(st.play) === null ? RACE_LAST_CALL_MS : BLIND_LAST_CALL_MS);
    // How far the others are rides on this save: the race may end after a wake, which has no frames.
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const q = st.players[i];
      if (q !== null && onRoad(q)) this.keepZ(i, q);
    }
    this.touch(SAVE_NOW);
    this.active(c, p);
    this.settle();
  }

  private hitTraffic(slot: number): boolean {
    for (const [id, w] of this.wrecks) if (id >= 0 && w.slot === slot) return true;
    return false;
  }

  /** Strict race: the sender's car touched the traffic. They go out as by leaveCar; behind the gate it no longer matters. */
  private touched(c: Conn<S>, st: RoomState, p: PlayerRecord): void {
    if (st.phase !== 'running' || st.run === null || !st.run.race.strict || this.now < st.run.t0) return; // free
    if (!onRoad(p) || st.outcomes[c.slot] !== null) return; // free
    if (!this.spend(c)) return;
    this.goOut(st, c.slot, p, 'touched', this.now);
    this.active(c, p);
    this.settle();
  }

  /** P7: a player's car from the next run on. */
  private setCar(c: Conn<S>, p: PlayerRecord, car: CarId): void {
    if (p.car === car) return; // free
    if (!this.spend(c)) return;
    p.car = car;
    this.chosen[c.slot] = 1;
    this.touch(SAVE_SOON);
    this.active(c, p);
  }

  /** Who a player is to look at, at once. */
  private setLook(c: Conn<S>, p: PlayerRecord, look: LookId): void {
    if (p.look === look) return; // free
    if (!this.spend(c)) return;
    p.look = look;
    this.chosen[c.slot] = 1;
    this.touch(SAVE_SOON);
    this.active(c, p);
  }

  /**
   * The leader removes a player from the lobby: told and closed, and the slot is free at once (no seat
   * hold). Works on an offline player's held seat too. Lobby only: a run ends by itself when nobody drives.
   */
  private removePlayer(c: Conn<S>, st: RoomState, p: PlayerRecord, id: number): void {
    if (st.phase !== 'lobby' || id === c.slot || st.players[id] === null || this.leaderOf(st) !== c.slot) return; // free
    if (!this.spend(c)) return;
    const target = this.slotConn[id];
    if (target !== null) {
      this.removeConn(target);
      this.refuse(target.sock, 'REMOVED');
    }
    st.players[id] = null;
    this.carGone(st, id, true); // a newcomer in this slot must not inherit passengers
    this.touch(this.connSave()); // (a leader and a client that keeps coming back must not cost a save each time)
    this.active(c, p);
    this.settle(); // everyone left may be ready
  }

  /** The car player `slot` drives or rides in during a run (driver's slot), or -1. */
  private carOf(st: RoomState, slot: number, p: PlayerRecord): number {
    if (st.phase !== 'running') return -1;
    if (p.role === 'driver') return p.status === 'driving' || p.status === 'paused' ? slot : -1;
    if (p.role !== 'passenger' || p.status !== 'riding' || p.seat === null) return -1;
    const d = st.players[p.seat.car];
    return d !== null && d.role === 'driver' && (d.status === 'driving' || d.status === 'paused') ? p.seat.car : -1;
  }

  /** One honk, to everyone (the sender too), stamped with the server clock. Never stored. */
  private horn(c: Conn<S>, st: RoomState, p: PlayerRecord): void {
    const car = this.carOf(st, c.slot, p);
    if (car < 0 || this.now - c.hornAt < HORN_MIN_INTERVAL_MS) return; // dropped
    c.hornAt = this.now;
    this.broadcast(JSON.stringify({ t: 'event', kind: 'horn', car, by: c.slot, at: this.now }));
  }

  /** A text frame to every player in the room (the sender too). */
  private broadcast(msg: string): void {
    for (let i = 0; i < this.conns.length; i++) {
      const o = this.conns[i];
      if (o.slot >= 0) this.deps.transport.send(o.sock, msg);
    }
  }

  /**
   * A reported run time (P4) rounded to whole ms (events carry integers; ejectSeed rounds the same
   * way, so the crasher's own seed matches), or -1 when it lies outside 0..(now - t0 +
   * RUN_TIME_LEAD_MS): a run time from the future, or from before the run.
   */
  private runTime(run: RunInfo, reported: number): number {
    const ms = Math.round(reported) + 0; // + 0: never -0
    return ms >= 0 && ms <= this.runTimeMax(run) ? ms : -1;
  }

  /** The latest run time a report may carry now: now - t0 + RUN_TIME_LEAD_MS, at most MAX_EVENT_RUN_MS. */
  private runTimeMax(run: RunInfo): number {
    return Math.min(this.now - run.t0 + RUN_TIME_LEAD_MS, MAX_EVENT_RUN_MS);
  }

  /**
   * P4: the sender's own car crashed. Accepted once per life of the car from a driver on the road (driving or
   * paused), from run time 0 on, once the room has a frame of the car this run to check the report
   * against; anything else is a free no-op. A run time outside 0..runTimeMax() is clamped into it, not
   * ignored: the driver did crash. The report is checked against the car's last relayed frame
   * (plausibleCrash). Everyone (the crasher too) gets the event with the room's ejection seed and the
   * occupants, driver first then passengers in seat order; then the car comes back (comesBack, down), or the driver goes out (outcome
   * crashed, saved at once like leaveCar) and the passengers spectate. Never dropped by a rate bucket (see
   * control()): going out already allows only one per run, and a lost crash would leave the car
   * driving for everyone else after its client ejected everyone in it.
   */
  private crash(c: Conn<S>, st: RoomState, p: PlayerRecord, reported: number, state: CrashReport, after?: BodyMotion, life = 0, did?: Did): void {
    const run = st.run;
    if (st.phase !== 'running' || run === null || this.now < run.t0) return;
    const known = p.back?.life ?? 0;
    if (this.isHeld(c.slot)) return; // told again: it is being looked at
    if (life < known || life > known + LOST_LIVES || life >= MAX_LIFE) return; // told again: that life is over already; or made up
    if (p.role !== 'driver' || (p.status !== 'driving' && p.status !== 'paused')) return;
    const had = st.outcomes[c.slot];
    if (had !== null && !isIn(had)) return; // went out this run already (through the gate is not out)
    if (this.hasLastCar[c.slot] === 0) return; // nothing to check the report against (silence ends the car)
    const ms = Math.min(Math.max(Math.round(reported) + 0, 0), Math.max(this.runTimeMax(run), 0));
    this.cutFirst(st, ms);
    if (!onRoad(p)) return; // (cut before it crashed: that is what counts)
    this.plausibleCrash(c.slot, state);
    // `state` is the parser's copy: exactly the CrashReport fields.
    this.tellCrash(st, run, c.slot, ms, state, after !== undefined && this.plausibleAfter(c.slot, after) ? after : undefined, life, st.play?.duo === undefined ? undefined : did);
    if (st.play?.bomb !== undefined) {
      const blown = blownUp(st);
      if (blown !== null && blown.slot === c.slot) { // (that was the bomb: nobody comes back from that)
        this.goOut(st, c.slot, p, 'bombed', run.t0 + blown.zero);
        this.active(c, p);
        this.settle();
        return;
      }
      this.bombs.crashed(st, st.play.bomb, c.slot, ms, this.now - run.t0);
    }
    if (life > known) p.back = { life, ms: 0, z: 0 }; // (this room has slept over some of them)
    // Police chase without respawns: police were so near behind them that they may have been caught first. What the cars of the police say of that is still on its way.
    if (had === null && !this.comesBack(st, run, c.slot, ms) && st.play?.chase !== undefined && this.track.open(c.slot, ms)) {
      this.track.leave(c.slot, ms, Infinity);
      this.held[c.slot] = ms;
      this.touch(SAVE_NONE); // (a deadline)
      return;
    }
    const team = blindCar(teamCars(st.play), c.slot);
    if (had === null && team !== null) team.hits = Math.min(MOST_HITS, team.hits + 1);
    if (had === null && this.comesBack(st, run, c.slot, ms)) {
      this.down(run, c.slot, p, ms, team === null ? COME_BACK_MS : BLIND_BACK_MS);
      this.track.leave(c.slot, ms, p.back!.ms);
      this.active(c, p);
      this.settle();
      return;
    }
    this.goOut(st, c.slot, p, 'crashed', this.now);
    this.lasted[c.slot] = ms;
    if (st.play?.cut !== undefined && st.play.cut.won < 0 && this.driversLeft(st) === 1) {
      // The other one may have crashed too, a moment before: that is known when their news are here.
      this.duelUntil = this.now + CUT_WAIT_MS;
      this.nextCut(st, null);
    }
    this.active(c, p);
    this.settle();
  }

  /** The car of `slot` has crashed: everybody hears of it, with whoever sat in it. */
  private tellCrash(st: RoomState, run: RunInfo, slot: number, ms: number, state: CrashReport, after: BodyMotion | undefined, life: number, did?: Did): void {
    // The occupants before going out frees the passengers. Seats are unique (checkSeats, roleRequest).
    const occupants = [slot];
    const seats = [0];
    for (let s = 1; s <= PASSENGER_SEATS; s++) {
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const q = st.players[i];
        if (q !== null && q.role === 'passenger' && q.status === 'riding' && q.seat !== null
            && q.seat.car === slot && q.seat.seat === s) {
          occupants.push(i);
          seats.push(s);
          break;
        }
      }
    }
    this.tell(`crash${slot}`, JSON.stringify({
      t: 'event', kind: 'crash', car: slot, at: this.now, runMs: ms, state, after, seed: ejectSeed(run.seed, slot, ms),
      occupants, seats, life: life > 0 ? life : undefined, did,
    }));
    this.wrecks.set(-1 - slot, { slot, t0: run.t0, firstMs: ms, lastMs: ms, notes: 0, x: state.px, y: state.py, z: state.pz });
    this.crashedMs[slot] = ms;
  }

  // ---------------------------------------------------------------- Pass the Bomb

  /** A page tells of a hit. Such messages have a limit of their own, as introductions have. */
  private hitNews(c: Conn<S>, text: string): void {
    const r = c.hit.take(this.now);
    if (r === TAKE_ABUSE) return this.reject(c, 'RATE_LIMITED');
    if (r !== TAKE_OK || tooBig(text)) return;
    const parsed = parseClientMessage(text);
    if (parsed.ok && parsed.msg.t === 'hit' && this.state !== null) this.hit(c, this.state, parsed.msg);
  }

  private hit(c: Conn<S>, st: RoomState, msg: Extract<ClientMessage, { t: 'hit' }>): void {
    const run = st.run, b = st.play?.bomb;
    if (st.phase !== 'running' || run === null || b === undefined) return;
    const ms = this.runTime(run, msg.runMs);
    if (ms < 0) return;
    // (Whatever comes of it: a new timer, or something to be waited for.)
    this.touch(this.bombs.hear(st, b, c.slot, msg, ms, this.now - run.t0) ? SAVE_NOW : SAVE_NONE);
  }

  /** A car's newest place, and the bang as soon as everybody has been heard of from after zero. */
  private followBomb(st: RoomState, run: RunInfo, b: BombState, slot: number): void {
    const t = this.frameRunMs(slot), f = this.lastCar, o = slot * CAR_STATE_BYTES;
    if (t > this.runTimeMax(run)) return; // (from the run before, still on its way)
    // (There is no distance to win here: a car is where it says it is, also after a leap back down the road.)
    this.raceZ[slot] = this.frameZ(slot) / 100;
    const x = (f[o + CAR_X_AT] | (f[o + CAR_X_AT + 1] << 8) | (f[o + CAR_X_AT + 2] << 16) | (f[o + CAR_X_AT + 3] << 24)) / 100;
    const vx = (((f[o + CAR_V_AT] | (f[o + CAR_V_AT + 1] << 8)) << 16) >> 16) / 100;
    this.bombs.note(slot, t, x, this.raceZ[slot], vx, this.frameSpeedZ(slot));
    if (!this.bombs.goesOff(st, b, this.now - run.t0)) return;
    this.bang(st, run, b);
    this.settle();
  }

  /** Everything that is due by now: a hit that has been thought about, the bang, a car that never said how it blew up, the next draw. The callers settle. */
  private bombStep(st: RoomState, run: RunInfo, b: BombState): void {
    const now = this.now - run.t0, blown = blownUp(st);
    if (blown !== null && now >= blown.end! + BLOWN_MS) this.blowUp(st, run, blown.slot, blown);
    if (this.bombs.think(st, b, now)) this.touch(SAVE_NOW);
    if (this.bombs.goesOff(st, b, now)) this.bang(st, run, b);
    if (b.won < 0 && b.next !== null && now >= b.next - DRAW_LEAD_MS && this.bombs.draws(st, b, run, now, this.deps.randomU32())) this.touch(SAVE_NOW);
    this.lazyDeadline = undefined; // (also when nothing has come of it: the next moment is another one)
    this.alarmDeadline = undefined;
  }

  /** It goes off. The page of whoever has it wrecks their car and tells of that crash; where none will come, the room does it at once. */
  private bang(st: RoomState, run: RunInfo, b: BombState): void {
    const now = this.now - run.t0, h = this.bombs.bang(st, b, now), p = h === null ? null : st.players[h.slot];
    if (h === null || p === null) return;
    this.touch(SAVE_NOW);
    if (p.status !== 'driving' || !p.connected || (p.back !== undefined && (now < p.back.ms || p.back.ms >= h.zero))) this.blowUp(st, run, h.slot, h); // (back after zero: their page waits for this first)
  }

  /** The car that blew up is a wreck and its driver out, by the room itself. One that lies there after a crash stays as it lies; one in its leap blows up where it was seen last. */
  private blowUp(st: RoomState, run: RunInfo, slot: number, h: Readonly<Hold>): void {
    const p = st.players[slot]!, leaps = p.back?.far === true && this.hasLastCar[slot] === 0;
    // (Its wreck was cleared away at its return, before zero, but it never drove on: hidden or late. So it blows up there, too, or it would just be gone.)
    const unseen = this.hasLastCar[slot] === 0 && p.back !== undefined && p.back.ms < h.zero;
    const how = this.hasLastCar[slot] === 1 || leaps || unseen ? blast(this.lastCar, slot) : null;
    if (how !== null) {
      if (leaps) p.lastZ = this.frameZ(slot);
      this.tellCrash(st, run, slot, Math.round(h.end ?? h.zero), how.state, how.after, p.back?.life ?? 0);
    }
    this.goOut(st, slot, p, 'bombed', run.t0 + h.zero);
  }

  /** Somebody is about to leave the round at run time `at`: what was before that comes first, so that nobody is named the last one while the bomb in their car is about to go off. */
  private bombFirst(st: RoomState, run: RunInfo, b: BombState, at: number): void {
    if (this.bombs.decide(st, b)) this.touch(SAVE_NOW);
    const h = holdNow(b);
    if (h !== null && at >= h.zero) this.bang(st, run, b);
  }

  /** The room woke up late: whoever had been away for too long already when the timer ran out goes out first. True: somebody did. */
  private lostFirst(st: RoomState, run: RunInfo, b: BombState): boolean {
    const h = holdNow(b);
    if (h === null || this.now < run.t0 + h.zero) return false;
    let any = false;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p === null || p.status !== 'paused' || p.pausedSince === null || p.pausedSince + DRIVER_GRACE_MS >= run.t0 + h.zero) continue;
      this.goOut(st, i, p, 'lost', p.pausedSince + DRIVER_GRACE_MS);
      any = true;
    }
    return any;
  }

  /** One is left, the last ones went together, or the time is up and whoever is still in has won: it is over. */
  private bombOver(st: RoomState, run: RunInfo, b: BombState): void {
    let won = -1, all = 0;
    for (let i = MAX_PLAYERS - 1; i >= 0; i--) if (inRound(st, i)) { won = i; all |= 1 << i; }
    if (won >= 0) {
      this.bombs.takesAlong(st, b, this.now - run.t0); // (they may still have it)
      for (let i = 0; i < MAX_PLAYERS; i++) if (((all >> i) & 1) === 1) st.outcomes[i] = bombResult(b, st.players[i]!, this.outcomeOf(run, i, st.players[i]!, 'won', this.now));
      if (all !== 1 << won) b.tied = all;
    } else {
      won = lastedLongest(st.outcomes);
      if (won < 0) return;
      const r: RunResult = { ...st.outcomes[won]!, outcome: 'won' };
      delete r.by;
      st.outcomes[won] = r;
    }
    b.won = won;
    b.next = null;
    this.touch(SAVE_NOW);
  }

  /** R of the bomb car, when nobody is near ahead: back to the others, behind the nearest of them. As often as it is needed. */
  private bombLeap(c: Conn<S>, st: RoomState, p: PlayerRecord, b: BombState): void {
    const run = st.run;
    if (st.phase !== 'running' || run === null || this.hasLastCar[c.slot] === 0) return;
    const now = this.now - run.t0, to = this.bombs.leap(st, b, c.slot, now, (i) => (this.hasLastCar[i] === 1 ? this.placeNow(i, now) : Number.NaN));
    if (to < 0) return;
    this.goBack(c, run, p, now, CATCH_UP_MS);
    p.back!.with = to;
    this.active(c, p);
  }

  // ---------------------------------------------------------------- Co-pilot

  /** Who is in the car of `slot`: the driver, then the others by their seats. */
  private crewOf(st: RoomState, slot: number): number[] {
    const crew = [slot];
    for (let s = 1; s <= PASSENGER_SEATS; s++) for (let i = 0; i < MAX_PLAYERS; i++) {
      const q = st.players[i];
      if (q !== null && q.status === 'riding' && q.seat !== null && q.seat.car === slot && q.seat.seat === s) crew.push(i);
    }
    return crew;
  }

  /** Everybody who is here stands in a team for the next run (teamsFor). Whoever is away keeps their seat unless somebody else needs it; this run goes without them. */
  private seatTeams(st: RoomState, everybody: boolean): void {
    const people: Sitter[] = [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p === null) continue;
      if (p.connected && !p.away) people.push({ id: i, role: p.standRole, seat: p.standSeat, turns: p.blinded ?? 0 });
    }
    for (const [i, seat] of teamsFor(people, everybody)) this.seat(i, st.players[i]!, seat, st.phase === 'lobby');
    this.lostSeats(st, st.phase === 'lobby');
  }

  /** A seat in a car that nobody drives any more, or that somebody who is here has now: its owner gets a team at the next start, like whoever drives alone. `keep`: what they had chosen themselves is remembered. */
  private lostSeats(st: RoomState, now: boolean, keep = true): void {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i], s = p?.standRole === 'passenger' ? p.standSeat : null;
      if (p === null || s === null) continue;
      const taken = (!p.connected || p.away) && st.players.some((q, k) => k !== i && q !== null && q.standRole === 'passenger' && sameSeat(q.standSeat, s));
      if (!taken && st.players[s.car]?.standRole === 'driver') continue;
      if (keep) this.seat(i, p, null, now); else this.stand(i, p, 'driver', null, now);
    }
  }

  /** The game gives a player a place in a team (null: at the wheel). What they had chosen themselves is kept for the modes without teams. */
  private seat(slot: number, p: PlayerRecord, seat: Readonly<SeatRef> | null, now: boolean): void {
    const role: PlayerRole = seat === null ? 'driver' : 'passenger';
    if (p.standRole === role && sameSeat(p.standSeat, seat)) return;
    p.before ??= { role: p.standRole, seat: copySeat(p.standSeat) }; // (stand() saves it, too)
    this.stand(slot, p, role, seat, now);
  }

  /** What a player is from the next run on; `now`: in the lobby that is what they are. */
  private stand(slot: number, p: PlayerRecord, role: PlayerRole, seat: Readonly<SeatRef> | null, now: boolean): void {
    if (p.standRole === role && sameSeat(p.standSeat, seat)) return;
    p.standRole = role;
    p.standSeat = seat === null ? null : { car: seat.car, seat: seat.seat };
    if (now) {
      p.role = role;
      p.seat = copySeat(p.standSeat);
    }
    const c = this.slotConn[slot];
    this.chosen[slot] = 1; // (saved at once if they leave)
    if (c !== null) this.attach(c, p);
    this.touch(c !== null ? SAVE_SOON : SAVE_NOW); // (no attachment to carry it over a wake)
  }

  /** The button in the lobby. */
  private makeTeams(c: Conn<S>, st: RoomState, p: PlayerRecord): void {
    if (st.phase !== 'lobby' || !hasTeams(modeOf(st.race)) || !this.spend(c)) return;
    this.seatTeams(st, true);
    this.active(c, p);
    this.settle();
  }

  /** The run is over: in every team everybody moves on by one seat, unless they have chosen another one for the next run meanwhile. */
  private moveSeats(st: RoomState): void {
    if (!hasTeams(modeOf(st.race))) return; // (another mode was picked meanwhile: everybody has their own choice again)
    for (const car of teamCars(st.play) ?? []) {
      const here = car.crew.filter((i) => {
        const p = st.players[i];
        return p !== null && (i === car.slot ? p.standRole === 'driver' : p.standRole === 'passenger' && p.standSeat?.car === car.slot);
      });
      if (here.length < 2 || here[0] !== car.slot) continue;
      for (const [i, seat] of moveOn(here)) this.seat(i, st.players[i]!, seat, false);
    }
    if (teamCars(st.play) !== null) this.lostSeats(st, false);
  }

  /** The driver wipes the glass: once in a run. */
  private peek(c: Conn<S>, st: RoomState, p: PlayerRecord, reported: number): void {
    const run = st.run, car = blindCar(st.play?.blind, c.slot);
    if (st.phase !== 'running' || run === null || this.now < run.t0 || car === null || car.alone || car.peek !== undefined || !onRoad(p) || st.outcomes[c.slot] !== null) return;
    if (p.back !== undefined && this.now - run.t0 < p.back.ms) return; // (it lies there as a wreck)
    if (!this.spend(c)) return;
    car.peek = Math.min(Math.max(Math.round(reported), 0), Math.max(0, Math.round(this.runTimeMax(run))));
    this.touch(SAVE_NOW);
    this.active(c, p);
  }

  /** The guide taps the driver's shoulder: passed on to the driver alone, and nothing is kept of it. */
  private tap(c: Conn<S>, st: RoomState, p: PlayerRecord, way: Tap): void {
    if (st.phase !== 'running' || p.status !== 'riding' || p.seat === null || p.seat.seat !== GUIDE_SEAT || st.run?.race.taps === false) return;
    const car = p.seat.car, d = this.slotConn[car];
    if (blindCar(st.play?.blind, car) === null || d === null || this.now - c.tapAt < 1000 / TAPS_A_SECOND - 20) return;
    c.tapAt = this.now;
    this.deps.transport.send(d.sock, JSON.stringify({ t: 'event', kind: 'tap', car, way, at: this.now }));
  }

  /** The guide of a team that still counts, and whoever could take their seat (-1: nobody). */
  private guides(st: RoomState, slot: number): { guide: number; next: number } {
    let guide = -1, next = -1, least = Infinity;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const q = st.players[i];
      if (q === null || q.status !== 'riding' || q.seat === null || q.seat.car !== slot) continue;
      const { seat } = q.seat;
      if (seat === GUIDE_SEAT) guide = i;
      else if (q.connected && seat < least) { next = i; least = seat; }
    }
    return { guide, next };
  }

  /** When somebody in the front seat has been away for too long (Infinity: they are here). */
  private goneAt(g: PlayerRecord): number { return g.connected ? Infinity : (g.disconnectedAt ?? this.now) + GUIDE_AWAY_MS; }

  /**
   * Two Drivers: who of all that play has been gone first, and when the game stops for that (null: all are here). Gone is whoever has no
   * connection, and in front also whoever does not look at their page: nobody steers then, or nobody presses. Whoever has left does not come
   * back: it stops at once. The time counts from the start at the earliest. Teams that are through, or out of hearts, wait for nobody.
   */
  private firstGone(st: RoomState, run: RunInfo, teams: readonly TeamCar[]): { id: number; at: number } | null {
    let id = -1, at = Infinity;
    const over = (i: number, t: number): void => { if (t < at) { at = t; id = i; } }, gone = (i: number, since: number): void => over(i, Math.max(since, run.t0) + GUIDE_AWAY_MS);
    for (const car of teams) {
      const r = st.outcomes[car.slot], d = st.players[car.slot];
      if (r !== null && r.outcome !== 'left' && r.outcome !== 'lost') continue;
      if (r !== null) { over(car.slot, Math.min(this.now, run.t0 + r.timeMs)); continue; }
      if (d === null || !onRoad(d)) continue; // (their team was out, and somebody new has the place: whoever leaves a car has an outcome)
      if (d.status === 'paused') gone(car.slot, d.pausedSince ?? this.now);
      for (let k = 1; k < car.crew.length; k++) {
        const i = car.crew[k], q = st.players[i], rides = q !== null && q.status === 'riding' && q.seat?.car === car.slot;
        if (q === null || (k === 1 && !(rides && q.seat?.seat === GUIDE_SEAT))) over(i, this.now); // (from the back nobody presses)
        else if (rides && !q.connected) gone(i, q.disconnectedAt ?? this.now);
        else if (k === 1 && q.hidden) gone(i, q.hiddenSince ?? this.now);
        else if (rides && !q.hidden && this.silent(i)) gone(i, this.saidAt[i]); // (their line is dead, and nobody has closed it)
      }
    }
    return id < 0 ? null : { id, at };
  }

  /** Two Drivers: says who is missing, and stops the game for everybody when they do not come back in time. True: it has. */
  private watchTeams(st: RoomState, run: RunInfo, teams: readonly TeamCar[]): boolean {
    const play = st.play!, g = this.firstGone(st, run, teams);
    if (g !== null && this.now >= g.at) {
      delete play.stop;
      for (const car of teams) {
        const d = st.players[car.slot];
        if (d !== null && onRoad(d) && st.outcomes[car.slot] === null) this.goOut(st, car.slot, d, 'stopped', this.now);
        const r = st.outcomes[car.slot];
        if (r !== null && r.outcome !== 'finished' && r.outcome !== 'crashed') { r.outcome = 'stopped'; r.by = g.id; }
      }
      this.touch(SAVE_NOW);
      return true;
    }
    const at = g === null ? -1 : Math.round(g.at - run.t0);
    if (g === null ? play.stop === undefined : play.stop?.id === g.id && play.stop.at === at) return false;
    if (g === null) delete play.stop; else play.stop = { id: g.id, at };
    this.touch(SAVE_SOON);
    return false;
  }

  /** When a guide who has lost the room has been away for too long (Infinity: all are here). */
  private guideDue(st: RoomState): number {
    let due = Infinity;
    if (st.phase !== 'running') return due;
    if (st.play?.duo !== undefined) return st.run === null ? due : this.firstGone(st, st.run, st.play.duo)?.at ?? due;
    for (const car of teamCars(st.play) ?? []) {
      const d = st.players[car.slot];
      if (car.alone || d === null || !onRoad(d) || st.outcomes[car.slot] !== null) continue;
      const { guide } = this.guides(st, car.slot), g = guide < 0 ? null : st.players[guide];
      if (g !== null) due = Math.min(due, this.goneAt(g));
    }
    return due;
  }

  /** A team without anybody in the front passenger seat: somebody from the back moves up, or it no longer counts. (Co-pilot: that is its result, its driver sees again and may roll on. Two Drivers: whoever steers has the pedals too, and drives on to the gate.) True: something changed. */
  private watchGuides(st: RoomState, run: RunInfo): boolean {
    if (st.play?.duo !== undefined) return this.watchTeams(st, run, st.play.duo);
    let any = false;
    for (const car of teamCars(st.play) ?? []) {
      const d = st.players[car.slot];
      if (car.alone || d === null || !onRoad(d) || st.outcomes[car.slot] !== null) continue;
      const { guide, next } = this.guides(st, car.slot), g = guide < 0 ? null : st.players[guide];
      if (g !== null && this.now < this.goneAt(g)) continue;
      const q = next < 0 ? null : st.players[next];
      if (q !== null) {
        const from = q.seat!.seat;
        q.seat = { car: car.slot, seat: GUIDE_SEAT };
        if (g !== null) g.seat = { car: car.slot, seat: from };
        const qc = this.slotConn[next];
        if (qc !== null) this.attach(qc, q);
      } else {
        st.outcomes[car.slot] = this.outcomeOf(run, car.slot, d, 'alone', this.now);
        car.alone = true;
      }
      this.touch(SAVE_NOW);
      any = true;
    }
    return any;
  }

  /** A crash is not the end of the run for a driver: with endless respawns, for the police in any case (nobody would be chased), and for a team while it has a heart. */
  private comesBack(st: RoomState, run: RunInfo, slot: number, ms: number): boolean {
    const chase = st.play?.chase, team = blindCar(teamCars(st.play), slot);
    return run.endless === true || (chase !== undefined && isPolice(chase, slot, ms)) || (team !== null && team.hits < HEARTS);
  }

  /**
   * A crash that does not end the run for the driver: they keep their car and their passengers, and are on the road again
   * `away` ms later, in the next life of the car. Until then places of it are refused (carState). Never by way of
   * goOut(): that writes a result, frees the passengers and may end the run. `far`: no crash, back to the others from far behind.
   */
  private down(run: RunInfo, slot: number, p: PlayerRecord, crashMs: number, away: number, far = false): void {
    this.keepZ(slot, p); // (a run that ends meanwhile counts how far they came)
    const ms = Math.ceil(Math.max(crashMs + away, this.now - run.t0 + COME_BACK_LEAD_MS));
    p.back = { life: (p.back?.life ?? 0) + 1, ms, z: Math.round((p.lastZ ?? 0) / 100), ...(far ? { far } : {}) };
    this.hasLastCar[slot] = 0;
    this.speedCount[slot] = 0;
    this.hazards[slot] = false;
    // After a crash it is no further than if it had driven on, so its first place is held to that (believe). From far behind it leaps: see followChase.
    if (far) this.raceZ[slot] = Number.NaN;
    this.heard(slot, run.t0 + ms); // nothing is to be heard of it until then
    // (The callers write the attachment, which has the life. How often a team was hit is in the save alone.)
    this.touch(run.endless === true && blindCar(teamCars(this.state!.play), slot) === null ? SAVE_SOON : SAVE_NOW);
  }

  /** The first place of a car's new life: its crash is no news for whoever comes later, and nobody tells of its wreck any more. */
  private forgetCrash(slot: number): void {
    this.told.delete(`crash${slot}`);
    // Nor of the traffic it hit: those wrecks are gone everywhere (GhostWrecks.clearOf). That the cars have left the schedule is all that counts of them.
    for (const [id, t] of this.wrecks) if (t.slot === slot) this.forgetWreck(id);
    this.claimsBy[slot] = 0;
  }

  private goneEvent(ids: number[]): string { return JSON.stringify({ t: 'event', kind: 'gone', ids, at: this.now }); }

  private forgetWreck(id: number): void {
    this.told.delete(`claim${id}`);
    this.told.delete(`wreck${id}`);
    this.wrecks.delete(id);
    if (id >= 0 && this.cleared.push(id) > MAX_GONE_IDS) this.claimed.delete(this.cleared.shift()!);
  }

  /**
   * Whether the car can have moved on like this: no faster than it was, or than what may have hit it (traffic),
   * plus the margin. Otherwise the event goes out without it, and the clients estimate it from the impact.
   */
  private plausibleAfter(slot: number, after: BodyMotion): boolean {
    let hi = TRAFFIC_TOP_SPEED;
    for (let i = 0, n = this.speedCount[slot], at = slot * CRASH_SPEED_FRAMES; i < n; i++) if (this.isRecent(slot, i)) hi = Math.max(hi, this.frameSpeeds[at + i]);
    return Math.hypot(after.vx, after.vz) <= hi + CRASH_SPEED_MARGIN && Math.abs(after.vy) <= CRASH_SPEED_MARGIN
      && Math.abs(after.wy) <= CRASH_SPIN_MAX;
  }

  /** A crash or a claim: to everyone now, and kept for whoever is welcomed later in this run. */
  private tell(what: string, event: string): void {
    this.told.set(what, event);
    this.broadcast(event);
  }

  /**
   * P4: holds a crash report (the parser's own copy, changed in place) to the car's last relayed frame,
   * so a hostile report cannot put the ragdolls far from the car everyone saw. A position more than
   * CRASH_MAX_OFFSET_M from the frame's, horizontally or vertically, is replaced by the frame's; a
   * speed more than CRASH_SPEED_MARGIN outside the range of the last CRASH_SPEED_FRAMES frame speeds,
   * by the newest frame's velocity. Rotation, spin and impact direction are kept. No allocation:
   * decodes the stored frame in place.
   */
  private plausibleCrash(slot: number, state: CrashReport): void {
    const b = this.lastCar;
    const o = slot * CAR_STATE_BYTES;
    const i32 = (k: number) => b[o + k] | (b[o + k + 1] << 8) | (b[o + k + 2] << 16) | (b[o + k + 3] << 24);
    const i16 = (k: number) => ((b[o + k] | (b[o + k + 1] << 8)) << 16) >> 16;
    // A frame's values can exceed the report bounds (i32 cm, i16 cm/s): clamped, so the event still
    // passes isCrashReport on every client.
    const fx = clampAbs(i32(CAR_X_AT) / 100, MAX_REPORTED_COORD);
    const fy = i16(CAR_Y_AT) / 100;
    const fz = clampAbs(i32(CAR_Z_AT) / 100, MAX_REPORTED_COORD);
    if (Math.hypot(state.px - fx, state.pz - fz) > CRASH_MAX_OFFSET_M || Math.abs(state.py - fy) > CRASH_MAX_OFFSET_M) {
      state.px = fx;
      state.py = fy;
      state.pz = fz;
    }
    const fvx = clampAbs(i16(CAR_V_AT) / 100, MAX_REPORTED_SPEED);
    const fvy = clampAbs(i16(CAR_V_AT + 2) / 100, MAX_REPORTED_SPEED);
    const fvz = clampAbs(i16(CAR_V_AT + 4) / 100, MAX_REPORTED_SPEED);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0, n = this.speedCount[slot], at = slot * CRASH_SPEED_FRAMES; i < n; i++) {
      if (!this.isRecent(slot, i)) continue;
      const s = this.frameSpeeds[at + i];
      if (s < lo) lo = s;
      if (s > hi) hi = s;
    }
    const speed = Math.hypot(state.vx, state.vy, state.vz);
    if (!(speed >= lo - CRASH_SPEED_MARGIN && speed <= hi + CRASH_SPEED_MARGIN)) {
      state.vx = fvx;
      state.vy = fvy;
      state.vz = fvz;
    }
  }

  /**
   * P4: the sender's car hit scheduled traffic car `id`. Takes a claim token first (floods of any kind
   * are counted), then: from a driver on the road, with a run time inside runTime()'s window, the
   * first claim for an id this run wins, for a car within CLAIM_MAX_OFFSET_M of the claimer's last relayed
   * frame (none: no claim); anything else is ignored. Only the rate limits how many: of more than
   * MAX_CLAIMS_PER_DRIVER of theirs the oldest is a wreck no longer, and everyone is told which one. Everyone (the claimer too) gets the event. Nothing visible in the
   * snapshot changes and nothing is saved: no touch(), no attachment.
   */
  private claim(c: Conn<S>, st: RoomState, p: PlayerRecord, id: number, reported: number, state: BodyState): void {
    const r = c.claim.take(this.now);
    if (r === TAKE_ABUSE) return this.reject(c, 'RATE_LIMITED');
    if (r !== TAKE_OK) return;
    const run = st.run;
    if (st.phase !== 'running' || run === null) return;
    if (p.role !== 'driver' || (p.status !== 'driving' && p.status !== 'paused')) return;
    const ms = this.runTime(run, reported);
    if (ms < 0 || this.isHeld(c.slot) || this.claimed.has(id) || !this.nearCar(c.slot, state, CLAIM_MAX_OFFSET_M)) return;
    if (this.claimsBy[c.slot] >= MAX_CLAIMS_PER_DRIVER) {
      for (const [k, t] of this.wrecks) if (k >= 0 && t.slot === c.slot) { this.forgetWreck(k); this.claimsBy[c.slot]--; this.broadcast(this.goneEvent([k])); break; } // (in the order they were hit)
    }
    if (this.claimed.size - this.cleared.length >= MAX_CLAIMS_PER_RUN) return;
    this.claimed.add(id);
    this.claimsBy[c.slot]++;
    // `state` is the parser's copy: exactly the BodyState fields.
    this.tell(`claim${id}`, JSON.stringify({ t: 'event', kind: 'claim', id, by: c.slot, at: this.now, runMs: ms, state }));
    this.wrecks.set(id, { slot: c.slot, t0: run.t0, firstMs: ms, lastMs: ms, notes: 0, x: state.px, y: state.py, z: state.pz });
  }

  /**
   * How a wreck the sender simulates moves on: its own crashed car (`id` -1) or a traffic car whose claim it won. Passed on
   * to everyone; whoever is welcomed later gets the newest one after the crash or claim itself. Nothing is saved.
   */
  private wreck(c: Conn<S>, st: RoomState, id: number, reported: number, state: BodyState): void {
    if (c.wreck.take(this.now) !== TAKE_OK) return;
    const which = id < 0 ? -1 - c.slot : id, w = this.wrecks.get(which), ms = Math.round(reported) + 0;
    if (w === undefined || w.slot !== c.slot || w.notes >= MAX_WRECK_NOTES) return;
    if (!(ms > w.lastMs) || ms - w.firstMs > WRECK_NOTES_FOR_MS || ms > this.now - w.t0 + RUN_TIME_LEAD_MS) return;
    // As far along the ground as a car can have slid, and not into the sky: roads climb 6 m in 100. Down it may fall, from a high bridge.
    const slid = Math.hypot(state.px - w.x, state.pz - w.z), rise = state.py - w.y, after = (ms - w.lastMs) / 1000;
    if (slid > WRECK_TOP_SPEED * after + 5 || rise > 6 + 0.15 * slid || -rise > 6 + 0.15 * slid + WRECK_FALL_SPEED * after) return;
    if (Math.hypot(state.vx, state.vy, state.vz) > WRECK_TOP_SPEED) return;
    w.lastMs = ms;
    w.notes++;
    w.x = state.px;
    w.y = state.py;
    w.z = state.pz;
    const event = JSON.stringify({ t: 'event', kind: 'wreck', id, by: c.slot, at: this.now, runMs: ms, state });
    if (st.run !== null) this.told.set(`wreck${which}`, event);
    this.broadcast(event);
  }

  /** Hazard lights of the car the sender is in: broadcast in the room snapshot, never saved. */
  private setHazards(c: Conn<S>, st: RoomState, p: PlayerRecord, on: boolean): void {
    const car = this.carOf(st, c.slot, p);
    if (car < 0 || this.hazards[car] === on || !this.spend(c)) return;
    this.hazards[car] = on;
    this.touch(SAVE_NONE);
  }

  /**
   * Driver `car` has no car any more: its passengers spectate (and are told so). `standing`: their
   * standing seats go too (the driver changed role in the lobby, or left the room); otherwise only
   * this run's (the car went out: they ride with that driver again in the next run).
   */
  private freePassengers(st: RoomState, car: number, standing: boolean): void {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const q = st.players[i];
      if (q === null) continue;
      let freed = false;
      // (Co-pilot: whoever has lost their team is at a wheel of their own until the next start finds them another one, or they would only watch.)
      const teams = hasTeams(modeOf(st.race)), then: PlayerRole = teams ? 'driver' : 'spectator';
      if (q.role === 'passenger' && q.seat !== null && q.seat.car === car) {
        q.role = st.phase === 'lobby' && standing ? then : 'spectator';
        q.seat = null;
        if (st.phase === 'running') q.status = 'spectating';
        freed = true;
      }
      if (standing && q.standRole === 'passenger' && q.standSeat !== null && q.standSeat.car === car) {
        if (teams) q.before ??= { role: 'passenger', seat: copySeat(q.standSeat) }; // (with that friend again afterwards)
        q.standRole = then;
        q.standSeat = null;
        freed = true;
      }
      if (!freed) continue;
      this.chosen[i] = 1;
      const qc = this.slotConn[i];
      if (qc !== null) {
        this.attach(qc, q);
        this.touch(SAVE_SOON);
      } else {
        this.touch(SAVE_NOW); // no attachment to carry it over a wake
      }
    }
  }

  /**
   * A car leaves the road: forget its frame and hazards and free its passengers, for this run only
   * when it went out, for good (standing seats too) when its player's slot is freed.
   */
  private carGone(st: RoomState, slot: number, forGood: boolean): void {
    this.held[slot] = Number.NaN;
    this.hasLastCar[slot] = 0;
    this.speedCount[slot] = 0;
    this.hazards[slot] = false;
    if (forGood) {
      // (Who takes the slot next has no say in the wrecks of whoever left it: they go, for everybody.)
      const ids: number[] = [];
      for (const [id, w] of this.wrecks) if (id >= 0 && w.slot === slot) ids.push(id);
      this.forgetCrash(slot);
      if (ids.length > 0 && st.phase === 'running') this.broadcast(this.goneEvent(ids));
    }
    this.freePassengers(st, slot, forGood);
    // (Nor does whoever rode with the one who has gone ride with the next one after Co-pilot.)
    if (forGood) for (let i = 0; i < MAX_PLAYERS; i++) {
      const q = st.players[i], qc = this.slotConn[i];
      if (q?.before?.seat?.car !== slot) continue;
      q.before = { role: 'driver', seat: null };
      if (qc !== null) this.attach(qc, q); // (the callers save)
    }
  }

  /**
   * A driver loses the car for this run: by the grace rule, leaveCar, a crash, or the end of the race. A result they
   * have already (through the gate) stays. Saved at once: a room that restarts would otherwise find them driving, and
   * the run might never end. The outcome is recorded first, while the car's last frame is still stored; `at` is the
   * out time.
   */
  private goOut(st: RoomState, slot: number, p: PlayerRecord, outcome: RunOutcome, at: number): void {
    const bomb = st.play?.bomb;
    if (bomb !== undefined && st.run !== null && outcome !== 'bombed' && st.outcomes[slot] === null) {
      this.bombFirst(st, st.run, bomb, at - st.run.t0);
      if (!onRoad(p)) return; // (it went off in their car)
      const blown = blownUp(st);
      if (blown !== null && blown.slot === slot) return this.blowUp(st, st.run, slot, blown); // (whatever they do now, it was the bomb)
      if (holdNow(bomb)?.slot === slot) this.bombs.takesAlong(st, bomb, at - st.run.t0);
    }
    if (outcome === 'lost') p.silent = true;
    // (It lies there already, whatever ends its run now.)
    if (this.isHeld(slot) && st.run !== null) { outcome = 'crashed'; at = st.run.t0 + this.held[slot]; }
    if (st.run !== null && st.outcomes[slot] === null) {
      const r = this.outcomeOf(st.run, slot, p, outcome, at);
      st.outcomes[slot] = bomb !== undefined ? bombResult(bomb, p, r) : st.play?.chase === undefined ? r : chaseResult(st.play.chase, r);
    }
    p.status = 'out';
    p.pausedSince = null;
    p.outSince = this.now;
    p.lastZ = null;
    this.carGone(st, slot, false);
    this.lasted[slot] = st.run === null ? 0 : at - st.run.t0;
    // Last one out: somebody went by themselves, and two are left: their half minute begins now, however near the next cut was.
    if (outcome !== 'cut' && st.play?.cut?.at != null && this.driversLeft(st) === 2) this.nextCut(st, this.now + cutEvery(2));
    this.touch(SAVE_NOW);
  }

  /**
   * A driver's result as they go out (P4): the distance from the spawn to the world z of the car's last
   * relayed frame this run (0 without one; never negative), and the time from run time 0 to `at`. Both
   * clamped to what the client accepts: a hostile frame's z must not make every client reject the room.
   * Race: the share of their own way as metres of the race's length, and never all of it: only finish() gives that.
   */
  private outcomeOf(run: RunInfo, slot: number, p: PlayerRecord, outcome: RunOutcome, at: number): RunResult {
    const timeMs = Math.min(MAX_RESULT_TIME_MS, Math.max(0, Math.round(at - run.t0)));
    let distance = 0;
    // The frame in memory, else the z kept when the frames stopped (a wake loses the frames).
    const zCm = this.hasLastCar[slot] === 1 ? this.frameZ(slot) : p.lastZ;
    if (zCm !== null) {
      const startCm = (RUN_START_Z + spawnSlot(slot).zOffset) * 100;
      distance = Math.min(MAX_RESULT_DISTANCE, (timeMs / 1000) * MAX_RESULT_SPEED, Math.max(0, zCm - startCm) / 100);
      const km = run.race.km;
      if (km > 0) distance = Math.min(km * 1000 - 10, raceShare(startZ(slot) + distance, slot, km) * km * 1000);
    }
    return { id: slot, nickname: p.nickname, distance, timeMs, outcome };
  }

  private driversLeft(st: RoomState): number {
    let n = 0;
    for (const p of st.players) if (p !== null && onRoad(p)) n++;
    return n;
  }

  /** World z (cm, i32) of the slot's stored car frame. */
  private frameZ(slot: number): number {
    const b = this.lastCar;
    const o = slot * CAR_STATE_BYTES + CAR_Z_AT;
    return b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);
  }

  /** The run time in a car's newest frame, ms. */
  private frameRunMs(slot: number): number {
    const b = this.lastCar, o = slot * CAR_STATE_BYTES + 1;
    return b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);
  }

  /**
   * A driver's frames stop (disconnect, hidden tab), or a race is about to end: keep the car's z in the
   * record, saved with that change, so a result after a wake still has the distance. Kept as is when there
   * is no frame now.
   */
  private keepZ(slot: number, p: PlayerRecord): void {
    if (this.hasLastCar[slot] === 1) p.lastZ = this.frameZ(slot);
  }

  private hello(c: Conn<S>, msg: Extract<ClientMessage, { t: 'hello' }>): void {
    const st = this.state;
    if (st === null) return this.reject(c, 'NOT_FOUND');
    if (st.build !== null && msg.build !== st.build) {
      // After a deploy everyone reloads into the new build: the first one back brings it, unless somebody
      // else is still connected with the old one (the two would not simulate the same traffic).
      if (this.slotConn.some((o) => o !== null && st.players[o.slot]?.clientId !== msg.clientId)) {
        return this.reject(c, 'VERSION_MISMATCH');
      }
    }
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
      if (this.closedToNew) return this.reject(c, 'DAY_FULL');
      st.joinCount++;
      st.outcomes[slot] = null; // a result of whoever held this slot earlier in the run is not theirs
      for (const b of teamCars(st.play) ?? []) b.crew = b.crew.filter((i) => i !== slot); // (nor is what that team wins)
      for (const q of st.players) if (q?.led === slot) delete q.led;
      for (const r of st.outcomes) if (r?.by === slot) delete r.by; // (nor did they give anybody the bomb)
      st.players[slot] = {
        clientId: msg.clientId, nickname: msg.nickname, joinSeq: st.joinCount, connected: false,
        disconnectedAt: null, ready: false, restart: false, status: st.phase === 'running' ? 'waiting' : 'lobby',
        hidden: false, hiddenSince: null, pausedSince: null, outSince: null, activeAt: this.now, away: false,
        role: 'driver', seat: null, standRole: 'driver', standSeat: null, lastZ: null, car: DEFAULT_CAR, look: DEFAULT_LOOK,
      };
      // Police chase: a newcomer's turn as police comes as if they had been here all evening.
      const turns = Math.min(...st.players.map((q, i) => (q === null || i === slot || q.standRole !== 'driver' ? Infinity : q.policed ?? 0)));
      if (turns > 0 && turns < Infinity) st.players[slot]!.policed = turns;
    }
    st.build = msg.build; // saved with the connection below; the attachment has it too
    const p = st.players[slot] as PlayerRecord;
    p.nickname = msg.nickname;
    p.connected = true;
    p.disconnectedAt = null;
    p.link = msg.link;
    if (msg.car !== undefined) p.car = msg.car;
    // A new connection says nothing about the tab yet: a hidden client re-sends pause. A paused driver
    // stays paused, with its original grace, until its car-state frames flow again.
    p.hidden = false;
    p.hiddenSince = null;
    c.slot = slot;
    this.slotConn[slot] = c;
    this.heard(slot, this.now);
    this.said(slot);
    this.attach(c, p);
    this.welcome.push(c);
    this.touch(this.connSave());
    this.settle();
  }

  /** Binary messages: a head frame, a car state, or (P8) several of them one after the other. What has another shape is dropped. */
  private binary(c: Conn<S>, buf: ArrayBuffer): void {
    if (c.slot < 0) return this.reject(c, 'BAD_MESSAGE');
    // (the frames themselves have their own limits; this one is for the messages, which are what costs)
    const r = c.binary.take(this.now);
    if (r === TAKE_ABUSE) return this.reject(c, 'RATE_LIMITED');
    if (r !== TAKE_OK) return;
    if (buf.byteLength === HEAD_STATE_BYTES) this.headState(c, buf);
    else if (buf.byteLength === PEDALS_BYTES) this.pedals(c, buf);
    else if (buf.byteLength <= CAR_STATE_BYTES || buf.byteLength > MAX_BUNDLE_BYTES) this.carState(c, buf);
    else this.bundle(c, buf);
  }

  /**
   * Two Drivers: the pedals of somebody without a direct link to whoever steers. Handed on to that driver alone, and only from the front
   * seat of a car whose team still has two. Nothing is kept of them, and no wheel turns in here: the page of the driver moves the car.
   */
  private pedals(c: Conn<S>, buf: ArrayBuffer): void {
    const st = this.state, p = st?.players[c.slot] ?? null, run = st?.run ?? null;
    if (st === null || p === null || run === null || st.phase !== 'running' || st.play?.duo === undefined) return;
    if (p.status !== 'riding' || p.seat === null || p.seat.seat !== GUIDE_SEAT) return;
    const team = blindCar(st.play.duo, p.seat.car), d = this.slotConn[p.seat.car];
    if (team === null || team.alone || d === null || c.pedals.take(this.now) !== TAKE_OK) return;
    const bytes = new Uint8Array(buf);
    if (bytes[0] !== PEDALS_TYPE || (bytes[4] | (bytes[5] << 8)) !== (run.runId & 0xffff)) return;
    this.deps.transport.send(d.sock, buf);
  }

  /** P8: several frames in one message. Everybody gets them one by one, as if they had come so. One broken frame, and none counts. */
  private bundle(c: Conn<S>, buf: ArrayBuffer): void {
    const bytes = new Uint8Array(buf);
    const size = (at: number): number => (bytes[at] === CAR_STATE_TYPE ? CAR_STATE_BYTES : bytes[at] === HEAD_STATE_TYPE ? HEAD_STATE_BYTES : Number.POSITIVE_INFINITY);
    let end = 0;
    while (end < bytes.length) end += size(end);
    if (end !== bytes.length) return;
    for (let at = 0, n = 0; at < end; at += n) {
      n = size(at);
      if (n === CAR_STATE_BYTES) this.carState(c, buf.slice(at, at + n));
      else this.headState(c, buf.slice(at, at + n));
      if (this.bySock.get(c.sock) !== c) return; // closed for a flood of heads
    }
  }

  /**
   * Head direction (P3): only during a run, from a driver on the road or a riding passenger; dropped
   * beyond MAX_HEAD_STATES_PER_SECOND, and a sustained flood (any 4-byte frames) closes the socket.
   * Relayed to everyone else with the sender's slot. Never stored, and not a sign of life for the
   * driver-silence rule (car-state frames are).
   */
  private headState(c: Conn<S>, buf: ArrayBuffer): void {
    const r = c.head.take(this.now);
    if (r === TAKE_ABUSE) return this.reject(c, 'RATE_LIMITED');
    if (r !== TAKE_OK) return;
    const st = this.state;
    const p = st?.players[c.slot] ?? null;
    if (st === null || p === null || st.phase !== 'running') return;
    if (p.status !== 'driving' && p.status !== 'paused' && p.status !== 'riding') return;
    const bytes = new Uint8Array(buf); // a view over the runtime's frame, as for car state
    if (bytes[0] !== HEAD_STATE_TYPE) return;
    bytes[1] = c.slot; // never trust the sender's playerId
    for (let i = 0; i < this.conns.length; i++) {
      const o = this.conns[i];
      if (o !== c && o.slot >= 0) this.deps.transport.send(o.sock, buf);
    }
  }

  private carState(c: Conn<S>, buf: ArrayBuffer): void {
    if (c.car.take(this.now) !== TAKE_OK || buf.byteLength !== CAR_STATE_BYTES) return; // only ever dropped
    const p = this.state?.players[c.slot] ?? null;
    if (p === null || (p.status !== 'driving' && p.status !== 'paused') || this.isHeld(c.slot)) return;
    // The only per-frame allocation: a view over the frame the runtime already allocated.
    const bytes = new Uint8Array(buf), st = this.state!;
    if (bytes[0] !== CAR_STATE_TYPE) return;
    bytes[5] = c.slot; // never trust the sender's playerId
    if (p.back !== undefined) {
      if ((bytes[1] | (bytes[2] << 8) | (bytes[3] << 16) | (bytes[4] << 24)) < p.back.ms) { // crashed, and not back yet
        if (p.back.far && this.hasLastCar[c.slot] === 0) { // (police on their way from far behind: they are seen driving on until they leap, and nothing counts of it)
          if (st.play?.bomb !== undefined) this.lastCar.set(bytes, c.slot * CAR_STATE_BYTES); // (but that is where a bomb would go off)
          this.relay(c, buf);
        }
        return;
      }
      if (st.run === null || this.now - st.run.t0 < p.back.ms - RUN_TIME_LEAD_MS) return; // (a clock of their own making)
      if (this.hasLastCar[c.slot] === 0) {
        this.forgetCrash(c.slot);
        if (st.play?.bomb !== undefined) this.bombs.back(c.slot);
      }
    }
    this.heard(c.slot, this.now);
    if (p.status === 'paused' && !p.hidden) {
      // Paused by silence or a dropped connection: frames are flowing again.
      p.status = 'driving';
      p.pausedSince = null;
      this.touch(SAVE_SOON);
      if (st.play?.duo !== undefined) {
        this.settle(); // (nobody waits for them any more)
        if (st.phase !== 'running') return;
      }
    }
    // The silence clock reaches the attachment at most once a second, never per frame.
    if (this.now - this.heardAttached[c.slot] >= HEARD_ATTACH_EVERY_MS) this.attach(c, p);
    // Kept for a later welcome: copied into preallocated memory, never into storage.
    this.lastCar.set(bytes, c.slot * CAR_STATE_BYTES);
    this.hasLastCar[c.slot] = 1;
    this.recordSpeed(c.slot, bytes);
    this.relay(c, buf);
    if (st.run === null || st.phase !== 'running') return;
    if (st.play?.chase !== undefined) this.followChase(st, st.run, st.play.chase, c.slot);
    else if (st.play?.bomb !== undefined) this.followBomb(st, st.run, st.play.bomb, c.slot);
    else if (st.run.race.km > 0) this.followRace(st, st.run, c.slot);
    else if (st.play?.cut !== undefined) this.followCut(st, st.run, c.slot);
  }

  /** A car's frame to everybody else. */
  private relay(c: Conn<S>, buf: ArrayBuffer): void {
    for (let i = 0; i < this.conns.length; i++) {
      const o = this.conns[i];
      if (o !== c && o.slot >= 0) this.deps.transport.send(o.sock, buf);
    }
  }

  /** P4: whether `state` is within `range` m (horizontally) of the slot's last relayed frame this run. */
  private nearCar(slot: number, state: BodyState, range: number): boolean {
    if (this.hasLastCar[slot] === 0) return false;
    const b = this.lastCar;
    const o = slot * CAR_STATE_BYTES;
    const x = (b[o + CAR_X_AT] | (b[o + CAR_X_AT + 1] << 8) | (b[o + CAR_X_AT + 2] << 16) | (b[o + CAR_X_AT + 3] << 24)) / 100;
    const z = (b[o + CAR_Z_AT] | (b[o + CAR_Z_AT + 1] << 8) | (b[o + CAR_Z_AT + 2] << 16) | (b[o + CAR_Z_AT + 3] << 24)) / 100;
    return Math.hypot(state.px - x, state.pz - z) <= range;
  }

  /** P4: a relayed frame's speed into the slot's ring (arithmetic on the bytes, no allocation). */
  private recordSpeed(slot: number, b: Uint8Array): void {
    const vx = ((b[CAR_V_AT] | (b[CAR_V_AT + 1] << 8)) << 16) >> 16;
    const vy = ((b[CAR_V_AT + 2] | (b[CAR_V_AT + 3] << 8)) << 16) >> 16;
    const vz = ((b[CAR_V_AT + 4] | (b[CAR_V_AT + 5] << 8)) << 16) >> 16;
    const i = this.speedNext[slot];
    this.frameSpeeds[slot * CRASH_SPEED_FRAMES + i] = Math.sqrt(vx * vx + vy * vy + vz * vz) / 100;
    this.frameRuns[slot * CRASH_SPEED_FRAMES + i] = b[1] | (b[2] << 8) | (b[3] << 16) | (b[4] << 24);
    this.speedNext[slot] = i + 1 === CRASH_SPEED_FRAMES ? 0 : i + 1;
    if (this.speedCount[slot] < CRASH_SPEED_FRAMES) this.speedCount[slot]++;
  }

  /** Whether entry `i` of the slot's speed ring is from the last CRASH_SPEED_WINDOW_MS before the newest frame. */
  private isRecent(slot: number, i: number): boolean {
    const at = slot * CRASH_SPEED_FRAMES;
    const newest = this.frameRuns[at + (this.speedNext[slot] + CRASH_SPEED_FRAMES - 1) % CRASH_SPEED_FRAMES];
    return Math.abs(newest - this.frameRuns[at + i]) < CRASH_SPEED_WINDOW_MS;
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
    for (const car of st.play?.duo ?? []) for (let k = 1; k < car.crew.length; k++) {
      const q = st.players[car.crew[k]], due = this.saidAt[car.crew[k]] + DRIVER_SILENCE_MS;
      if (q !== null && q.connected && !q.hidden && q.status === 'riding' && due > this.now && due < next) next = due; // (whoever is silent already is waited for)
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
    if (st?.play?.duo !== undefined) this.settle(); // (somebody may be waited for)
  }

  private computeDeadlines(): void {
    if (this.lazyDeadline !== undefined && this.alarmDeadline !== undefined) return;
    let d = Infinity, bombAt = Infinity;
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
      if (st.raceEndsAt !== null) d = Math.min(d, st.raceEndsAt);
      if (st.play?.duo !== undefined) d = Math.min(d, this.guideDue(st)); // (if it is whoever steers, no car sends places)
      if (st.run !== null) d = Math.min(d, this.heldDue(st.run));
      if (st.run !== null && st.play?.bomb !== undefined) {
        // (An alarm only while no car sends places: all of them lie there, or are away. Otherwise the next place is as good.)
        const now = this.now - st.run.t0;
        bombAt = st.run.t0 + this.bombs.due(st, st.play.bomb, now);
        if (this.bombs.quiet(st, now)) d = Math.min(d, bombAt);
      }
      if (seats === 0 && this.conns.length === 0 && st.emptySince !== null) {
        d = Math.min(d, st.emptySince + EMPTY_ROOM_TTL_MS);
      }
    }
    if (this.startDue !== null) d = Math.min(d, this.startDue);
    let lazy = Math.min(d, bombAt);
    if (st !== null) {
      // (Never an alarm of its own: whoever drives sends places all the time.)
      const cut = st.play?.cut?.at ?? null;
      if (cut !== null) lazy = Math.min(lazy, cut + CUT_WAIT_MS);
      if (this.duelUntil > this.now) lazy = Math.min(lazy, this.duelUntil);
      lazy = Math.min(lazy, this.guideDue(st));
      for (const p of st.players) {
        const idle = p !== null ? this.idleDue(st, p) : Infinity;
        if (idle > this.now) lazy = Math.min(lazy, idle); // (once past, the snapshot shows it: nothing left to do)
      }
    }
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
      if (c.slot >= 0 || now < c.openedAt + HELLO_TIMEOUT_MS) continue;
      // Not an error: a page that was busy (compiling its shaders) says hello late, and tries again by itself.
      this.removeConn(c);
      this.deps.transport.close(c.sock, RECONNECT_CLOSE_CODE, 'reconnect');
    }
    const st = this.state;
    if (st === null) return;
    const { run } = st, chase = st.play?.chase;
    if (run !== null && chase !== undefined && now >= this.heldDue(run)) this.judge(st, run, chase); // (before the end of the race: they may be police)
    // (Whose grace was over before zero is out before the bang; everybody else's comes after it: it may go off in their car.)
    if (run !== null && st.play?.bomb !== undefined && this.lostFirst(st, run, st.play.bomb)) this.settle();
    if (run !== null && st.run === run && st.play?.bomb !== undefined) this.bombStep(st, run, st.play.bomb);
    this.endRace(st); // first: a seat freed below takes along what its driver had reached
    if (now >= (st.play?.cut?.at ?? Infinity) + CUT_WAIT_MS) this.cut(st);
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p === null) continue;
      if (p.status === 'paused' && p.pausedSince !== null && now >= p.pausedSince + DRIVER_GRACE_MS) {
        // Out when the grace ran out, however late this event noticed it.
        this.goOut(st, i, p, 'lost', p.pausedSince + DRIVER_GRACE_MS);
      }
      if (now >= this.idleDue(st, p)) this.touch(SAVE_NONE); // the leader may be another one now
      if (now >= this.awayDue(p)) {
        p.away = true;
        const c = this.slotConn[i];
        if (c !== null) this.attach(c, p); // the attachment's away is never older than storage's
        this.touch(SAVE_NOW);
      }
      if (!p.connected && p.disconnectedAt !== null && now >= p.disconnectedAt + SEAT_HOLD_MS) {
        // (Two Drivers: whoever had left the back seat to watch is missed by nobody.)
        for (const car of st.play?.duo ?? []) if (car.crew.indexOf(i) > 1 && !(p.status === 'riding' && p.seat?.car === car.slot)) car.crew = car.crew.filter((k) => k !== i);
        st.players[i] = null;
        this.carGone(st, i, true); // a newcomer in this slot must not inherit passengers, frame or hazards
        this.touch(this.connSave());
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

  /**
   * The race is over (raceEndsAt): whoever is still on the road goes out, late unless they are through the gate, and
   * settle() ends the run. However late this event noticed it: out at that moment, or before it when their grace had run out.
   */
  private endRace(st: RoomState): void {
    const end = st.raceEndsAt;
    if (end === null || this.now < end) return;
    st.raceEndsAt = null;
    this.touch(SAVE_NOW);
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p === null || !onRoad(p)) continue;
      const lost = p.status === 'paused' && p.pausedSince !== null ? p.pausedSince + DRIVER_GRACE_MS : Infinity;
      this.goOut(st, i, p, lost <= end ? 'lost' : 'late', Math.min(lost, end));
    }
  }

  /** Re-evaluates the room after any roster or status change: emptiness, start, restart, run over, race about to be. */
  private settle(): void {
    const st = this.state;
    if (st === null) return;
    let seats = 0;
    let counted = 0;
    let allReady = true;
    let allPressed = true;
    let anyDriver = false, onRoadNow = 0, lastSeen = -1;
    /** Race: every driver on the road is through the gate (or the only one left). */
    let allIn = true;
    /** Race: somebody on the road is away for a moment (a reload, a lost connection). A new run would wipe their race. */
    let missing = false;
    /** Counted players who stand as drivers: a run (or a restart) needs at least one (P3). Co-pilot: or one in a team, for the start seats the teams anew without whoever is away (seatTeams). */
    let drivers = 0;
    const teams = hasTeams(modeOf(st.race));
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p === null) continue;
      seats++;
      // Away players do not count, but someone present must still ready or press. Every role counts.
      if (p.connected && !p.away) {
        counted++;
        if (!p.ready) allReady = false;
        if (!p.restart) allPressed = false;
        if (p.standRole === 'driver' || (teams && p.standRole === 'passenger')) drivers++;
      }
      if (onRoad(p)) {
        anyDriver = true;
        onRoadNow++;
        lastSeen = i;
        if (!isIn(st.outcomes[i])) {
          // (A chase is over when there is nobody left to catch.)
          if (st.play?.chase === undefined || !everPolice(st.play.chase, i)) allIn = false;
          if (!p.connected && st.run !== null && modeOf(st.run.race) !== 'cruise') missing = true;
        }
      }
    }
    if (seats === 0) {
      if (st.emptySince === null) {
        // Empty: forget the build, any run and its results, so the next first joiner starts afresh.
        st.emptySince = this.now;
        st.build = null;
        st.phase = 'lobby';
        st.run = null;
        st.outcomes.fill(null);
        st.results = null;
        st.raced = null;
        st.raceEndsAt = null;
        st.play = null;
        this.touch(SAVE_NOW);
      }
      return;
    }
    if (st.emptySince !== null) {
      st.emptySince = null;
      this.touch(SAVE_NOW);
    }
    if (st.phase === 'running' && st.run !== null && st.play?.chase !== undefined && this.now >= st.run.t0) this.newPolice(st, st.run, st.play.chase);
    if (st.phase === 'running' && st.run !== null && this.watchGuides(st, st.run)) return this.settle(); // (counted afresh: it changes nothing twice)
    const cut = st.phase === 'running' && st.run !== null ? st.play?.cut : undefined;
    if (cut !== undefined && cut.won < 0) {
      if (onRoadNow === 0) this.lastTwo(st);
      else if (onRoadNow === 1 && this.now >= this.duelUntil) {
        // The last one left. Whatever happens to their car now, they have won.
        const p = st.players[lastSeen]!;
        st.outcomes[lastSeen] = this.outcomeOf(st.run!, lastSeen, p, 'won', this.now);
        cut.won = lastSeen;
        allIn = true;
        this.nextCut(st, null);
      }
    }
    const bomb = st.phase === 'running' ? st.play?.bomb : undefined;
    if (bomb !== undefined && st.run !== null && bomb.won < 0 && (left(st) <= 1 || timeUp(bomb, this.now - st.run.t0))) {
      this.bombOver(st, st.run, bomb);
      allIn = st.players.every((p, i) => p === null || !onRoad(p) || isIn(st.outcomes[i])); // (else the one that blew up is still about to say so)
    }
    let wantStart = false;
    if (st.phase === 'lobby') {
      wantStart = counted > 0 && allReady && drivers > 0;
    } else if (counted > 0 && allPressed && drivers > 0 && !missing && st.run !== null && this.now >= st.run.t0) {
      wantStart = true;
    } else if (!anyDriver) {
      this.toLobby(st);
    } else if (allIn) {
      // Nobody to wait for: the last ones roll out. (Asked again later, this is never sooner than the first time.)
      const end = this.now + RACE_ROLL_OUT_MS;
      if (st.raceEndsAt === null || end < st.raceEndsAt) {
        st.raceEndsAt = end;
        this.touch(SAVE_NOW);
      }
    }
    this.scheduleStart(st, wantStart);
  }

  /** Last one out: the last two went out nearly together, before one was named: whoever lasted longer has won. */
  private lastTwo(st: RoomState): void {
    let best = -1;
    for (let i = 0; i < MAX_PLAYERS; i++) if (st.outcomes[i] !== null && (best < 0 || this.lasted[i] > this.lasted[best])) best = i;
    if (best < 0) return;
    st.outcomes[best] = { ...st.outcomes[best]!, outcome: 'won' };
    st.play!.cut!.won = best;
  }

  /** Starts a run now, or keeps it waiting for RUN_GAP_MS (a deadline), or drops a waiting start. */
  private scheduleStart(st: RoomState, want: boolean): void {
    let due: number | null = null;
    if (want) {
      const at = st.lastStartAt === null ? -Infinity : st.lastStartAt + RUN_GAP_MS;
      if (this.now >= at) this.startRun(st);
      else due = at;
    }
    if (due !== this.startDue) {
      this.startDue = due;
      this.lazyDeadline = undefined;
      this.alarmDeadline = undefined;
    }
  }

  private startRun(st: RoomState): void {
    this.lastCatches(st);
    // (A rematch while the last ones roll out: it was won all the same.)
    if (st.run !== null && st.play?.chase !== undefined && this.chaseOver(st, st.play.chase)) {
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const p = st.players[i];
        if (p !== null && onRoad(p)) st.outcomes[i] ??= chaseResult(st.play.chase, this.outcomeOf(st.run, i, p, 'late', this.now));
      }
      this.countWins(st, st.run, this.buildResults(st));
    } else if (st.run !== null && st.play?.chase === undefined && someoneIn(st)) this.countWins(st, st.run, this.buildResults(st));
    let seed = this.deps.randomU32() >>> 0;
    if (st.run !== null && seed === st.run.seed) seed = (seed + 1) >>> 0;
    st.runCount++;
    const mode = modeOf(st.race), sky = { ...st.sky };
    if (hasTeams(mode)) this.seatTeams(st, false);
    if (mode === 'last' && sky.weather === 'random') sky.weather = 'rising';
    const traffic = levelOf(st.race, st.traffic);
    st.run = { runId: st.runCount, seed, t0: this.now + START_DELAY_MS, sky, cars: carsOf(st), race: { ...st.race }, ...(bumpsIn(st.race, st.bumping) ? { bumping: true } : {}), ...(traffic === DEFAULT_TRAFFIC ? {} : { traffic }), ...(endlessOf(st.race, st.endless) ? { endless: true } : {}) };
    st.phase = 'running';
    st.lastStartAt = this.now;
    // Every run (a restart too) starts from the standing roles. Drivers first: a passenger rides only
    // if their car is on the road this run.
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p === null) continue;
      this.heard(i, st.run.t0); // the first frame is due DRIVER_SILENCE_MS after run time 0
      this.saidAt[i] = st.run.t0;
      p.ready = false;
      p.restart = false;
      p.outSince = null;
      p.pausedSince = null;
      p.lastZ = null;
      delete p.back;
      delete p.pass;
      delete p.passes;
      delete p.held;
      delete p.silent;
      delete p.led;
      p.role = p.standRole;
      p.seat = copySeat(p.standSeat);
      if (p.role !== 'driver') continue;
      if (!p.connected || p.away) {
        // Like a player who did not ready: sits this run out (an away player stays away).
        p.status = 'waiting';
      } else if (p.hidden) {
        p.status = 'paused';
        p.pausedSince = this.now;
      } else {
        p.status = 'driving';
      }
    }
    let taken = 0; // bit car * PASSENGER_SEATS + (seat - 1)
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p === null || p.role === 'driver') continue;
      const s = p.role === 'passenger' ? p.seat : null;
      const d = s !== null ? st.players[s.car] : null;
      const bit = s !== null ? 1 << (s.car * PASSENGER_SEATS + s.seat - 1) : 0;
      // (Co-pilot: nobody is guided by somebody who is not here.)
      if (d !== null && s !== null && s.car !== i && (taken & bit) === 0 && d.role === 'driver' && (!hasTeams(mode) || (p.connected && !p.away))
          && (d.status === 'driving' || d.status === 'paused')) {
        taken |= bit;
        p.status = 'riding';
      } else {
        // Spectates this run; the standing seat stays for the next one.
        p.role = 'spectator';
        p.seat = null;
        p.status = 'spectating';
      }
    }
    this.hazards.fill(false);
    this.hasLastCar.fill(0);
    this.speedCount.fill(0);
    this.claimed.clear();
    this.claimsBy.fill(0);
    this.wrecks.clear();
    this.forgetRace();
    this.told.clear();
    this.cleared.length = 0;
    st.outcomes.fill(null); // (with them everybody's time at the gate)
    st.results = null;
    st.raced = null;
    st.raceEndsAt = null;
    this.startPlay(st, st.run, mode);
    this.attachAll(st);
    this.touch(SAVE_NOW);
  }

  /** What a mode with rules of its own starts with. With too few drivers for it, everybody simply drives. */
  private startPlay(st: RoomState, run: RunInfo, mode: Mode): void {
    st.play = null;
    let drivers = 0;
    for (const p of st.players) if (p !== null && onRoad(p)) drivers++;
    if (mode === 'last' && drivers >= 2) {
      st.play = { cut: { at: null, n: 0, out: -1, won: -1 } };
      this.nextCut(st, run.t0 + FIRST_CUT_MS);
    }
    if (mode === 'bomb' && drivers >= 2) {
      st.play = { bomb: newBomb(drivers) };
      this.bombs.begin(run);
    }
    if (mode === 'chase' && drivers >= 2) {
      let first = 0;
      for (let n = policeFor(drivers); n > 0; n--) {
        // Whoever began as police least often; among those, one by chance.
        let pick = -1, least = Infinity, chance = -1;
        for (let i = 0; i < MAX_PLAYERS; i++) {
          const p = st.players[i];
          if (p === null || !onRoad(p) || ((first >> i) & 1) === 1) continue;
          // (Whose tab is hidden right now is asked last.)
          const times = (p.policed ?? 0) + (p.status === 'driving' ? 0 : 1e6), u = this.deps.randomU32();
          if (times < least || (times === least && u > chance)) { pick = i; least = times; chance = u; }
        }
        first |= 1 << pick;
        const p = st.players[pick]!;
        p.policed = (p.policed ?? 0) + 1;
      }
      st.play = { chase: { first, runners: drivers - policeFor(drivers), joined: [] } };
      st.raceEndsAt = run.t0 + run.race.km * CHASE_MS_PER_KM;
    }
    if (hasTeams(mode)) {
      const teams: BlindCar[] = [];
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const d = st.players[i];
        if (d === null || !onRoad(d)) continue;
        const crew = this.crewOf(st, i);
        if (st.players[crew[1]]?.seat?.seat === GUIDE_SEAT) { teams.push({ slot: i, hits: 0, crew }); d.blinded = (d.blinded ?? 0) + 1; }
      }
      if (teams.length > 0) st.play = mode === 'duo' ? { duo: teams } : { blind: teams };
    }
  }

  /**
   * Nobody is left driving: the run is over. Away stays until the player is active again; everyone
   * is back on their standing (lobby) role and seat.
   */
  private toLobby(st: RoomState): void {
    this.lastCatches(st);
    // Whoever only watched the end counts for the next start again: they have the results before them, and nobody would wait for them. (Not whose car fell silent: nobody was there.)
    st.players.forEach((p) => {
      if (p === null || !p.away || p.hidden || !p.connected || p.silent || this.now - Math.max(p.activeAt, p.outSince ?? 0) > WATCHES_FOR_MS) return;
      p.away = false;
      p.activeAt = this.now;
    });
    st.results = this.buildResults(st);
    st.raced = st.results !== null && st.run !== null ? { ...st.run.race } : null;
    if (st.run !== null) this.countWins(st, st.run, st.results); // (saved with the results)
    if (st.results !== null) {
      // (A race that was no part of the party is none of its rounds: the party may have been picked during it.)
      if (st.race.party && st.run?.race.party && modeOf(st.run.race) === modeOf(st.race)) this.nextMode(st);
      else this.moveSeats(st);
    }
    this.resetToLobby(st);
    this.attachAll(st); // carries the ended-run id: a coalesced save survives a wake
    // With results: saved at once, so a wake while everyone reads them keeps them (one write per run
    // end, at most one per RUN_GAP_MS). Without (nobody drove): coalesced as before.
    this.touch(st.results !== null ? SAVE_NOW : SAVE_SOON);
  }

  /** Police chase, the run ends now: a catch in its last second is not known yet, since the room waits for everybody's places. */
  private lastCatches(st: RoomState): void {
    if (st.phase === 'running' && st.run !== null && st.play?.chase !== undefined) this.takeCatches(st, st.run, st.play.chase, 0);
  }

  /** The score of the evening. */
  private countWins(st: RoomState, run: RunInfo, results: RunResult[] | null): void {
    if (results === null) return;
    for (const id of winnersOf(modeOf(run.race), results)) {
      for (const i of blindCar(teamCars(st.play), id)?.crew ?? [id]) {
        const p = st.players[i];
        if (p !== null) p.wins = (p.wins ?? 0) + 1;
      }
    }
  }

  /**
   * P4: the ended run's results, one per driver who went out in it (every driver who drove: nobody is
   * left on the road), longest distance first (then by slot), in a race those through the gate before them,
   * best time first; null if none. Saved with the run end. A slot taken by a newcomer lost its result at the
   * join; a player still in their slot shows their current nickname.
   */
  private buildResults(st: RoomState): RunResult[] | null {
    const list: RunResult[] = [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const r = st.outcomes[i];
      if (r === null) continue;
      const nickname = st.players[i]?.nickname ?? r.nickname;
      // (Whoever guided them through the gate comes first: the award is theirs, also if somebody else began as the guide.)
      const team = blindCar(teamCars(st.play), i), led = st.players[i]?.led, crew = team === null ? [] : led === undefined ? team.crew : [led, ...team.crew.filter((k) => k !== led)];
      const others = crew.filter((k) => k !== i && st.players[k]).slice(0, PASSENGER_SEATS).map((k) => ({ id: k, nickname: st.players[k]!.nickname }));
      const hits = team?.hits ?? 0, pass = st.players[i]?.pass;
      list.push({ ...r, id: i, nickname, ...(others.length > 0 ? { with: others } : {}), ...(hits > 0 ? { hits } : {}), ...(pass === undefined ? {} : { pass }) });
    }
    const mode = st.run === null ? 'cruise' : modeOf(st.run.race);
    list.sort((x, y) => compareResults(mode, x, y));
    return list.length > 0 ? list : null;
  }

  /**
   * The lobby state after a run: also applied on a wake that finds an ended run still running (its
   * results were never saved: the room shows none rather than a partial list).
   */
  private resetToLobby(st: RoomState): void {
    if (st.run !== null && st.run.runId > this.endedRun) this.endedRun = st.run.runId;
    st.phase = 'lobby';
    st.run = null;
    st.raceEndsAt = null;
    st.play = null;
    this.hazards.fill(false);
    this.hasLastCar.fill(0);
    this.speedCount.fill(0);
    this.claimed.clear();
    this.claimsBy.fill(0);
    this.told.clear();
    this.cleared.length = 0;
    st.outcomes.fill(null);
    for (const p of st.players) {
      if (p === null) continue;
      p.role = p.standRole;
      p.seat = copySeat(p.standSeat);
      p.status = 'lobby';
      p.ready = false;
      p.restart = false;
      p.pausedSince = null;
      p.outSince = null;
      p.lastZ = null;
      delete p.back;
    }
  }

  private buildSnapshot(st: RoomState): RoomSnapshot {
    const leader = this.leaderOf(st);
    const players: PlayerInfo[] = [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = st.players[i];
      if (p === null) continue;
      const finish = st.outcomes[i]?.raceMs;
      players.push({
        id: i, nickname: p.nickname, connected: p.connected, ready: p.ready, restart: p.restart,
        status: p.status, leader: i === leader, away: p.away,
        role: p.role, seat: p.seat === null ? null : { car: p.seat.car, seat: p.seat.seat }, hazards: this.hazards[i],
        ...(p.link === undefined ? {} : { link: p.link }), car: p.car, ...(p.look === DEFAULT_LOOK ? {} : { look: p.look }),
        ...(finish === undefined ? {} : { finish }), ...(p.back === undefined ? {} : { back: p.back }), ...(p.wins ? { wins: p.wins } : {}),
      });
    }
    const snap: RoomSnapshot = {
      code: st.code,
      phase: st.phase,
      players,
      run: st.run === null ? null : { runId: st.run.runId, seed: st.run.seed, t0: st.run.t0, sky: st.run.sky, cars: st.run.cars, race: st.run.race, ...(st.run.bumping === true ? { bumping: true } : {}), ...(st.run.traffic === undefined ? {} : { traffic: st.run.traffic }), ...(st.run.endless === true ? { endless: true } : {}) },
      build: st.build ?? '',
      sky: st.sky,
      race: st.race,
      ...(st.bumping ? { bumping: true } : {}),
      ...(st.traffic === DEFAULT_TRAFFIC ? {} : { traffic: st.traffic }),
      ...(st.endless ? { endless: true } : {}),
      ...(st.raceEndsAt === null ? {} : { raceEnds: st.raceEndsAt }),
      ...(st.play === null ? {} : { play: st.play }),
      ...(this.thrift ? { thrift: true } : {}),
    };
    // P4: only while there are results (the protocol allows the field to be absent).
    if (st.results !== null) {
      snap.results = st.results.map((r) => ({
        id: r.id, nickname: r.nickname, distance: r.distance, timeMs: r.timeMs, outcome: r.outcome,
        ...(r.raceMs === undefined ? {} : { raceMs: r.raceMs }), ...(r.catches === undefined ? {} : { catches: r.catches }), ...(r.with === undefined ? {} : { with: r.with }), ...(r.hits === undefined ? {} : { hits: r.hits }), ...(r.pass === undefined ? {} : { pass: r.pass }),
        ...(r.passes === undefined ? {} : { passes: r.passes }), ...(r.held === undefined ? {} : { held: r.held }), ...(r.by === undefined ? {} : { by: r.by }),
      }));
      if (st.raced !== null) snap.raced = st.raced;
    }
    return snap;
  }
}
