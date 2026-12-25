// AI traffic: a pure function of (seed, time).
//
// Every lane moves at a speed of its own (all at one where the road is full) and is an endless row of places, `spacing` metres each. A place holds a car or not, for the
// whole run, so nobody comes or goes in sight. Every client computes the same traffic with no network traffic, and a late joiner or
// a passenger on a delayed timeline just evaluates a different t.
//
// Some places in a row are a cell (`placesOf`). Where the cars of a cell stand in it is worked out once and remembered (`cell`): in
// a platoon with room before and behind (`platoon`), as a queue behind a lorry that is overtaken (`queue`), or, where the road is
// full, on both sides of a way that winds through all three lanes (`thread`). On top of its lane's speed a car moves within
// SWAY metres of that spot (`motion`): a little by itself, and with a wave that runs through its cell from the front to the back, with
// brake lights. Nobody leaves the metres its cell has kept free for it, so cars of one lane never meet.
//
// Lane changes: a car visits the lane beside it while it passes a hole there, between two cells, and comes back before the next
// car. Its place along the road stays what it was. Nobody can meet: a visitor keeps VISIT_GAP to the last car before and the first one
// behind the hole, whether those are in their lane or visiting themselves, and a hole belongs to visitors from one side, or to
// those who overtake (OVERTAKERS).
//
// Discrete decisions use only integer hashing; positions use + - * /.
import { hash32, hashInts, unit } from '../core/prng';
import { ROAD } from '../world/road';

export interface LaneSpec {
  /** -1 = our carriageway (toward +Z), +1 = oncoming carriageway (toward -Z, render only). */
  side: -1 | 1;
  /** 0 = slow outside lane .. 2 = fast lane next to the median. */
  lane: number;
  /** Signed speed along +Z in m/s, and metres for every place. How full the road is changes both for our side (setTrafficAmount). */
  velocity: number;
  spacing: number;
  /** Lateral offset of the lane centre from the median centre. */
  offset: number;
}

export interface ModelSpec { name: string; length: number; width: number; height: number; mass: number; weight: number }

export const MODELS: ModelSpec[] = [
  { name: 'hatch', length: 3.9, width: 1.72, height: 1.45, mass: 1050, weight: 0.22 },
  { name: 'sedan', length: 4.6, width: 1.8, height: 1.4, mass: 1400, weight: 0.3 },
  { name: 'suv', length: 4.7, width: 1.9, height: 1.8, mass: 1850, weight: 0.22 },
  { name: 'van', length: 5.0, width: 1.95, height: 2.2, mass: 2100, weight: 0.12 },
  { name: 'truck', length: 8.5, width: 2.45, height: 3.5, mass: 9000, weight: 0.09 },
  { name: 'bus', length: 11.5, width: 2.5, height: 3.4, mass: 12000, weight: 0.05 },
];
const HEAVY = new Set([4, 5]);

const kmh = (v: number) => v / 3.6;
/** Places in a cell, and in a cell of a full road. */
const CELL = 4, THREADED = 14;

/**
 * How a full road is laid out. Every cell of all three lanes together is one stretch of dense traffic with a way through it. The way is one
 * lane wide and goes on to the next lane three times in a cell; then the road is free for `rest` metres, for a breath. Just putting more
 * cars into every lane makes a jam, however they are spread: tools/traffictrial.ts could not get past them. Metres; two numbers: least, and
 * how much more it can be.
 */
export interface Thread {
  rest: readonly number[];
  /** From where the dense part begins to where the way first leaves its lane, and as much at the other end. */
  lead: readonly number[];
  /** Where the way goes over: from the last car in the new lane to the first one in the old, bumper to bumper. */
  over: readonly number[];
  /** From car to car beside the way, bumper to bumper. */
  room: readonly number[];
  /** Share of every other cell in which somebody beside the way moves over, away from it, when a player comes near: then one can drive straight on there. */
  movers: number;
}

/** How full the road is at one level. */
interface Flow {
  /** Share of the places that stay empty: at the start of the ramp and at its end; and on the other carriageway. */
  from: number; to: number; oncoming: number;
  /** Share of the holes they come by that cars really use. */
  visits: number;
  /** A full road: no places left to chance on our side. */
  thread?: Thread;
}

const START_CLEAR_RADIUS = 45;
/** World z where the run starts. */
export const START_CLEAR_Z = 20;
/**
 * Our carriageway is kept clear of every car that would pass the start during the first seconds of a run, so nobody who stands there is
 * run into from behind: the start-up benchmark, a slow start, or the police, who wait for ten seconds and then have to get up to speed.
 */
export const START_CLEAR_SECONDS = 16;

/** Where the road is full all lanes go at one speed, as they do then: so the way through stays open. m/s; and metres of a cell. */
export const FULL = { speed: kmh(86), cell: 210 };

