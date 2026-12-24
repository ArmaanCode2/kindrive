// AI traffic as "conveyor lanes": a pure function of (seed, time).
//
// Each lane moves at a fixed speed and is an endless conveyor of slots `spacing` metres apart.
// Slot j holds a car unless a seeded hash skips it; its position is z = j * spacing + velocity * t.
// Every client computes the same traffic with no network traffic, and a late joiner or a passenger
// on a delayed timeline just evaluates a different t. Cars in one lane never overtake each other.
//
// Lane changes: a car visits the lane beside it while it passes one of its empty slots there, and comes back before the
// next car. Its place along the road stays what it was, so nothing about the schedule changes and nobody can meet: a
// visitor keeps VISIT_GAP to the cars whose slots lie on either side, whether those are in their lane or visiting
// themselves, and an empty slot of the middle lane belongs to one of its two neighbours only (see `free`).
//
// Discrete decisions (presence, model, colour) use only integer hashing; positions use + - * /.
import { hashInts, unit } from '../core/prng';
import { ROAD } from '../world/road';

export interface LaneSpec {
  /** -1 = our carriageway (toward +Z), +1 = oncoming carriageway (toward -Z, render only). */
  side: -1 | 1;
  /** 0 = slow outside lane .. 2 = fast lane next to the median. */
  lane: number;
  /** Signed speed along +Z in m/s. */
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
const OUR_LANES: { lane: number; speed: number; spacing: number }[] = [
  { lane: 0, speed: kmh(82), spacing: 40 },
  { lane: 1, speed: kmh(100), spacing: 46 },
  { lane: 2, speed: kmh(120), spacing: 54 },
];

export const LANES: LaneSpec[] = [
  ...OUR_LANES.map((l) => ({ side: -1 as const, lane: l.lane, velocity: l.speed, spacing: l.spacing, offset: ROAD.laneOffset(l.lane, -1) })),
  ...OUR_LANES.map((l) => ({ side: 1 as const, lane: l.lane, velocity: -l.speed, spacing: l.spacing + 6, offset: ROAD.laneOffset(l.lane, 1) })),
];

/** World z where the run starts. */
export const START_CLEAR_Z = 20;
const START_CLEAR_RADIUS = 40;
/**
 * Our carriageway is kept clear of every slot that would pass the start during the first seconds of a
 * run, so a car parked at the start (the start-up benchmark, or a slow start) is not rear-ended.
 */
export const START_CLEAR_SECONDS = 10;

const DRIFT_AMPLITUDE = 0.22;
const RAMP_DISTANCE = 15000;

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
  model: number;
  colorIndex: number;
}

const smoothstep = (x: number) => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
};

let densityOverride: number | null = null;

/**
 * Debug and benchmark only (never in multiplayer, where every client must agree): force one skip
 * probability on our carriageway, e.g. 0.28 for the densest traffic. null restores the normal ramp.
 */
export function setTrafficDensityOverride(skip: number | null): void {
  densityOverride = skip;
}

/** Skip probability at the far end of the density ramp (the densest normal traffic). */
export const DENSEST_SKIP = 0.28;

/**
 * How much traffic a run has. It hangs on the run's mode alone, for the whole run: with anything that changes on the way cars
 * would come and go in sight. `rising` (Last one out) is at its densest after 5 km, not 15. `light`
 * (Co-pilot) has the same few cars all the way: tools/copilottrial.ts found out how few.
 */
export type TrafficAmount = 'normal' | 'rising' | 'light';
const RAMPS: Record<TrafficAmount, number> = { normal: RAMP_DISTANCE, rising: 5000, light: Number.POSITIVE_INFINITY };
/** Skip probability with light traffic. */
export const LIGHT_SKIP = 0.78;
let ramp = RAMPS.normal;
/**
 * How full the road is, picked by the player (solo) or the room's leader, on top of what the mode asks for. Everybody in a run has the
 * same: the traffic is worked out from it.
 */
export const TRAFFIC_LEVELS = ['calm', 'light', 'normal', 'busy', 'packed'] as const;
export type TrafficLevel = (typeof TRAFFIC_LEVELS)[number];
export const DEFAULT_TRAFFIC: TrafficLevel = 'normal';
export const isTrafficLevel = (v: unknown): v is TrafficLevel => TRAFFIC_LEVELS.includes(v as TrafficLevel);
let level: TrafficLevel = DEFAULT_TRAFFIC;
/** Before a run (Simulation.restartRun). All players' cars of one page drive in the same run, so there is one for the module. */
export function setTrafficAmount(amount: TrafficAmount, full: TrafficLevel = DEFAULT_TRAFFIC): void {
  ramp = RAMPS[amount];
  level = full;
}
export const trafficLevel = (): TrafficLevel => level;

