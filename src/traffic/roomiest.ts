// Where to put somebody who comes back on the road: where the traffic, the others' cars and the wrecks leave them room, now and when they are
// solid again. Asked on their own page alone; the others see the car where it says it is. (Whoever drives blind always comes back in the
// slow lane: Game.comeBack.)
import { laneAt } from '../game/spikes';
import { ROAD } from '../world/road';
import { carsInRange, MODELS, OUR_LANE_INDEXES, type TrafficCar } from './conveyor';

/** Another player's car, or a wreck: its place along the road, how far beside its middle, and how fast it goes, m/s. */
export interface Other { z: number; offset: number; speed: number }

/** They can be hit again after about so long, s, and are so much further by then than at the speed they begin with, m. */
const LATER = 3, GAINED = 12;
/** More room than this is no better, m: before them, and behind. A lane that is not their own has to have this much more of it. */
const AHEAD = 60, BEHIND = 25, OTHER = 12;
/** Less than this between their middle and the next bumper is no room at all, m; and beside or in somebody is whoever is nearer than this. */
const TIGHT = 9, BESIDE = 8;
/** Two who come back at the same moment are this far apart at least, m: the second one stands so much further back, and so on; and by all of them together everybody steps back where there is no room yet, so often. */
export const APART = 12;
const SLOTS = 8, TRIES = 4;

const cars: TrafficCar[] = [];

/** The lane with the most room from place `z` at run time t, into `out`; whether that is enough. */
function roomiest(seed: number, t: number, z: number, speed: number, own: number, others: readonly Other[], out: { z: number; lane: number }): boolean {
  const at = z + speed * LATER + GAINED, n = carsInRange(seed, t + LATER, at - BEHIND - 10, at + AHEAD + 10, cars, OUR_LANE_INDEXES);
  let most = Number.NEGATIVE_INFINITY, enough = false;
  for (let lane = 0; lane < ROAD.lanes; lane++) {
    const mid = ROAD.laneOffset(lane, -1);
    let ahead = AHEAD, behind = BEHIND;
    const meet = (d: number, half: number): void => { if (d >= 0) ahead = Math.min(ahead, d - half); else behind = Math.min(behind, -d - half); };
    for (let i = 0; i < n; i++) if (Math.abs(cars[i].offset - mid) < ROAD.laneWidth * 0.75) meet(cars[i].z - at, MODELS[cars[i].model].length / 2);
    for (const o of others) {
      const side = Math.abs(o.offset - mid);
      if (side < ROAD.laneWidth * 1.3 && Math.abs(o.z - z) < BESIDE) ahead = 0;
      if (side < ROAD.laneWidth * 0.75) meet(o.z + o.speed * LATER - at, 2.5);
    }
    const least = Math.min(ahead, behind), room = (least < TIGHT ? least - 200 : ahead + 2 * behind) + (lane === own ? OTHER : 0);
    if (room > most) { most = room; enough = least >= TIGHT; out.z = z; out.lane = lane; }
  }
  return enough;
}

/** Where the car of `slot` comes back near place `z`, rolling at `speed` m/s: in its own lane if that is about as good as another one. `turn`: how many others come back there at the same moment and before it (MultiplayerSession.turnBack). `near`: nobody else comes back there, and it is to be as near as there is room (the bomb car's R): it looks in small steps first. */
export function placeBack(seed: number, t: number, z: number, speed: number, slot: number, others: readonly Other[] = [], turn = 0, near = false): { z: number; lane: number } {
  const out = { z, lane: slot % ROAD.lanes }, first = z - APART * turn, small = near ? SLOTS - 1 : 0;
  for (let k = 0; k < TRIES + small; k++) if (roomiest(seed, t, first - APART * (k <= small ? k : SLOTS * (k - small)), speed, slot % ROAD.lanes, others, out)) return out;
  roomiest(seed, t, first, speed, slot % ROAD.lanes, others, out);
  return out;
}

/** Nobody of the traffic is in a car that stands here, m between the bumpers; and what is tried further back (or a little nearer), m. */
const FREE = 1, STEPS = [0, 5, -5, 10];

/**
 * Where a police car comes back with the runner who is at `z`, `offset` m beside the middle of the road: at `at`, right behind them, in their lane
 * or the next one, in none of the traffic at that moment. Whether there is room later on does not count, or they would lose them again in heavy
 * traffic: both of them drive through it until there is.
 */
export function placeWith(seed: number, t: number, at: number, offset: number, turn = 0): { z: number; lane: number } {
  const own = laneAt(offset), first = at - APART * turn, side = own + (own > 0 ? -1 : 1);
  for (const step of STEPS) for (const lane of [own, side]) {
    const z = first - step, n = carsInRange(seed, t, z - 15, z + 15, cars, OUR_LANE_INDEXES), mid = ROAD.laneOffset(lane, -1);
    let free = true;
    for (let i = 0; i < n; i++) if (Math.abs(cars[i].offset - mid) < ROAD.laneWidth * 0.75 && Math.abs(cars[i].z - z) < MODELS[cars[i].model].length / 2 + 2.2 + FREE) free = false;
    if (free) return { z, lane };
  }
  return { z: first, lane: own };
}