/** Our lanes, the slow one first: speed, m/s, and metres for every place. (A full road has its own: FULL.) */
const SPEEDS = [kmh(82), kmh(100), kmh(120)], SPACING = [40, 46, 54];
/** Skip probability at the far end of the density ramp (the densest normal traffic). */
export const DENSEST_SKIP = 0.28;
/** Skip probability with light traffic. */
export const LIGHT_SKIP = 0.78;

/**
 * How full the road is, picked by the player (solo) or the room's leader, on top of what the mode asks for. Everybody in a run has the
 * same: the traffic is worked out from it.
 */
export const TRAFFIC_LEVELS = ['calm', 'light', 'normal', 'busy', 'packed'] as const;
export type TrafficLevel = (typeof TRAFFIC_LEVELS)[number];
export const DEFAULT_TRAFFIC: TrafficLevel = 'normal';
export const isTrafficLevel = (v: unknown): v is TrafficLevel => TRAFFIC_LEVELS.includes(v as TrafficLevel);

export const FLOWS: Record<TrafficLevel, Flow> = {
  calm: { from: 0.88, to: 0.72, oncoming: 0.78, visits: 1 },
  light: { from: 0.8, to: 0.54, oncoming: 0.66, visits: 1 },
  normal: { from: 0.7, to: DENSEST_SKIP, oncoming: 0.55, visits: 1 },
  busy: { from: 0, to: 0, oncoming: 0.42, visits: 1, thread: { rest: [48, 20], lead: [24, 8], over: [35, 4], room: [20, 9], movers: 0.7 } },
  packed: { from: 0, to: 0, oncoming: 0.3, visits: 1, thread: { rest: [36, 14], lead: [26, 6], over: [33, 4], room: [8.8, 4], movers: 0.4 } },
};

export const LANES: LaneSpec[] = [
  ...SPEEDS.map((v, lane) => ({ side: -1 as const, lane, velocity: v, spacing: SPACING[lane], offset: ROAD.laneOffset(lane, -1) })),
  ...SPEEDS.map((v, lane) => ({ side: 1 as const, lane, velocity: -v, spacing: SPACING[lane] + 6, offset: ROAD.laneOffset(lane, 1) })),
];
const lanesPerSide = SPEEDS.length;

export interface TrafficCar {
  /** Unique per (lane, slot) within a run. */
  id: number;
  laneIndex: number;
  slot: number;
  /** Distance along the road (world z parameter). */
  z: number;
  /** Lateral offset from the median centre, including sub-lane drift. */
  offset: number;
  /** Signed speed along +Z. */
  velocity: number;
  /** How fast `offset` changes, m/s. */
  offsetSpeed: number;
  /** Indicator: 1 left, -1 right (as its driver sees it), 0 off. */
  blink: -1 | 0 | 1;
  /** Brake lights: 0 off, 1 on. */
  brake: 0 | 1;
  model: number;
  colorIndex: number;
}

const smoothstep = (x: number) => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
};
const between = (range: readonly number[], u: number): number => range[0] + range[1] * u;
/** hashInts for four numbers, without its array: this one is asked in every frame. */
function hash4(a: number, b: number, c: number, d: number): number {
  let h = 0x9e3779b9;
  h = hash32((h ^ hash32(a | 0)) + 0x6d2b79f5); h = hash32((h ^ hash32(b | 0)) + 0x6d2b79f5);
  h = hash32((h ^ hash32(c | 0)) + 0x6d2b79f5);
  return hash32((h ^ hash32(d | 0)) + 0x6d2b79f5);
}

/**
 * How much traffic a run has. It hangs on the run's mode alone, for the whole run: with anything that changes on the way cars
 * would come and go in sight. `rising` (Last one out) is at its densest after 5 km, not 15. `light`
 * (Co-pilot) has the same few cars all the way, at any level: tools/copilottrial.ts found out how few.
 */
export type TrafficAmount = 'normal' | 'rising' | 'light';
const RAMPS: Record<TrafficAmount, number> = { normal: 15000, rising: 5000, light: Number.POSITIVE_INFINITY };
let ramp = RAMPS.normal, level: TrafficLevel = DEFAULT_TRAFFIC, flow = FLOWS.normal;
let densityOverride: number | null = null;
/** Counts up whenever what `cell` remembers is worth nothing any more. */
let epoch = 0;

function settle(): void {
  flow = densityOverride !== null || ramp === Number.POSITIVE_INFINITY ? FLOWS.normal : FLOWS[level];
  for (const lane of LANES) if (lane.side === -1) { lane.velocity = flow.thread ? FULL.speed : SPEEDS[lane.lane]; lane.spacing = flow.thread ? FULL.cell / THREADED : SPACING[lane.lane]; }
  epoch++;
}

/**
 * Debug and benchmark only (never in multiplayer, where every client must agree): force one skip
 * probability on our carriageway, e.g. 0.28 for the densest traffic. null restores the normal ramp.
 */
export function setTrafficDensityOverride(skip: number | null): void {
  densityOverride = skip;
  settle();
}

