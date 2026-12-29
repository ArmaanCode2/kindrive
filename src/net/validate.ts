// Validation of server control messages: the server's text is untrusted input. Anything that does not
// match the protocol shapes exactly (types, ranges, lengths) is rejected, and what passes is rebuilt
// from the known fields only, so nothing unexpected reaches the game.
import { pickBomb } from '../game/bomb';
import { TOOK_OVER, type ChaseState } from '../game/chase';
import { pickSpikes } from '../game/spikes';
import { MOST_HITS, pickBlind, pickDuo, TAPS } from '../game/copilot';
import { pickRace } from '../game/race';
import { DEFAULT_LOOK, lookNamed } from '../game/characters';
import { isTrafficLevel } from '../traffic/conveyor';
import { CAR_IDS } from '../vehicle/cars';
import { pickRunSky, pickSky } from '../world/conditions';
import {
  isLinkId, pickSignalData, isBodyMotion, isBodyState, isCrashReport, MAX_BUILD, MAX_GONE_IDS, MAX_NICKNAME, MAX_PLAYERS, MAX_TRAFFIC_ID, PASSENGER_SEATS, pickBodyMotion, pickBodyState,
  MAX_LIFE, pickCrashReport, pickDid, ROOM_CODE_PATTERN, type RunOutcome, type RunResult,
  type DeniedReason, type ErrorCode, type PlayerInfo, type PlayerRole, type PlayerStatus, type Play, type RoomPhase,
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
const ERROR_CODES: readonly ErrorCode[] = ['ROOM_FULL', 'VERSION_MISMATCH', 'BAD_MESSAGE', 'NOT_FOUND', 'RATE_LIMITED', 'REMOVED', 'DAY_FULL'];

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

/** Nobody wins more often in one evening. */
const MAX_WINS = 100_000;
const isTime = (v: unknown): v is number => isNum(v) && v >= 0 && v <= 1e9;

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
  const { id, nickname, connected, ready, restart, status, leader, away, role, seat, hazards, link, car } = v;
  if (!isInt(id, 0, MAX_PLAYERS - 1)) return null;
  if (typeof nickname !== 'string' || nickname.length > 2 * MAX_NICKNAME || codePoints(nickname) > MAX_NICKNAME) return null;
  if (!isBool(connected) || !isBool(ready) || !isBool(restart) || !isBool(leader) || !isBool(away)) return null;
  if (!oneOf(status, STATUSES) || !oneOf(role, ROLES) || !isBool(hazards)) return null;
  if (link !== undefined && !isLinkId(link)) return null;
  if (!oneOf(car, CAR_IDS)) return null;
  let seatRef: SeatRef | null = null;
  if (seat !== null) {
    if (!isObj(seat) || !isInt(seat.car, 0, MAX_PLAYERS - 1) || !isInt(seat.seat, 1, PASSENGER_SEATS)) return null;
    seatRef = { car: seat.car, seat: seat.seat };
  }
  if ((role === 'passenger') !== (seatRef !== null)) return null;
  const player: PlayerInfo = { id, nickname, connected, ready, restart, status, leader, away, role, seat: seatRef, hazards, car };
  if (link !== undefined) player.link = link;
  const look = lookNamed(v.look); // (somebody unknown here is the driver)
  if (look !== undefined && look !== DEFAULT_LOOK) player.look = look;
  if (v.finish !== undefined) {
    if (!isTime(v.finish)) return null;
    player.finish = v.finish;
  }
  if (v.back !== undefined) {
    const b = v.back;
    if (!isObj(b) || !isInt(b.life, 1, MAX_LIFE) || !isTime(b.ms) || !isNum(b.z) || (b.far !== undefined && b.far !== true) || (b.with !== undefined && !isInt(b.with, 0, MAX_PLAYERS - 1))) return null;
    player.back = { life: b.life, ms: b.ms, z: b.z, ...(b.far ? { far: true } : {}), ...(b.with === undefined ? {} : { with: b.with }) };
  }
  if (v.wins !== undefined) {
    if (!isInt(v.wins, 0, MAX_WINS)) return null;
    player.wins = v.wins;
  }
  return player;
}

