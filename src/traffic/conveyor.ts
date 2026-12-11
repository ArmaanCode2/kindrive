// AI traffic as "conveyor lanes": a pure function of (seed, time).
//
// Each lane moves at a fixed speed and is an endless conveyor of slots `spacing` metres apart.
// Slot j holds a car unless a seeded hash skips it; its position is z = j * spacing + velocity * t.
// Every client computes the same traffic with no network traffic, and a late joiner or a passenger
// on a delayed timeline just evaluates a different t. Cars in one lane never overtake each other,
// and lanes at different speeds give the weaving. Lane changes are left for later (see plan).
//
// Discrete decisions (presence, model, colour) use only integer hashing; positions use + - * /.
import { hashInts, unit } from '../core/prng';
import { ROAD } from '../world/road';

export interface LaneSpec {
  /** -1 = our carriageway (toward +Z), +1 = oncoming carriageway (toward -Z, render only). */
  side: -1 | 1;
  /** 0 = slow outside lane .. 3 = fast lane next to the median. */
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
  { lane: 0, speed: kmh(82), spacing: 38 },
  { lane: 1, speed: kmh(96), spacing: 42 },
  { lane: 2, speed: kmh(110), spacing: 48 },
  { lane: 3, speed: kmh(124), spacing: 55 },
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

const DRIFT_AMPLITUDE = 0.3;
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

/** Probability that a slot is empty: thins out with distance along the conveyor so runs get harder. */
function skipProbability(laneIndex: number, slot: number): number {
  const lane = LANES[laneIndex];
  if (lane.side === 1) return 0.55;
  if (densityOverride !== null) return densityOverride;
  const conveyorDistance = Math.abs(slot * lane.spacing);
  return 0.7 - (0.7 - DENSEST_SKIP) * smoothstep(conveyorDistance / RAMP_DISTANCE);
}

/** Whether slot j of a lane holds a car. Fixed for the slot's whole life, so cars never pop in or out. */
export function presence(seed: number, laneIndex: number, slot: number): boolean {
  const lane = LANES[laneIndex];
  if (lane.side === -1) {
    // Position at t = 0 is slot * spacing; it reaches the start after (START - x0) / velocity seconds.
    const x0 = slot * lane.spacing;
    if (x0 < START_CLEAR_Z + START_CLEAR_RADIUS && x0 > START_CLEAR_Z - START_CLEAR_RADIUS - lane.velocity * START_CLEAR_SECONDS) return false;
  }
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
      const car = out[n] ?? (out[n] = { id: 0, laneIndex: 0, slot: 0, z: 0, offset: 0, velocity: 0, model: 0, colorIndex: 0 });
      car.id = li * 16777216 + (j & 0xffffff);
      car.laneIndex = li;
      car.slot = j;
      car.z = j * lane.spacing + shift;
      car.offset = lane.offset + DRIFT_AMPLITUDE * drift(t / period + phase);
      car.velocity = lane.velocity;
      car.model = pickModel(seed, li, j);
      car.colorIndex = hashInts(seed, 9004, li, j) % 10;
      n++;
    }
  }
  return n;
}

const LANE_INDEXES = LANES.map((_, i) => i);
/** Lanes on our carriageway (the only ones with physics). */
export const OUR_LANE_INDEXES = LANES.map((l, i) => (l.side === -1 ? i : -1)).filter((i) => i >= 0);
