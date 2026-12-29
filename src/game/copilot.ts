// Co-pilot: the driver's windows are fogged up, the friend in the front seat sees the road and tells them where to go. Here are the
// rules: who sits where, when a driver is blind, what a hit, a peek and a missing guide cost. The room decides; every page asks the
// same questions of its snapshot. Pure, and light enough for the room server.
import { MAX_PLAYERS, PASSENGER_SEATS, type Play, type PlayerInfo, type RoomSnapshot, type SeatRef } from '../net/protocol';

/** Hard hits a team can take: the last one puts it out. */
export const HEARTS = 3;
/** With endless respawns hearts do not run out, and hits are counted up to here. */
export const MOST_HITS = 99;
/** After a hit the car is back on the road so much later: this is what a heart costs besides. */
export const BLIND_BACK_MS = 5000;
/** The glass is wiped for so long, once in a run, and so much is added to the time at the gate. */
export const PEEK_MS = 1500;
export const PEEK_COST_MS = 5000;
/** A guide who is not here for so long is replaced, or the team no longer counts. */
export const GUIDE_AWAY_MS = 10_000;
/** The others have so long after the first team is in: blind teams are further apart than racing cars. */
export const BLIND_LAST_CALL_MS = 120_000;
/** Taps on the shoulder: which, and at most so many a second. */
export const TAPS = ['left', 'right', 'faster', 'brake'] as const;
export type Tap = (typeof TAPS)[number];
export const TAPS_A_SECOND = 4;
/** The seat of the guide. */
export const GUIDE_SEAT = 1;

/** One team in its run, in Co-pilot and in Two Drivers: only the room changes it. */
export interface TeamCar {
  /** The driver. */
  slot: number;
  /** Hearts lost; with endless respawns the hits so far, as many as there were. */
  hits: number;
  /** Nobody is left in the front passenger seat: no place. (Co-pilot: no fog any more. Two Drivers: whoever steers has the pedals, too.) */
  alone?: true;
  /** Who began in it, the driver first. */
  crew: number[];
}
/** A team of Co-pilot. */
export interface BlindCar extends TeamCar {
  /** Run time of the peek, ms (absent: not used yet). */
  peek?: number;
}

/** The team of the car in `slot`. */
export function blindCar<T extends TeamCar>(cars: readonly T[] | null | undefined, slot: number): T | null {
  if (cars) for (const c of cars) if (c.slot === slot) return c;
  return null;
}

/** The teams of a run, whichever mode it is; null: it has none. */
export const teamCars = (play: Readonly<Play> | null | undefined): readonly BlindCar[] | null => play?.blind ?? play?.duo ?? null;

/** Who guides the car of `slot`: whoever rides in its front seat. */
export function guideOf(players: readonly PlayerInfo[], slot: number): PlayerInfo | null {
  for (const p of players) if (p.status === 'riding' && p.seat !== null && p.seat.car === slot && p.seat.seat === GUIDE_SEAT) return p;
  return null;
}

/** Whether the windows of the driver of `slot` are fogged up. Not at the gate any more, and not while nobody is there to say where to go. */
export function isBlind(room: Readonly<RoomSnapshot> | null, slot: number): boolean {
  return room?.play?.blind !== undefined && counts(room, slot) && guideOf(room.players, slot)?.connected === true;
}

/** Whether the team of the car in `slot` is still on its way, with a place to win. */
export function counts(room: Readonly<RoomSnapshot> | null, slot: number): boolean {
  if (!room || room.phase !== 'running') return false;
  const car = blindCar(teamCars(room.play), slot);
  if (!car || car.alone) return false;
  for (const p of room.players) if (p.id === slot) return p.finish === undefined && (p.status === 'driving' || p.status === 'paused');
  return false;
}

/** The time that counts for a team: what it needed, and what the peek costs. */
export const teamMs = (ms: number, car: Readonly<BlindCar> | null): number => ms + (car?.peek === undefined ? 0 : PEEK_COST_MS);

// ---------------------------------------------------------------- who sits where

/** Somebody who can be given a seat, as they stand for the next run. */
export interface Sitter { id: number; role: 'driver' | 'passenger' | 'spectator'; seat: Readonly<SeatRef> | null; /** How often they have driven blind this evening. */ turns?: number }
/** `null`: drives. */
export type Place = Readonly<SeatRef> | null;

