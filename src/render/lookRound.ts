// How somebody moves who looks round in the car. Whoever sits in front has their own seat back between themselves and the friend
// right behind: turning the head alone shows leather. So, the further they turn, the more they lean over to the gap between the
// seats and look past the headrest, whichever shoulder they turn over; there the one behind sees them, too. Whoever sits in the back
// leans forward to look at those in front. The eye of the first person (cameras.ts) and the person that all others see (avatar.ts)
// take it from here, so that both are in the same place.
//
// Yaw as everywhere: 0 straight ahead, positive to the left, rad. Car axes: +X left, +Z ahead, metres. No allocation.
import type { CarId } from '../vehicle/cars';
import { SHAPES } from '../vehicle/shapes';

/** Where the eye goes from where it is looking ahead: in front toward the middle of the car and back, in the back only forward. */
const LEAN: Readonly<Record<CarId, readonly [middle: number, back: number, forward: number]>> = {
  swift: [0.2, 0.2, 0.2], fortuner: [0.27, 0.44, 0.1], brz: [0.21, 0.27, 0.08], porsche: [0.18, 0.28, 0.04], m8: [0.25, 0.21, 0.08], scorpio: [0.22, 0.21, 0.16], alto: [0.19, 0.24, 0.2], wrangler: [0.27, 0.3, 0.14], nano: [0.21, 0.4, 0.2], ferrari: [0.2, 0.22, 0.17],
};
/**
 * In front it begins at the first angle and is done at the second: first to the middle, then back, or the head would go through the
 * headrest. Whoever looks at the road, out of the window or at the neighbour stays where they are.
 */
const OVER = [1.4, 2.25], BACK = [1.6, 2.65];
/** In the back they lean forward from the first to the second angle, and sit back again when they turn on to their neighbour. */
const ON = [0.05, 0.5], OFF = [0.9, 1.5];
/** To see the one right before them they also lean this far to the middle, m. */
const PAST = 0.1;
/** How far one can look round, rad: in front over the shoulder at the window, over the one in the middle; in the back. */
const LIMIT = { window: Math.PI, middle: 3.5, rear: 2.6 };
/** What others see of it: the shoulders turn this far, and the neck this far on them. The eyes do the rest. */
const BODY_MOST = 0.6, NECK_MOST = 1.6;
/** The eye before the neck's joint, looking ahead (game/body.ts); and how near the neck comes to the middle of the car: the neighbour's head may be on the other side of it. */
const EYE_AHEAD = 0.1, OWN_SIDE = 0.105;

export interface Posture {
  /** The eye, against where it is looking ahead. */
  x: number; z: number;
  /** The neck of the drawn person, against where it is looking ahead; how far the shoulders have turned, and the head (both from straight ahead). */
  neckX: number; neckZ: number; body: number; head: number;
  /** How much of the turning round there is, 0..1; at 0 the drawn person only turns the head. */
  share: number;
}
export const newPosture = (): Posture => ({ x: 0, z: 0, neckX: 0, neckZ: 0, body: 0, head: 0, share: 0 });

const soft = (v: number, [from, to]: readonly number[]): number => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };

/** How far to the left the middle of a seat is. */
const side = (car: CarId, seat: number): number => (SHAPES[car].seats[seat] ?? SHAPES[car].seats[0])[0];

/** Somebody in `seat` whose head points to `yaw`. */
export function posture(car: CarId, seat: number, yaw: number, out: Posture): Posture {
  const far = Math.abs(yaw), way = Math.sign(yaw), over = soft(far, OVER), [middle, back, forward] = LEAN[car], x = side(car, seat), inward = -Math.sign(x);
  out.x = out.z = out.neckX = out.neckZ = 0;
  out.share = over;
  out.body = way * BODY_MOST * over;
  out.head = far > NECK_MOST ? way * Math.min(far, NECK_MOST + BODY_MOST * over) : yaw;
  if (seat > 1) {
    // (Others see them sit upright.)
    const k = soft(far, ON) * (1 - soft(far, OFF));
    out.z = forward * k;
    if (yaw * x > 0) out.x = inward * PAST * k;
    return out;
  }
  if (over === 0) return out;
  out.x = inward * middle * over;
  out.z = -back * soft(far, BACK);
  // (The eye goes round the neck as the head turns: the neck needs to go only the rest of the way.)
  out.neckX = inward * Math.min((Math.abs(x) - OWN_SIDE) * over, inward * (out.x - over * EYE_AHEAD * Math.sin(out.head)));
  out.neckZ = out.z + over * EYE_AHEAD * (1 - Math.cos(out.head));
  return out;
}

/**
 * The models are open here and there low behind the seats, where only who leans round can see it. There the dark of a car's floor
 * and flanks is to be seen, and not the road: a box round the cabin (cockpit.ts) with half this width and length, down to this height,
 * and up to the body's origin; higher up it would stand before the windows of the low cars.
 */
export const tubOf = (car: CarId): { x: number; y: number; z: number } => ({ x: SHAPES[car].width / 2 - 0.03, y: -0.52, z: SHAPES[car].length / 2 - 0.2 });

/** How far whoever sits there can turn to the left (`way` 1) or the right (-1), rad. */
export const turnLimit = (car: CarId, seat: number, way: number): number => (seat > 1 ? LIMIT.rear : way * side(car, seat) > 0 ? LIMIT.window : LIMIT.middle);
/** Up (`way` 1) and down (-1), rad: less of it behind oneself, where the others would only leave the picture. */
export const pitchLimit = (yaw: number, way: number): number => { const k = soft(Math.abs(yaw), BACK); return way > 0 ? 0.6 - 0.2 * k : 0.9 - 0.4 * k; };
