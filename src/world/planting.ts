// What stands at each place beside the road (P7C): which plant or stone, how far out, how big, in what colour. A pure
// function of the seed, the chunk and the slot's number; chunks.ts puts it on the ground.
import { hashInts, unit } from '../core/prng';
import { woodland } from './chunkGeometry';
import { underBridge } from './landmarks';
import { CANYON, COAST, FOREST, newPlace, placeAt, seaSide, TOWN } from './regions';
import { ROAD } from './road';

export const PINE = 0, LEAFY = 1, BUSH = 2, TUFT = 3, BOULDER = 4, PALM = 5, CACTUS = 6;
export interface Plant { kind: number; /** Metres along the road, from its middle, and outside the rail. */ z: number; offset: number; out: number; size: number; turn: number; r: number; g: number; b: number }
export const newPlant = (): Plant => ({ kind: PINE, z: 0, offset: 0, out: 0, size: 1, turn: 0, r: 1, g: 1, b: 1 });

const place = newPlace();
/** No wood or stone nearer to the rail than this, metres: nothing hangs over the road. */
const CLEAR = 4.4;

/** The plant of slot `i` in the 100 m from `z0` on, or false: nothing stands there. The same on every quality level: a lower one fills only the first slots. */
export function plantAt(seed: number, z0: number, chunk: number, i: number, p: Plant): boolean {
  const h = (k: number) => unit(hashInts(seed, 501, chunk, i, k));
  const side = h(0) < 0.5 ? -1 : 1, u = h(1), z = (p.z = z0 + h(2) * 100), lot = h(3);
  const at = placeAt(seed, z, place), second = h(12) < at.t, kind = second ? at.b : at.a, n = second ? at.nb : at.na;
  const l = 0.82 + 0.36 * h(8), warm = h(9); // no two quite the same green
  p.turn = h(4) * Math.PI * 2;
  p.r = l * (0.92 + 0.22 * warm); p.g = l; p.b = l * (1.05 - 0.2 * warm);
  const put = (what: number, out: number, size: number): boolean => { p.kind = what; p.out = out; p.offset = side * (ROAD.outerEdge + out); p.size = size; return !underBridge(seed, z, p.offset); };
  const tint = (r: number, g: number, b: number): void => { p.r = l * r; p.g = l * g; p.b = l * b; };

  if (kind === FOREST) {
    // Close on both sides, with colours of autumn here and there; the slots only a higher level fills reach further back.
    const out = CLEAR + 1.6 + Math.max(75, 45 + 0.75 * i) * u * Math.sqrt(u);
    if (out < CLEAR + 3.4 && h(5) < 0.55) return put(BUSH, out, 0.7 + h(7) * 0.9);
    const pine = woodland(seed + 1, z * 0.6, side * out * 2) > 0.42 + 0.35 * (h(6) - 0.5);
    if (!pine && woodland(seed + 5, z * 0.7, out * 2) > 0.45) { if (warm < 0.45) tint(2.3, 1.02, 0.5); else if (warm < 0.75) tint(2.4, 1.45, 0.55); else tint(1.9, 0.72, 0.5); }
    return put(pine ? PINE : LEAFY, out, (pine ? 1.25 : 1.05) + 0.7 * h(7));
  }
  if (kind === COAST) {
    if (side === seaSide(seed, n)) {
      if (i % 5 === 0) return lot < 0.8 && put(PALM, CLEAR + 0.4 + 5.5 * u, 0.85 + 0.45 * h(7));
      if (i % 5 === 1) { tint(0.95, 0.9, 0.82); return lot < 0.5 && put(BOULDER, 11 + 13 * u, 0.5 + 1.8 * h(7) * h(6)); }
      return lot < 0.22 && put(BUSH, CLEAR + 7 * u, 0.55 + 0.7 * h(7));
    }
    if (lot < 0.22) { tint(0.85, 0.82, 0.77); return put(BOULDER, CLEAR + 1 + 9 * u, 0.5 + 1.6 * h(7) * h(6)); }
    if (lot < 0.5) return put(BUSH, CLEAR + 30 * u, 0.6 + 0.9 * h(7));
    return lot < 0.75 && put(h(5) < 0.7 ? PINE : LEAFY, 22 + 150 * u * u, 0.8 + 0.7 * h(7));
  }
  if (kind === CANYON) {
    if (lot < 0.34) { tint(0.92, 0.5, 0.31); return put(BOULDER, CLEAR + 0.4 + 3.4 * u * u, 0.45 + 2.1 * h(7) * h(6)); }
    if (lot < 0.5) { tint(0.95, 1, 0.8); return put(CACTUS, CLEAR + 0.2 + 3.6 * u, 0.55 + 0.8 * h(7) * h(7)); }
    if (lot < 0.66) { tint(1.5, 1.05, 0.75); return put(BUSH, CLEAR + 4.5 * u, 0.4 + 0.5 * h(7)); }
    tint(1.35, 1.05, 0.7);
    return lot < 0.8 && put(BUSH, 30 + 150 * u, 0.7 + 0.9 * h(7)); // dry scrub up on the rim
  }
  if (kind === TOWN) {
    // Trees in a row along the road; little else.
    if (i < 22) { p.z = z0 + (Math.floor(i / 2) + 0.25 + 0.2 * h(2)) * 9; p.kind = LEAFY; p.out = CLEAR + 1.3; p.offset = (i % 2 ? 1 : -1) * (ROAD.outerEdge + p.out); p.size = 0.75 + 0.25 * h(7); return lot < 0.85 && !underBridge(seed, p.z, p.offset); }
    return lot < 0.12 && put(BUSH, CLEAR + 6 * u, 0.6 + 0.5 * h(7));
  }
  const out = 9 + 260 * u * Math.sqrt(u), offset = side * (ROAD.outerEdge + out), wood = woodland(seed, z, offset);
  if (lot >= 0.1 + 0.9 * wood) return false;
  const what = out < 14 || h(5) < 0.62 - 0.5 * wood ? BUSH : woodland(seed + 1, z * 0.5, offset * 0.5) > 0.4 + 0.3 * (h(6) - 0.5) ? PINE : LEAFY;
  return put(what, out, (what === BUSH ? 0.7 : 0.85) + h(7) * (what === BUSH ? 1 : 0.75));
}

/** The tuft of tall grass of slot `i`: thick right behind the rail, thinner further out, in drifts; hardly any in canyon and town. */
export function tuftAt(seed: number, z0: number, chunk: number, i: number, p: Plant): boolean {
  const h = (k: number) => unit(hashInts(seed, 501, chunk, i, k)), side = h(0) < 0.5 ? -1 : 1, u = h(1), z = z0 + h(2) * 100, at = placeAt(seed, z, place), kind = h(12) < at.t ? at.b : at.a;
  const out = 0.75 + (kind === FOREST || kind === COAST ? 6 : 11) * u * u, offset = side * (ROAD.outerEdge + out), few = kind === CANYON ? 0.12 : kind === TOWN ? 0.15 : 1;
  if (h(3) >= few * (0.35 + woodland(seed + 2, z * 3, offset * 3))) return false;
  p.kind = TUFT; p.z = z; p.offset = offset; p.out = out; p.size = 0.7 + 0.8 * h(7); p.turn = h(4) * Math.PI * 2;
  p.r = p.g = p.b = 0.75 + 0.4 * h(8);
  if (kind === FOREST) { p.r *= 0.7; p.g *= 0.85; p.b *= 0.7; }
  return true;
}