/**
 * Teams for the next run: nobody drives alone, everybody who has a seat with a guide in front keeps it. `everybody`: whoever only wants
 * to watch gets a seat, too. Those who drive alone (and the watchers) go together in pairs, in the order of their slots; one who is
 * left over sits in the back of the smallest team. With one player there is no team: they drive alone.
 */
export function teamsFor(people: readonly Sitter[], everybody: boolean): Map<number, Place> {
  const out = new Map<number, Place>(), cars: number[][] = [], free: number[] = [];
  for (const p of people) {
    if (p.role !== 'driver') continue;
    const riders = people.filter((q) => q.role === 'passenger' && q.seat?.car === p.id).sort((a, b) => a.seat!.seat - b.seat!.seat);
    if (riders.length > 0) cars.push([p.id, ...riders.map((q) => q.id)]);
    else free.push(p.id);
  }
  const seated = new Set(cars.flat());
  for (const p of people) {
    if (seated.has(p.id) || p.role === 'driver') continue;
    if (p.role === 'passenger' || everybody) free.push(p.id); // (a passenger whose driver is not there)
  }
  const turns = new Map(people.map((p) => [p.id, p.turns ?? 0]));
  free.sort((a, b) => turns.get(a)! - turns.get(b)! || a - b); // (whoever has driven blind least often is next)
  // Neighbours go together. Once some have driven more often than others, those who have least drive, and the others guide them.
  const half = free.length >> 1, even = half === 0 || turns.get(free[0]) === turns.get(free[free.length - 1]);
  for (let i = 0; i < half; i++) cars.push(even ? [free[2 * i], free[2 * i + 1]] : [free[i], free[half + i]]);
  free.splice(0, 2 * half);
  if (free.length === 1) {
    const last = free[0], small = cars.reduce<number[] | null>((least, c) => (least === null || c.length < least.length ? c : least), null);
    if (small === null) cars.push([last]);
    else if (small.length <= PASSENGER_SEATS) small.push(last);
    else cars.push([small.pop()!, last]); // (every car is full: somebody from the back seat drives)
  }
  for (const c of cars) c.forEach((id, i) => out.set(id, i === 0 ? null : { car: c[0], seat: i }));
  return out;
}

/**
 * After a round everybody in the team moves on by one seat: the guide drives next, whoever drove sits last. `people`: those of one
 * team who are still there, the driver first, then by their seats.
 */
export function moveOn(people: readonly number[]): Map<number, Place> {
  const out = new Map<number, Place>(), n = people.length;
  if (n === 0) return out;
  const next = [...people.slice(1), people[0]];
  next.forEach((id, i) => out.set(id, i === 0 ? null : { car: next[0], seat: i }));
  return out;
}

/** Everybody rides or drives with a guide in front: the mode can begin as it is. `drivers`: a bit per slot of those who drive. */
export function allGuided(people: readonly Sitter[]): boolean {
  let guided = 0, drivers = 0;
  for (const p of people) {
    if (p.role === 'driver') drivers |= 1 << p.id;
    else if (p.role === 'passenger' && p.seat?.seat === GUIDE_SEAT) guided |= 1 << p.seat.car;
  }
  return drivers !== 0 && (drivers & ~guided) === 0;
}

/** Whether a value is a well-formed list of teams, as a fresh copy; null: it is not. (Two Drivers: without peeks, see pickDuo.) */
export function pickBlind(v: unknown): BlindCar[] | null {
  if (!Array.isArray(v) || v.length > MAX_PLAYERS) return null;
  const int = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi, slot = (x: unknown): x is number => int(x, 0, MAX_PLAYERS - 1);
  const out: BlindCar[] = [];
  for (const raw of v as unknown[]) {
    if (typeof raw !== 'object' || raw === null) return null;
    const { slot: s, hits, peek, alone, crew } = raw as Record<string, unknown>;
    if (!slot(s) || !int(hits, 0, MOST_HITS) || !Array.isArray(crew) || crew.length > PASSENGER_SEATS + 1 || !crew.every(slot)) return null;
    if ((peek !== undefined && !(typeof peek === 'number' && Number.isFinite(peek))) || (alone !== undefined && alone !== true)) return null;
    out.push({ slot: s, hits, ...(peek === undefined ? {} : { peek }), ...(alone === undefined ? {} : { alone }), crew: [...crew] });
  }
  return out;
}

/** The same for Two Drivers. */
export function pickDuo(v: unknown): TeamCar[] | null {
  const teams = pickBlind(v);
  return teams === null || teams.some((t) => t.peek !== undefined) ? null : teams;
}