/** Before a run (Simulation.restartRun). All players' cars of one page drive in the same run, so there is one for the module. */
export function setTrafficAmount(amount: TrafficAmount, full: TrafficLevel = DEFAULT_TRAFFIC): void {
  ramp = RAMPS[amount];
  level = full;
  settle();
}
export const trafficLevel = (): TrafficLevel => level;

const threaded = (lane: LaneSpec): boolean => flow.thread !== undefined && lane.side === -1;
/** Places in a cell of this lane. */
const placesOf = (lane: LaneSpec): number => (threaded(lane) ? THREADED : CELL);

/** Probability that a slot is empty: thins out with distance along the conveyor so runs get harder. */
function skipProbability(laneIndex: number, slot: number): number {
  const lane = LANES[laneIndex];
  if (lane.side === 1) return flow.oncoming;
  if (densityOverride !== null) return densityOverride;
  if (ramp === Number.POSITIVE_INFINITY) return LIGHT_SKIP;
  return flow.from - (flow.from - flow.to) * smoothstep(Math.abs(slot * lane.spacing) / ramp);
}

/** Model of a slot's car. Lorries and buses keep right: most of them are in the slow lane, none in the fast one. */
function pickModel(seed: number, laneIndex: number, slot: number): number {
  const u = unit(hashInts(seed, 9002, laneIndex, slot)), lane = LANES[laneIndex].lane;
  let acc = 0, m = 0;
  for (; m < MODELS.length - 1; m++) if (u < (acc += MODELS[m].weight)) break;
  if (!HEAVY.has(m) || lane === 0) return m;
  return lane === 1 ? (u < 0.9 ? m : 3) : 2;
}

// ---- Cells: where everybody stands -------------------------------------------------------------------------------------------------

/** A car moves within so much of its spot, m, not counting what it goes to overtake: by itself (less in the columns of a full road), and with the wave. */
const SWAY_OWN = 1.1, SWAY_FULL = 0.5, SWAY = 5;
/** And a column of a full road as a whole, m, once in so many seconds: it creeps ahead of the one beside it and falls back, by some km/h. (More than SWAY in all; only there.) */
const COLUMN = 2.2, CREEPS = [15, 9], PAD = SWAY + COLUMN;
/** Between two cells, bumper to bumper, half of it on either side of the border, m. */
const BORDER = 10;
/** Bumper to bumper in a platoon: how close its cars like to follow, and how they differ, m. */
const FOLLOW = [17, 15], DIFFER = 6;
/** How the wave of a cell goes: so long its cars brake, go on slowly, and get faster again, s; what that makes at one m/s; how often it comes; how much speed goes. */
const BRAKES = 1.6, SLOW = 1, PICKS_UP = 5.5, WAVE = BRAKES + SLOW + PICKS_UP, LOST = BRAKES / 2 + SLOW + PICKS_UP / 2, EVERY = [26, 14], SLOWER = [1, 1];
/** The wave reaches the next car behind after this long, s. */
const REACTS = 0.9;

/** Share of the groups in the slower lanes that queue behind a slow one, and of the lonely cars in the fast lane that are in a hurry. */
const QUEUES = 0.45, HURRIES = 0.35;
/** Bumper to bumper in the queue, m; seconds between the first one that overtakes and the next. */
const QUEUE = [17, 4], ONE_BY_ONE = 4;
/** Somebody in a hurry is so much faster, m/s; so long it takes to get there and back to the speed of the lane, s. */
const HURRY = 9, GO_RAMP = 2.6;
/** It happens when a player who has driven at 36 to 50 m/s from the start comes near. */
const PLAYER = [36, 14];

/** Seconds a car takes from lane to lane, and how long its indicator blinks before that. */
const MOVE_SECONDS = 3, BLINK_SECONDS = 2;
/** Bumper to bumper to the cars before and behind in the lane it visits, m; and from the middle of the visitor to the last bumper in all, with what both may sway. */
const VISIT_GAP = 6.5, VISIT_ROOM = VISIT_GAP + 2.5 + 2 * SWAY;
/** Lane changes begin so long after the last car that is kept from the start would have come by, s. */
const VISITS_AFTER = 4;

const MOST = THREADED, KEPT = 32, FAR = 2 * lanesPerSide, CELLS = 2 * FAR * KEPT, CARS = CELLS * MOST;
// One entry for each car of a remembered cell: its spot (its place at run time 0; NaN: nobody), how late the wave gets to it, its own
// swaying, when it goes to overtake and how far that takes it, whether it goes over to the next lane (and to which), where it likes to visit.
const at = new Float64Array(CARS), lag = new Float64Array(CARS), period = new Float64Array(CARS), phase = new Float64Array(CARS), goFrom = new Float64Array(CARS), goFar = new Float64Array(CARS), goSpeed = new Float64Array(CARS), creepEvery = new Float64Array(CARS), creepPhase = new Float64Array(CARS);
const over = new Int8Array(CARS), turns = new Int8Array(CARS), modelOf = new Uint8Array(CARS), colorOf = new Uint8Array(CARS);
// And for each cell: which one it is, its first and last bumper (whatever its cars do, only SWAY is not in it), its wave, and the hash of the hole behind its last one.
const cellAt = new Float64Array(CELLS).fill(Number.NaN), cellSeed = new Float64Array(CELLS), cellEpoch = new Int32Array(CELLS), first = new Float64Array(CELLS), last = new Float64Array(CELLS);
const waveEvery = new Float64Array(CELLS), waveSize = new Float64Array(CELLS), wavePhase = new Float64Array(CELLS), holes = new Uint32Array(CELLS);