/** Probability that a slot is empty: thins out with distance along the conveyor so runs get harder. */
function skipProbability(laneIndex: number, slot: number): number {
  const lane = LANES[laneIndex];
  if (lane.side === 1) return 0.55;
  if (densityOverride !== null) return densityOverride;
  if (ramp === Number.POSITIVE_INFINITY) return LIGHT_SKIP;
  const conveyorDistance = Math.abs(slot * lane.spacing);
  return 0.7 - (0.7 - DENSEST_SKIP) * smoothstep(conveyorDistance / ramp);
}

/** Whether slot j is one of those kept empty for the start of the run. */
function keptClear(lane: LaneSpec, slot: number): boolean {
  if (lane.side === 1) return false;
  // Position at t = 0 is slot * spacing; it reaches the start after (START - x0) / velocity seconds.
  const x0 = slot * lane.spacing;
  return x0 < START_CLEAR_Z + START_CLEAR_RADIUS && x0 > START_CLEAR_Z - START_CLEAR_RADIUS - lane.velocity * START_CLEAR_SECONDS;
}

/** Whether slot j of a lane holds a car. Fixed for the slot's whole life, so cars never pop in or out. */
export function presence(seed: number, laneIndex: number, slot: number): boolean {
  if (keptClear(LANES[laneIndex], slot)) return false;
  return unit(hashInts(seed, 9001, laneIndex, slot)) >= skipProbability(laneIndex, slot);
}

function pickModel(seed: number, laneIndex: number, slot: number): number {
  const u = unit(hashInts(seed, 9002, laneIndex, slot));
  let acc = 0;
  let m = 0;
  for (let i = 0; i < MODELS.length; i++) {
    acc += MODELS[i].weight;
    if (u < acc) {
      m = i;
      break;
    }
    m = i;
  }
  if (HEAVY.has(m) && LANES[laneIndex].lane >= 2) m = u < 0.5 ? 1 : 2;
  return m;
}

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

/** Seconds a car takes from lane to lane, and how long its indicator blinks before that. */
const MOVE_SECONDS = 3, BLINK_SECONDS = 2;
/** Bumper to bumper to the cars before and behind in the lane it visits, m; half the longest car that visits, half the longest it meets. */
const VISIT_GAP = 7, VISITOR_HALF = 2.5, HEAVY_HALF = 5.75;
/** How many of the free slots a car really uses. */
const VISIT_SHARE = 0.9;
/** No visit reaches back to before this many seconds into the run (it lasts at most ten to either side of its middle). */
const VISITS_FROM = 22;
/** An empty slot of the middle lane is free for the lane on one side only: this many slots in a row for the same one. */
const OWNER_RUN = 7;

const lanesPerSide = OUR_LANES.length;
const ownerOf = (seed: number, li: number, slot: number): number => hashInts(seed, 9005, li, Math.floor(slot / OWNER_RUN)) & 1;

/** Whether slot k of lane `to` is empty and may be used from the lane `dir` came from (1: from the slower side). */
function free(seed: number, to: number, k: number, dir: number): boolean {
  if (presence(seed, to, k) || keptClear(LANES[to], k)) return false;
  if (LANES[to].lane === 0 || LANES[to].lane === lanesPerSide - 1) return true;
  const mine = dir > 0 ? 0 : 1;
  // Its neighbours must not be free for the other side: two visitors could meet between them.
  return ownerOf(seed, to, k) === mine && (ownerOf(seed, to, k - 1) === mine || presence(seed, to, k - 1)) && (ownerOf(seed, to, k + 1) === mine || presence(seed, to, k + 1));
}

/** Whether car j of lane li moves over into slot k of lane `to` when it passes there. */
function visits(seed: number, li: number, j: number, to: number, k: number, dir: number, middle: number): boolean {
  return middle >= VISITS_FROM && unit(hashInts(seed, 9006, li, j, k)) < VISIT_SHARE && free(seed, to, k, dir);
}

