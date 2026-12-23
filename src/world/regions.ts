// The country the road goes through (P7C): meadows, forest, a coast, a canyon of red rock and a town, one after the other,
// each a good kilometre long. What stands at a place is a pure function of the road's seed and the distance along it, so
// everybody passes the same ones. Only + - * / and whole-number hashes: the same on every machine.
import { hashInts, unit } from '../core/prng';
import type { Road } from './road';

export const MEADOW = 0, FOREST = 1, COAST = 2, CANYON = 3, TOWN = 4;
export const KINDS = 5;
/** The first region ends here; from then on each is this long, and turns into the next over `blend` metres. */
export const REGION = { first: 650, length: 1200, blend: 170 } as const;

const order = new Uint8Array(KINDS);
let orderSeed = Number.NaN, orderBlock = Number.NaN;
function shuffled(seed: number, block: number, out: Uint8Array): void {
  for (let i = 0; i < KINDS; i++) out[i] = i;
  for (let i = KINDS - 1; i > 0; i--) { const j = Math.floor(unit(hashInts(seed, 801, block, i)) * (i + 1)), t = out[i]; out[i] = out[j]; out[j] = t; }
  // A run starts in open country: the first region reaches back behind the start for good, and neither a coast nor a town does.
  if (block === 0 && (out[0] === COAST || out[0] === TOWN)) { const i = out[1] === COAST || out[1] === TOWN ? 2 : 1, t = out[0]; out[0] = out[i]; out[i] = t; }
}
const before = new Uint8Array(KINDS);

/** Which country region `n` is. Five in a row show all five, in an order of each road's own. */
export function kindOf(seed: number, n: number): number {
  if (n < 0) n = 0;
  const block = Math.floor(n / KINDS);
  if (block !== orderBlock || seed !== orderSeed) {
    orderSeed = seed; orderBlock = block;
    shuffled(seed, block, order);
    // Never the same twice in a row. (The swap leaves the last one of the block alone, so the next block needs no more than this one's own order.)
    if (block > 0) shuffled(seed, block - 1, before);
    if (block > 0 && order[0] === before[KINDS - 1]) { const t = order[0]; order[0] = order[1]; order[1] = t; }
  }
  return order[n - block * KINDS];
}

/** The region a distance along the road lies in, and where that region starts and ends. */
export const regionAt = (z: number): number => (z < REGION.first ? 0 : 1 + Math.floor((z - REGION.first) / REGION.length));
export const regionStart = (n: number): number => (n <= 0 ? -1e6 : REGION.first + (n - 1) * REGION.length);
export const regionEnd = (n: number): number => REGION.first + Math.max(0, n) * REGION.length;

/** Two neighbouring regions and how far the first has turned into the second (0: only the first). */
export interface Place { a: number; b: number; t: number; na: number; nb: number }
export const newPlace = (): Place => ({ a: 0, b: 0, t: 0, na: 0, nb: 0 });

export function placeAt(seed: number, z: number, out: Place): Place {
  const n = regionAt(z), half = REGION.blend / 2, from = z - regionStart(n), to = regionEnd(n) - z;
  let na = n, nb = n, x = 0;
  if (to < half) { nb = n + 1; x = (half - to) / REGION.blend; }
  else if (n > 0 && from < half) { na = n - 1; x = (half + from) / REGION.blend; }
  out.na = na; out.nb = nb; out.a = kindOf(seed, na); out.b = nb === na ? out.a : kindOf(seed, nb); out.t = x * x * (3 - 2 * x);
  return out;
}

const here = newPlace();
/** How much of the country at `z` is of this kind, 0 to 1. */
export function shareOf(seed: number, z: number, kind: number): number {
  placeAt(seed, z, here);
  return (here.a === kind ? 1 - here.t : 0) + (here.b === kind && here.nb !== here.na ? here.t : 0);
}

/** On which side of the road the sea lies in coast region `n`: -1 is our own side, the right. The first coast of a road is always there. */
export const seaSide = (seed: number, n: number): number => (n < KINDS || unit(hashInts(seed, 805, n)) < 0.65 ? -1 : 1);

/** The sea lies this far below the lowest place of the road along it, metres. */
const BELOW_ROAD = 6.5;
const seas = { seed: Number.NaN, n: [-1, -1], y: [0, 0], next: 0 };
/** Height of the sea in coast region `n`. */
export function seaLevel(road: Road, n: number): number {
  if (road.seed !== seas.seed) { seas.seed = road.seed; seas.n[0] = seas.n[1] = -1; }
  for (let i = 0; i < 2; i++) if (seas.n[i] === n) return seas.y[i];
  let low = Infinity;
  for (let z = regionStart(n) - 100; z <= regionEnd(n) + 100; z += 25) low = Math.min(low, road.elevation(z));
  const i = seas.next;
  seas.next = 1 - i;
  seas.n[i] = n;
  return (seas.y[i] = low - BELOW_ROAD);
}