/**
 * The entry of cell g of a lane, worked out if it is not remembered. It stays what it is while cells next to it are asked for. `far` (FAR):
 * for `queue`, which looks far along the road; those have entries of their own, or they would take the place of one that is being read.
 */
function cell(seed: number, li: number, g: number, far = 0): number {
  const c = (far + li) * KEPT + (g & (KEPT - 1));
  if (cellAt[c] === g && cellSeed[c] === seed && cellEpoch[c] === epoch) return c;
  cellAt[c] = g; cellSeed[c] = seed; cellEpoch[c] = epoch;
  const lane = LANES[li], from = c * MOST;
  at.fill(Number.NaN, from, from + MOST);
  waveEvery[c] = 0;
  holes[c] = hash4(seed, 9030, li, g);
  if (threaded(lane)) thread(seed, li, g, c); else platoon(seed, li, g, c);
  // Whoever would pass the start in the first seconds is not there. (Its cell goes on as if it were.)
  if (lane.side === -1) for (let i = from; i < from + MOST; i++) if (at[i] < START_CLEAR_Z + START_CLEAR_RADIUS && at[i] > START_CLEAR_Z - START_CLEAR_RADIUS - lane.velocity * START_CLEAR_SECONDS) at[i] = Number.NaN;
  return c;
}

/** Stand slot j of a lane at `z`. */
function put(seed: number, li: number, i: number, j: number, model: number, z: number): void {
  const h = hashInts(seed, 9003, li, j), lane = LANES[li].lane;
  at[i] = z; modelOf[i] = model; lag[i] = creepEvery[i] = 0;
  period[i] = 6 + (h % 7); phase[i] = (h >>> 8) / 16777216;
  goFrom[i] = Number.POSITIVE_INFINITY; over[i] = 0;
  turns[i] = lane === 0 ? 1 : lane === lanesPerSide - 1 ? -1 : hashInts(seed, 9007, li, j) & 1 ? 1 : -1;
  colorOf[i] = hashInts(seed, 9004, li, j) % 10;
}

/** The wave of a cell, for all its cars alike. */
function wave(c: number, h: number): void {
  waveEvery[c] = between(EVERY, (h & 255) / 256); waveSize[c] = between(SLOWER, ((h >>> 8) & 255) / 256); wavePhase[c] = (h >>> 16) / 65536;
}

const order = new Int8Array(CELL), models = new Int8Array(CELL);

/** A cell of a lane by itself: whoever is there drives in a group, with room before and behind it. */
function platoon(seed: number, li: number, g: number, c: number): void {
  const lane = LANES[li], from = c * MOST, start = g * CELL * lane.spacing, length = CELL * lane.spacing, h = hashInts(seed, 9010, li, g), ours = lane.side === -1;
  let n = 0;
  for (let k = 0; k < CELL; k++) if (unit(hashInts(seed, 9001, li, g * CELL + k)) >= skipProbability(li, g * CELL + k)) { order[n] = k; models[n++] = pickModel(seed, li, g * CELL + k); }
  if (n === 0) { first[c] = last[c] = start + length / 2; return; }
  // (Only where a player comes by: ahead of the start.)
  if (ours && ramp !== Number.POSITIVE_INFINITY && start > START_CLEAR_Z + START_CLEAR_RADIUS) {
    if (lane.lane < lanesPerSide - 1 ? n >= 2 && (h & 255) < 256 * QUEUES && queue(seed, li, g, c, h) : n === 1 && (h & 255) < 256 * HURRIES) {
      if (lane.lane < lanesPerSide - 1) return;
      const half = MODELS[models[0]].length / 2, i = from + order[0], z = start + BORDER + half;
      put(seed, li, i, g * CELL + order[0], models[0], z);
      first[c] = z - half; last[c] = start + length - BORDER;
      goFar[i] = (last[c] - half - z) * (0.7 + 0.3 * unit(h)); goSpeed[i] = HURRY;
      goFrom[i] = Math.max(START_CLEAR_SECONDS + VISITS_AFTER, z / (between(PLAYER, ((h >>> 8) & 255) / 256) + 4 - lane.velocity) - 12);
      return;
    }
  }
  // A lorry has the others behind it.
  const front = ours ? n - 1 : 0;
  for (let k = 0; k < n; k++) if (HEAVY.has(models[k])) { const m = models[k], o = order[k]; models[k] = models[front]; order[k] = order[front]; models[front] = m; order[front] = o; break; }
  const near = between(FOLLOW, ((h >>> 8) & 255) / 256);
  let bodies = 0, room = 0;
  for (let k = 0; k < n; k++) { bodies += MODELS[models[k]].length; if (k > 0) room += near + DIFFER * unit(hashInts(seed, 9011, li, g * CELL + order[k])); }
  const free = length - 2 * BORDER - bodies, less = Math.min(1, free / Math.max(1, room));
  let z = start + BORDER + (free - room * less) * ((h >>> 16) / 65536);
  first[c] = z;
  for (let k = 0; k < n; k++) {
    if (k > 0) z += less * (near + DIFFER * unit(hashInts(seed, 9011, li, g * CELL + order[k])));
    const half = MODELS[models[k]].length / 2, i = from + order[k];
    put(seed, li, i, g * CELL + order[k], models[k], z + half);
    lag[i] = Math.abs(front - k) * REACTS;
    z += 2 * half;
  }
  last[c] = z;
  const w = hashInts(seed, 9012, li, g);
  if (w % 5 < 3) wave(c, w >>> 3);
}