/** Only its own fields; undefined: malformed. */
function parsePlay(v: unknown): Play | undefined {
  if (!isObj(v)) return undefined;
  const play: Play = {};
  if (v.cut !== undefined) {
    if (!isObj(v.cut)) return undefined;
    const { at, n, out, won } = v.cut;
    if ((at !== null && !isNum(at)) || !isInt(n, 0, MAX_PLAYERS) || !isInt(out, -1, MAX_PLAYERS - 1) || !isInt(won, -1, MAX_PLAYERS - 1)) return undefined;
    play.cut = { at, n, out, won };
  }
  if (v.chase !== undefined) {
    if (!isObj(v.chase) || !isInt(v.chase.first, 0, (1 << MAX_PLAYERS) - 1) || !isInt(v.chase.runners, 0, MAX_PLAYERS) || !Array.isArray(v.chase.joined) || v.chase.joined.length > MAX_PLAYERS) return undefined;
    const joined: ChaseState['joined'] = [];
    for (const j of v.chase.joined as unknown[]) {
      if (!isObj(j) || !isInt(j.slot, 0, MAX_PLAYERS - 1) || !isTime(j.ms) || !isInt(j.by, TOOK_OVER, MAX_PLAYERS - 1)) return undefined;
      joined.push({ slot: j.slot, ms: j.ms, by: j.by });
    }
    play.chase = { first: v.chase.first, runners: v.chase.runners, joined };
    if (v.chase.spikes !== undefined) {
      const spikes = pickSpikes(v.chase.spikes);
      if (spikes === null) return undefined;
      play.chase.spikes = spikes;
    }
  }
  if (v.blind !== undefined) {
    const blind = pickBlind(v.blind);
    if (!blind) return undefined;
    play.blind = blind;
  }
  if (v.bomb !== undefined) {
    const bomb = pickBomb(v.bomb);
    if (!bomb) return undefined;
    play.bomb = bomb;
  }
  if (v.duo !== undefined) {
    const duo = pickDuo(v.duo);
    if (!duo) return undefined;
    play.duo = duo;
  }
  if (v.stop !== undefined) {
    if (!isObj(v.stop) || !isInt(v.stop.id, 0, MAX_PLAYERS - 1) || !isTime(v.stop.at)) return undefined;
    play.stop = { id: v.stop.id, at: v.stop.at };
  }
  return play;
}

function parseRun(v: unknown): RunInfo | null {
  if (!isObj(v)) return null;
  const { runId, seed, t0, cars } = v;
  if (!isInt(runId, 0, Number.MAX_SAFE_INTEGER) || !isInt(seed, 0, 0xffffffff) || !isNum(t0)) return null;
  const sky = pickRunSky(v.sky);
  const race = pickRace(v.race);
  if (!sky || !race || !Array.isArray(cars) || cars.length !== MAX_PLAYERS || !cars.every((c) => c === null || oneOf(c, CAR_IDS))) return null;
  if (v.bumping !== undefined && typeof v.bumping !== 'boolean') return null;
  if (v.traffic !== undefined && !isTrafficLevel(v.traffic)) return null;
  if (v.endless !== undefined && typeof v.endless !== 'boolean') return null;
  return { runId, seed, t0, sky, cars: cars.slice() as RunInfo['cars'], race, ...(v.bumping === true ? { bumping: true } : {}), ...(v.traffic === undefined ? {} : { traffic: v.traffic }), ...(v.endless === true ? { endless: true } : {}) };
}

function parseRoom(v: unknown): RoomSnapshot | null {
  if (!isObj(v)) return null;
  const { code, phase, players, run, build, results } = v;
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
  let resultList: RunResult[] | null = null;
  if (results !== undefined && results !== null) {
    if (!Array.isArray(results) || results.length > MAX_PLAYERS) return null;
    resultList = [];
    for (const r of results) {
      const parsed = parseResult(r);
      if (!parsed) return null;
      resultList.push(parsed);
    }
  }
  const sky = pickSky(v.sky), race = pickRace(v.race);
  if (!sky || !race) return null;
  const snapshot: RoomSnapshot = { code, phase, players: list, run: runInfo, build, sky, race };
  if (v.bumping !== undefined && typeof v.bumping !== 'boolean') return null;
  if (v.bumping === true) snapshot.bumping = true;
  if (v.traffic !== undefined) {
    if (!isTrafficLevel(v.traffic)) return null;
    snapshot.traffic = v.traffic;
  }
  if (v.endless !== undefined && typeof v.endless !== 'boolean') return null;
  if (v.endless === true) snapshot.endless = true;
  if (v.play !== undefined) {
    const play = parsePlay(v.play);
    if (!play) return null;
    snapshot.play = play;
  }
  if (v.raced !== undefined) {
    const raced = pickRace(v.raced);
    if (!raced) return null;
    snapshot.raced = raced;
  }
  if (v.raceEnds !== undefined) {
    if (!isNum(v.raceEnds)) return null;
    snapshot.raceEnds = v.raceEnds;
  }
  if (results !== undefined) snapshot.results = resultList;
  if (v.thrift === true) snapshot.thrift = true;
  return snapshot;
}

const OUTCOMES: readonly RunOutcome[] = ['crashed', 'left', 'lost', 'finished', 'late', 'touched', 'cut', 'won', 'caught', 'police', 'alone', 'bombed', 'stopped'];