/** Work out the lane change of car j of lane li at time t: offset, offsetSpeed and blink of `car`. */
function changeLane(seed: number, li: number, j: number, t: number, car: TrafficCar): void {
  const lane = LANES[li];
  const dir = lane.lane === 0 ? 1 : lane.lane === lanesPerSide - 1 ? -1 : hashInts(seed, 9007, li, j) & 1 ? 1 : -1;
  const to = li + dir, other = LANES[to], closing = lane.velocity - other.velocity, pace = Math.abs(closing);
  const ramp = pace * MOVE_SECONDS, lead = pace * BLINK_SECONDS;
  const half = other.spacing - VISIT_GAP - VISITOR_HALF - (other.lane <= 1 ? HEAVY_HALF : VISITOR_HALF);
  // Where the car is among the other lane's slots, and the two it is between.
  const u = j * lane.spacing + closing * t, k = Math.floor(u / other.spacing);
  const next = closing > 0 ? k + 1 : k, last = closing > 0 ? k : k + 1;
  const toNext = Math.abs(next * other.spacing - u), sinceLast = Math.abs(u - last * other.spacing);
  // The indicator of the next visit comes first of all: nothing to do before that.
  const nextNear = toNext < half + lead, lastNear = sinceLast < half;
  if (!nextNear && !lastNear) return;
  // When it is level with a slot follows from the two numbers alone, never from the time now: worked out from that, a visit on
  // the very first moment allowed (VISITS_FROM) came and went with the rounding of every frame.
  const goes = visits(seed, li, j, to, next, dir, (next * other.spacing - j * lane.spacing) / closing), went = visits(seed, li, j, to, last, dir, (last * other.spacing - j * lane.spacing) / closing);
  let share = 0, rate = 0, blink = 0;
  if (goes && went) share = 1;
  else if (goes && nextNear) {
    const x = (half - toNext) / ramp;
    share = smoothstep(x); rate = 1;
    if (x < 1) blink = dir;
  } else if (went && lastNear) {
    const x = (half - sinceLast) / ramp;
    share = smoothstep(x); rate = -1;
    if (sinceLast > half - ramp - lead) blink = -dir;
  }
  const step = other.offset - lane.offset;
  car.offset += share * step;
  if (rate !== 0) {
    const x = Math.min(1, Math.max(0, (half - (rate > 0 ? toNext : sinceLast)) / ramp));
    car.offsetSpeed += (rate * step * 6 * x * (1 - x)) / MOVE_SECONDS;
  }
  car.blink = blink as -1 | 0 | 1;
}

/**
 * Write every car whose z lies in [zMin, zMax] at time t into `out` (reusing its objects) and
 * return the count. `out` grows as needed; entries past the count are stale.
 */
export function carsInRange(seed: number, t: number, zMin: number, zMax: number, out: TrafficCar[], lanes?: readonly number[]): number {
  let n = 0;
  const laneList = lanes ?? LANE_INDEXES;
  for (const li of laneList) {
    const lane = LANES[li];
    const shift = lane.velocity * t;
    const jMin = Math.ceil((zMin - shift) / lane.spacing);
    const jMax = Math.floor((zMax - shift) / lane.spacing);
    for (let j = jMin; j <= jMax; j++) {
      if (!presence(seed, li, j)) continue;
      const h = hashInts(seed, 9003, li, j);
      const period = 6 + (h % 7);
      const phase = (h >>> 8) / 16777216;
      const car = out[n] ?? (out[n] = { id: 0, laneIndex: 0, slot: 0, z: 0, offset: 0, velocity: 0, offsetSpeed: 0, blink: 0, model: 0, colorIndex: 0 });
      car.id = li * 16777216 + (j & 0xffffff);
      car.laneIndex = li;
      car.slot = j;
      car.z = j * lane.spacing + shift;
      car.offset = lane.offset + DRIFT_AMPLITUDE * drift(t / period + phase);
      car.offsetSpeed = (DRIFT_AMPLITUDE / period) * driftSlope(t / period + phase);
      car.blink = 0;
      car.velocity = lane.velocity;
      car.model = pickModel(seed, li, j);
      if (!HEAVY.has(car.model)) changeLane(seed, li, j, t, car);
      car.colorIndex = hashInts(seed, 9004, li, j) % 10;
      n++;
    }
  }
  return n;
}

const LANE_INDEXES = LANES.map((_, i) => i);
/** Lanes on our carriageway (the only ones with physics). */
export const OUR_LANE_INDEXES = LANES.map((l, i) => (l.side === -1 ? i : -1)).filter((i) => i >= 0);