/**
 * Two cars behind a slow one, which overtake it one after the other in a hole of the faster lane: there they go as fast as that lane, so the
 * hole stays round them. When the hole they take comes by, they pull out; past the slow one they come back. The cell keeps the room
 * for them before it, and the hole is theirs alone (OVERTAKERS). False: no room for that here.
 */
function queue(seed: number, li: number, g: number, c: number, h: number): boolean {
  const lane = LANES[li], from = c * MOST, start = g * CELL * lane.spacing, length = CELL * lane.spacing, to = li + 1, faster = LANES[to].velocity - lane.velocity;
  const slow = lane.lane === 0 ? (h & 0x300 ? 4 : 5) : h & 0x100 ? 3 : 4, a = models[0] < 4 ? models[0] : 1, b = models[1] < 4 ? models[1] : 0;
  const A = MODELS[a].length, B = MODELS[b].length, S = MODELS[slow].length, gap = between(QUEUE, ((h >>> 10) & 63) / 64), behind = gap + (A + S) / 2, apart = gap + (A + B) / 2;
  const whole = 2 * (behind + apart) + B / 2 + A / 2, free = length - 2 * BORDER - whole;
  if (free < 0 || faster < 1) return false;
  const z = start + BORDER + free * ((h >>> 16) / 65536) + B / 2 + apart + behind, i = from + 1;
  first[c] = z - behind - apart - B / 2; last[c] = z + behind + apart + A / 2;
  put(seed, li, from, g * CELL, slow, z); put(seed, li, i, g * CELL + 1, a, z - behind); put(seed, li, i + 1, g * CELL + 2, b, z - behind - apart);
  const far = 2 * behind + apart, runs = faster * (GO_RAMP / 2), pair = QUEUE[0] + QUEUE[1] + 5 + faster * ONE_BY_ONE, stride = CELL * LANES[to].spacing;
  // The hole that comes by when a player does, or one near it.
  const middle = Math.floor((at[i] - faster * Math.max(START_CLEAR_SECONDS + 6, z / (between(PLAYER, ((h >>> 16) & 255) / 256) - lane.velocity) - 14)) / stride);
  for (let k = 0; k < 8; k++) {
    const hole = middle + (k & 1 ? -(k + 1) / 2 : k / 2), kind = holes[cell(seed, to, hole, FAR)], back = last[cell(seed, to, hole, FAR)] + VISIT_ROOM + runs, spare = first[cell(seed, to, hole + 1, FAR)] - VISIT_ROOM - runs - back;
    if ((kind & 7) >= OVERTAKERS || spare < 0) continue;
    const both = spare >= pair, when = (at[i] - (back + (both ? pair : 0) + (spare - (both ? pair : 0)) * ((kind >>> 8) & 255) / 256)) / faster - GO_RAMP / 2;
    if (when < START_CLEAR_SECONDS + VISITS_AFTER) continue;
    goFrom[i] = when; goFar[i] = goFar[i + 1] = far; goSpeed[i] = goSpeed[i + 1] = faster; over[i] = 1;
    if (both) { goFrom[i + 1] = when + ONE_BY_ONE; over[i + 1] = 1; }
    break;
  }
  return true;
}

/** Which lane the way through a full road is in at the border before cell g: the middle one, and at every other border one at the side. */
const wayAt = (seed: number, g: number): number => (g & 1 ? (hashInts(seed, 9023, g) & 1 ? 0 : 2) : 1);
const way = [0, 0, 0, 0], turn = [0, 0, 0, 0];
let filled = 0;

/** The numbers of the cell `thread` works on: those of the level; in a run that gets fuller on its way (`rising`) more and more those of a packed road. */
let laid: Thread = FLOWS.packed.thread!, fuller = 0;
const pick = (what: 'rest' | 'lead' | 'over' | 'room', u: number): number => between(laid[what], u) * (1 - fuller) + between(FLOWS.packed.thread![what], u) * fuller;

