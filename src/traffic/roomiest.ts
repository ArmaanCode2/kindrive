// Where to put somebody who comes back on the road: in the lane that has room for them once they are solid again.
import { ROAD } from '../world/road';
import { carsInRange, MODELS, OUR_LANE_INDEXES, type TrafficCar } from './conveyor';

/** They can be hit again after about so long, s, and are so much further by then than at the speed they begin with, m. */
const LATER = 3, GAINED = 12;
/** More room than this is no better, m: before them, and behind. A lane that is not their own has to have this much more of it. */
const AHEAD = 60, BEHIND = 25, OTHER = 12;
/** Less than this between their middle and the next bumper is no room at all, m. */
const TIGHT = 9;

const cars: TrafficCar[] = [];

/** The lane (0 to 2) with the most room for a car that rolls at `speed` m/s from place `z` along the road, at run time t; `own` if that is about as good. */
export function roomiest(seed: number, t: number, z: number, speed: number, own: number): number {
  const at = z + speed * LATER + GAINED, n = carsInRange(seed, t + LATER, at - BEHIND - 10, at + AHEAD + 10, cars, OUR_LANE_INDEXES);
  let best = own, most = Number.NEGATIVE_INFINITY;
  for (let lane = 0; lane < ROAD.lanes; lane++) {
    let ahead = AHEAD, behind = BEHIND;
    for (let i = 0; i < n; i++) {
      const c = cars[i], d = c.z - at, half = MODELS[c.model].length / 2;
      if (Math.abs(c.offset - ROAD.laneOffset(lane, -1)) > ROAD.laneWidth * 0.75) continue;
      if (d >= 0) ahead = Math.min(ahead, d - half); else behind = Math.min(behind, -d - half);
    }
    const least = Math.min(ahead, behind), room = (least < TIGHT ? least - 200 : ahead + 2 * behind) + (lane === own ? OTHER : 0);
    if (room > most) { most = room; best = lane; }
  }
  return best;
}
