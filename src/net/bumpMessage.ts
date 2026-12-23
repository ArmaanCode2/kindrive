// "I felt your car touch mine": what a page tells the friend whose car it bumped, once per touch, reliably (temp/research-netcode.md,
// hard case 2). Both pages work out every bump on their own, so mostly the friend already felt it and does nothing with
// this. But a graze can happen on one page only, because each sees the other car a few centimetres off: then the
// friend's page gives its own car the push it missed (game/bumpCars.ts). It goes over the direct link only, never to the room.
import { MAX_PLAYERS } from './protocol';

export interface BumpMessage {
  t: 'bump';
  /** Whose car was pushed: the slot of the player who is told. (Who tells it is known from the link.) */
  car: number;
  /** Run time of the touch, integer ms. */
  runMs: number;
  /** The push that car should have felt, world axes, N s. */
  jx: number; jy: number; jz: number;
  /** Where, from the middle of that car in its own axes (x left, y up, z forward), m. */
  px: number; py: number; pz: number;
}

/** No push between two cars that drive the same way is this strong, N s (a 1,250 kg car: 16 m/s). */
export const MAX_BUMP_IMPULSE = 20_000;
/** The place of a push is on the car, or nearly, m: across, up, along. */
export const MAX_BUMP_X = 1.5;
export const MAX_BUMP_Y = 1.5;
export const MAX_BUMP_Z = 3;
const MAX_RUN_MS = 1e9;

const within = (v: unknown, most: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= most;
const whole = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/** The message in `v` (parsed JSON from another player's page, so anything at all), with only its own fields; null if it is none. */
export function pickBump(v: unknown): BumpMessage | null {
  if (typeof v !== 'object' || v === null) return null;
  const { t, car, runMs, jx, jy, jz, px, py, pz } = v as Record<string, unknown>;
  if (t !== 'bump' || !whole(car, 0, MAX_PLAYERS - 1) || !whole(runMs, 0, MAX_RUN_MS)) return null;
  if (!within(jx, MAX_BUMP_IMPULSE) || !within(jy, MAX_BUMP_IMPULSE) || !within(jz, MAX_BUMP_IMPULSE)) return null;
  const push = Math.hypot(jx, jy, jz);
  if (!(push > 0 && push <= MAX_BUMP_IMPULSE)) return null;
  if (!within(px, MAX_BUMP_X) || !within(py, MAX_BUMP_Y) || !within(pz, MAX_BUMP_Z)) return null;
  return { t: 'bump', car, runMs, jx, jy, jz, px, py, pz };
}