/** A cell of a full road (Thread), as far as it is in this lane. */
function thread(seed: number, li: number, g: number, c: number): void {
  const x = LANES[li].lane, start = g * FULL.cell, h = hashInts(seed, 9020, g), u = (k: number): number => unit(hashInts(seed, 9021, g, k));
  laid = flow.thread!; fuller = ramp < RAMPS.normal ? smoothstep(Math.abs(start) / ramp) : 0;
  const side = h & 1 ? 0 : 2, odd = g & 1, rest = pick('rest', u(0));
  way[0] = wayAt(seed, g); way[1] = odd ? 1 : side; way[2] = odd ? side : 1; way[3] = wayAt(seed, g + 1);
  turn[1] = start + rest + pick('lead', u(1)); turn[3] = start + FULL.cell - pick('lead', u(2)); turn[2] = (turn[1] + turn[3]) / 2 + 10 * (u(3) - 0.5);
  const half = pick('over', u(4)) / 2;
  // While the way is at the side, somebody stands in the middle lane beside it. They may move over, away from the way: there the lane has
  // room for them. (Never the other way round: whoever goes where they were would have them in their side.)
  const from = turn[1] + half, till = turn[2] - half, moves = !odd && ((h >>> 1) & 255) < 256 * laid.movers, away = 2 - side, keep = pick('room', 0) + 1 + 2 * COLUMN;
  filled = 0;
  let open = way[0] === x ? Number.NaN : start + rest + 9 * u(8 + x);
  for (let k = 1; k <= 4; k++) {
    const end = k === 4 ? start + FULL.cell : way[k] === x ? turn[k] - half : Number.NaN;
    if (open === open && end === end) {
      if (moves && x === away) { row(seed, li, g, c, open, Math.min(end, from - keep), 0); row(seed, li, g, c, Math.max(open, till + keep), end, 0); }
      else row(seed, li, g, c, open, end, moves && x === 1 && open === from ? away - 1 : 0, Math.max(START_CLEAR_SECONDS + VISITS_AFTER, open / (between(PLAYER, u(5)) - FULL.speed) - 3 - 6 * u(6)));
      open = Number.NaN;
    }
    if (k < 4 && way[k - 1] === x && way[k] !== x) open = turn[k] + half;
  }
  first[c] = start; last[c] = start + FULL.cell; // (nobody visits)
  wave(c, hashInts(seed, 9022, g)); // one for all three lanes
}

/** Cars one behind the other from `a` to `b`, as many as fit. `moves`: they go over to the lane beside them, at run time `when`. */
function row(seed: number, li: number, g: number, c: number, a: number, b: number, moves: number, when = 0): void {
  const from = c * MOST + filled, w = hashInts(seed, 9026, li, g * THREADED + filled);
  let z = a, n = 0, end = a;
  for (; filled < MOST; filled++, n++) {
    const j = g * THREADED + filled;
    let m = pickModel(seed, li, j);
    if (z + MODELS[m].length > b) m = 0;
    const long = MODELS[m].length;
    if (z + long > b) break;
    put(seed, li, from + n, j, m, z + long / 2);
    if (moves !== 0 && !HEAVY.has(m)) { over[from + n] = moves; goFrom[from + n] = when; goFar[from + n] = 0; }
    lag[from + n] = ((g + 1) * FULL.cell - z) * (REACTS / 25);
    creepEvery[from + n] = between(CREEPS, (w & 255) / 256); creepPhase[from + n] = (w >>> 8) / 16777216;
    end = z + long;
    z = end + pick('room', unit(hashInts(seed, 9024, li, j)));
  }
  // What is left goes between them; one by itself stands anywhere.
  for (let k = 0; k < n; k++) at[from + k] += (b - end) * (n === 1 ? unit(hashInts(seed, 9025, li, g * THREADED + filled)) : k / (n - 1));
}

// ---- At a time ---------------------------------------------------------------------------------------------------------------------

/** Smooth periodic drift in [-1, 1] built from smoothstep of a triangle wave (no trig). */
function drift(phase: number): number {
  const f = phase - Math.floor(phase);
  const tri = 1 - Math.abs(2 * f - 1);
  return 2 * smoothstep(tri) - 1;
}

/** Slope of drift() over the phase. */
function driftSlope(phase: number): number {
  const f = phase - Math.floor(phase), tri = 1 - Math.abs(2 * f - 1);
  return 24 * tri * (1 - tri) * (f < 0.5 ? 1 : -1);
}

const DRIFT_AMPLITUDE = 0.22;