function parseResult(v: unknown): RunResult | null {
  if (!isObj(v)) return null;
  const { id, nickname, distance, timeMs, outcome } = v;
  if (!isInt(id, 0, MAX_PLAYERS - 1) || !oneOf(outcome, OUTCOMES)) return null;
  if (typeof nickname !== 'string' || nickname.length > 2 * MAX_NICKNAME || codePoints(nickname) > MAX_NICKNAME) return null;
  if (!isNum(distance) || distance < 0 || distance > 1e7 || !isNum(timeMs) || timeMs < 0 || timeMs > 1e9) return null;
  const result: RunResult = { id, nickname, distance, timeMs, outcome };
  if (outcome === 'finished') {
    if (!isTime(v.raceMs)) return null;
    result.raceMs = v.raceMs;
  }
  if (v.catches !== undefined) {
    if (!isInt(v.catches, 0, MAX_PLAYERS)) return null;
    result.catches = v.catches;
  }
  if (v.hits !== undefined) {
    if (!isInt(v.hits, 0, MOST_HITS)) return null;
    result.hits = v.hits;
  }
  if (v.pass !== undefined) {
    if (!isInt(v.pass, 0, 100)) return null;
    result.pass = v.pass;
  }
  if (v.passes !== undefined) {
    if (!isInt(v.passes, 0, 100_000)) return null;
    result.passes = v.passes;
  }
  if (v.held !== undefined) {
    if (!isTime(v.held)) return null;
    result.held = v.held;
  }
  if (v.by !== undefined) {
    if (!isInt(v.by, -1, MAX_PLAYERS - 1)) return null;
    result.by = v.by;
  }
  if (v.with !== undefined) {
    if (!Array.isArray(v.with) || v.with.length > PASSENGER_SEATS) return null;
    result.with = [];
    for (const m of v.with as unknown[]) {
      if (!isObj(m) || !isInt(m.id, 0, MAX_PLAYERS - 1) || typeof m.nickname !== 'string' || m.nickname.length > 2 * MAX_NICKNAME || codePoints(m.nickname) > MAX_NICKNAME) return null;
      result.with.push({ id: m.id, nickname: m.nickname });
    }
  }
  return result;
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
      if (!isNum(v.at)) return null;
      if (v.kind === 'horn') {
        if (!isInt(v.car, 0, MAX_PLAYERS - 1) || !isInt(v.by, 0, MAX_PLAYERS - 1)) return null;
        return { t: 'event', kind: 'horn', car: v.car, by: v.by, at: v.at };
      }
      if (v.kind === 'tap') {
        if (!isInt(v.car, 0, MAX_PLAYERS - 1) || !oneOf(v.way, TAPS)) return null;
        return { t: 'event', kind: 'tap', car: v.car, way: v.way, at: v.at };
      }
      if (v.kind === 'crash') {
        if (!isInt(v.car, 0, MAX_PLAYERS - 1) || !isInt(v.runMs, 0, 1e9) || !isInt(v.seed, 0, 0xffffffff)) return null;
        if (!isCrashReport(v.state) || (v.after !== undefined && !isBodyMotion(v.after))) return null;
        if (v.life !== undefined && !isInt(v.life, 1, MAX_LIFE)) return null;
        const did = v.did === undefined ? undefined : pickDid(v.did);
        if (did === null) return null;
        const occ = v.occupants, seats = v.seats;
        if (!Array.isArray(occ) || !Array.isArray(seats) || occ.length < 1 || occ.length > PASSENGER_SEATS + 1 || seats.length !== occ.length) return null;
        if (!occ.every((x) => isInt(x, 0, MAX_PLAYERS - 1)) || !seats.every((x) => isInt(x, 0, PASSENGER_SEATS))) return null;
        return {
          t: 'event', kind: 'crash', car: v.car, at: v.at, runMs: v.runMs, state: pickCrashReport(v.state),
          ...(v.after === undefined ? {} : { after: pickBodyMotion(v.after) }), seed: v.seed,
          occupants: occ.slice() as number[], seats: seats.slice() as number[], ...(v.life === undefined ? {} : { life: v.life }), ...(did === undefined ? {} : { did }),
        };
      }
      if (v.kind === 'claim') {
        if (!isInt(v.id, 0, MAX_TRAFFIC_ID) || !isInt(v.by, 0, MAX_PLAYERS - 1) || !isInt(v.runMs, 0, 1e9) || !isBodyState(v.state)) return null;
        return { t: 'event', kind: 'claim', id: v.id, by: v.by, at: v.at, runMs: v.runMs, state: pickBodyState(v.state) };
      }
      if (v.kind === 'gone') {
        if (!Array.isArray(v.ids) || v.ids.length > MAX_GONE_IDS || !v.ids.every((x) => isInt(x, 0, MAX_TRAFFIC_ID))) return null;
        return { t: 'event', kind: 'gone', ids: v.ids.slice() as number[], at: v.at };
      }
      if (v.kind === 'wreck') {
        if (!isInt(v.id, -1, MAX_TRAFFIC_ID) || !isInt(v.by, 0, MAX_PLAYERS - 1) || !isInt(v.runMs, 0, 1e9) || !isBodyState(v.state)) return null;
        return { t: 'event', kind: 'wreck', id: v.id, by: v.by, at: v.at, runMs: v.runMs, state: pickBodyState(v.state) };
      }
      return null;
    case 'signal': {
      const d = pickSignalData(v.d);
      return d && isInt(v.from, 0, MAX_PLAYERS - 1) && isLinkId(v.link) ? { t: 'signal', from: v.from, link: v.link, d } : null;
    }
    default:
      return null;
  }
}