/** Move `car` (entry i of cell c, in its lane at its spot) along its lane as far as it is from there at time t. */
function motion(i: number, c: number, t: number, car: TrafficCar): void {
  const slow = 3 * period[i], own = t / slow + phase[i] + 0.37;
  const sway = creepEvery[i] > 0 ? SWAY_FULL : SWAY_OWN;
  let far = sway * drift(own), speed = (sway / slow) * driftSlope(own);
  if (creepEvery[i] > 0) { const q = t / creepEvery[i] + creepPhase[i]; far += COLUMN * drift(q); speed += (COLUMN / creepEvery[i]) * driftSlope(q); }
  car.brake = 0;
  if (waveEvery[c] > 0) {
    const T = waveEvery[c], D = waveSize[c], f = (t - lag[i]) / T + wavePhase[c], x = (f - Math.floor(f)) * T, gain = (D * LOST) / T;
    far += gain * x + (D * LOST * (1 - WAVE / T)) / 2;
    speed += gain;
    if (x < BRAKES) { far -= (D * x * x) / (2 * BRAKES); speed -= (D * x) / BRAKES; }
    else if (x < BRAKES + SLOW) { far -= D * (x - BRAKES / 2); speed -= D; }
    else if (x < WAVE) { const r = WAVE - x; far -= D * (LOST - (r * r) / (2 * PICKS_UP)); speed -= (D * r) / PICKS_UP; }
    else far -= D * LOST;
    if (x > 0.15 && x < BRAKES + 0.4) car.brake = 1;
  }
  const x = t - goFrom[i];
  if (x > 0 && goFar[i] > 0) {
    const V = goSpeed[i], whole = goFar[i] / V + GO_RAMP, r = whole - x;
    if (x < GO_RAMP) { far += (V * x * x) / (2 * GO_RAMP); speed += (V * x) / GO_RAMP; }
    else if (r > GO_RAMP) { far += V * (x - GO_RAMP / 2); speed += V; }
    else if (r > 0) { far += goFar[i] - (V * r * r) / (2 * GO_RAMP); speed += (V * r) / GO_RAMP; if (V >= HURRY) car.brake = 1; }
    else far += goFar[i];
  }
  const ahead = car.velocity < 0 ? -1 : 1;
  car.z += ahead * far;
  car.velocity += ahead * speed;
}

/** Take the car over to the lane `step` m beside its own: x of the way (0 to 1), on the way there (rate 1), back (-1) or neither. */
function aside(car: TrafficCar, step: number, x: number, rate: number): void {
  car.offset += smoothstep(x) * step;
  if (x > 0 && x < 1) car.offsetSpeed += (rate * step * 6 * x * (1 - x)) / MOVE_SECONDS;
}

/** A lane change that comes from its cell: past the slow one before it and back, or (it goes no further than it is) for good. */
function goOver(li: number, i: number, t: number, car: TrafficCar): void {
  // x: since it set out; out: when it sets out for its own lane again.
  const dir = over[i] as -1 | 1, step = LANES[li + dir].offset - LANES[li].offset, x = t - goFrom[i], out = goFar[i] > 0 ? goFar[i] / goSpeed[i] + GO_RAMP - MOVE_SECONDS : Number.POSITIVE_INFINITY;
  if (x < -BLINK_SECONDS || x > out + MOVE_SECONDS) return;
  if (x < MOVE_SECONDS) car.blink = dir; else if (x > out - BLINK_SECONDS) car.blink = -dir as -1 | 1;
  if (x > 0) aside(car, step, x < out ? x / MOVE_SECONDS : 1 - (x - out) / MOVE_SECONDS, x < out ? 1 : -1);
}

/** Holes of our faster lanes are for those who overtake a queue's slow one, this many of eight; the others are for visitors. */
const OVERTAKERS = 2;

/** Work out the visit of car i (slot j of lane li) to the lane beside it at time t: offset, offsetSpeed and blink of `car`. */
function visit(seed: number, li: number, i: number, j: number, t: number, car: TrafficCar): void {
  const lane = LANES[li], dir = turns[i] as -1 | 1, to = li + dir, other = LANES[to], closing = lane.velocity - other.velocity, pace = Math.abs(closing);
  if (pace < 1) return;
  // Where the car is among those of the other lane, and the hole it is beside. All from its spot, never from where it has swayed to: when
  // a visit begins follows from fixed numbers, or it would come and go with the rounding of every frame.
  const u = at[i] + closing * t, k = Math.floor(u / (CELL * other.spacing)), c = cell(seed, to, k);
  let hole = c, from = last[c], till = 0;
  if (u < first[c]) { hole = cell(seed, to, k - 1); from = last[hole]; till = first[c]; }
  else if (u > from) till = first[cell(seed, to, k + 1)];
  else return;
  const kind = holes[hole];
  if (lane.side === -1 && other.lane > 0 && (kind & 7) < OVERTAKERS) return;
  if (other.lane > 0 && other.lane < lanesPerSide - 1 && ((kind >>> 3) & 1) !== (dir > 0 ? 0 : 1)) return;
  from += VISIT_ROOM; till -= VISIT_ROOM;
  const ramp = pace * MOVE_SECONDS, lead = pace * BLINK_SECONDS, spare = till - from - 2 * ramp - pace;
  if (spare < 0) return;
  const h = hash4(seed, 9006 + li, j, cellAt[hole]);
  if ((h & 255) >= 256 * flow.visits) return;
  // It stays up to twenty seconds, somewhere in the hole.
  const stays = 2 * ramp + pace + Math.min(spare, 13 * pace) * (((h >>> 8) & 255) / 256);
  from += (till - from - stays) * ((h >>> 16) / 65536);
  if (((closing > 0 ? from : from + stays) - at[i]) / closing < START_CLEAR_SECONDS + VISITS_AFTER) return;
  const since = closing > 0 ? u - from : from + stays - u, rest = stays - since;
  if (since < -lead || rest < 0) return;
  if (since < ramp) car.blink = dir; else if (rest < ramp + lead) car.blink = -dir as -1 | 1;
  if (since > 0) aside(car, other.offset - lane.offset, Math.min(since, rest) / ramp, since < rest ? 1 : -1);
}

/** Whether slot j of a lane holds a car. Fixed for the slot's whole life, so cars never pop in or out. */
export function presence(seed: number, laneIndex: number, slot: number): boolean {
  const places = placesOf(LANES[laneIndex]), g = Math.floor(slot / places), z = at[cell(seed, laneIndex, g) * MOST + slot - g * places];
  return z === z;
}

/** Slots of one lane in the ids of its cars: lane index * 2^24 + (slot & 0xffffff). */
const LANE_IDS = 16777216;

const newCar = (): TrafficCar => ({ id: 0, laneIndex: 0, slot: 0, z: 0, offset: 0, velocity: 0, offsetSpeed: 0, blink: 0, brake: 0, model: 0, colorIndex: 0 });

/** The next car `carsInRange` adds to a list that is too short. */
let spare = newCar();

/** Write the car of slot j of a lane (entry i of cell c) at time t into `car`. False: nobody is there, or not between zMin and zMax. */
function write(seed: number, li: number, c: number, i: number, j: number, t: number, zMin: number, zMax: number, car: TrafficCar): boolean {
  const spot = at[i], lane = LANES[li];
  if (spot !== spot) return false;
  car.laneIndex = li;
  car.z = spot + lane.velocity * t;
  car.velocity = lane.velocity;
  motion(i, c, t, car);
  if (car.z < zMin || car.z > zMax) return false;
  const sway = t / period[i] + phase[i];
  car.id = li * LANE_IDS + (j & 0xffffff);
  car.slot = j;
  car.offset = lane.offset + DRIFT_AMPLITUDE * drift(sway);
  car.offsetSpeed = (DRIFT_AMPLITUDE / period[i]) * driftSlope(sway);
  car.blink = 0;
  car.model = modelOf[i];
  car.colorIndex = colorOf[i];
  if (over[i] !== 0) goOver(li, i, t, car);
  else if (!HEAVY.has(car.model) && !(goFrom[i] < Number.POSITIVE_INFINITY)) visit(seed, li, i, j, t, car);
  return true;
}

/**
 * The scheduled car with this id at time t, wherever it is (its model and colour are the same all the time). null: there is no such car.
 * Nobody else works out where a car is: not from its slot, its lane's spacing and speed.
 */
export function scheduledCar(seed: number, id: number, t: number, out: TrafficCar = newCar()): TrafficCar | null {
  const li = Math.floor(id / LANE_IDS), lane = LANES[li];
  if (!lane || !Number.isFinite(t)) return null;
  const low = id - li * LANE_IDS, slot = low >= LANE_IDS / 2 ? low - LANE_IDS : low, places = placesOf(lane), g = Math.floor(slot / places), c = cell(seed, li, g);
  return write(seed, li, c, c * MOST + slot - g * places, slot, t, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, out) ? out : null;
}

/** The fastest a car of our side can be, m/s. */
export const fastest = (): number => LANES.reduce((v, l) => (l.side === -1 ? Math.max(v, l.velocity) : v), 0) + HURRY + 1;

/**
 * Write every car whose z lies in [zMin, zMax] at time t into `out` (reusing its objects) and
 * return the count. `out` grows as needed; entries past the count are stale.
 */
export function carsInRange(seed: number, t: number, zMin: number, zMax: number, out: TrafficCar[], lanes?: readonly number[]): number {
  let n = 0;
  const laneList = lanes ?? LANE_INDEXES;
  for (const li of laneList) {
    const lane = LANES[li], shift = lane.velocity * t, places = placesOf(lane), length = places * lane.spacing;
    for (let g = Math.floor((zMin - PAD - shift) / length), end = Math.floor((zMax + PAD - shift) / length); g <= end; g++) {
      const c = cell(seed, li, g);
      for (let k = 0; k < places; k++) {
        const car = out[n] ?? spare;
        if (!write(seed, li, c, c * MOST + k, g * places + k, t, zMin, zMax, car)) continue;
        if (car === spare) { out[n] = car; spare = newCar(); }
        n++;
      }
    }
  }
  return n;
}

const LANE_INDEXES = LANES.map((_, i) => i);
/** Lanes on our carriageway (the only ones with physics). */
export const OUR_LANE_INDEXES = LANES.map((l, i) => (l.side === -1 ? i : -1)).filter((i) => i >= 0);
